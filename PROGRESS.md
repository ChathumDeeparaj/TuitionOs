# TuitionOS Progress

## Current status
Prompt 02A (Authentication and sessions) complete on branch `feat/02a-auth`. Mongoose auth models (`Institute`, `User`, `Membership`, `AuditEvent`), Argon2id password hashing with timing-safe dummy verification, `express-session` + `connect-mongo` sessions, `csrf-csrf` Double Submit Cookie CSRF protection, IP/email login rate limiting, default-deny `/api` authentication guard, audit logging, and the operator provisioning CLI are implemented and tested.

## Completed prompts
- **Prompt 01 (Setup):** npm workspaces (`/server` Express + Mongoose + Zod, `/client` Vite + React), `GET /api/health` reporting `{ api, db }` without internal details, CORS allowlist, Vite `/api` proxy to port `4000`, ESLint flat config, `server/.env.example`, `.gitignore` updates, `README.md` updates, and Vitest + Supertest + `MongoMemoryReplSet` smoke tests.
- **Prompt 02A (Authentication and sessions):**
  - Models with schema indexes: `Institute`, `User`, `Membership` (unique `{ user, institute }`), `AuditEvent`.
  - Passwords: `argon2id` (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`), 12-character minimum, dummy hash verification on unknown emails.
  - Sessions: `express-session` + `connect-mongo`, `HttpOnly` + `SameSite=Lax` + `Secure` in production, `SESSION_SECRET` (32+ chars), session regeneration on login, session destruction on logout, idle and absolute expiry enforced on every request.
  - CSRF: `csrf-csrf` + `cookie-parser` with dedicated `CSRF_SECRET` (32+ chars, distinct from `SESSION_SECRET`) and `GET /api/auth/csrf` bootstrap; client must fetch a fresh CSRF token after login and logout.
  - Endpoints & guards: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, IP + email rate limits, Express 5 safe `$` / `.` key rejection on `req.body`, `req.query`, `req.params`, default-deny `/api` auth guard, and DB active-flag re-validation on every authenticated request.
  - Operator CLI: `npm run provision --workspace=server` with hidden terminal prompt / `--generate-password`, CLI password arg rejection, and production guard (`--allow-production`).

## How to run the app
1. Install dependencies from the repository root:
   ```zsh
   npm install
   ```
2. Create `server/.env` from `server/.env.example` and configure `MONGODB_URI`, `SESSION_SECRET`, `CSRF_SECRET`, and `TRUST_PROXY`.
3. Provision a fictional institute and owner account:
   ```zsh
   npm run provision --workspace=server
   ```
4. Start the Express API (port `4000`) and Vite client (port `5173`):
   ```zsh
   npm run dev
   ```
5. Run tests, lint, and client build:
   ```zsh
   npm test
   npm run lint
   npm run build
   ```

## Open bugs and risks
- `mongodb-memory-server` binds local TCP ports (`127.0.0.1`), which fails with `EPERM` inside restricted sandboxes that block loopback sockets; run tests in macOS Terminal (or outside the sandbox).
- `express-rate-limit` uses an in-memory store that resets on restart and suits a single instance.
- `server/.env` must be created manually by the maintainer before starting the live server against MongoDB Atlas.

## Next smallest task
Prompt 02B: Scoped-query helper, role middleware, and two-tenant isolation tests
