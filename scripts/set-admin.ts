// Sets the first admin of an empty database, and gives the role back when no admin can sign in.
// Only the System Owner runs it on Staging or Production: see docs/admin-recovery.md.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { setAdmin, type Statement } from './set-admin-steps.ts';

const MODES: Record<string, string> = {
  local: 'development',
  staging: 'staging',
  production: 'prod',
};

/** Ends the command with a message in place of a stack trace. */
class Stop extends Error {}

/** What this file needs of `cloudflare.config.ts`. */
type Configuration = (context: { mode: string }) => {
  worker: { env: { DB: { name: string; id: string } } };
};

async function findDatabase(environment: string) {
  const mode = Object.hasOwn(MODES, environment) ? MODES[environment] : undefined;
  if (!mode) {
    throw new Stop('วิธีใช้: pnpm set-admin <local|staging|production>');
  }
  const file = pathToFileURL(path.resolve('cloudflare.config.ts')).href;
  const { default: configure } = (await import(file)) as { default: Configuration };
  const { name, id } = configure({ mode }).worker.env.DB;
  if (id.startsWith('REPLACE_WITH_')) {
    throw new Stop(`ยังไม่มีฐานข้อมูลของ ${environment} ใน cloudflare.config.ts`);
  }
  return { name, id };
}

interface RawResult {
  results: { columns: string[]; rows: unknown[][] };
}

/** `raw`, because `cf d1 query` does not work with `--local`. */
function runBatch(databaseId: string, isLocal: boolean, statements: Statement[]) {
  const { status, stdout } = spawnSync(
    path.resolve('node_modules/.bin/cf'),
    [
      ...['--quiet', 'd1', 'raw', databaseId, `--batch=${JSON.stringify(statements)}`],
      ...(isLocal ? ['--local'] : []),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  if (status !== 0) {
    // `cf` has said why. D1 may still have saved a batch whose answer never arrived.
    throw new Stop(`ฐานข้อมูลไม่รับคำสั่งหรือไม่ตอบ แก้ตามข้อความข้างบน แล้วรันคำสั่งนี้อีกครั้ง รันซ้ำได้เสมอ`);
  }
  return (JSON.parse(stdout) as RawResult[]).map(({ results: { columns, rows } }) =>
    rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index]]))),
  );
}

async function main(environment = ''): Promise<boolean> {
  const database = await findDatabase(environment);
  console.log(`ฐานข้อมูล: ${environment} (${database.name})`);

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const lines = terminal[Symbol.asyncIterator]();
  try {
    return await setAdmin({
      batch: async (statements) => runBatch(database.id, environment === 'local', statements),
      ask: async (question) => {
        terminal.setPrompt(`${question} `);
        terminal.prompt();
        const line = await lines.next();
        if (line.done) {
          throw new Stop('\nหยุดแล้ว ไม่มีอะไรเปลี่ยน');
        }
        return line.value;
      },
      say: (line) => console.log(line),
    });
  } finally {
    terminal.close();
  }
}

try {
  process.exitCode = (await main(process.argv[2])) ? 0 : 1;
} catch (error) {
  if (!(error instanceof Stop)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
}
