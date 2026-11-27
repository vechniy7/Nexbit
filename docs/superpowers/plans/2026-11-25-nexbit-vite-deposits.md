# NexBit Vite Deposits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a deployable Vite + Node.js + PostgreSQL NexBit MVP with secure accounts, separate USDT main/insurance balances, and server-verified TRC20 deposits.

**Architecture:** Vite serves the browser UI and calls a same-origin Node API. PostgreSQL owns account/session state, deposit requests, immutable ledger, balances, and audit events; a worker verifies submitted USDT TRC20 hashes against an indexer and credits atomically only after finality.

**Tech Stack:** Vite, TypeScript, Node.js API, PostgreSQL, SQL migrations, secure cookie sessions, Argon2id, TRON indexer HTTP API, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-25-nexbit-vite-deposits-design.md`

## Global Constraints

- No balance credit based on browser input or an unverified hash.
- Verify TRON mainnet, exact USDT contract, receiver `TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6`, amount, successful transaction, uniqueness, and configured finality.
- Keep USDT amounts in integer base units; do not invent RUB conversion.
- Insurance balance is an accounting bucket only, with no coverage or yield claims.
- Keep database, session, and indexer secrets on the server, never in Vite client variables.
- Do not implement withdrawals or server-side custody of private keys.

## Review Focus

- Duplicate submissions/retries must never credit twice — ledger unique constraints and idempotency tests in Task 4.
- Wrong network/token/recipient/failed transfer must not credit — verifier tests in Task 3.
- Malformed or reused transaction hashes must fail or enter review — Task 3/API tests in Task 4.
- Session theft/CSRF/origin abuse must be constrained — cookie flags, CSRF/origin checks, and auth tests in Task 2.
- Missing indexer/database configuration must fail closed with useful setup errors — startup and health tests in Task 1/3.

---

### Task 1: Vite and API foundation

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `.env.example`, `.gitignore`
- Create: `server/app.ts`, `server/config.ts`, `server/db.ts`, `server/health.ts`
- Create: `server/migrations/001_initial.sql`
- Replace: `index.html`, `script.js`, `styles.css` with Vite entry and app assets as needed
- Test: `server/health.test.ts`

**Interfaces:**
- `loadConfig(env: NodeJS.ProcessEnv): Config` validates required server settings and parses safe defaults.
- `createApp(deps: AppDependencies): FastifyInstance` (or chosen equivalent) exposes `/api/health` and API routing.

- [ ] **Step 1: Add foundation tests** for health success, missing required production config, and malformed configuration.
- [ ] **Step 2: Run tests** and confirm the new imports/routes fail before implementation.
- [ ] **Step 3: Add Vite/TypeScript/API/database configuration** with pinned scripts for dev, build, migrate, worker, and test; use a Node API framework with schema validation.
- [ ] **Step 4: Add initial schema migration** for users, sessions, balances, deposits, ledger entries, and audit events with constraints from the spec.
- [ ] **Step 5: Implement config, database pool, app factory, and health endpoint**; production mode fails closed if required secrets are absent.
- [ ] **Step 6: Run foundation tests and `npm run build`**; expected pass with no secrets in generated client output.

### Task 2: Authentication and user dashboard

**Files:**
- Create: `server/auth/*`, `server/migrations/002_auth_indexes.sql`
- Create: `src/main.ts`, `src/api.ts`, `src/auth-view.ts`, `src/dashboard-view.ts`, `src/app.css`
- Test: `server/auth.test.ts`, `src/api.test.ts`

**Interfaces:**
- `registerUser(email: string, password: string): Promise<User>`
- `authenticate(email: string, password: string): Promise<Session>`
- `requireUser(request): Promise<AuthenticatedUser>`
- `apiFetch<T>(path: string, init?: RequestInit): Promise<T>` uses same-origin credentials.

- [ ] **Step 1: Test registration validation, password hashing, duplicate email, login, cookie flags, logout, session expiry, and unauthorized access.**
- [ ] **Step 2: Run auth tests and confirm failure.**
- [ ] **Step 3: Implement Argon2id password storage and opaque hashed server sessions** with HttpOnly, Secure in production, SameSite cookies, CSRF/origin protection, rate limiting, and role checks.
- [ ] **Step 4: Build Russian NexBit registration/login/dashboard UI** preserving polished visual language while removing fake metrics; show empty-state balances in USDT and explicitly label insurance balance as accounting-only.
- [ ] **Step 5: Run auth/UI API tests and Vite build.**

### Task 3: Deposit verification and worker

**Files:**
- Create: `server/deposits/*`, `server/tron/*`, `server/worker.ts`
- Create: `server/migrations/003_deposit_constraints.sql`
- Test: `server/tron/verifier.test.ts`, `server/deposits/service.test.ts`

**Interfaces:**
- `createDeposit(userId: string, balanceType: 'main' | 'insurance'): Promise<Deposit>`
- `submitTxHash(userId: string, depositId: string, txHash: string): Promise<Deposit>`
- `verifyTrc20Transfer(txHash: string, config: TronConfig): Promise<VerificationResult>`
- `processDeposit(depositId: string): Promise<DepositStatus>`

- [ ] **Step 1: Test valid transfer; wrong chain, token contract, recipient, direction, status, amount; malformed hash; unknown tx; below-finality; reused hash; and indexer timeout.**
- [ ] **Step 2: Run verifier tests and confirm failure.**
- [ ] **Step 3: Implement indexer adapter** with configured TRON mainnet, exact USDT contract, fixed recipient, confirmation threshold, bounded timeout/retry, and fail-closed `review` cases.
- [ ] **Step 4: Implement deposit creation and tx hash submission**; never accept token/network/recipient/sum as authoritative from client.
- [ ] **Step 5: Implement worker polling/retry** that transitions pending → confirming → confirmed/review/rejected and logs audit events.
- [ ] **Step 6: Run verifier and deposit service tests.**

### Task 4: Ledger, balances, API, and deposit UI

**Files:**
- Modify: `server/deposits/*`, `server/app.ts`
- Create: `server/ledger/*`, `server/routes/*`
- Modify: `src/dashboard-view.ts`, `src/api.ts`, `src/app.css`
- Test: `server/ledger.test.ts`, `server/deposit-routes.test.ts`, `src/deposit-flow.test.ts`

**Interfaces:**
- `creditConfirmedDeposit(depositId: string, verification: VerifiedTransfer): Promise<Deposit>` is one serializable transaction with unique ledger constraint.
- `getBalances(userId: string): Promise<{ mainUsdt: string; insuranceUsdt: string }>`
- `GET /api/deposits`, `POST /api/deposits`, `POST /api/deposits/:id/tx-hash`, `GET /api/deposits/:id`, `GET /api/balances`, `GET /api/ledger`.

- [ ] **Step 1: Test atomic crediting, exact decimal/base-unit conversion, concurrent duplicate worker calls, user isolation, and history ordering.**
- [ ] **Step 2: Run tests and confirm failure.**
- [ ] **Step 3: Implement ledger/balance transaction** with serializable or row-locked update and uniqueness preventing duplicate credits.
- [ ] **Step 4: Implement authenticated user routes** with request schemas, pagination, ownership checks, and non-leaky errors.
- [ ] **Step 5: Implement deposit UX:** select main/insurance, show token/network/address and explicit warnings, copy address, submit tx hash, display pending/confirming/confirmed/review state, balances, and ledger history.
- [ ] **Step 6: Test full API flow** with a fake indexer; expected only verified finality credits the correct selected balance exactly once.

### Task 5: Admin review, operational safety, and final verification

**Files:**
- Create: `server/admin/*`, `server/migrations/004_admin_seed.sql`, `README.md`
- Modify: `.env.example`, package scripts, relevant UI/admin routes
- Test: `server/admin-review.test.ts`, `server/security.test.ts`

**Interfaces:**
- `listReviewDeposits(filters): Promise<Deposit[]>`
- `decideDeposit(adminId: string, depositId: string, decision: 'confirm' | 'reject', note: string): Promise<Deposit>` with audit record and no unsafe credit without independent verification.

- [ ] **Step 1: Test role isolation, audit trail, allowed review transitions, no double credit, CSRF/origin checks, and rate limits.**
- [ ] **Step 2: Implement admin review queue**; manual confirmation cannot fabricate a transfer and must bind to verified chain data.
- [ ] **Step 3: Document local PostgreSQL startup, migrations, env setup, bootstrap admin, Vite/API/worker commands, and production deployment requirements.**
- [ ] **Step 4: Run all tests, migration against a fresh PostgreSQL database, `npm run build`, and `npm audit` where network/tooling permits.**
- [ ] **Step 5: Inspect generated bundle and git diff** to verify no private keys, credentials, stale fake demo content, or untracked accidental artifacts.
