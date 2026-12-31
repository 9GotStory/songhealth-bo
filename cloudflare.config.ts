import { bindings, defineConfig } from 'cf/config';

// `scripts/setup-google-drive.sh` puts the values on the Worker, and a deploy keeps them. One that was
// never set stops the deploy (docs/secret-rotation.md).
const googleDrive = {
  GOOGLE_CLIENT_ID: bindings.secret(),
  GOOGLE_CLIENT_SECRET: bindings.secret(),
  GOOGLE_REFRESH_TOKEN: bindings.secret(),
  GOOGLE_DRIVE_FOLDER_ID: bindings.secret(),
};

// A developer's machine keeps Attachments in memory (src/worker/lib/local-drive.ts). These stand in
// for the secrets there, so that nothing asks for them.
const noGoogleDrive = {
  GOOGLE_CLIENT_ID: bindings.text('not-used-locally'),
  GOOGLE_CLIENT_SECRET: bindings.text('not-used-locally'),
  GOOGLE_REFRESH_TOKEN: bindings.text('not-used-locally'),
  GOOGLE_DRIVE_FOLDER_ID: bindings.text('not-used-locally'),
};

// Every mode shares this configuration except for its name, APP_ENV, database, LINE channel, limiters and
// Google Drive. Select a mode with `--mode`. `scripts/setup-staging.sh` fills in the values of `staging`.
function worker(
  name: string,
  appEnv: string,
  database: { name: string; id: string },
  line: { channelId: string; liffId: string },
  limiters: { signIn: string; publicApi: string },
  drive: typeof googleDrive | typeof noGoogleDrive,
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
        // the same namespace share its count, so each limiter has its own in each environment.
        SIGN_IN_LIMITER: bindings.rateLimit({
          namespace: limiters.signIn,
          simple: { limit: 30, period: 60 },
        }),
        PUBLIC_API_LIMITER: bindings.rateLimit({
          namespace: limiters.publicApi,
          simple: { limit: 60, period: 60 },
        }),
        ...drive,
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
        { signIn: '2701', publicApi: '2704' },
        googleDrive,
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
        { signIn: '2702', publicApi: '2705' },
        googleDrive,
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
        { signIn: '2700', publicApi: '2703' },
        noGoogleDrive,
      );
    default:
      throw new Error(
        `Unknown Cloudflare mode "${ctx.mode}". Use "staging" or "prod", or omit --mode for local.`,
      );
  }
});
