'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { formatSetCookie, issueAuthCookies } = require('../src/utils/authCookies');

const readBackend = (rel) => fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
const readFrontend = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', rel), 'utf8');

function mockRes() {
  const headers = {};
  return {
    headers,
    append(name, value) {
      headers[name] = headers[name] ? [].concat(headers[name], value) : [value];
    },
    setHeader(name, value) {
      headers[name] = Array.isArray(value) ? value : [value];
    },
    getHeader(name) {
      return headers[name];
    },
  };
}

describe('Auth session cookie persistence (explicit opt-in)', () => {
  test('rememberMe=false emits session-only cookies without Max-Age', () => {
    const res = mockRes();
    const out = issueAuthCookies(res, { headers: {} }, 'jwt-abc', null, { rememberMe: false });
    assert.equal(out.persistent, false);
    const setCookies = res.headers['Set-Cookie'];
    assert.equal(setCookies.length, 2);
    for (const c of setCookies) {
      assert.doesNotMatch(c, /Max-Age=/i);
    }
    assert.match(setCookies[0], /HttpOnly/);
  });

  test('rememberMe=true emits persistent cookies with Max-Age', () => {
    const res = mockRes();
    const out = issueAuthCookies(res, { headers: {} }, 'jwt-xyz', null, { rememberMe: true });
    assert.equal(out.persistent, true);
    const setCookies = res.headers['Set-Cookie'];
    assert.equal(setCookies.length, 2);
    for (const c of setCookies) {
      assert.match(c, /Max-Age=\d+/i);
    }
  });

  test('logout clearing cookie (maxAgeSeconds=0) always emits Max-Age=0 even when non-persistent', () => {
    const cookie = formatSetCookie('genuai_session', '', { httpOnly: true, maxAgeSeconds: 0, persistent: false });
    assert.match(cookie, /Max-Age=0/i);
  });
});

describe('Readiness single decision source & blind screening closure', () => {
  test('ready-candidates reads targets.recruiter_decision (not human_decisions) and redacts unrevealed PII', () => {
    const src = readBackend('routes/readiness.js');
    assert.doesNotMatch(src, /FROM human_decisions hd2/);
    assert.match(src, /COALESCE\(NULLIF\(UPPER\(t\.recruiter_decision\), ''\), 'PENDING_REVIEW'\) AS recruiter_decision/);
    assert.match(src, /redactRow\(row, \{\s*revealed: isRevealed\(row\.recruiter_decision\),\s*idField: 'candidate_id'/);
    assert.match(src, /redactRow\(row, \{\s*revealed: isRevealed\(row\.recruiter_decision\),\s*idField: 'id'/);
    assert.match(src, /const revealed = isRevealed\(targetData\.recruiter_decision\);/);
    assert.match(src, /cr\.title AS vacancy_title, co\.name AS company_name/);
  });

  test('auth.js respects rememberMe opt-in and resolveOrCreateGoogleUser does not reference unbound req/res', () => {
    const src = readBackend('routes/auth.js');
    assert.match(src, /const rememberMe = req\.body\?\.rememberMe === true;/);
    assert.match(src, /process\.env\.SESSION_JWT_EXPIRES_IN \|\| '12h'/);
    const fnStart = src.indexOf('async function resolveOrCreateGoogleUser(');
    const fnEnd = src.indexOf("router.get('/google/callback'");
    const fnBody = src.slice(fnStart, fnEnd);
    assert.doesNotMatch(fnBody, /\breq\./);
    assert.doesNotMatch(fnBody, /\bres\.status/);
  });
});

describe('Frontend route protection, login defaults & readiness consolidation', () => {
  test('login defaults Stay signed in to false and hides admin public signup', () => {
    const src = readFrontend('app/login/page.tsx');
    assert.match(src, /const \[rememberMe, setRememberMe\] = useState\(false\);/);
    assert.match(src, /admin: \{[\s\S]*?allowRegister: false/);
  });

  test('AuthContext does not fall back to unverified localStorage on /auth/me failure', () => {
    const src = readFrontend('contexts/AuthContext.tsx');
    assert.doesNotMatch(src, /if \(storedUser\) setUser\(JSON\.parse\(storedUser\)\)/);
  });

  test('company layout and CandidateShell block onboarding children until auth is verified', () => {
    const comp = readFrontend('app/company/layout.tsx');
    const cand = readFrontend('components/candidate/CandidateShell.tsx');
    assert.ok(comp.indexOf('if (isLoading || !user') < comp.indexOf('if (isOnboarding)'));
    assert.ok(cand.indexOf('if (isLoading || !user') < cand.indexOf('if (isOnboarding)'));
    assert.doesNotMatch(comp, /localStorage\.getItem\(`genuai_onboarding_done_/);
    assert.doesNotMatch(cand, /localStorage\.getItem\(`genuai_onboarding_done_/);
  });

  test('Next.js 16 proxy.ts enforces server cookie redirect and normalizes /company/interview', () => {
    const proxy = readFrontend('proxy.ts');
    assert.match(proxy, /export function proxy\(/);
    assert.match(proxy, /pathname === '\/company\/interview'/);
    assert.match(proxy, /NextResponse\.redirect\(loginUrl\)/);
  });

  test('both readiness routes reuse the canonical RoleReadinessConsole component', () => {
    const r1 = readFrontend('app/company/readiness/page.tsx');
    const r2 = readFrontend('app/company/vacancies/[id]/readiness/page.tsx');
    assert.match(r1, /<RoleReadinessConsole/);
    assert.match(r2, /<RoleReadinessConsole/);
  });
});
