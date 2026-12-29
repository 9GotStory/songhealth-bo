import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

export const scriptsDir = path.dirname(fileURLToPath(import.meta.url));

const tempDirs: string[] = [];

export function removeWizards() {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop() ?? '', { recursive: true, force: true });
  }
}

interface Wizard<State> {
  /** The files of `scripts/` that the wizard needs. The first one is the wizard itself. */
  scripts: [string, ...string[]];
  /** Other files of the project, by path. */
  files?: Record<string, string>;
  /** Each command that a stand-in replaces, with the file of `scripts/` that plays its part. */
  tools: Record<string, string>;
  state: State;
  env?: (bin: string) => Record<string, string>;
}

/** Puts a wizard in a project of its own, where stand-ins replace the commands that leave it. */
export function installWizard<State>({ scripts, files, tools, state, env }: Wizard<State>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-test-'));
  tempDirs.push(dir);
  const bin = path.join(dir, 'bin');
  const project = path.join(dir, 'project');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, 'node_modules'));
  for (const script of scripts) {
    fs.copyFileSync(path.join(scriptsDir, script), path.join(project, 'scripts', script));
  }
  for (const [name, content] of Object.entries(files ?? {})) {
    fs.writeFileSync(path.join(project, name), content);
  }
  for (const [tool, standIn] of Object.entries(tools)) {
    fs.copyFileSync(path.join(scriptsDir, standIn), path.join(bin, standIn));
    const run = `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, standIn)}" ${tool} "$@"\n`;
    fs.writeFileSync(path.join(bin, tool), run, { mode: 0o755 });
  }
  const stateFile = path.join(bin, 'state.json');
  fs.writeFileSync(stateFile, JSON.stringify(state));

  return {
    dir: project,
    bin,
    state: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')) as State,
    // Each answer is one line that the System Owner types. The wizard stops when they run out.
    run: async (...answers: string[]) => {
      const wizard = spawn('bash', [path.join(project, 'scripts', scripts[0])], {
        cwd: os.tmpdir(),
        env: {
          PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
          HOME: dir,
          ...env?.(bin),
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

/** Every place inside the project where the wizard could have left a value. */
export function filesOf(project: { dir: string }): string {
  return fs
    .readdirSync(project.dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'))
    .join('\n');
}
