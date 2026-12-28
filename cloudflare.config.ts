import { bindings, defineConfig } from 'cf/config';

// Every mode shares this configuration except for its name, APP_ENV, database, LINE channel and
// sign-in limiter. Select a mode with `--mode`. `scripts/setup-staging.sh` fills in the values of
// `staging`.
function worker(
  name: string,
  appEnv: string,
  database: { name: string; id: string },
  line: { channelId: string; liffId: string },
  signInLimiter: { namespace: string },
) {
  return {
    worker: {
      name,
      compatibilityDate: '2026-04-01',
      compatibilityFlags: ['nodejs_compat'],
      entrypoint: 'src/worker/index.ts',
      observability: { enabled: true },
      assets: {
        notFoundHandling: 'single-page-application' as const,
        runWorkerFirst: ['/api/*'],
      },
      env: {
        APP_ENV: bindings.text(appEnv),
        DB: bindings.d1(database),
        // Neither value is a secret: LINE shows both to every browser that signs in.
        LINE_LOGIN_CHANNEL_ID: bindings.text(line.channelId),
        LINE_LIFF_ID: bindings.text(line.liffId),
        // Counted roughly, and separately in each Cloudflare location. Workers of one account that name
        // the same namespace share its count, so each environment has its own.
        SIGN_IN_LIMITER: bindings.rateLimit({
          namespace: signInLimiter.namespace,
          simple: { limit: 30, period: 60 },
        }),
      },
    },
  };
}

export default defineConfig((ctx) => {
  switch (ctx.mode) {
    case 'staging':
      return worker(
        'songhealth-bo-staging',
        'staging',
        { name: 'songhealth-bo-db-staging', id: '7265b793-512b-4006-9695-1dcafa7e178e' },
        {
          channelId: '2013469838',
          liffId: '2013469838-BIP0DnJG',
        },
        { namespace: '2701' },
      );
    // Named `prod` because Vite builds default to `production`, which must stay local.
    case 'prod':
      // No `-production` suffix, so `pnpm init:project` cannot run again (README).
      return worker(
        'songhealth-bo',
        'production',
        { name: 'REPLACE_WITH_PRODUCTION_D1_NAME', id: 'REPLACE_WITH_PRODUCTION_D1_ID' },
        {
          channelId: 'REPLACE_WITH_PRODUCTION_LINE_CHANNEL_ID',
          liffId: 'REPLACE_WITH_PRODUCTION_LIFF_ID',
        },
        { namespace: '2702' },
      );
    case undefined: // cf workers types
    case 'development': // vite dev
    case 'production': // vite build without --mode (Verification Gate)
    case 'test': // vitest
      return worker(
        'songhealth-bo-local',
        'local',
        { name: 'app-db-local', id: '00000000-0000-4000-8000-000000000000' },
        // LINE sign-in does not run on a developer's machine.
        { channelId: 'not-used-locally', liffId: 'not-used-locally' },
        { namespace: '2700' },
      );
    default:
      throw new Error(
        `Unknown Cloudflare mode "${ctx.mode}". Use "staging" or "prod", or omit --mode for local.`,
      );
  }
});
