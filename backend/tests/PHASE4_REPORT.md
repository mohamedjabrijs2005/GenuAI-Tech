# GenuAI Phase 4 Report — Rate-Limit Fix & Pilot-Ready Prep

Date: 2027-01-01  
Status: **Part A & Part C COMPLETE; Part B BLOCKED (no PostgreSQL 16 / browser in this container)**  
No deploy performed and no Render/Vercel resources created.

---

## Part A: Rate-Limit Change (Decided & Applied)

**Decision kept:** `mutationLimiter` remains **`60` requests / 15 minutes in production** (`1000` in development), mounted after `authenticate`.

### Changes Made
1. **`backend/src/middleware/rateLimiter.js`**:
   - Switched to the named `express-rate-limit` v8 export (`const { rateLimit, ipKeyGenerator } = require('express-rate-limit')`), eliminating the `[WRN_ERL_DEPRECATED_DEFAULT_EXPORT]` startup warning.
   - Added `userOrIpKeyGenerator(req)`: keys by `user:${req.user.id}` whenever `req.user.id` is present so unrelated candidates behind shared office/campus NAT never throttle each other; falls back to `ipKeyGenerator(ip)` (IPv6-safe).
   - Exported `createMutationLimiter()` alongside `mutationLimiter` (still a noop when `NODE_ENV === 'test'`).
2. **`backend/tests/rateLimit.test.js`** (new):
   - Runs with `NODE_ENV=production` so the real `mutationLimiter` (`max: 60 / 15 min`) is exercised over HTTP on `127.0.0.1:0`.
   - Test 1: `userOrIpKeyGenerator` returns `user:<id>` when authenticated and falls back to IP when unauthenticated.
   - Test 2: 61 authenticated evidence submits from User 1 → first 60 return `200`, the **61st returns `429`** with a positive **`Retry-After`** header.
   - Test 3: Authenticated User 2 on the **same IP** (`127.0.0.1`) returns `200` after User 1 is throttled.
   - No existing test expected `429` on unauthenticated requests (`grep` confirmed none existed in `backend/tests/`); unauthenticated requests return `401` by design before reaching `mutationLimiter`.

### Test Results (Before → After)
- Before Phase 4: no dedicated rate-limit test; Phase 3's 30× unauthenticated burst returned `401` × 30, and `mutationLimiter` was IP-keyed.
- After Phase 4:
  - `node --test backend/tests/rateLimit.test.js`: **3 / 3 PASS, 0 FAIL**
  - `npm --prefix backend run test:security`: **5 / 5 PASS, 0 FAIL** (no `express-rate-limit` deprecation warning)
  - `node --test backend/tests/v1Flow.test.js backend/tests/phase2b.test.js`: **20 / 20 PASS, 0 FAIL** (`phase2b.test.js` **8 / 8**, `v1Flow.test.js` **12 / 12**)
  - `npm --prefix backend run test:unit`: **230 / 230 PASS, 0 FAIL** (52 suites, 8.99s)

---

## Part B: Host-Only Verification (PostgreSQL 16 + Browser)

No host PostgreSQL 16 output was provided, and this container has no Docker, PostgreSQL/`psql`, `sudo`, or Playwright/Chromium (`127.0.0.1:5432` returns `ECONNREFUSED`). Every host-only check remains **BLOCKED** and must be executed on a PostgreSQL 16 host before inviting pilot users:

| # | Check | Status | Notes |
| --- | --- | --- | --- |
| B.1 | `npm --prefix backend run migrate:all` (fresh DB) | **BLOCKED** | Needs live PostgreSQL 16. |
| B.2 | `npm --prefix backend run migrate:all` (2nd run) | **BLOCKED** | Needs live PostgreSQL 16. |
| B.3 | `npm --prefix backend run migrate:all` (3rd run, Render boot simulation) | **BLOCKED** | Needs live PostgreSQL 16. |
| B.4 | `npm --prefix backend run verify` | **BLOCKED** | Needs live PostgreSQL 16. |
| B.5 | `npm --prefix backend run test:core` | **BLOCKED** (on `coreFlow.test.js`) | Non-DB unit/security tests pass above. |
| B.6 | `node backend/tests/e2e_v1_live.js` | **BLOCKED** | Script syntax-verified (`node --check` exit 0 in Phase 2b). |
| B.7 | Cross-tenant curl checks (2 candidate accounts, 2 company accounts) | **BLOCKED** | Needs live DB accounts. |
| B.8 | Browser checks & screenshots (Playwright/manual) | **BLOCKED** | No Playwright/Chromium or live DB in container. |

No failures occurred in any executable check in this container.

---

## Part C: Pilot Deploy Plan

Created **`docs/PILOT_DEPLOY.md`** (references `docs/DEPLOY_ENV.md`; contains no secrets or live values), covering:
1. Target architecture (Render backend on `free`, managed PostgreSQL 16 on Render Postgres or Neon, Vercel frontend).
2. Ordered deploy steps (DB → secrets → Render → backup/migrations → Vercel → exact `https://` origins → smoke tests).
3. Strict CORS allowlist verification against the exact Vercel domain.
4. 12-item production smoke test checklist.
5. Rollback plan (Render rollback, Vercel promote, forward-only migrations + backup restore).
6. Render free-tier cold-start caveat (30–60s first request after idle) and pilot user notice.
7. Manual pre-migration `pg_dump` backup command using `$DATABASE_URL`.

### Open Decisions for Owner (from `docs/PILOT_DEPLOY.md`)
1. **Paid Render instance?** Stay on `free` (cold starts) vs upgrade to `starter` (always-on).
2. **Managed PostgreSQL provider:** Render Postgres vs Neon.
3. **Custom domain:** Use `*.vercel.app` / `*.onrender.com` vs custom domain (affects `FRONTEND_URL`, `APP_URL`, `GOOGLE_CALLBACK_URL`, email SPF/DKIM).
4. **Legal pages review status:** Review `/privacy`, `/terms`, `/trust`, `/accessibility` before inviting external pilot candidates.

---

## Remaining Risks & Unverified Items

- Migrations `v1`–`v56` (including 3× idempotency), `verify`, `coreFlow.test.js`, `e2e_v1_live.js`, cross-tenant curl checks, and live browser screenshots have **not** yet been run against PostgreSQL 16.
- Production `mutationLimiter` uses in-memory storage (default `express-rate-limit` MemoryStore); sufficient for a single Render pilot instance, though a multi-instance deployment would need a shared store (e.g. Redis).
- No deploy or cloud resource creation was performed.
