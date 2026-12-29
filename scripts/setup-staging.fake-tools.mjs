// Stands in for pnpm, gh, git, curl and the browser while setup-staging.test.ts runs the wizard,
// and for pnpm in setup-google-drive.test.ts.
// The state file plays the part of Cloudflare, GitHub and the deployed Worker.
import fs from 'node:fs';
import path from 'node:path';

const [tool, ...args] = process.argv.slice(2);
const stateFile = path.join(import.meta.dirname, 'state.json');
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const command = [tool, ...args].join(' ');

function finish(status, output = '') {
  fs.writeFileSync(stateFile, JSON.stringify(state));
  process.stdout.write(output);
  process.exit(status);
}
const json = (value) => finish(0, JSON.stringify(value, null, 2));
const option = (name) => args[args.indexOf(name) + 1];
const stdin = () => fs.readFileSync(0, 'utf8');
const scope = () => (args.includes('--env') ? option('--env') : 'repository');

state.calls.push(command);

if (tool === 'pnpm' && args[0] === 'exec' && args[1] === 'cf') {
  const cf = args.slice(2).join(' ');
  if (cf.startsWith('auth whoami')) {
    json(
      state.cloudflare.signedIn
        ? { authenticated: true, email: 'owner@example.com', accounts: state.cloudflare.accounts }
        : { authenticated: false, error: 'Not logged in' },
    );
  }
  if (cf.startsWith('auth login')) {
    state.cloudflare.signedIn = true;
    finish(0);
  }
  state.cloudflare.usedAccounts.push(process.env.CLOUDFLARE_ACCOUNT_ID ?? '');
  if (state.cloudflare.down) finish(1);
  if (cf.startsWith('d1 list')) json(state.cloudflare.databases);
  if (cf.startsWith('d1 get')) {
    const database = state.cloudflare.databases.find(({ uuid }) => uuid === args[4]);
    if (database) json(database);
    finish(1);
  }
  if (cf.startsWith('d1 create')) {
    const database = { uuid: state.cloudflare.nextDatabaseId, name: option('--name') };
    state.cloudflare.databases.push(database);
    json(database);
  }
  if (cf.startsWith('workers secrets list')) {
    json(Object.keys(state.worker.secrets).map((name) => ({ name, type: 'secret_text' })));
  }
  if (cf.startsWith('workers secrets update')) {
    state.worker.secrets[args[5]] = stdin();
    json({ name: args[5], type: 'secret_text' });
  }
  if (cf.startsWith('workers secrets bulk-edit') && option('--file') === '/dev/stdin') {
    const { secrets } = JSON.parse(stdin());
    for (const [name, secret] of Object.entries(secrets)) {
      if (secret.name !== name || secret.type !== 'secret_text') finish(1);
      state.worker.secrets[name] = secret.text;
    }
    json(Object.keys(secrets).map((name) => ({ name, type: 'secret_text' })));
  }
}

if (tool === 'pnpm' && args[0] === 'preflight:staging') {
  const config = fs.readFileSync('cloudflare.config.ts', 'utf8');
  finish(config.includes('REPLACE_WITH_STAGING') ? 1 : 0);
}

if (tool === 'gh') {
  const { environments, variables, secrets } = state.github;
  if (command.startsWith('gh auth status')) finish(0);
  if (state.github.failing && command.startsWith(state.github.failing)) finish(1);
  if (command.startsWith('gh repo view')) finish(0, `${state.github.repository} ADMIN\n`);
  if (command.startsWith('gh api --method PUT')) {
    environments.push(args.at(-1).split('/').at(-1));
    finish(0);
  }
  if (command.startsWith('gh api')) {
    finish(environments.includes(args[1].split('/').at(-1)) ? 0 : 1);
  }
  if (command.startsWith('gh variable list')) {
    if (scope() !== 'repository' && !environments.includes(scope())) finish(1);
    const wanted = /"([A-Z_]+)"/.exec(option('--jq'))[1];
    const value = variables[`${scope()}/${wanted}`];
    finish(0, value ? `${value}\n` : '');
  }
  if (command.startsWith('gh variable set')) {
    variables[`${scope()}/${args[2]}`] = option('--body');
    finish(0);
  }
  if (command.startsWith('gh secret list')) {
    const prefix = `${scope()}/`;
    const names = Object.keys(secrets).filter((name) => name.startsWith(prefix));
    finish(0, names.map((name) => `${name.slice(prefix.length)}\n`).join(''));
  }
  if (command.startsWith('gh secret set')) {
    secrets[`${scope()}/${args[2]}`] = stdin();
    finish(0);
  }
  if (command.startsWith('gh workflow run')) {
    state.worker.deployed = true;
    finish(0);
  }
}

if (tool === 'git') {
  if (args[0] === 'fetch') finish(0);
  const file = state.main[args.at(-1).replace('origin/main:', '')];
  if (args[0] === 'cat-file') finish(file === undefined ? 1 : 0);
  if (args[0] === 'show') finish(file === undefined ? 1 : 0, file ?? '');
}

if (tool === 'curl') {
  const url = args.at(-1);
  if (url.endsWith('/user/tokens/verify')) {
    finish(
      0,
      stdin().trim() === `Authorization: Bearer ${state.cloudflare.validToken}` ? '200' : '401',
    );
  }
  if (!state.worker.deployed) finish(22);
  if (url.endsWith('/api/health')) json({ status: 'ok', environment: 'staging' });
  if (url.endsWith('/api/auth/session')) {
    // Cloudflare answers 404 for a while after the first deploy to a new address.
    if (state.worker.notFoundAnswers > 0) {
      state.worker.notFoundAnswers -= 1;
      finish(0, '404');
    }
    // curl prints 000 when there is no answer.
    finish(state.worker.sessionStatus ? 0 : 28, String(state.worker.sessionStatus || '000'));
  }
  if (url.endsWith('/api/auth/local/staff')) finish(0, '403');
}

if (tool === 'wslview' || tool === 'sleep') finish(0);

process.stderr.write(`The fake tools do not know: ${command}\n`);
finish(127);
