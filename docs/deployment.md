# Deployment Guide: Base Template → Connected Project

This repository starts as a **Base Template**: `pnpm verify` and `pnpm dev` run 100% offline with zero Cloudflare credentials. Follow this guide to promote it into a **Connected Project** with separate Staging and Production environments on Cloudflare Workers + D1.

> For `songhealth-bo`, `docs/discovery/decisions.md` decides the order and the options:
>
> - Set up Staging with `./scripts/setup-staging.sh`. The System Owner runs it; it walks through steps 1-3 and the LINE channel, checks each result, and can run again. The steps below explain what it does.
> - Set up Google Drive for Attachments (ADR-0007) with `./scripts/setup-google-drive.sh`, which the System Owner also runs.
> - Set up Staging first, and set `ENABLE_CLOUDFLARE_DEPLOY` only as items 89-91 describe. Every API route already requires sign-in, and the template's sample Module is gone. Production waits for the Cutover (item 97).
> - Sign-in is LINE Login (ADR-0006), not the options in step 4.
> - When a secret may have leaked, follow [secret-rotation.md](./secret-rotation.md).

## 1. Create Remote D1 Databases

Create separate D1 databases for Staging and Production:

```bash
pnpm exec cf auth login
pnpm exec cf d1 create --name songhealth-bo-db-staging
pnpm exec cf d1 create --name songhealth-bo-db-production
```

Each command prints the new database, including the ID you need in the next step.

> `cf` resource commands act on your **remote** Cloudflare account unless you pass `--local`.

## 2. Update `cloudflare.config.ts`

Keep the local entry pointed at the dummy ID (`00000000-0000-4000-8000-000000000000`) so local builds can never be deployed against a real database.

The Worker names are already set. Update the `staging` and `prod` modes with your real D1 database names and IDs, and the Channel ID and LIFF ID of the environment's LINE Login channel:

```ts
case 'staging':
  return worker(
    'songhealth-bo-staging',
    'staging',
    { name: 'songhealth-bo-db-staging', id: '<your-staging-d1-id>' },
    { channelId: '<your-staging-channel-id>', liffId: '<your-staging-liff-id>' },
    { signIn: '2701', publicApi: '2704' },
    googleDrive,
  );
case 'prod':
  return worker(
    'songhealth-bo',
    'production',
    { name: 'songhealth-bo-db-production', id: '<your-production-d1-id>' },
    { channelId: '<your-production-channel-id>', liffId: '<your-production-liff-id>' },
    { signIn: '2702', publicApi: '2705' },
    googleDrive,
  );
```

Verify that both environments build and pass `Deployment Preflight`:

```bash
pnpm preflight:staging
pnpm preflight:production
```

## 3. Configure GitHub Environments & Secrets

1. Create two GitHub Environments in repository settings:
   - `staging`
   - `production` (enable **Required reviewers** for manual approval)
2. In each environment, add:
   - Secret `CLOUDFLARE_API_TOKEN` (least-privilege token for Workers Scripts + D1)
   - Secret `CLOUDFLARE_ACCOUNT_ID`
   - Variable `APP_URL` (e.g., `https://songhealth-bo-staging.<subdomain>.workers.dev`) for post-deploy smoke checks, which require `/api/health` to respond and report the matching `environment`
3. Add repository variable `ENABLE_CLOUDFLARE_DEPLOY` = `true` to enable `.github/workflows/deploy-staging.yml` and `.github/workflows/deploy-production.yml`.

## 4. Secure the App Before Using Real Data (Required)

The `Base Template` has no sign-in: anyone who knows a deployed address can read and add data. This repository already closes every API route (`PUBLIC_ROUTES` in `src/worker/app.ts`). Finish this step for Staging and Production before either one holds real data.

1. **Require sign-in**: [choose a sign-in option](./recipes/README.md#choose-a-sign-in-option), either Cloudflare Access or Google in the app, and follow its recipe.
2. **Check it**: open `/api/auth/session` in a private browser window. You must get a sign-in page or a `401`, never data. `/api/auth/local/staff` must answer `403`.
3. **Limit request rates** if the app is reachable without Cloudflare Access: add a [WAF rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/) for `/api/` on a custom domain, or a [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) in the Worker on `workers.dev`. Request bodies are already limited to 64 KiB.
4. **Get told about failures**: set `observability: { enabled: true, issues: { enabled: true } }` in `cloudflare.config.ts`, then add an [Issues automation](https://developers.cloudflare.com/workers/observability/issues/automations/) that notifies you.
5. **Turn on Dependabot security updates** in the GitHub repository settings.

## 5. Promotion & Migration Safety

- **Staging**: deploys automatically on push to `main`, or by hand with `workflow_dispatch`. The workflow stops unless the commit is on `main`, then deploys (runs `pnpm verify` → `preflight:staging`, which builds and checks the output → remote D1 migrations → `cf deploy --prebuilt --mode staging` → `/api/health` smoke check).
- **Production**: deploys only via explicit `workflow_dispatch` or `v*` release tag with GitHub Environment approval. It runs the same steps as Staging with `prod`, including the check that the commit is on `main`.
- **Verification Gate before deploy**: both deploy workflows start without waiting for CI, so each runs `pnpm verify` itself and stops before touching Cloudflare when it fails.
- **Environment selection**: `--mode` selects the environment when building, and `cf deploy --prebuilt` refuses a build made with another mode. Use `prod` for Production: `production` is Vite's default build mode and selects the local configuration.
- **Migration safety**: follow expand-and-contract SQL migrations. Before running destructive schema changes on Production, record a D1 Time Travel bookmark so you can restore the database (7 days of history on the Free plan):

```bash
pnpm exec cf d1 time-travel get-bookmark <your-production-d1-id>
pnpm exec cf d1 time-travel restore <your-production-d1-id> --bookmark <bookmark>
```
