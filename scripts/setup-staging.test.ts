// @vitest-environment node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Every call to a fake tool starts Node. Two wizards at a time keep this file quick
// without starving the page tests that run beside it.
vi.setConfig({ testTimeout: 60_000, maxConcurrency: 2 });

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const accountId = 'a'.repeat(32);
const databaseId = '11111111-2222-4333-8444-555555555555';

// The real file with the values of Staging removed, so the tests follow its layout
// and still pass once the System Owner has filled the values in.
const emptyConfig = fs
  .readFileSync(path.join(scriptsDir, '..', 'cloudflare.config.ts'), 'utf8')
  .replace(/case 'staging':[\s\S]*?case 'prod':/, (staging) =>
    staging
      .replace(/ name: '[^']*'/, " name: 'REPLACE_WITH_STAGING_D1_NAME'")
      .replace(/ id: '[^']*'/, " id: 'REPLACE_WITH_STAGING_D1_ID'")
      .replace(/ channelId: '[^']*'/, " channelId: 'REPLACE_WITH_STAGING_LINE_CHANNEL_ID'")
      .replace(/ liffId: '[^']*'/, " liffId: 'REPLACE_WITH_STAGING_LIFF_ID'"),
  );

interface State {
  calls: string[];
  cloudflare: {
    signedIn: boolean;
    down: boolean;
    accounts: { id: string; name: string }[];
    usedAccounts: string[];
    databases: { uuid: string; name: string }[];
    nextDatabaseId: string;
    validToken: string;
  };
  github: {
    repository: string;
    /** Start of the commands that GitHub does not answer. */
    failing: string;
    environments: string[];
    variables: Record<string, string>;
    secrets: Record<string, string>;
  };
  worker: {
    deployed: boolean;
    sessionStatus: number;
    notFoundAnswers: number;
    secrets: Record<string, string>;
  };
  main: Record<string, string>;
}

const tempDirs: string[] = [];

function createProject(change: (state: State) => void = () => {}, config = emptyConfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-staging-test-'));
  tempDirs.push(dir);
  const bin = path.join(dir, 'bin');
  const project = path.join(dir, 'project');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, 'node_modules'));
  fs.copyFileSync(
    path.join(scriptsDir, 'setup-staging.sh'),
    path.join(project, 'scripts', 'setup-staging.sh'),
  );
  fs.writeFileSync(path.join(project, 'cloudflare.config.ts'), config);

  fs.copyFileSync(
    path.join(scriptsDir, 'setup-staging.fake-tools.mjs'),
    path.join(bin, 'fake.mjs'),
  );
  for (const tool of ['pnpm', 'gh', 'git', 'curl', 'sleep', 'wslview']) {
    const run = `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'fake.mjs')}" ${tool} "$@"\n`;
    fs.writeFileSync(path.join(bin, tool), run, { mode: 0o755 });
  }

  const state: State = {
    calls: [],
    cloudflare: {
      signedIn: true,
      down: false,
      accounts: [{ id: accountId, name: 'Example Account' }],
      usedAccounts: [],
      databases: [],
      nextDatabaseId: databaseId,
      validToken: 'example-token-for-the-tests',
    },
    github: {
      repository: 'example/project',
      failing: '',
      environments: [],
      variables: {},
      secrets: {},
    },
    worker: { deployed: false, sessionStatus: 401, notFoundAnswers: 0, secrets: {} },
    main: {},
  };
  change(state);
  const stateFile = path.join(bin, 'state.json');
  fs.writeFileSync(stateFile, JSON.stringify(state));

  return {
    dir: project,
    state: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')) as State,
    config: () => fs.readFileSync(path.join(project, 'cloudflare.config.ts'), 'utf8'),
    // Each answer is one line that the System Owner types. The wizard stops when they run out.
    run: async (...answers: string[]) => {
      const wizard = spawn('bash', [path.join(project, 'scripts', 'setup-staging.sh')], {
        cwd: os.tmpdir(),
        env: {
          PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
          HOME: dir,
        },
      });
      const status = new Promise<number | null>((resolve) => wizard.on('close', resolve));
      // The wizard can stop before it reads every answer.
      wizard.stdin.on('error', () => {});
      wizard.stdin.end(answers.map((answer) => `${answer}\n`).join(''));
      const [stdout, stderr] = await Promise.all([text(wizard.stdout), text(wizard.stderr)]);
      return { status: await status, screen: stdout + stderr };
    },
  };
}

/** Writes a value into the configuration, as an earlier run of the wizard did. */
function fill(config: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (filled, [name, value]) => filled.replace(`REPLACE_WITH_STAGING_${name}`, value),
    config,
  );
}

type Project = ReturnType<typeof createProject>;

function callsOf(project: Project, start: string) {
  return project.state().calls.filter((call) => call.startsWith(start));
}

afterAll(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop() ?? '', { recursive: true, force: true });
  }
});

const enter = '';
const signIn = [enter, 'y'];

describe.concurrent('setup-staging.sh: accounts', () => {
  it('stops before it changes anything when the accounts are wrong', async () => {
    const project = createProject();

    expect((await project.run(enter, 'n')).status).toBe(1);
    expect(callsOf(project, 'pnpm exec cf d1')).toEqual([]);
  });

  it('works in the account that the System Owner picks', async () => {
    const other = { id: 'b'.repeat(32), name: 'Second Account' };
    const project = createProject((state) => state.cloudflare.accounts.push(other));

    await project.run(enter, '2', 'y', 'y');

    expect(new Set(project.state().cloudflare.usedAccounts)).toEqual(new Set([other.id]));
  });
});

describe.concurrent('setup-staging.sh: database', () => {
  it('creates the Staging database and puts it in the configuration', async () => {
    const project = createProject();

    await project.run(...signIn, 'y');

    expect(project.state().cloudflare.databases).toEqual([
      { uuid: databaseId, name: 'songhealth-bo-db-staging' },
    ]);
    expect(project.config()).toBe(
      fill(emptyConfig, { D1_NAME: 'songhealth-bo-db-staging', D1_ID: databaseId }),
    );
  });

  it('does not create a second database when it runs again', async () => {
    const project = createProject();
    await project.run(...signIn, 'y');
    const config = project.config();

    await project.run(...signIn, 'y');

    expect(callsOf(project, 'pnpm exec cf d1 create')).toHaveLength(1);
    expect(project.config()).toBe(config);
  });

  it('uses a database that exists but is not in the configuration yet', async () => {
    const project = createProject((state) => {
      state.cloudflare.databases.push(
        { uuid: '99999999-2222-4333-8444-555555555555', name: 'songhealth-bo-db-staging-old' },
        { uuid: databaseId, name: 'songhealth-bo-db-staging' },
      );
    });

    await project.run(...signIn);

    expect(callsOf(project, 'pnpm exec cf d1 create')).toEqual([]);
    expect(project.config()).toContain(`id: '${databaseId}'`);
  });

  it('never creates a database when Cloudflare does not answer', async () => {
    const project = createProject((state) => {
      state.cloudflare.down = true;
    });

    expect((await project.run(...signIn, 'y')).status).toBe(1);
    expect(callsOf(project, 'pnpm exec cf d1 create')).toEqual([]);
  });
});

const appUrl = 'https://songhealth-bo-staging.example-office.workers.dev';
const token = 'example-token-for-the-tests';
const channelId = '1234567890';
const liffId = '1234567890-AbcdEfgh';

const withDatabase = { D1_NAME: 'songhealth-bo-db-staging', D1_ID: databaseId };
const withLine = { ...withDatabase, LINE_CHANNEL_ID: channelId, LIFF_ID: liffId };

function databaseReady(state: State) {
  state.cloudflare.databases.push({ uuid: databaseId, name: 'songhealth-bo-db-staging' });
}

function gitHubReady(state: State) {
  databaseReady(state);
  state.github.environments = ['staging'];
  state.github.variables = { 'staging/APP_URL': appUrl };
  state.github.secrets = {
    'staging/CLOUDFLARE_API_TOKEN': 'kept',
    'staging/CLOUDFLARE_ACCOUNT_ID': 'kept',
  };
}

/** Main holds the configuration, and a version of the app that is safe to open. */
function mainReady(state: State) {
  gitHubReady(state);
  state.main = {
    'cloudflare.config.ts': fill(emptyConfig, withLine),
    // The real file: the wizard has to recognise how this app closes its routes.
    'src/worker/app.ts': fs.readFileSync(path.join(scriptsDir, '../src/worker/app.ts'), 'utf8'),
  };
}

function deployed(state: State) {
  mainReady(state);
  state.github.variables['repository/ENABLE_CLOUDFLARE_DEPLOY'] = 'true';
  state.worker.deployed = true;
}

/** Every place inside the project where the wizard could have left a value. */
function filesOf(project: Project): string {
  return fs
    .readdirSync(project.dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'))
    .join('\n');
}

describe.concurrent('setup-staging.sh: GitHub Environment', () => {
  const start = () => createProject(databaseReady, fill(emptyConfig, withDatabase));
  const toEnvironment = [...signIn, enter];

  it.each(['example-office', 'https://example-office.workers.dev/'])(
    'creates the environment with the address of Staging from "%s"',
    async (typed) => {
      const project = start();

      await project.run(...toEnvironment, typed, 'y');

      expect(project.state().github.environments).toEqual(['staging']);
      expect(project.state().github.variables).toEqual({ 'staging/APP_URL': appUrl });
    },
  );

  it('asks again for the address when the System Owner sees that it is wrong', async () => {
    const project = start();

    await project.run(...toEnvironment, 'exmaple-office', 'n', 'example-office', 'y');

    expect(project.state().github.variables).toEqual({ 'staging/APP_URL': appUrl });
  });

  it('keeps the address when GitHub does not answer', async () => {
    const project = createProject(
      (state) => {
        gitHubReady(state);
        state.github.failing = 'gh variable list';
      },
      fill(emptyConfig, withDatabase),
    );

    expect((await project.run(...toEnvironment, 'other-office', 'y')).status).toBe(1);
    expect(project.state().github.variables).toEqual({ 'staging/APP_URL': appUrl });
  });

  it('asks again for a token that Cloudflare refuses, and shows neither', async () => {
    const project = start();
    const mistyped = 'mistyped-token-for-the-tests';

    const { screen } = await project.run(
      ...toEnvironment,
      'example-office',
      'y',
      enter,
      mistyped,
      token,
    );

    expect(project.state().github.secrets).toEqual({
      'staging/CLOUDFLARE_API_TOKEN': token,
      'staging/CLOUDFLARE_ACCOUNT_ID': accountId,
    });
    for (const value of [mistyped, token]) {
      expect(screen).not.toContain(value);
      expect(project.state().calls.join('\n')).not.toContain(value);
      expect(filesOf(project)).not.toContain(value);
    }
  });
});

describe.concurrent('setup-staging.sh: LINE', () => {
  const start = () => createProject(gitHubReady, fill(emptyConfig, withDatabase));
  const toLine = [...signIn, enter, enter, enter];

  it('puts the channel ID and the LIFF ID in the configuration', async () => {
    const project = start();

    const { screen } = await project.run(...toLine, 'y', channelId, enter, liffId, enter);

    expect(project.config()).toBe(fill(emptyConfig, withLine));
    // LINE opens this address, so the wizard has to show the exact one.
    expect(screen).toContain(`Endpoint URL: ${appUrl}`);
  });

  it('stops before the channel is created under another provider', async () => {
    const project = start();

    expect((await project.run(...toLine, 'n')).status).toBe(1);
    expect(project.config()).toContain('REPLACE_WITH_STAGING_LINE_CHANNEL_ID');
  });

  it('asks again for a LIFF ID that belongs to another channel', async () => {
    const project = start();

    await project.run(...toLine, 'y', channelId, enter, '9876543210-AbcdEfgh', liffId);

    expect(project.config()).toContain(`liffId: '${liffId}'`);
  });

  it('asks again when a channel secret is pasted as the channel ID, without keeping it', async () => {
    const project = start();
    const channelSecret = 'abcd'.repeat(8);

    await project.run(...toLine, 'y', channelSecret, channelId);

    expect(project.config()).toContain(`channelId: '${channelId}'`);
    expect(filesOf(project)).not.toContain(channelSecret);
  });
});

describe.concurrent('setup-staging.sh: deploys', () => {
  const start = (change: (state: State) => void) =>
    createProject(change, fill(emptyConfig, withLine));
  const toMain = [...signIn, ...Array<string>(5).fill(enter)];
  const enabled = (project: Project) =>
    project.state().github.variables['repository/ENABLE_CLOUDFLARE_DEPLOY'];

  it.each<[string, (state: State) => void]>([
    [
      'does not have the values of Staging',
      (state) => {
        state.main['cloudflare.config.ts'] = emptyConfig;
      },
    ],
    [
      'has routes that need no session',
      (state) => {
        state.main['src/worker/app.ts'] = [
          "import { requireSession } from './modules/auth';",
          "// baseApp.use('/api/*', except(PUBLIC_ROUTES, requireSession));",
          'const apiRoutes = new Hono();',
        ].join('\n');
      },
    ],
    [
      'still has the sample Module',
      (state) => {
        state.main['src/worker/modules/items'] = 'tree';
      },
    ],
  ])('does not switch deploys on while main %s', async (_, change) => {
    const project = start((state) => {
      mainReady(state);
      change(state);
    });

    expect((await project.run(...toMain, 'y', 'y', 'y')).status).toBe(1);
    expect(enabled(project)).toBeUndefined();
    expect(callsOf(project, 'gh workflow run')).toEqual([]);
  });

  it('switches deploys on and starts the first one', async () => {
    const project = start(mainReady);

    const { status, screen } = await project.run(...toMain, enter, 'y', 'y', enter, enter, enter);

    expect(enabled(project)).toBe('true');
    expect(callsOf(project, 'gh workflow run')).toEqual([
      'gh workflow run deploy-staging.yml --ref main --repo example/project',
    ]);
    expect(screen).toContain('Setup complete');
    expect(status).toBe(0);
  });

  it('changes nothing when everything is done', async () => {
    const project = start(deployed);
    const before = project.state();

    const { status } = await project.run(...toMain, enter, enter, enter);

    expect({ ...project.state(), calls: [] }).toEqual({
      ...before,
      calls: [],
      cloudflare: { ...before.cloudflare, usedAccounts: expect.any(Array) },
    });
    expect(project.config()).toBe(fill(emptyConfig, withLine));
    expect(status).toBe(0);
  });

  it('does not finish while Staging answers without a session', async () => {
    const project = start((state) => {
      deployed(state);
      state.worker.sessionStatus = 200;
    });

    const { status, screen } = await project.run(...toMain, enter, enter, enter);

    expect(status).toBe(1);
    expect(screen).not.toContain('Setup complete');
    expect(screen).toContain('--body false --repo example/project');
  });

  it('waits while Cloudflare does not know the new address everywhere yet', async () => {
    const project = start((state) => {
      deployed(state);
      state.worker.notFoundAnswers = 3;
    });

    const { status, screen } = await project.run(...toMain, enter, enter, enter);

    expect(status).toBe(0);
    expect(screen).toContain('Setup complete');
  });

  it('does not call Staging unsafe when the address never settles', async () => {
    const project = start((state) => {
      deployed(state);
      state.worker.notFoundAnswers = 1000;
    });

    const { status, screen } = await project.run(...toMain, enter, enter, enter);

    expect(status).toBe(1);
    expect(screen).not.toContain('--body false');
  });

  it('does not call Staging unsafe when a check gets no answer', async () => {
    const project = start((state) => {
      deployed(state);
      state.worker.sessionStatus = 0;
    });

    const { status, screen } = await project.run(...toMain, enter, enter, enter);

    expect(status).toBe(1);
    expect(screen).not.toContain('--body false');
  });
});

describe.concurrent('setup-staging.sh: Worker secrets', () => {
  const toSecrets = [...signIn, ...Array<string>(7).fill(enter)];
  const declaring = (...names: string[]) =>
    fill(emptyConfig, withLine).replace(
      '        DB: bindings.d1(database),',
      (line) => `${line}\n${names.map((name) => `        ${name}: bindings.secret(),\n`).join('')}`,
    );

  it('asks for the secrets that the configuration declares and the Worker lacks', async () => {
    const project = createProject(
      (state) => {
        deployed(state);
        state.worker.secrets = { FIRST_KEY: 'kept' };
      },
      declaring('FIRST_KEY', 'SECOND_KEY'),
    );
    const value = 'example-value-for-the-tests';

    const { status, screen } = await project.run(...toSecrets, value, enter);

    expect(project.state().worker.secrets).toEqual({ FIRST_KEY: 'kept', SECOND_KEY: value });
    expect(screen).not.toContain(value);
    expect(project.state().calls.join('\n')).not.toContain(value);
    expect(filesOf(project)).not.toContain(value);
    expect(status).toBe(0);
  });
});
