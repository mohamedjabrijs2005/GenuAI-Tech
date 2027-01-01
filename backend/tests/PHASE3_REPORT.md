# GenuAI Phase 3 Report — Live Verification Fixes & Deploy Prep

Date: 2027-01-01  
Status: **PARTIALLY BLOCKED** (this container has no Docker, no PostgreSQL 16 server/`psql`, no `sudo`, no Playwright/Chromium binary, and `127.0.0.1:5432` returns `ECONNREFUSED`).  
Every command result below is copied from actual execution in this container. Nothing unexecuted is reported as passing.

---

## Environment

- **OS:** `Linux localhost 4.19.0-gvisor #1 SMP Sun Jan 10 15:06:54 PST 2016 x86_64 GNU/Linux`
- **Node:** `v22.24.0`
- **npm:** `10.9.9`
- **User:** `uid=1000(appuser) gid=1000(appuser)` (`sudo` not installed)
- **PostgreSQL / Docker / Browser binaries:** `docker`, `psql`, `postgres`, `podman`, `playwright`, `chromium`, `google-chrome` — **all absent**
- **Port 5432 (`127.0.0.1:5432`):** `PG_CLOSED ECONNREFUSED`
- **DB env vars (`DATABASE_URL`, `PG*`, `POSTGRES*`):** unset (`NO_DB_ENV`)

---

## Part A: Live Database Verification

All live PostgreSQL items are **BLOCKED** in this container and must be executed on a host with PostgreSQL 16:

| # | Command / Check | Status | Notes |
| --- | --- | --- | --- |
| A.1 | `npm --prefix backend run migrate:all` (fresh DB) | **BLOCKED** | No PostgreSQL 16 instance available. |
| A.2 | `npm --prefix backend run migrate:all` (2nd run, idempotency) | **BLOCKED** | No PostgreSQL 16 instance available. |
| A.3 | `npm --prefix backend run verify` | **BLOCKED** | No PostgreSQL 16 instance available. |
| A.4 | `psql "$DATABASE_URL" -c '\d application_snapshots' -c '\d targets' -c '\d hiring_outcomes' -c "select version from schema_migrations where version in ('v55','v56') ..."` | **BLOCKED** | `psql` not installed; no DB running. |
| A.5 | `npm --prefix backend run test:core` | **BLOCKED** (on `coreFlow.test.js`) | Requires live PostgreSQL. All non-DB unit tests pass (`230/230` in `test:unit`, `20/20` in `v1Flow.test.js` + `phase2b.test.js`, `5/5` in `test:security`). |
| A.6 | `node backend/tests/e2e_v1_live.js` | **BLOCKED** | Script syntax-verified (`node --check` exit 0), updated in Phase 2b for Step 8 (`0 of 3 VERIFIED, 2 PENDING, 1 gaps` + `live_review.summary = "2 of 3 VERIFIED"`) and Step 9 (`decision_snapshot_id = snapshot_id`). |

Copy-paste local execution commands remain in `backend/tests/PHASE2_REPORT.md` (Section 8).

---

## Part B: Browser Verification

**Status:** **BLOCKED** — no live PostgreSQL DB and no Playwright/Chromium binary in this container, so no browser screenshots could be captured and no live DOM text or console errors could be observed.

Static checks confirmed during Phases 2–2b (NOT a substitute for live browser verification):
- `frontend/src/app/candidate/targets/[id]/evidence/page.tsx`: rejects non-`https:` URLs client-side with toast `"Evidence URL must start with https://"`.
- `frontend/src/components/features/V1CoverageTable.tsx`: renders snapshot `summary` first and conditionally shows `"Reviewed after apply"` badge + `live_review.summary` + `"Informational only — not used for decision"` when `live_review.reviewed_after_apply === true`.
- `frontend/src/components/Sidebar.tsx` and `frontend/src/components/candidate/CandidateSidebar.tsx`: gate deferred links behind `process.env.NEXT_PUBLIC_FEATURE_V1_ONLY === 'true'`.
- `npm --prefix frontend run lint`: **0 errors, 16 pre-existing warnings**.
- `NODE_ENV=production npm --prefix frontend run build`: **80 / 80 routes PASS**.

---

## Part C: Security Spot-Checks (Live Ephemeral Backend, `FEATURE_V1_ONLY=true`, No DB)

Executed directly against `backend/src/server.js` bound to `127.0.0.1:0`:

| Check | HTTP Status | Observed Response | Result |
| --- | --- | --- | --- |
| `GET /api/health` (no token) | `200` | `{"keys":["db","status"],"status":"ok","db":"down"}` | **PASS** |
| `GET /api/health` (wrong `X-Health-Token`) | `200` | `{"keys":["db","status"],"status":"ok","db":"down"}` | **PASS** |
| `GET /api/health` (valid `X-Health-Token`) | `200` | 11 keys: `commit, database, db, emailTransport, gmailVariables, jobAlertEmails, migrationCount, migrationVersion, realtimeConnections, status, timestamp` | **PASS** |
| `GET /api/company/vacancies` (unauth) | `401` | `{"error":"Unauthorized: No token provided"}` | **PASS** |
| `GET /api/company/vacancies/:id/coverage` (unauth) | `401` | `{"error":"Unauthorized: No token provided"}` | **PASS** |
| `GET /api/candidate-portal/tracker` (unauth) | `401` | `{"error":"Unauthorized: No token provided"}` | **PASS** |
| `GET /api/candidate/skill-claims` (unauth) | `401` | `{"error":"Unauthorized: No token provided"}` | **PASS** |
| `PATCH /api/candidate/skill-claims/:id` (unauth) | `401` | `{"error":"Unauthorized: No token provided"}` | **PASS** |
| `GET /api/interviews` (v1 gate) | `404` | `{"error":"This feature is not enabled in v1.","code":"FEATURE_DEFERRED"}` | **PASS** |
| `GET /api/reports` (v1 gate) | `404` | `{"error":"This feature is not enabled in v1.","code":"FEATURE_DEFERRED"}` | **PASS** |
| `GET /api/candidate-portal/job-alerts` (v1 gate) | `404` | `{"error":"This feature is not enabled in v1.","code":"FEATURE_DEFERRED"}` | **PASS** |
| `GET /api/candidate-portal/passport` (v1 gate) | `404` | `{"error":"This feature is not enabled in v1.","code":"FEATURE_DEFERRED"}` | **PASS** |
| Candidate A vs B JWT isolation on `/tracker`, `/skill-claims`, `PATCH` | — | Requires 2 live authenticated DB accounts | **BLOCKED (needs DB)** |
| Company A vs B JWT isolation on `/coverage` | — | Requires 2 live authenticated company accounts | **BLOCKED (needs DB)** |
| 30× fast burst `POST /api/candidate/skill-claims/evidence` (unauth) | `401` × 30 | Auth middleware runs before `mutationLimiter` (`skillClaims.js:21,26`). **Finding below.** | **SEE FINDING** |

---

## Findings & Bugs Fixed in Phase 3

| # | File & Line | Classification | Root Cause | Action Taken |
| --- | --- | --- | --- | --- |
| 1 | `render.yaml:46-49` | **(b) Deploy config gap** | `render.yaml` did not declare `FEATURE_V1_ONLY` or `HEALTH_DETAIL_TOKEN`, risking booting Render production without the v1 gate active. | Added `FEATURE_V1_ONLY: "true"` and `HEALTH_DETAIL_TOKEN` (`sync: false`, no secret value). |
| 2 | `backend/src/middleware/rateLimiter.js:53-59` & `backend/src/routes/skillClaims.js:21,26` | **(b/c) Spec mismatch — flagged for decision** | `mutationLimiter` allows **`60` requests per 15 min in production** (`1000` in dev) and is mounted **after** `authenticate, requireCandidate`. Therefore a 30-request burst (even authenticated in production) will **NOT** hit HTTP `429`. | Left `max: 60` unchanged so production UX is not tightened without approval. Flagged below: decide whether to lower `mutationLimiter` (e.g. `20/15min`) or test with `65` authenticated requests. |
| 3 | `backend/src/routes/auth.js:645,697,752` & `backend/src/services/email.js:245` | **Low-risk logging observation** | No passwords, tokens, JWTs, secrets, or `Authorization` headers are printed directly via `console.log`. `auth.js` logs caught `err` objects in forgot/reset/change-password error paths; `email.js:245` logs recipient email (`to`) and `subject`. | Documented below; no secret leaks found. |
| 4 | `express-rate-limit` warning | **Low-risk dependency notice** | Boot emits `[WRN_ERL_DEPRECATED_DEFAULT_EXPORT]` on `express-rate-limit` default import (`rateLimiter.js:1`). | Non-blocking; unchanged. |

---

## Part D: Deploy Prep Checklist

| # | Item | Status | Observed Evidence |
| --- | --- | --- | --- |
| D.1 | `render.yaml` `startCommand` (`node src/database/migrate_all.js && node src/server.js`) idempotent | **STATIC PASS / LIVE BLOCKED** | `migrate_all.js` acquires `pg_advisory_lock(88442211)`, checks `schema_migrations` ledger, and skips applied versions. Live 3× run against real PG 16 is blocked in this container. Added `FEATURE_V1_ONLY` and `HEALTH_DETAIL_TOKEN` to `render.yaml`. |
| D.2 | Create `docs/DEPLOY_ENV.md` (Render + Vercel, no secrets) | **PASS** | Created `docs/DEPLOY_ENV.md` listing `FEATURE_V1_ONLY`, `NEXT_PUBLIC_FEATURE_V1_ONLY`, `HEALTH_DETAIL_TOKEN`, `JWT_SECRET`, `DATABASE_URL`, `FRONTEND_URL`, `APP_URL`, `GOOGLE_*`, `GMAIL_*`/`SMTP_*`, and optional vars. |
| D.3 | Production startup refuses to start with missing required var | **PASS** | Executed `backend/src/server.js` with `NODE_ENV=production`: `missing DATABASE_URL => exit=1`, `missing JWT_SECRET => exit=1`, `short JWT_SECRET (<32) => exit=1`. |
| D.4 | Production enforces `https://` for `FRONTEND_URL` and `APP_URL` | **PASS** | Executed `backend/src/server.js` with `NODE_ENV=production`: `http FRONTEND_URL => exit=1`, `http APP_URL => exit=1` (exact `[ENV] ... must use https:// in production` message). |
| D.5 | `.gitignore` covers `backend/.env`, `frontend/.env.local`, and `GenuAI-Tech/` does not hide real source | **PASS** | `.gitignore` lines 13–17 ignore `.env`, `.env.local`, `.env.test`, `.env.production`, `.env.*.local`. Nested `GenuAI-Tech/` dir does not exist (`false`); `backend/src` (`true`) and `frontend/src` (`true`) are unhidden. |
| D.6 | Audit backend routes for `console.log` of sensitive values | **PASS** | Grepped `password|token|secret|authorization|api_key|smtp_password|gmail_app_password` and `req.body|req.headers|process.env|cookie|jwt|resetToken|otp|bearer|credentials|smtp|gmail|oauth|email` across `backend/src`. Zero hardcoded or logged secret values found. Note `email.js:245` logs recipient `to`/`subject`, `pool.js:18` warns about URL-encoding `@`, and `auth.js:645,697,752` log raw `err` objects. |

### Exact Part D.3 & D.4 Execution Output
```text
missing DATABASE_URL => exit=1 | [ENV] Missing critical environment variable: DATABASE_URL
missing JWT_SECRET => exit=1 | [ENV] Missing critical environment variable(s): JWT_SECRET
short JWT_SECRET (<32) => exit=1 | [ENV] JWT_SECRET must be at least 32 characters in production
http FRONTEND_URL => exit=1 | [ENV] FRONTEND_URL must use https:// in production (current: "http://genuai-technologies.vercel.app")
http APP_URL => exit=1 | [ENV] APP_URL must use https:// in production (current: "http://genuai-backend.onrender.com")
```

---

## Remaining Risks & Unverified Items

- **PostgreSQL 16 live runs still unexecuted** (migrations `v1`–`v56` including 3× idempotency, `verify`, `coreFlow.test.js`, `e2e_v1_live.js`, and authenticated cross-account Part C checks).
- **Playwright / real browser checks (Part B) still unexecuted** (no Chromium/Playwright or live DB in this container).
- **Decision needed on `mutationLimiter`:** current production limit is `60 / 15 min` (after auth), so a 30-request burst will not return `429`. Confirm if you want it lowered (e.g. `20 / 15 min`) or if the test burst should send `>60` authenticated requests.
- **No deploy performed** (as requested). Ready to deploy only after running Parts A–C locally against real PostgreSQL 16.
