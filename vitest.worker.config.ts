import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsPath = path.join(__dirname, 'migrations');
const migrations = await readD1Migrations(migrationsPath);
const seed = readFileSync(path.join(__dirname, 'scripts/seed.sql'), 'utf8');

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          TEST_SEED: seed,
        },
      },
    }),
  ],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  test: {
    name: 'worker',
    include: ['src/worker/**/*.test.ts'],
    setupFiles: ['src/worker/test/apply-migrations.ts'],
  },
});
