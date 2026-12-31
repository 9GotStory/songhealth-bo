# Agent Operating Guide

This repository is `songhealth-bo`, a back office for Tasks, Leave Requests and the Daily Summary. It is built from the `Base Template` with React (Vite) + TypeScript + Tailwind CSS v4 + shadcn/ui + TanStack Query on Cloudflare Workers + D1.

The decision record behind `GLOSSARY.md` and `docs/adr/` is `docs/discovery/decisions.md`; read the items a ticket cites before starting it.

Read `GLOSSARY.md`, `CODING_STANDARDS.md`, and `docs/adr/` before making architectural changes.

## Repository Map

- `src/client/` — React SPA (React Router v8 Library mode, TanStack Query, one folder per `Module` under `modules/`, shadcn/ui under `components/ui/`, Hono RPC client in `lib/api.ts`).
- `src/worker/` — Cloudflare Worker (Hono API under `/api/*`, one folder per `Module` under `modules/` with its routes and parameterized Raw SQL repository, shared helpers under `lib/`).
- `src/shared/` — Runtime-agnostic Zod schemas and shared types (no React, DOM, or Worker imports).
- `migrations/` — D1 SQL migrations (`0001_*.sql`), applied with `cf d1 migrations apply`.
- `cloudflare.config.ts` — Worker configuration for every environment, selected with `--mode` (`docs/adr/0004-cloudflare-config-and-cf-cli.md`).
- `scripts/` — Local seed SQL (`seed.sql`), `Deployment Preflight` script (`deployment-preflight.mjs`), the wizards that the System Owner runs to set up Staging (`setup-staging.sh`) and its Google Drive (`setup-google-drive.sh`; never run either yourself), the command that sets the first admin or recovers access (`set-admin.ts`; run it yourself with `local` only), and project rename script (`init-project.mjs`, already used; see `README.md`).
- `google-oauth-site/` — The public home page, privacy policy and terms that Google asks of the app (ADR 0007). GitHub Pages publishes this folder from `main`; update it before changing what the app does with Google data.
- `DESIGN.md` — The look, page patterns, Thai wording and accessibility criteria; read it before any web page work. Its values live in `src/client/index.css`, and `pnpm dev` shows samples at `/design`.
- `docs/adr/` — Architecture Decision Records.
- `docs/agents/` — Repository Matt Pocock agent configuration (issue tracker, triage labels, domain docs).
- `docs/agent-workflow.md` — Read-on-demand proportional execution workflow, 3-tier UI overlay, and optional Global Skills bootstrap guide.
- `docs/modules.md` — How to add a `Module`: layout, rules, and steps.
- `docs/deployment.md` — Promoting a `Base Template` into a `Connected Project`.
- `docs/public-api.md` — The manual of the `Public API` for whoever builds a website on it; update it with every change to `/api/public/`, where `v1` may gain fields but never lose or redefine one.
- `docs/admin-recovery.md` — How the System Owner sets the first admin and recovers access.
- `docs/secret-rotation.md` — What the System Owner does when a secret may have leaked; add every new secret to its table.
- `docs/recipes/` — Optional how-tos for a `Connected Project` (sign-in, scheduled jobs, D1 backup); read on demand and do not apply them to the `Base Template`.

## Quick Routing

For task-specific execution flows (New Project, New Feature, UI Redesign, Bug Fix, Refactoring, Maintenance), impact-driven UI Tier 1–3 selection (skip UI tools on non-UI work; require PO Design Approval before new UI surfaces or major redesigns), Graceful Degradation when skills are missing, or optional Global Skills bootstrap, read `docs/agent-workflow.md` on demand.

## Working with the System Owner

These rules come from the System Owner (`GLOSSARY.md`) and take precedence over `docs/agent-workflow.md`, including its shortcuts.

- **Run the real skills**: every stage of the Matt Pocock workflow runs its actual skill, start to finish. Only the owner can start `/grill-with-docs`, `/to-spec`, `/to-tickets` and `/implement`, so when one is next, reply with the exact command to type. If a stage was done by hand, say so.
- **One ticket per session**: the owner clears the session before each `/implement`. Start from the ticket, its parent spec and the decision items they cite. Before finishing, write any new agreement into `docs/discovery/decisions.md` or the next ticket, then give the command for the next ticket.
- **Merge through pull requests**: once the owner approves and CI passes, push the branch, open the pull request and squash-merge it yourself. `main` changes only this way.
- **Public repository**: files, issues, pull requests and commits here are readable by anyone. Use fictional people in samples and tests, and leave personal data, secrets, connection IDs of the `Legacy System` and names of the owner's other Cloudflare projects out.
- **Thai replies, approved libraries**: reply to the owner in Thai, and get their approval before installing a new dependency.

## Hard Guardrails

- **Single instruction source & Claude adapter contract**: `AGENTS.md` is the canonical single source of truth for Project Rules across Claude Code, Codex CLI, and Antigravity; `CLAUDE.md` must remain strictly a single-line cross-platform import (`@AGENTS.md`). Whenever Matt Pocock setup skills (`setup-matt-pocock-skills`) or instruction updates run, they **must update only `AGENTS.md` and never edit `CLAUDE.md`**.
- **Global-First skills**: rely on Global Skills rather than bundling skills, lockfiles, project hooks, or vendor directories in the repository; do not add placeholder `PRODUCT.md` or `DESIGN.md` files to the `Base Template`.
- **Feature Modules**: build every feature as a `Module`; read `docs/modules.md` before adding or changing one, and never disable a boundary lint rule to make a change pass.
- **Runtime boundaries**: enforce strict client (`src/client/`), Worker (`src/worker/`), and shared (`src/shared/`) boundaries per `CODING_STANDARDS.md`.

## Verification Gate (Required)

Run the offline Verification Gate before reporting any task complete:

```bash
pnpm verify
```

`pnpm verify` runs:

1. `pnpm typecheck` (generates Worker types, then checks `tsconfig.client.json`, `tsconfig.worker.json`, `tsconfig.node.json`)
2. `pnpm lint` (ESLint Flat Config)
3. `pnpm format:check` (Prettier)
4. `pnpm test` (Vitest client/shared + `@cloudflare/vitest-plugin` with in-memory D1 migrations)
5. `pnpm build` (Vite production bundle)

All checks must pass **100% offline** with zero Cloudflare credentials or `.dev.vars`.

## Multi-Agent & Worktree Safety

- **Local D1 state** lives in `.cloudflare/state` inside each git worktree, so parallel agents do not collide on database state.
- **Dev server ports**: set `PORT=<unique-port> pnpm dev` when running multiple dev servers across worktrees.
- **Zero-codegen boundaries**: keep React Router in Library mode and Hono RPC (`hc<AppType>`) codegen-free to avoid generated-file merge conflicts.
- **Browser UI checks**: use external `playwright-cli` against `pnpm dev` when visual/DOM verification is needed; do not add `@playwright/test` to `package.json` unless explicitly requested.

## Database & Deployment Rules

- **Raw SQL only**: do not introduce an ORM without an approved ADR superseding `docs/adr/0002-raw-sql-wrangler-migrations.md`.
- **Expand-and-contract migrations**: keep D1 migrations backward-compatible (add columns/tables first, drop in a later release) so Staging/Production deploys remain safe.
- **Never touch remote environments**: never run `cf deploy`, any `cf` resource command without `--local` (`cf` acts on **remote** resources by default), or commit `.dev.vars` / secrets unless explicitly instructed by the user.
- **Type sync**: run `pnpm cf-typegen` after modifying bindings or vars in `cloudflare.config.ts` (`pnpm typecheck` also runs it).

## Agent skills

### Issue tracker

GitHub Issues via `gh` CLI inferred from the Git remote with mandatory Target Repository verification and explicit `--repo` targeting, plus a Local Markdown offline fallback under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical Matt Pocock triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), with no automatic remote label creation during template bootstrap. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout using root `GLOSSARY.md` and `docs/adr/`, with multi-context expansion documented for larger downstream projects. See `docs/agents/domain.md`.
