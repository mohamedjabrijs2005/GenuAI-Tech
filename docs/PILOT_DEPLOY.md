# GenuAI v1 Pilot Deploy Plan (Preparation Only — Not Deployed)

This plan covers deploying the narrow v1 evidence-based flow for pilot testing without adding new product features. Environment variable details live in [`docs/DEPLOY_ENV.md`](./DEPLOY_ENV.md); do not duplicate or commit secret values here.

---

## 1. Target Architecture

| Layer | Service | Root / Config | Notes |
| --- | --- | --- | --- |
| **Backend API** | Render Web Service (Node 20) | `rootDir: backend`, `render.yaml` | Currently configured on `plan: free` (**sleep-prone on idle** — see Section 6). Runs `node src/database/migrate_all.js && node src/server.js` on every boot. |
| **Database** | Managed PostgreSQL 16 (**Render Postgres** or **Neon**) | External `DATABASE_URL` | Use TLS (`?sslmode=require` if required by provider). Choose one provider in Open Decisions below. |
| **Frontend Web** | Vercel (Next.js 16) | `rootDir: frontend`, `frontend/vercel.json` | Serves candidate, company, and admin UI; proxies/calls backend via `NEXT_PUBLIC_API_URL` and `BACKEND_URL`. |

**Env var placement:** follow [`docs/DEPLOY_ENV.md`](./DEPLOY_ENV.md) — backend secrets (`DATABASE_URL`, `JWT_SECRET`, `HEALTH_DETAIL_TOKEN`, `GMAIL_*`/`SMTP_*`, `GOOGLE_CLIENT_SECRET`) stay **only** on Render; Vercel receives only frontend-scoped vars (`NEXT_PUBLIC_API_URL`, `BACKEND_URL`, `NEXT_PUBLIC_FEATURE_V1_ONLY`, `FEATURE_V1_ONLY`, optional `NEXT_PUBLIC_GOOGLE_CLIENT_ID`).

---

## 2. Exact Deploy Steps (In Order)

1. **Provision PostgreSQL 16** (Render Postgres or Neon) and copy the connection string (URL-encode special characters like `@` → `%40` in password).
2. **Generate a production `JWT_SECRET`** locally (`openssl rand -hex 32` — minimum 32 chars) or let Render generate it via `render.yaml` (`generateValue: true`). Never commit it.
3. **Create the Render backend Web Service** from the repo using `render.yaml` (`rootDir: backend`):
   - Set `NODE_ENV=production`
   - Set `DATABASE_URL`
   - Confirm `JWT_SECRET` is set (32+ chars)
   - Set `FEATURE_V1_ONLY=true`
   - Set `ALLOW_DEVELOPMENT_SEED=false`
   - Set `HEALTH_DETAIL_TOKEN` to a random value (optional but recommended)
   - Temporarily set `FRONTEND_URL` and `APP_URL` to placeholder `https://...` origins until the real domains exist, then update them in Step 6.
   - Configure `GMAIL_*` or `SMTP_*` if sending live verification/shortlist emails during pilot.
   - *(Optional)* Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`.
4. **Run backup + initial migrations** (see Section 7 for the `pg_dump` command):
   - Migrations `v1`–`v56` run automatically via Render `startCommand` (`node src/database/migrate_all.js && node src/server.js`).
   - Confirm logs report all migrations up to `v56` recorded in `schema_migrations`.
   - Run `npm run verify` once via Render Shell (or locally against the pilot DB) to confirm all required tables and columns exist.
5. **Deploy the Vercel frontend** (`rootDir: frontend`):
   - Set `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api` (no trailing slash)
   - Set `BACKEND_URL=https://<your-render-service>.onrender.com`
   - Set `FEATURE_V1_ONLY=true`
   - Set `NEXT_PUBLIC_FEATURE_V1_ONLY=true`
   - *(Optional)* Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` if Google OAuth is enabled.
6. **Update exact `https://` origins on Render** once both live URLs are assigned:
   - `APP_URL=https://<your-render-service>.onrender.com`
   - `FRONTEND_URL=https://<your-vercel-domain>.vercel.app` (or custom domain)
   - Trigger a Render redeploy so `env.js` and CORS reload the exact origins.
7. **Run the post-deploy smoke test** (Section 4) before inviting pilot users.

---

## 3. CORS Check

- `backend/src/server.js` enforces strict CORS via `isOriginAllowed`, allowing only `FRONTEND_URL` (trailing slashes normalized) and `http://localhost:3000`.
- Verify after Step 6:
  - `FRONTEND_URL` on Render matches the browser origin of the Vercel site **exactly** (`https://...`, same subdomain, no path).
  - Sending `Origin: https://<your-vercel-domain>` returns `Access-Control-Allow-Origin: https://<your-vercel-domain>`.
  - Sending `Origin: https://untrusted.example.com` is NOT echoed back.
  - Note: random Vercel preview URLs (`*-git-*.vercel.app`) are intentionally rejected by CORS unless you test against the primary production origin.

---

## 4. Production Smoke Test Checklist

Run in order using dedicated pilot smoke accounts (clean up test data afterward):

1. `GET /api/health` (no header) → HTTP `200`, keys strictly `["db", "status"]` with `"db": "ok"`.
2. `GET /api/health` (with `X-Health-Token`) → HTTP `200`, confirms `migrationVersion` is `v56` and email transport status.
3. Deferred v1 routes return `404 FEATURE_DEFERRED`: `/api/interviews`, `/api/reports`, `/api/candidate-portal/job-alerts`, `/api/candidate-portal/passport`.
4. **Admin login** → succeeds; approve a pending company → `COMPANY_APPROVED` audit log written.
5. **Candidate signup & email verification** → verify link works (or admin/dev verify check) → login succeeds.
6. **Resume upload** (`valid.pdf` or test PDF) on `/candidate/profile` → skills appear as `CLAIMED`.
7. **Evidence submit** on `/candidate/targets/<id>/evidence`:
   - `http://` URL rejected client-side and server-side (`400`).
   - `https://` URL saves and displays `PENDING`.
8. **Company creates vacancy** with 3 must-have skills (4th rejected `400`), publishes → **Candidate applies** → `application_snapshots` row created and linked to `targets.snapshot_id`.
9. **Coverage fetch** on `/company/vacancies/<id>/shortlist` → `V1CoverageTable` loads first with snapshot summary; post-apply reviewer acceptance shows `"Reviewed after apply"` badge + live summary labeled `"Informational only — not used for decision"`.
10. **HOLD decision** → reason `<5` chars blocked; valid reason stores `status='HOLD'`, `recruiter_decision='ON_HOLD'`, and `decision_snapshot_id = snapshot_id`.
11. **Candidate tracker view** (`/candidate/tracker`) → shows `"On Hold"` and the reason; **never** shows `live_review` or other applicants.
12. **Rate-limit spot-check** → 61st authenticated evidence submit from one user returns `429` with `Retry-After`; a second user on the same IP is not throttled.

---

## 5. Rollback Plan

- **Application rollback (Render):** Open Render Dashboard → Service → **Events / Deploys** → select the last known-good deploy → click **Rollback to this deploy**.
- **Frontend rollback (Vercel):** Open Vercel Dashboard → Project → **Deployments** → promote the previous production deployment to Current.
- **Database migrations are forward-only.** Do **not** edit already-applied migrations (`v1`–`v56`). If a migration introduces a broken schema or bad data:
  1. Roll back Render to the previous app version if compatible with the additive schema.
  2. For destructive or breaking schema issues, restore the pre-migration `pg_dump` backup into the database (or a fresh database and swap `DATABASE_URL`).
  3. Ship a new forward migration (`migrate_v57.js`, etc.) to fix the schema cleanly.

---

## 6. Render Free-Tier Cold-Start Caveat

- `render.yaml` currently uses `plan: free`. Render spins down free web services after ~15 minutes of inactivity.
- **Expected delay:** The first request after idle typically takes **30–60 seconds** while the container boots and runs `migrate_all.js` (ledger check only — skips applied migrations).
- **What to tell pilot users:** *"The pilot runs on a free-tier server. If the app hasn't been used for 15+ minutes, the very first page load or sign-in may take up to a minute to wake up. Subsequent actions will be fast."*

---

## 7. Pre-Migration Manual Backup

Run **before every migration or schema-changing deploy**, using `$DATABASE_URL` from your shell (never commit the `.dump` file):

```bash
# Requires PostgreSQL client tools (pg_dump) installed locally.
# Ensure DATABASE_URL is exported in your shell environment, NOT pasted into git.
TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump --format=custom --no-owner --no-privileges \
  --file="genuai_backup_${TIMESTAMP}.dump" \
  "$DATABASE_URL"

# Verify backup archive is readable:
pg_restore --list "genuai_backup_${TIMESTAMP}.dump" | head -n 20
```

Store backup files in encrypted, access-controlled storage outside the repo.

---

## 8. Open Decisions for Owner

| # | Decision | Options | Impact |
| --- | --- | --- | --- |
| 1 | **Paid Render instance?** | Stay on `free` ($0, 30–60s cold starts) vs upgrade to `starter` (always-on) | Eliminates cold-start delays and improves email/background worker reliability during pilot. |
| 2 | **Managed PostgreSQL provider** | Render Postgres vs Neon | Render keeps backend + DB in one region/billing account; Neon offers serverless branching/free tier. |
| 3 | **Custom domain** | Use default `*.vercel.app` + `*.onrender.com` vs custom domain | Affects `FRONTEND_URL`, `APP_URL`, `GOOGLE_CALLBACK_URL`, and email sender SPF/DKIM alignment. |
| 4 | **Legal pages review status** | Review `/privacy`, `/terms`, `/trust`, `/accessibility` before inviting external pilot candidates | Confirms pilot consent text, data retention, and support email match real policy. |
