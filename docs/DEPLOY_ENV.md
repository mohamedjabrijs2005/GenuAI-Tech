# GenuAI Production Deployment Environment Variables

No real secrets are included in this document. Set secrets directly in your Render (backend) and Vercel (frontend) dashboards.

## Backend — Render (`render.yaml`, root: `backend/`)

| Variable | Required | Format / Example | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables fail-fast env checks, strict HTTPS URL checks, and production rate limits. |
| `NODE_VERSION` | Yes | `20` | Matches backend runtime requirement. |
| `DATABASE_URL` | Yes | `postgresql://<user>:<password>@<host>:5432/<db>` | URL-encode special characters in password (e.g. `@` → `%40`). Server refuses to start in production if empty. |
| `JWT_SECRET` | Yes | `<64-hex-char random string>` | Minimum 32 characters (`openssl rand -hex 32`). Server refuses to start if missing or shorter than 32 chars. `render.yaml` uses `generateValue: true`. |
| `JWT_EXPIRES_IN` | Recommended | `7d` | Defaults to `7d` if omitted. |
| `APP_URL` | Yes | `https://your-backend.onrender.com` | **Must start with `https://` in production** (enforced by `backend/src/config/env.js`). |
| `FRONTEND_URL` | Yes | `https://your-frontend.vercel.app` | **Must start with `https://` in production**; also controls strict CORS allowlist. |
| `DEADLINE_TZ` | Recommended | `UTC` | Valid IANA timezone (e.g. `UTC`, `Asia/Kolkata`). |
| `FEATURE_V1_ONLY` | Yes (for v1) | `true` | Gates deferred endpoints (`/api/interviews`, `/api/reports`, `/api/candidate-portal/job-alerts`, `/api/candidate-portal/passport`) to `404 FEATURE_DEFERRED`. |
| `HEALTH_DETAIL_TOKEN` | Optional | `<random-token>` | When set, extended diagnostics on `GET /api/health` require matching `X-Health-Token` header. Without it, only `{ "status", "db" }` is returned. |
| `ALLOW_DEVELOPMENT_SEED` | Yes | `false` | Must remain `false` in production. |
| `GMAIL_USER` | Optional* | `your-sender@gmail.com` | Pair with `GMAIL_APP_PASSWORD` (or use `SMTP_*` below). |
| `GMAIL_APP_PASSWORD` | Optional* | `<16-char Google app password>` | Required if `GMAIL_USER` is set. |
| `SMTP_HOST` | Optional* | `smtp.gmail.com` | Alternative to `GMAIL_*` credentials. |
| `SMTP_PORT` | Optional* | `465` | Usually `465` (TLS) or `587` (STARTTLS). |
| `SMTP_SECURE` | Optional* | `true` | `true` for port `465`. |
| `SMTP_USER` | Optional* | `your-smtp-user@example.com` | Pair with `SMTP_PASSWORD`. |
| `SMTP_PASSWORD` | Optional* | `<smtp-password>` | Required if `SMTP_USER` is set. |
| `SMTP_CONNECTION_TIMEOUT_MS` | Optional | `5000` | Mailer connection timeout in ms. |
| `SMTP_GREETING_TIMEOUT_MS` | Optional | `5000` | Mailer greeting timeout in ms. |
| `SMTP_SOCKET_TIMEOUT_MS` | Optional | `8000` | Mailer socket timeout in ms. |
| `SMTP_SEND_TIMEOUT_MS` | Optional | `10000` | Mailer send timeout in ms. |
| `EMAIL_FROM` | Optional | `noreply@your-domain.com` | Sender address for transactional emails. |
| `EMAIL_FROM_NAME` | Optional | `GenuAI Technologies` | Display name for transactional emails. |
| `SUPPORT_EMAIL` | Optional | `support@your-domain.com` | Support contact address. |
| `GOOGLE_CLIENT_ID` | Optional | `<id>.apps.googleusercontent.com` | Pair with `GOOGLE_CLIENT_SECRET` to enable Google OAuth. |
| `GOOGLE_CLIENT_SECRET` | Optional | `<oauth-client-secret>` | Required if `GOOGLE_CLIENT_ID` is set. |
| `GOOGLE_CALLBACK_URL` | Optional | `https://your-backend.onrender.com/api/auth/google/callback` | Must match Google Cloud Console authorized redirect URI. |
| `PORT` | Managed | `4000` | Render injects `PORT` automatically at runtime. |

\* Configure **either** `GMAIL_USER` + `GMAIL_APP_PASSWORD` **or** `SMTP_USER` + `SMTP_PASSWORD` for transactional email delivery (verification, password reset, shortlist alerts).

## Frontend — Vercel (`frontend/vercel.json`, root: `frontend/`)

| Variable | Required | Format / Example | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Yes | `https://your-backend.onrender.com/api` | Browser-facing backend API base URL (no trailing slash). |
| `BACKEND_URL` | Yes | `https://your-backend.onrender.com` | Server-side origin used by Next.js `/api/*` rewrites and SSR requests. |
| `GENUAI_BACKEND_URL` | Optional | `https://your-backend.onrender.com` | Alias checked by server-side proxy helpers. |
| `NEXT_PUBLIC_FEATURE_V1_ONLY` | Yes (for v1) | `true` | Hides deferred sidebar links (Interviews, Reports, Job alerts, Passport) and legacy shortlist panel. |
| `FEATURE_V1_ONLY` | Recommended | `true` | Keeps SSR checks aligned with `NEXT_PUBLIC_FEATURE_V1_ONLY`. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional | `<id>.apps.googleusercontent.com` | Required on frontend only when Google OAuth is enabled. |

## Do NOT Set in Production

- `DEV_SEED_*_PASSWORD`, `PILOT_TEST_PASSWORD`, or `E2E_*` variables — used only by local seed/acceptance scripts.
- Never commit `backend/.env` or `frontend/.env.local`.
