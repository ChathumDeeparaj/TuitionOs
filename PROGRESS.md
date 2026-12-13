# TuitionOS Progress

## Current status
Prompt 01 (Setup) complete on branch `feat/01-setup`. Monorepo workspaces (`/server`, `/client`), Zod env validation, `/api/health`, Vite `/api` proxy, ESLint, and Vitest + Supertest + `mongodb-memory-server` replica-set smoke tests are in place and passing.

## Completed prompts
- **Prompt 01 (Setup):** npm workspaces (`/server` Express + Mongoose + Zod, `/client` Vite + React), `GET /api/health` reporting `{ api, db }` without internal details, CORS allowlist, Vite `/api` proxy to port `4000`, ESLint flat config, `server/.env.example`, `.gitignore` updates, `README.md` updates, and Vitest + Supertest + `MongoMemoryReplSet` smoke tests (5/5 passing).

## How to run the app
1. Install dependencies from the repository root:
   ```zsh
   npm install
   ```
2. Create `server/.env` from `server/.env.example` and set `MONGODB_URI` to your MongoDB Atlas dev cluster connection string:
   ```zsh
   cp server/.env.example server/.env
   ```
3. Start the Express API (port `4000`) and Vite client (port `5173`):
   ```zsh
   npm run dev
   ```
4. Open `http://localhost:5173` in a browser and confirm the card displays `API: ok` and `Database: connected`.
5. Run tests and lint:
   ```zsh
   npm test
   npm run lint
   ```

## Open bugs and risks
- `mongodb-memory-server` binds local TCP ports (`127.0.0.1`), which fails with `EPERM` inside restricted sandboxes that block loopback sockets; run tests in your normal macOS Terminal (or outside the sandbox).
- `server/.env` must be created manually by the maintainer before starting the live server against MongoDB Atlas.

## Next smallest task
Prompt 02: Institute and authentication
