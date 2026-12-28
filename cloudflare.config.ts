import { bindings, defineConfig } from 'cf/config';

// Every mode shares this configuration except for its name, APP_ENV, database and LINE channel.
// Select a mode with `--mode`. `scripts/setup-staging.sh` fills in the values of `staging`.
function worker(
  name: string,
  appEnv: string,
  database: { name: string; id: string },
  line: { channelId: string; liffId: string },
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
        { name: 'REPLACE_WITH_STAGING_D1_NAME', id: 'REPLACE_WITH_STAGING_D1_ID' },
        {
          channelId: 'REPLACE_WITH_STAGING_LINE_CHANNEL_ID',
          liffId: 'REPLACE_WITH_STAGING_LIFF_ID',
        },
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
      );
    default:
      throw new Error(
        `Unknown Cloudflare mode "${ctx.mode}". Use "staging" or "prod", or omit --mode for local.`,
      );
  }
});
