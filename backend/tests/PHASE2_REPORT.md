# GenuAI v1 Phase 2 Report — Real DB Verification & Hardening

Date: 2027-01-01  
Status: **PARTIALLY BLOCKED** (this container has no Docker, no PostgreSQL server/`psql`, no `sudo`, and no `DATABASE_URL` configured).  
Zero fake passes are claimed below. Every result reflects actual executed output in this container.

---

## 1. Environment Check (Step 1)

Executed commands:
- `which docker psql postgres pg_ctl service openssl` → only `/usr/sbin/service` and `/usr/bin/openssl` found.
- `which sudo apt-get dpkg podman psql initdb pg_isready` → `/usr/bin/apt-get`, `/usr/bin/dpkg`; **`sudo: not found`**, `NO_SUDO`.
- `id` → `uid=1000(appuser) gid=1000(appuser)` (unprivileged; cannot run `apt-get install postgresql`).
- TCP probe `127.0.0.1:5432` → `PG_PORT_CLOSED ECONNREFUSED`.
- `env | grep -iE 'DATABASE|PG|POSTGRES'` → empty (no DB env vars configured).
- `.gitignore` confirmed: ignores `.env`, `.env.local`, `.env.test`, `.env.production`, `.env.*.local`.

**Result:** Step 1 (provision PostgreSQL 16) is **BLOCKED** in this container and must be executed on a host with Docker or PostgreSQL 16 installed.

---

## 2. Migration Audit & Live Run Status (Step 2)

- **Live `migrate:all` (fresh run + idempotent rerun) and `npm run verify`:** **BLOCKED** (no PostgreSQL instance in container).
- **Static schema audit completed** against `migrate.js`, `migrate_v24.js`, `migrate_v27.js`, `migrate_v44.js`, `migrate_v46.js`, `migrate_v53.js`, and `migrate_v55.js`:
  - `migrate_v55.js` is registered in `backend/src/database/migrate_all.js` as `{ version: 'v55', file: 'migrate_v55.js' }`.
  - Uses `CREATE TABLE IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, and `ALTER TABLE targets ADD COLUMN IF NOT EXISTS snapshot_id UUID REFERENCES application_snapshots(id)` with PG 13+ built-in `gen_random_uuid()`.
  - **Gap found & fixed:** `backend/src/database/verify_schema.js` did not include `'application_snapshots'` in `REQUIRED_TABLES` or `{ table: 'targets', column: 'snapshot_id' }` in `REQUIRED_COLUMNS`. Added both.

---

## 3. Test Suite Results (Steps 3 & 4)

| Command | Executed | Result | Notes |
| --- | --- | --- | --- |
| `npm --prefix backend run test:core` | Yes (no DB) | **BLOCKED on `coreFlow.test.js`** | `coreFlow.test.js` requires live PostgreSQL. Non-DB suites inside `test:core` pass via `test:unit` below. |
| `npm --prefix backend run test:unit` | Yes | **230 / 230 PASS, 0 FAIL** | Re-run after all 5 Phase 2 fixes: 52 suites, 0 failed (19.47s). |
| `node --test backend/tests/v1Flow.test.js` | Yes | **12 / 12 PASS, 0 FAIL** | Mocked-DB + pure rule verification for R1–R9 & feature flag (`e2e_v1_live.js` also passed `node --check`). |
| `npm --prefix backend run test:security` | Yes | **4 / 5 PASS, 1 FAIL** | See root-cause analysis below. |
| `npm --prefix frontend run lint` | Yes | **0 errors, 16 warnings** | Pre-existing warnings only. |
| `NODE_ENV=production npm --prefix frontend run build` | Yes | **80 / 80 routes PASS** | Production Next.js 16 Turbopack build succeeded. |

### `test:security` Failure Analysis (Real Mismatch — NOT Skipped/Weakened)
- **Failing test:** `Server refuses to start when DATABASE_URL is missing` (`backend/tests/securityAndHealth.test.js:129`)
- **Actual error:** `Expected "actual" to be strictly unequal to: 0` (process exited `0`).
- **Classification:** **(b/c) Intentional behavior mismatch between `env.js` and test assertion.** Even when `backend/.env` has `DATABASE_URL` set, the test spawns a child process with `NODE_ENV: 'development', DATABASE_URL: ''`. `backend/src/config/env.js:10-18` only throws on missing `DATABASE_URL` when `NODE_ENV === 'production'`, and logs a warning in `development` (matching `server.js:241-245` preview-safe boot).
- **Action taken:** Left both `env.js` and the test unchanged so you can decide whether dev should hard-fail without `DATABASE_URL` or whether the test should assert `NODE_ENV: 'production'`.

---

## 4. Real Bugs Found & Fixed in Phase 2 Static Audit

| # | File | Root Cause | Fix (minimal diff) |
| --- | --- | --- | --- |
| 1 | `backend/src/routes/readiness.js` | `targets_status_check` (`migrate_v24.js:66-73`) allows `'HOLD'`, **not `'ON_HOLD'`**. Updating `SET status = 'ON_HOLD'` when HR records `HOLD` would throw a PostgreSQL CHECK constraint error (500). | Set `status = 'HOLD'` when `decision === 'ON_HOLD'` while keeping `recruiter_decision = 'ON_HOLD'`. |
| 2 | `backend/src/routes/candidatePortal.js` | `evaluateEvidenceSignals(...)` returns an **array**, which Phase 1 spread into an **object** (`{ ...evaluateEvidenceSignals(...), linkWarnings }`), breaking `Array.isArray(e.integrity_signals)` readers in `skillVerificationService.js:245`. | Merged `baseSignals` and `linkCheck.signals` into a flat JSON array. |
| 3 | `backend/src/routes/vacancies.js` & `backend/src/controllers/vacancyController.js` | `requirements.req_type` has `CHECK (req_type IN ('Required','Preferred'))` (`migrate.js:106`). Passing uppercase `'REQUIRED'` would fail the DB CHECK constraint (and `vacancies.js` silently swallowed the batch insert error). | Normalized `req_type` strictly to `'Required'` or `'Preferred'` in batch insert, `createRequirement`, and `updateRequirement`. |
| 4 | `backend/src/database/verify_schema.js` | `application_snapshots` and `targets.snapshot_id` from V55 were missing from schema verification checks. | Added `'application_snapshots'` to `REQUIRED_TABLES` and `{ table: 'targets', column: 'snapshot_id' }` to `REQUIRED_COLUMNS`. |
| 5 | `frontend/src/app/candidate/targets/[id]/evidence/page.tsx` | Form allowed submitting `http://` URLs to the server without client-side check. | Added `new URL()` check requiring `https:` before `api.post`. |

---

## 5. Live HTTP Verification Executed (No DB Required, Ephemeral Port)

Ran against `backend/src/server.js` with `FEATURE_V1_ONLY=true` and `HEALTH_DETAIL_TOKEN=phase2-secret-token`:

| Request | Expected | Actual | Result |
| --- | --- | --- | --- |
| `GET /api/health` (no token) | 200 `{ status, db }` only | `200 { "db": "down", "status": "ok" }` (keys: `["db","status"]`) | **PASS** |
| `GET /api/health` (wrong `X-Health-Token`) | 200 `{ status, db }` only | `200 { "db": "down", "status": "ok" }` (keys: `["db","status"]`) | **PASS** |
| `GET /api/health` (correct `X-Health-Token`) | 200 with diagnostics | `200` with 11 keys including `commit`, `migrationVersion`, `emailTransport` | **PASS** |
| `GET /api/interviews` | `404 FEATURE_DEFERRED` | `404 { "error": "This feature is not enabled in v1.", "code": "FEATURE_DEFERRED" }` | **PASS** |
| `GET /api/reports` | `404 FEATURE_DEFERRED` | `404 { "error": "This feature is not enabled in v1.", "code": "FEATURE_DEFERRED" }` | **PASS** |
| `GET /api/candidate-portal/job-alerts` | `404 FEATURE_DEFERRED` | `404 { "error": "This feature is not enabled in v1.", "code": "FEATURE_DEFERRED" }` | **PASS** |
| `GET /api/candidate-portal/passport` | `404 FEATURE_DEFERRED` | `404 { "error": "This feature is not enabled in v1.", "code": "FEATURE_DEFERRED" }` | **PASS** |

---

## 6. Live E2E Acceptance Script (Step 6)

Created **`backend/tests/e2e_v1_live.js`** (uses real `fetch` + real `pg`, zero mocks, all credentials from env vars only, writes `backend/tests/e2e_v1_report.md`).
- **Execution status:** **BLOCKED** (no PostgreSQL instance in container).
- **Important note discovered while writing Step 8:** Because `application_snapshots` captures proof status **at apply time** (Step 5) and Step 7 accepts evidence **after** apply time, `GET /api/company/vacancies/:id/coverage` will reflect the **apply-time snapshot** (`0 of 3 VERIFIED, 2 PENDING, 1 gaps`) rather than post-apply acceptance (`2 of 3 VERIFIED, 0 PENDING, 1 gaps`). Confirm whether you want snapshots to stay strictly frozen at apply time (matching R5) or display a separate live review badge alongside the snapshot.

---

## 7. Frontend Verification Status (Step 7)

- **Code verified (static):**
  - `frontend/src/app/candidate/tracker/page.tsx`: renders `Applied`, `Shortlisted`, `On Hold`, `Rejected` cards and `Reason: {t.decision_reason}` when present.
  - `frontend/src/app/company/vacancies/[id]/shortlist/page.tsx`: renders `<V1CoverageTable vacancyId={id} />` first; legacy `ExplainableShortlistPanel` renders only when `NEXT_PUBLIC_FEATURE_V1_ONLY === 'false'`.
  - `frontend/src/components/Sidebar.tsx`: hides `/company/interviews` and `/company/reports` when `NEXT_PUBLIC_FEATURE_V1_ONLY === 'true'`.
  - `frontend/src/components/candidate/CandidateSidebar.tsx`: hides `Learn`, `Practice`, `Assessment` target sub-links when `NEXT_PUBLIC_FEATURE_V1_ONLY === 'true'`.
  - `frontend/src/app/candidate/targets/[id]/evidence/page.tsx`: now rejects non-`https:` URLs before submit with toast `"Evidence URL must start with https://"`.
- **Live browser/Playwright screenshots:** **BLOCKED** (no live DB + backend/frontend pair running in this container).

---

## 8. Commands to Complete Live Verification Locally

```bash
# 1. Start PostgreSQL 16 (set PG_PASS in your shell first)
docker run -d --name genuai-pg -e POSTGRES_PASSWORD="$PG_PASS" -e POSTGRES_DB=genuai -p 5432:5432 postgres:16

# 2. Configure backend/.env (do not commit)
#    DATABASE_URL=postgresql://postgres:<PG_PASS>@localhost:5432/genuai
#    JWT_SECRET=$(openssl rand -hex 32)
#    FEATURE_V1_ONLY=true
#    NODE_ENV=development
#    APP_URL=http://localhost:4000
#    FRONTEND_URL=http://localhost:3000

# 3. Migrate twice (fresh + idempotency) & verify schema
npm --prefix backend run migrate:all
npm --prefix backend run migrate:all
npm --prefix backend run verify
psql "$DATABASE_URL" -c '\d application_snapshots' -c '\d targets' -c "SELECT version FROM schema_migrations WHERE version = 'v55';"

# 4. Run core & security suites against live DB
npm --prefix backend run test:core
npm --prefix backend run test:security

# 5. Start servers and run live E2E script
npm --prefix backend run dev
# (in another terminal, with E2E_* env vars set)
node backend/tests/e2e_v1_live.js
```

## Remaining Risks & Unverified Items
- Migrations `v1`–`v55` have not yet been executed against a real PostgreSQL 16 database in this container.
- `coreFlow.test.js` and `e2e_v1_live.js` have not yet been run against live PostgreSQL.
- Live browser check (Step 7) with real data and screenshots remains unexecuted until DB + servers are running locally.
- Decide expected behavior for: (1) `securityAndHealth.test.js` Test 4 (`DATABASE_URL` unset in `development`) and (2) Step 8 snapshot semantics (apply-time frozen `PENDING` vs post-apply `VERIFIED`).

---

## Phase 2b — Snapshot-Frozen Coverage + Live Review Badge

Both Phase 2 decisions were approved and implemented across tasks A–E (note: this workspace has no `.git` directory, so changes are grouped by task below rather than git commits). `migrate_v55.js`, `VERIFICATION_STATUSES`, and stored `ON_HOLD` / public `HOLD` mapping remain untouched.

### Summary by Task

| Task | Files Changed | Verification Command | Result |
| --- | --- | --- | --- |
| **A.** `securityAndHealth.test.js` Test 4 spawn env fix | `backend/tests/securityAndHealth.test.js` | `npm --prefix backend run test:security` | **5 / 5 PASS, 0 FAIL** |
| **B.** Snapshot-only `/coverage` + informational `live_review` | `backend/src/services/v1CoverageService.js`, `backend/tests/phase2b.test.js` | `node --test backend/tests/phase2b.test.js` | **8 / 8 PASS, 0 FAIL** |
| **C.** Idempotent `migrate_v56.js` + `decision_snapshot_id` + HR decision summaries | `backend/src/database/migrate_v56.js`, `backend/src/database/migrate_all.js`, `backend/src/database/verify_schema.js`, `backend/src/routes/readiness.js`, `backend/src/services/shortlistService.js`, `backend/tests/phase2b.test.js` | `node --check backend/src/database/migrate_v56.js && node --test backend/tests/v1Flow.test.js backend/tests/phase2b.test.js` | **20 / 20 PASS, 0 FAIL** (12/12 `v1Flow` + 8/8 `phase2b`) |
| **D.** `V1CoverageTable` "Reviewed after apply" badge | `frontend/src/components/features/V1CoverageTable.tsx` | `npm --prefix frontend run lint && NODE_ENV=production npm --prefix frontend run build` | **0 errors, 16 pre-existing warnings; 80 / 80 routes PASS** |
| **E.** Live E2E Step 8 & Step 9 assertions | `backend/tests/e2e_v1_live.js` | `node --check backend/tests/e2e_v1_live.js` | **exit 0** (live execution still blocked until PostgreSQL 16 is available) |

### Full Regression Check
- `npm --prefix backend run test:unit`: **230 / 230 PASS, 0 FAIL** (52 suites, 19.83s).
- Decision tables confirmed in code: `readiness.js` updates `targets` (and writes `audit_logs`); `shortlistService.recordHiringOutcome` inserts into `hiring_outcomes` and updates `targets` (and writes `audit_logs`). `migrate_v56.js` idempotently adds nullable `decision_snapshot_id UUID REFERENCES application_snapshots(id)` with indexes to both `targets` and `hiring_outcomes`.
- Blind screening & isolation: `live_review` is passed through `redactRow` and stripped to `{ verified, pending, gaps, summary, label, reviewed_after_apply }`, and `candidatePortal.js` never references `live_review` or `v1CoverageService`.
- Unchanged live-DB blocker: running `migrate_v56.js` and `backend/tests/e2e_v1_live.js` against real PostgreSQL 16 still requires running locally (see commands in Section 8 above).

