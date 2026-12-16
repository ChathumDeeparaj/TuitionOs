# TuitionOS

Tuition management for Sri Lankan tuition teachers and small institutes: student records, attendance, monthly fees, receipts and WhatsApp payment reminders.

> **Status: Prompt 02A complete.** The monorepo skeleton, environment validation, `/api/health`, Mongo-backed sessions, Argon2id password auth, CSRF protection, audit logging, and owner provisioning CLI are in place. Scoped queries and role middleware (Prompt 02B) and UI routes come next.

## The problem

Many tuition teachers track fees and attendance in notebooks, Excel sheets and WhatsApp groups. Chasing unpaid fees and keeping accurate records takes time and loses money. TuitionOS aims to replace that with one simple, mobile-friendly tool.

## Planned MVP

- Students and guardians, with CSV import that includes opening balances (existing arrears)
- Classes, enrollment and class sessions
- Attendance with manual check-in (QR cards are optional later)
- Monthly invoices, partial payments, printable receipts and audited reversals
- WhatsApp payment reminders using pre-filled `wa.me` links (no paid API)
- Dashboard (who owes, attendance, collections) and CSV export

**Not in the MVP:** parent or student portals, online payments, automatic subscription billing, exams, learning content, native mobile apps.

## Planned tech stack

| Layer | Choice |
|---|---|
| Database | MongoDB (Atlas free tier for development) |
| API | Node.js, Express, Mongoose, Zod validation |
| Web app | React (Vite), React Router, Bootstrap |
| Auth | Server-side sessions, argon2, CSRF protection |
| Tests | Vitest, Supertest, mongodb-memory-server (replica set) |

## Design principles

- **Multi-tenant by design.** Every record belongs to one institute. The server decides the institute from the logged-in user's membership, never from client input.
- **Exact money.** Amounts are stored as integer LKR cents. Payments are append-only, mistakes are fixed with audited reversals, and balances are calculated from records.
- **Safe by default.** Input is validated on the server, access is denied unless explicitly allowed, and two-tenant tests guard against data leaks.
- **Synthetic data only** until the security, backup and privacy checks pass.

## Repository contents

| Path | Purpose |
|---|---|
| `TuitionOS_Starter_Plan.md` | Product scope and release gate (its Django stack is replaced by MERN) |
| `AGENTS.md` | Standing rules for the coding agent |
| `PROGRESS.md` | Current status, completed prompts and next task |
| `server/` | Express API (added in Prompt 01) |
| `client/` | React web app (added in Prompt 01) |

## Getting started

You will need:

- Git
- Node.js (LTS version, tested on Node v22)
- A free MongoDB Atlas account for a development database (replica set)

### Setup (macOS Terminal)

1. Install workspace dependencies from the repository root:

   ```zsh
   npm install
   ```

2. Create `server/.env` from the template and set your MongoDB Atlas connection string (`MONGODB_URI`) plus two distinct 32+ character secrets (`SESSION_SECRET` and `CSRF_SECRET`):

   ```zsh
   cp server/.env.example server/.env
   ```

   `TRUST_PROXY` defaults to `false` for local development; set it to `1` (or your proxy hop count) when running behind a single TLS reverse proxy in production.

3. Provision a fictional institute and owner account in development:

   ```zsh
   npm run provision --workspace=server
   ```

   Enter the password at the hidden prompt (minimum 12 characters), or pass `--generate-password` to print a random password once. Passwords are never accepted as CLI arguments, and production runs require `--allow-production`.

4. Start both the Express API (port `4000`) and Vite client (port `5173`, proxying `/api` to port `4000`):

   ```zsh
   npm run dev
   ```

5. Run the test suite (uses an in-memory MongoDB replica set, no Atlas connection required), linter, and client build:

   ```zsh
   npm test
   npm run lint
   npm run build
   ```

### Authentication, CSRF, and rate limiting notes

- **CSRF token rotation:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`), including `POST /api/auth/login` and `POST /api/auth/logout`, require a valid `x-csrf-token` header paired with the CSRF cookie from `GET /api/auth/csrf`. Because the CSRF token is bound to the session state, the client **must fetch a fresh CSRF token from `GET /api/auth/csrf` after both login and logout**.
- **Rate limiting:** Login rate limiting (keyed by IP and normalized email) uses `express-rate-limit`'s default in-memory store, which resets on server restart and is suited to a single API instance.

Never commit `.env` files or credentials. Use fictional data only.

## Roadmap

- [x] 01 Setup (monorepo, health check, test tooling)
- [ ] 02 Institute and authentication
- [ ] 03 UI shell
- [ ] 04 Students and CSV import
- [ ] 05 Classes and enrollment
- [ ] 06 Invoices, payments, receipts, reversals and WhatsApp reminders
- [ ] 07 Attendance
- [ ] 08 Dashboard and exports
- [ ] 09 Security review and MFA
- [ ] 10 Backup and restore
- [ ] 11 Deployment
- [ ] 12 Pilot

## Development workflow

1. One branch per prompt or feature, for example `feat/02-auth`.
2. Run the tests locally before every commit.
3. Review in a fresh session, then merge to `main`.
4. Update `PROGRESS.md` at the end of each session.

## Security and privacy

This project will hold personal data about students, who are often children. No real student data goes into the app until the release checks are complete, and current Sri Lankan data protection obligations have been verified. Do not report security issues in public issues; contact the maintainer directly.

## License

Not yet decided. All rights are reserved until a license is added.
