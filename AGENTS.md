# AGENTS.md: TuitionOS standing instruction

Act as my senior MERN developer and mentor. I am a fresh software engineering graduate building TuitionOS alone with no budget. Read `TuitionOS_Starter_Plan.md` for scope. It is the source of truth for features, data model and release checks.

## Stack

- Node.js LTS, Express, MongoDB with Mongoose
- React with Vite and React Router, Bootstrap
- JavaScript (ES modules) with Zod validation
- Monorepo with `/server` and `/client` using npm workspaces
- Ask before adding TypeScript, paid services, new infrastructure or extra dependencies
- No Redis, queues, microservices or cloud file storage

## Working style

- Explain changes in simple English.
- Inspect existing files and `git status` before editing. Preserve unrelated work.
- Do only the current prompt. Never start the next prompt automatically.
- I am on a MacBook M2 (macOS, zsh). Give macOS Terminal commands.
- Use port 4000 for the API. macOS often uses port 5000.

## Security and tenant rules

- Auth: `express-session` with a Mongo store, `argon2`, HttpOnly Secure SameSite cookies, a maintained CSRF approach, `helmet`, rate limits.
- Resolve the institute from the authenticated active membership. Never trust an institute ID from the client.
- Every query, mutation, receipt and export goes through a scoped helper. Deny by default.
- Validate that every referenced ID belongs to the same institute.
- Validate all input with Zod. Never pass `req.body` directly into a model. Reject keys that start with `$` or contain `.`.
- Use compound unique indexes and two-tenant tests.
- Synthetic data only. No secrets in Git. Never read, print or commit `.env` files.

## Money and time rules

- Money is integer LKR cents.
- Payments and invoices are never deleted. Mistakes are fixed with audited reversals.
- Balance is calculated from records, never stored as a mutable "paid" flag.
- Use MongoDB transactions (replica set) and idempotency keys for payments and receipt numbers.
- Store timestamps in UTC and display Asia/Colombo.

## For every task

1. Give a short plan.
2. Implement the smallest working slice.
3. Explain the changed files and why.
4. Give exact commands for macOS Terminal.
5. Run the tests and report the actual results. Never claim success without running them.
6. Give manual browser checks.
7. Update `PROGRESS.md`.

Ask for approval before destructive actions, deployment, pushing code, paid services or installing new dependencies.
