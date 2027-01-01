# songhealth-bo

The back office that replaces the `Legacy System` for Tasks, Leave Requests and the Daily Summary. Staff sign in with LINE, and other websites read the schedule through the Public API. It is under construction: formal agreements are in [GLOSSARY.md](./GLOSSARY.md) and [docs/adr/](./docs/adr/), the full decision record behind them is [docs/discovery/decisions.md](./docs/discovery/decisions.md), and the work is tracked in [GitHub Issues](https://github.com/9GotStory/songhealth-bo/issues).

It runs on **Cloudflare Workers + D1** and was created from a starter template, called the **Base Template** in [GLOSSARY.md](./GLOSSARY.md). Item 86 of the decisions records the matching template commit and how later versions come in.

## Highlights

- **Single Worker + Static Assets** — Serves the React SPA and `/api/*` Hono backend from one Cloudflare Worker (`@cloudflare/vite-plugin`), eliminating CORS and monorepo overhead ([ADR-0001](./docs/adr/0001-single-worker-static-assets.md)).
- **Offline-First Verification Gate** — `pnpm verify` runs typecheck, lint, formatting, client/shared tests, Worker + in-memory D1 integration tests, and production builds **100% offline** with no Cloudflare account or `.dev.vars`.
- **Lean, Zero-Codegen Stack** — React Router v8 (Library mode), Hono RPC (`hc<AppType>`), Zod validation, and parameterized Raw SQL with native D1 migrations ([ADR-0002](./docs/adr/0002-raw-sql-wrangler-migrations.md)).
- **Multi-Agent & Worktree Ready** — Global-First governance with canonical `AGENTS.md` (plus single-line `CLAUDE.md` import), read-on-demand execution workflow ([ADR-0003](./docs/adr/0003-global-first-multi-agent-and-frontend-design-baseline.md)), per-worktree `.cloudflare/state` D1 isolation, configurable `PORT` for parallel dev servers, and strict runtime import boundaries enforced via ESLint + split `tsconfig` files.
- **Safe Staging & Production Promotion** — Single typed `cloudflare.config.ts` with explicit `staging` and `prod` modes ([ADR-0004](./docs/adr/0004-cloudflare-config-and-cf-cli.md)), placeholder-guarded `Deployment Preflight`, migration-before-deploy workflows, and `/api/health` smoke checks.

## Tech Stack

| Layer                  | Technology                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Runtime**            | Node.js 26 LTS (`.nvmrc`), pnpm 12, Cloudflare Workers (`nodejs_compat`)                                      |
| **Frontend**           | React 19, Vite 8, TypeScript 6, Tailwind CSS v4, shadcn/ui, React Router v8 (Library mode), TanStack Query v5 |
| **Backend & API**      | Hono, Hono RPC (`hc<AppType>`), `@hono/zod-validator`, Zod v4, `secureHeaders()`                              |
| **Database**           | Cloudflare D1 (SQLite), parameterized Raw SQL repositories, native D1 migrations (`migrations/*.sql`)         |
| **Quality & Testing**  | ESLint 10 (Flat Config), Prettier 3, Vitest 5, React Testing Library, `@cloudflare/vitest-plugin`             |
| **CI / CD & Security** | GitHub Actions (`ci.yml`, `deploy-staging.yml`, `deploy-production.yml`), Gitleaks, Dependabot                |

## Repository Structure

```text
.
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                  # Offline Verification Gate + Gitleaks secret scan
│   │   ├── deploy-staging.yml      # Main branch → Staging (guarded by ENABLE_CLOUDFLARE_DEPLOY)
│   │   └── deploy-production.yml   # Manual dispatch / v* tag → Production (with approval)
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── dependabot.yml
├── docs/
│   ├── adr/                        # Architecture Decision Records (0001-0005 from the template)
│   ├── agents/                     # Repository Matt Pocock config (issue tracker, triage, domain)
│   ├── agent-workflow.md           # Read-on-demand proportional workflow & 3-tier UI overlay
│   ├── admin-recovery.md           # Setting the first admin and recovering access
│   ├── deployment.md               # Base Template → Connected Project promotion guide
│   ├── secret-rotation.md          # What to do when a secret may have leaked
│   └── recipes/                    # Optional how-tos: sign-in, scheduled jobs, D1 backup
├── migrations/
│   ├── 0001_staff_sign_in_audit.sql # Staff, sign-in and audit log tables
│   ├── 0002_category_order.sql      # Indexes for the order of departments and employment types
│   ├── 0003_staff_list_order.sql    # Index for the order of the staff list
│   ├── 0004_last_admin.sql          # Who the last admin is
│   ├── 0005_audit_log_filters.sql   # Indexes for the filters of the history
│   ├── 0006_line_bindings_of_staff.sql # Index for the LINE bindings of one Staff
│   ├── 0007_tasks.sql               # Tasks and their assignees
│   ├── 0008_task_locations.sql      # Index for the locations that the form of a Task suggests
│   └── 0009_deleted_tasks.sql       # Ids of deleted Tasks, which are never given again
├── public/
│   └── _headers                    # Security headers for static assets (SPA pages)
├── scripts/
│   ├── deployment-preflight.mjs    # Checks the staging/production build output before deploy
│   ├── init-project.mjs            # Template rename script (already used, cannot run again)
│   ├── set-admin.ts                # Sets the first admin, or recovers access when no admin can sign in
│   ├── setup-google-drive.sh       # Walks the System Owner through Google Drive for Staging
│   ├── setup-staging.sh            # Walks the System Owner through setting up Staging
│   └── seed.sql                    # Fictional Staff and Tasks for local development (idempotent)
├── src/
│   ├── client/                     # React SPA (browser DOM boundary)
│   │   ├── components/             # App components (error-boundary.tsx)
│   │   │   └── ui/                 # Minimal shadcn/ui primitives (Button, Card, Badge)
│   │   ├── lib/                    # Hono RPC client (api.ts), query defaults, Thai dates & cn()
│   │   ├── modules/                # One folder per Module: page, queries, tests
│   │   ├── routes/                 # Pages that belong to no Module (404, design samples)
│   │   └── test/                   # Test setup, render helper and stand-in for the API
│   ├── shared/                     # Runtime-agnostic Zod schemas & domain types
│   └── worker/                     # Cloudflare Worker runtime boundary
│       ├── lib/                    # Helpers shared by every Module (validation, origin check, Hono env type)
│       ├── modules/                # One folder per Module: routes, SQL repository, tests
│       ├── test/                   # D1 test setup, helpers, and tests of the schema and seed
│       ├── app.ts                  # Hono API: security middleware, uniform JSON errors, Module mounts
│       └── index.ts                # Worker entrypoint
├── AGENTS.md                       # Canonical multi-agent operating guide (SSOT)
├── CLAUDE.md                       # Single-line @AGENTS.md adapter for Claude Code
├── CODING_STANDARDS.md             # TypeScript, API, D1, UI, and testing standards
├── GLOSSARY.md                     # Canonical domain vocabulary
├── cloudflare.config.ts            # Local (default), staging, and prod Worker configuration
└── tsconfig.*.json                 # Split client, worker, and node TypeScript configs
```

## Getting Started

### 1. Set Up & Verify Offline

Prerequisites: **Node.js 26+** and **pnpm**. No Cloudflare account, API tokens, or `.dev.vars` are needed.

```bash
pnpm install
pnpm db:migrate:local
pnpm db:seed:local
pnpm verify
pnpm dev
```

Visit `http://localhost:5173` (or run `PORT=5174 pnpm dev` when working across parallel git worktrees).

### 2. Project Names

| Environment | Worker name             |
| ----------- | ----------------------- |
| Local       | `songhealth-bo-local`   |
| Staging     | `songhealth-bo-staging` |
| Production  | `songhealth-bo`         |

The names are set in [cloudflare.config.ts](./cloudflare.config.ts). `pnpm init:project` was run once to set them, and the `-production` suffix was then removed by hand to keep the address short. The script expects that suffix, so **it cannot run again**: it stops with an error and changes nothing. To rename the project, edit `package.json` and `cloudflare.config.ts` by hand.

### 3. Sign In Locally

LINE sign-in does not run on a developer's machine. After `pnpm db:seed:local`, open the app and choose one of the fictional Staff in `scripts/seed.sql` on the sign-in page. A deployed build leaves that choice out.

Staging and Production refuse both `/api/auth/local/*` routes. Every other route needs a session, except the ones that `PUBLIC_ROUTES` in `src/worker/app.ts` lists.

If your local database is older than `0001_staff_sign_in_audit.sql`, run `pnpm db:reset:local` and seed it again.

### 4. Modules

Each feature is a `Module`; [docs/modules.md](./docs/modules.md) explains the layout, the rules and how to add one.

> Unknown `/api/*` paths return JSON `{ error: { code, message, details? } }` (`runWorkerFirst: ['/api/*']`): `401` without a session and `404` with one, while non-API routes serve the React SPA. Unknown SPA paths render the client-side 404 page (`src/client/components/not-found-page.tsx`), and a page that throws while rendering is replaced by the error boundary fallback (`src/client/components/error-boundary.tsx`), which logs to the console only.

### 5. Staging & Production

`pnpm preflight:staging` and `pnpm preflight:production` fail until the D1 database and LINE channel of that environment are set.

- **Staging** comes first. The System Owner runs `./scripts/setup-staging.sh`, which walks through every step that needs their Cloudflare, GitHub and LINE accounts and skips the ones already done. Deploys are switched on as items 89-91 of the decisions describe. Every API route already requires sign-in.
- **Google Drive**, where Attachments are kept, has a wizard of its own: the System Owner runs `./scripts/setup-google-drive.sh` with the Google account that will hold the files.
- **Production** is set up while preparing the Cutover (item 97).

An empty database has no admin: the System Owner sets the first one with `pnpm set-admin`, as [docs/admin-recovery.md](./docs/admin-recovery.md) describes.

[docs/deployment.md](./docs/deployment.md) explains the steps, and [docs/secret-rotation.md](./docs/secret-rotation.md) what to do when a secret may have leaked.

## Scripts

| Command                             | Description                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`                          | Start Vite + local Cloudflare Worker & D1 (`PORT=<port> pnpm dev` supported)                    |
| `pnpm build`                        | Build production Worker and Client bundles                                                      |
| `pnpm preview`                      | Preview the production build locally                                                            |
| `pnpm verify`                       | **Verification Gate**: `typecheck` → `lint` → `format:check` → `test` → `build` (100% offline)  |
| `pnpm typecheck`                    | Run strict `tsc --noEmit` across `client`, `worker`, and `node` tsconfigs                       |
| `pnpm lint`                         | Run ESLint 10 Flat Config (TS, React Hooks, TanStack Query, runtime boundary rules)             |
| `pnpm format` / `pnpm format:check` | Format or check formatting with Prettier                                                        |
| `pnpm test`                         | Run `test:client` (Vitest + RTL) and `test:worker` (`@cloudflare/vitest-plugin` + in-memory D1) |
| `pnpm db:migrate:local`             | Apply `migrations/*.sql` to local `.cloudflare/state` D1                                        |
| `pnpm db:seed:local`                | Execute `scripts/seed.sql` against local D1                                                     |
| `pnpm db:reset:local`               | Wipe local D1 state and re-apply all migrations                                                 |
| `pnpm cf-typegen`                   | Regenerate `.cloudflare/types/` from `cloudflare.config.ts`                                     |
| `pnpm set-admin <environment>`      | Set the first admin or recover access ([guide](./docs/admin-recovery.md))                       |
| `pnpm init:project <name>`          | Already used; cannot run again (see [Project Names](#2-project-names))                          |
| `pnpm preflight:staging`            | Build with `--mode staging` and run `Deployment Preflight`                                      |
| `pnpm preflight:production`         | Build with `--mode prod` and run `Deployment Preflight`                                         |

## Adding UI Components (shadcn/ui)

shadcn/ui is preconfigured for Tailwind CSS v4 ([components.json](./components.json)) with minimal starter primitives (`Button`, `Card`, `Badge`). Add more components anytime:

```bash
pnpm dlx shadcn@latest add input dialog toast
```

## Multi-Agent & Worktree Workflow

- Read [AGENTS.md](./AGENTS.md) (`CLAUDE.md` imports `@AGENTS.md`) and [GLOSSARY.md](./GLOSSARY.md) before making changes; load [docs/agent-workflow.md](./docs/agent-workflow.md) on demand for task routing, the impact-driven 3-tier UI overlay, and optional Global Skills setup.
- The `Base Template` uses a Global-First skills model ([ADR-0003](./docs/adr/0003-global-first-multi-agent-and-frontend-design-baseline.md)) with zero bundled repository skills and zero AI or network dependencies required to run `pnpm verify`.
- Each git worktree maintains its own `.cloudflare/state` directory for local D1 isolation.
- Run parallel dev servers on distinct ports (`PORT=5174 pnpm dev`).
- Use external `playwright-cli` against `pnpm dev` for live browser/DOM verification without adding `@playwright/test` to `package.json`.

## Documentation

- [GLOSSARY.md](./GLOSSARY.md) — Canonical domain terms (`Base Template`, `Connected Project`, `Verification Gate`, `Deployment Preflight`)
- [CODING_STANDARDS.md](./CODING_STANDARDS.md) — TypeScript, API, D1, UI, and testing standards
- [AGENTS.md](./AGENTS.md) — Canonical multi-agent operating guide, Hard Guardrails, and Verification Gate rules
- [docs/agent-workflow.md](./docs/agent-workflow.md) — Read-on-demand proportional execution workflow, 3-tier UI overlay, and optional Global Skills bootstrap
- [docs/agents/issue-tracker.md](./docs/agents/issue-tracker.md) — Repository issue tracker config (plus [domain docs](./docs/agents/domain.md) and [triage labels](./docs/agents/triage-labels.md))
- [docs/deployment.md](./docs/deployment.md) — Promoting to Staging & Production on Cloudflare Workers + D1
- [docs/public-api.md](./docs/public-api.md) — Reading the schedule from another website (in Thai)
- [docs/admin-recovery.md](./docs/admin-recovery.md) — Setting the first admin and recovering access
- [docs/secret-rotation.md](./docs/secret-rotation.md) — Replacing a secret that may have leaked
- [docs/recipes/](./docs/recipes/README.md) — Optional how-tos: sign-in with Cloudflare Access or Google, scheduled jobs, D1 backup and restore
- [docs/adr/0001-single-worker-static-assets.md](./docs/adr/0001-single-worker-static-assets.md) — Single Worker with Static Assets
- [docs/adr/0002-raw-sql-wrangler-migrations.md](./docs/adr/0002-raw-sql-wrangler-migrations.md) — Raw SQL with Native Wrangler D1 Migrations
- [docs/adr/0003-global-first-multi-agent-and-frontend-design-baseline.md](./docs/adr/0003-global-first-multi-agent-and-frontend-design-baseline.md) — Global-First Multi-Agent and Frontend Design Baseline
- [docs/adr/0004-cloudflare-config-and-cf-cli.md](./docs/adr/0004-cloudflare-config-and-cf-cli.md) — `cloudflare.config.ts` and the `cf` CLI

## License

[MIT](./LICENSE)
