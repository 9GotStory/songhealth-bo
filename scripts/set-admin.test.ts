// @vitest-environment node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

// What the command does to a database is tested in src/worker/test/set-admin.test.ts. These tests cover
// how it reaches one. Each call to `cf` takes a second or two.
vi.setConfig({ testTimeout: 60_000 });

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localId = '00000000-0000-4000-8000-000000000000';
const stagingId = '11111111-2222-4333-8444-555555555555';

const tempDirs: string[] = [];

/** A folder that has the configuration, `cf` and a local database of its own. */
function createProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-admin-test-'));
  tempDirs.push(dir);
  const config = fs.readFileSync(path.join(repoRoot, 'cloudflare.config.ts'), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'cloudflare.config.ts'),
    config.replace(
      /(case 'staging':[\s\S]*?) id: '[^']*'([\s\S]*?case 'prod':[\s\S]*?) id: '[^']*'/,
      `$1 id: '${stagingId}'$2 id: 'REPLACE_WITH_PRODUCTION_D1_ID'`,
    ),
  );
  fs.symlinkSync(path.join(repoRoot, 'migrations'), path.join(dir, 'migrations'));
  fs.mkdirSync(path.join(dir, 'node_modules', '.bin'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'node_modules', 'cf'), path.join(dir, 'node_modules', 'cf'));
  return dir;
}

function useRealCf(dir: string) {
  fs.symlinkSync(
    path.join(repoRoot, 'node_modules', 'cf', 'bin', 'cf'),
    path.join(dir, 'node_modules', '.bin', 'cf'),
  );
}

/** Stands in for `cf`: keeps what it was called with, prints `output`, as an error when `status` says so, and never reaches Cloudflare. */
function useFakeCf(dir: string, output: string, status = 0) {
  const calls = path.join(dir, 'calls');
  fs.writeFileSync(
    path.join(dir, 'node_modules', '.bin', 'cf'),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\nprintf '%s' '${output}'${status ? ' >&2' : ''}\nexit ${status}\n`,
    { mode: 0o755 },
  );
  return () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '');
}

function cfLocal(dir: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    path.join(dir, 'node_modules', '.bin', 'cf'),
    ['d1', ...args, '--local'],
    { cwd: dir, encoding: 'utf8' },
  );
  expect(status, stderr).toBe(0);
  return stdout;
}

function run(dir: string, environment: string | undefined, ...answers: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(repoRoot, 'scripts', 'set-admin.ts'), ...(environment ? [environment] : [])],
    { cwd: dir, encoding: 'utf8', input: answers.map((answer) => `${answer}\n`).join('') },
  );
  return { status, screen: stdout + stderr };
}

afterAll(() => {
  tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
});

const person = ['OWN-01', 'y', '3', "สม'มติ", 'เริ่มระบบ', 'นักวิชาการ', 'ข้าราชการ'];

it('sets the first admin of a local database, and changes nothing the second time', () => {
  const dir = createProject();
  useRealCf(dir);
  cfLocal(dir, 'migrations', 'apply', localId);

  const first = run(dir, 'local', ...person, 'y');
  expect(first.status, first.screen).toBe(0);
  expect(first.screen).toContain("เสร็จแล้ว นางสาวสม'มติ เริ่มระบบ เป็น admin");

  const again = run(dir, 'local', 'own-01');
  expect(again.status, again.screen).toBe(0);
  expect(again.screen).toContain('ไม่มีอะไรต้องทำ');

  const counts = `SELECT (SELECT count(*) FROM staff) AS staff, (SELECT count(*) FROM role_grants) AS grants,
    (SELECT count(*) FROM audit_log WHERE actor_kind = 'owner') AS history`;
  expect(JSON.parse(cfLocal(dir, 'raw', localId, `--sql=${counts}`))).toMatchObject([
    { results: { rows: [[1, 1, 3]] } },
  ]);
});

describe('the database', () => {
  const nobody = JSON.stringify(Array(3).fill({ results: { columns: ['id'], rows: [] } }));

  it('of Staging is the one in the configuration, and is named before the first question', () => {
    const dir = createProject();
    const calls = useFakeCf(dir, nobody);

    const { status, screen } = run(dir, 'staging', 'OWN-01', 'n');

    expect(status).toBe(1);
    expect(screen.indexOf('songhealth-bo-db-staging')).toBeLessThan(screen.indexOf('รหัสบุคลากร'));
    expect(calls()).toContain(`d1 raw ${stagingId} `);
    expect(calls()).not.toContain('--local');
  });

  it.each([['production'], ['nowhere'], [undefined]])(
    'is not touched when the environment is "%s", which has none',
    (environment) => {
      const dir = createProject();
      const calls = useFakeCf(dir, nobody);
      expect(run(dir, environment, 'OWN-01').status).toBe(1);
      expect(calls()).toBe('');
    },
  );
});

it('stops with advice when Cloudflare refuses, and shows why', () => {
  const dir = createProject();
  useFakeCf(dir, 'not signed in', 1);
  const { status, screen } = run(dir, 'staging', 'OWN-01');
  expect(status).toBe(1);
  expect(screen).toContain('not signed in');
  expect(screen).toContain('รันคำสั่งนี้อีกครั้ง');
});

it('changes nothing when the answers end early', () => {
  const dir = createProject();
  const calls = useFakeCf(dir, JSON.stringify([]));
  const { status, screen } = run(dir, 'staging', ...person);
  expect(status).toBe(1);
  expect(screen).toContain('หยุดแล้ว');
  expect(calls()).not.toContain('INSERT');
});
