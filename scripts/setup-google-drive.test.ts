// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { filesOf, installWizard, removeWizards, scriptsDir } from './wizard.fixture.ts';

// Every call to a stand-in starts Node, as in setup-staging.test.ts.
vi.setConfig({ testTimeout: 60_000, maxConcurrency: 2 });
afterAll(removeWizards);

const clientId = '123456789012-exampleclientforthetests.apps.googleusercontent.com';
const clientSecret = 'example-client-secret-for-the-tests';
const refreshToken = 'example-refresh-token-for-the-tests';
const scope = 'https://www.googleapis.com/auth/drive.file';

interface DriveFile {
  name: string;
  trashed: boolean;
  mimeType?: string;
  parents?: string[];
  size?: string;
  appProperties?: Record<string, string>;
}

interface Google {
  email: string;
  client: { id: string; secret: string };
  refreshToken: string;
  consent: {
    allowed: boolean;
    /** Another page in the browser also calls the wizard back. */
    forged: boolean;
    code: string;
    scope: string;
    asked: Record<string, string>;
  };
  driveEnabled: boolean;
  refusesUploads: boolean;
  damagesFiles: boolean;
  cutsDownloads: boolean;
  /** Drive does not move a folder to the trash. */
  keepsFolders: boolean;
  files: Record<string, DriveFile>;
  uploads: Record<string, unknown>;
  requests: string[];
  opened: string[];
}

interface Change {
  google?: (google: Google) => void;
  workerSecrets?: Record<string, string>;
  cloudflareDown?: boolean;
}

function createProject({
  google: change,
  workerSecrets = {},
  cloudflareDown = false,
}: Change = {}) {
  const fakes = 'setup-staging.fake-tools.mjs';
  const project = installWizard({
    scripts: ['setup-google-drive.sh', 'setup-google-drive-steps.ts'],
    tools: { pnpm: fakes, wslview: 'setup-google-drive.fake-browser.mjs' },
    state: {
      calls: [] as string[],
      cloudflare: {
        signedIn: true,
        down: cloudflareDown,
        accounts: [{ id: 'a'.repeat(32), name: 'Example Account' }],
        usedAccounts: [] as string[],
      },
      worker: { secrets: workerSecrets },
    },
    env: (bin) => ({
      NODE_OPTIONS: `--import ${pathToFileURL(path.join(scriptsDir, 'setup-google-drive.fake-google.mjs')).href}`,
      FAKE_GOOGLE: path.join(bin, 'google.json'),
    }),
  });

  const google: Google = {
    email: 'office@example.com',
    client: { id: clientId, secret: clientSecret },
    refreshToken,
    consent: { allowed: true, forged: false, code: 'example-code', scope, asked: {} },
    driveEnabled: true,
    refusesUploads: false,
    damagesFiles: false,
    cutsDownloads: false,
    keepsFolders: false,
    files: {},
    uploads: {},
    requests: [],
    opened: [],
  };
  change?.(google);
  const googleFile = path.join(project.bin, 'google.json');
  fs.writeFileSync(googleFile, JSON.stringify(google));

  return {
    ...project,
    google: () => JSON.parse(fs.readFileSync(googleFile, 'utf8')) as Google,
    workerSecrets: () => project.state().worker.secrets,
  };
}

const enter = '';
const signIn = [enter, 'y'];
const toConsent = [...signIn, 'n', 'y', clientId, clientSecret, enter, enter, enter];
const toDriveTest = [...toConsent, enter, 'y', enter];
const wholeRun = [...toDriveTest, enter, 'y'];

const oldValues = {
  GOOGLE_CLIENT_ID: 'old-client-id',
  GOOGLE_CLIENT_SECRET: 'old-client-secret',
  GOOGLE_REFRESH_TOKEN: 'old-refresh-token',
  GOOGLE_DRIVE_FOLDER_ID: 'old-folder-id',
};
const stagingFolder: DriveFile = {
  name: 'Renamed by the office',
  trashed: false,
  mimeType: 'application/vnd.google-apps.folder',
  appProperties: { songhealthBo: 'staging' },
};
/** Asks for new values, for a project where the API and the scope are ready. */
const toNewFolder = [...signIn, 'y', clientId, clientSecret, enter, 'y', enter, 'y', enter, enter];

const foldersOf = (google: Google) =>
  Object.entries(google.files).filter(([, file]) => file.appProperties);
/** What the wizard puts in the folder of Staging to try Drive out. */
const testFilesOf = (google: Google) =>
  Object.values(google.files).filter((file) => !file.appProperties);

describe.concurrent('setup-google-drive.sh: first run', () => {
  it('puts the four values of Google in the Worker of Staging', async () => {
    const project = createProject();

    const { status, screen } = await project.run(...wholeRun);

    const [[folderId, folder] = []] = foldersOf(project.google());
    expect(folder).toMatchObject({ name: 'SongHealth Office Staging', trashed: false });
    expect(project.workerSecrets()).toEqual({
      GOOGLE_CLIENT_ID: clientId,
      GOOGLE_CLIENT_SECRET: clientSecret,
      GOOGLE_REFRESH_TOKEN: refreshToken,
      GOOGLE_DRIVE_FOLDER_ID: folderId,
    });
    expect(project.state().calls.at(-1)).toContain('--worker songhealth-bo-staging');
    expect(screen).toContain('Setup complete');
    expect(status).toBe(0);
  });

  it('keeps the values when the System Owner presses Enter once too often', async () => {
    const project = createProject();

    const { status } = await project.run(...toDriveTest, enter, enter, enter, 'y');

    expect(Object.keys(project.workerSecrets())).toHaveLength(4);
    expect(status).toBe(0);
  });

  it('never shows or saves any of the values', async () => {
    const project = createProject();

    const { screen } = await project.run(...wholeRun);

    const values = Object.values(project.workerSecrets());
    expect(values).toHaveLength(4);
    for (const value of values) {
      expect(screen).not.toContain(value);
      expect(project.state().calls.join('\n')).not.toContain(value);
      expect(project.google().opened.join('\n')).not.toContain(value);
      expect(filesOf(project)).not.toContain(value);
    }
  });

  it('asks Google only for the files that the app creates, with a token that lasts', async () => {
    const project = createProject();

    await project.run(...toConsent);

    expect(project.google().consent.asked).toMatchObject({
      client_id: clientId,
      scope,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
    });
  });

  it('tries Drive out with a file over 5 MB and leaves nothing but the folder', async () => {
    const project = createProject();

    const { screen } = await project.run(...toDriveTest);

    const [[folderId] = []] = foldersOf(project.google());
    const [folder, file] = testFilesOf(project.google());
    expect(folder).toMatchObject({ parents: [folderId], trashed: true });
    expect(Number(file?.size)).toBeGreaterThan(5 * 1024 * 1024);
    expect(file?.trashed).toBe(true);
    for (const step of ['access token', 'โฟลเดอร์ย่อย', 'resumable', 'อ่านไฟล์กลับ', 'ลงถังขยะ']) {
      expect(screen).toMatch(new RegExp(`✓ .*${step}`));
    }
    expect(project.workerSecrets()).toEqual({});
  });
});

describe.concurrent('setup-google-drive.sh: stops before a mistake', () => {
  it.each([
    ['the Cloudflare account is wrong', [enter, 'n']],
    ['the browser shows another Google account', [...signIn, 'n', 'n']],
  ])('when %s', async (_, answers) => {
    const project = createProject();

    expect((await project.run(...answers)).status).toBe(1);
    expect(project.google().requests).toEqual([]);
  });

  it('when the token belongs to another Google account', async () => {
    const project = createProject({
      google: (google) => {
        google.email = 'someone-else@example.com';
      },
    });

    const { status, screen } = await project.run(...toConsent, enter, 'n');

    expect(screen).toContain('someone-else@example.com');
    expect(status).toBe(1);
    expect(project.google().files).toEqual({});
  });

  it('when Cloudflare does not say which secrets the Worker has', async () => {
    const project = createProject({ cloudflareDown: true });

    expect((await project.run(...wholeRun)).status).toBe(1);
    expect(project.google().opened).toEqual([]);
  });
});

describe.concurrent('setup-google-drive.sh: Google refuses', () => {
  it('asks again for a client ID that is not one', async () => {
    const project = createProject();

    await project.run(
      ...signIn,
      'n',
      'y',
      clientSecret,
      clientId,
      clientSecret,
      enter,
      enter,
      enter,
    );

    expect(project.google().consent.asked.client_id).toBe(clientId);
  });

  it('asks again for a client that Google does not know', async () => {
    const project = createProject();
    const wrongSecret = 'another-client-secret-for-the-tests';
    const refused = [...signIn, 'n', 'y', clientId, wrongSecret, enter, enter, enter];

    const { status } = await project.run(
      ...refused,
      ...[clientId, clientSecret, 'y'],
      ...[enter, 'y', enter, enter, 'y'],
    );

    expect(project.workerSecrets().GOOGLE_CLIENT_SECRET).toBe(clientSecret);
    expect(status).toBe(0);
  });

  it('does not go on without consent', async () => {
    const project = createProject({
      google: (google) => {
        google.consent.allowed = false;
      },
    });

    const { status, screen } = await project.run(...toConsent, 'n');

    expect(screen).toContain('access_denied');
    expect(status).toBe(1);
    expect(project.google().requests).toEqual([]);
  });

  it('ignores an answer that is not for its own request', async () => {
    const project = createProject({
      google: (google) => {
        google.consent.forged = true;
      },
    });

    expect((await project.run(...wholeRun)).status).toBe(0);
  });

  it('refuses a token that opens more than its own files', async () => {
    const project = createProject({
      google: (google) => {
        google.consent.scope = `${scope} https://www.googleapis.com/auth/drive`;
      },
    });

    // Without the refusal, the same answers would go on to create the folder.
    expect((await project.run(...toConsent, 'n', 'y', enter)).status).toBe(1);
    expect(project.google().files).toEqual({});
  });

  it('says that the Drive API is off, and tries again without a new consent', async () => {
    const project = createProject({
      google: (google) => {
        google.driveEnabled = false;
      },
    });

    const { screen } = await project.run(...toConsent, enter, 'y', 'n');

    expect(screen.match(/ยังไม่ได้เปิด Google Drive API/g)).toHaveLength(2);
    expect(project.google().opened.filter((url) => url.startsWith('http://127'))).toHaveLength(1);
  });

  it.each<[string, (google: Google) => void]>([
    [
      'takes no upload',
      (google) => {
        google.refusesUploads = true;
      },
    ],
    [
      'cuts a download short',
      (google) => {
        google.cutsDownloads = true;
      },
    ],
    [
      'gives back another content',
      (google) => {
        google.damagesFiles = true;
      },
    ],
  ])('keeps the values out of the Worker when Drive %s', async (_, change) => {
    const project = createProject({ google: change });

    const { status, screen } = await project.run(...toDriveTest, 'n', 'y');

    expect(status).toBe(1);
    expect(screen).not.toContain('Error');
    expect(project.workerSecrets()).toEqual({});
    expect(testFilesOf(project.google())[0]).toMatchObject({ trashed: true });
  });

  it('does not call the test complete while its folder is still there', async () => {
    const project = createProject({
      google: (google) => {
        google.keepsFolders = true;
      },
    });

    const { status, screen } = await project.run(...toDriveTest, 'n', 'y');

    expect(screen).toContain('ลบเองใน Google Drive');
    expect(status).toBe(1);
    expect(project.workerSecrets()).toEqual({});
  });
});

describe.concurrent('setup-google-drive.sh: runs again', () => {
  it('changes nothing when the Worker has the four values', async () => {
    const project = createProject({ workerSecrets: oldValues });

    const { status } = await project.run(...signIn, 'n');

    expect(status).toBe(0);
    expect(project.workerSecrets()).toEqual(oldValues);
    expect(project.google()).toMatchObject({ requests: [], opened: [] });
  });

  it('replaces the values and keeps the folder, even under another name', async () => {
    const project = createProject({
      workerSecrets: { ...oldValues, OTHER_SECRET: 'kept' },
      google: (google) => {
        google.files['old-folder-id'] = stagingFolder;
      },
    });

    const { status, screen } = await project.run(...toNewFolder, 'y', enter, enter, 'y');

    expect(project.workerSecrets()).toEqual({
      GOOGLE_CLIENT_ID: clientId,
      GOOGLE_CLIENT_SECRET: clientSecret,
      GOOGLE_REFRESH_TOKEN: refreshToken,
      GOOGLE_DRIVE_FOLDER_ID: 'old-folder-id',
      OTHER_SECRET: 'kept',
    });
    expect(foldersOf(project.google())).toHaveLength(1);
    expect(screen).toContain('ลบ client เก่า');
    expect(status).toBe(0);
  });

  it('uses the folder that an earlier run created before it stopped', async () => {
    const project = createProject();
    await project.run(...toDriveTest);

    await project.run(...signIn, 'y', ...toNewFolder.slice(3), 'y');

    expect(foldersOf(project.google())).toHaveLength(1);
  });

  it('does not choose between two folders of Staging', async () => {
    const project = createProject({
      workerSecrets: oldValues,
      google: (google) => {
        google.files = { 'old-folder-id': stagingFolder, 'restored-folder-id': stagingFolder };
      },
    });

    const { status, screen } = await project.run(...toNewFolder, 'n');

    expect(screen).toContain('พบโฟลเดอร์ของ Staging 2 โฟลเดอร์');
    expect(status).toBe(1);
    expect(project.workerSecrets()).toEqual(oldValues);
  });

  it('keeps the old values when the new token does not see the folder', async () => {
    const project = createProject({
      workerSecrets: oldValues,
      google: (google) => {
        google.files['old-folder-id'] = { ...stagingFolder, trashed: true };
      },
    });

    const { status, screen } = await project.run(...toNewFolder, 'y', 'n');

    expect(screen).toContain('ไม่เห็นโฟลเดอร์ของ Staging ที่ใช้อยู่');
    expect(status).toBe(1);
    expect(project.workerSecrets()).toEqual(oldValues);
    expect(foldersOf(project.google())).toHaveLength(1);
  });
});
