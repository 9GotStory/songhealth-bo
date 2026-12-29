// The steps of setup-google-drive.sh that talk to Google. Only that wizard runs this file.
// Each value arrives on its own line of stdin, never in a command line, and nothing is saved.

import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const FOLDER_NAME = 'SongHealth Office Staging';
/** Marks the folder, so it is found again after someone renames or moves it. Only this app sees it. */
const FOLDER_MARK = { key: 'songhealthBo', value: 'staging' };

const CONSENT_MINUTES = 10;
/** Google takes files over 5 MB only through a resumable upload. */
const TEST_FILE_BYTES = 6 * 1024 * 1024;

/** Ends the step with a message in place of a stack trace. */
class Stop extends Error {}
/** Google does not know this client, so the wizard asks for its two values again. */
class ClientRefused extends Stop {}

interface Values {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string;
}

/** Reads the whole answer too, so a connection that drops halfway is also a `Stop`. */
async function send(url: string, init: RequestInit = {}, seconds = 30): Promise<Response> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(seconds * 1000) });
    const { status, headers } = response;
    return new Response(await response.arrayBuffer(), { status, headers });
  } catch {
    throw new Stop('Google ไม่ตอบ ตรวจอินเทอร์เน็ตของเครื่องนี้');
  }
}

/** Asks Google for tokens. The answer to a refusal never holds a secret, but only its code is shown. */
async function requestTokens(form: Record<string, string>) {
  const response = await send('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams(form),
  });
  const answer = (await response.json().catch(() => ({}))) as Record<string, string | undefined>;
  if (response.ok) return answer;
  const { error = `HTTP ${response.status}` } = answer;
  if (['invalid_client', 'unauthorized_client', 'deleted_client'].includes(error)) {
    throw new ClientRefused('Google ไม่รู้จัก Client ID หรือ Client secret นี้ ต้องวางใหม่ทั้งสองค่า');
  }
  throw new Stop(`Google ไม่ออก token ให้ (${error})`);
}

/** Shows Google's consent screen in the browser and waits for its answer. */
async function waitForConsent(clientId: string, codeChallenge: string) {
  const state = randomBytes(24).toString('base64url');
  let redirectUri = '';
  let allow: (code: string) => void = () => {};
  let fail: (reason: Stop) => void = () => {};
  const answer = new Promise<string>((resolve, reject) => {
    allow = resolve;
    fail = reject;
  });

  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const code = searchParams.get('code');
    const error = searchParams.get('error');
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Connection', 'close');
    if (pathname !== '/') {
      response.writeHead(404).end();
    } else if (!code && !error) {
      // The wizard opens this page and not Google's address, which would show the client ID.
      const consent = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPE,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state,
        access_type: 'offline',
        prompt: 'consent',
      });
      const location = `https://accounts.google.com/o/oauth2/v2/auth?${consent}`;
      response.writeHead(302, { Location: location }).end();
    } else if (searchParams.get('state') !== state) {
      response.writeHead(400).end('คำตอบนี้ไม่ได้มาจากคำขอของสคริปต์');
    } else {
      response.end('เสร็จแล้ว ปิดหน้านี้แล้วกลับไปที่สคริปต์');
      if (code) allow(code);
      else fail(new Stop(`Google ไม่ได้รับการอนุญาต (${error})`));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.log(`${redirectUri}/`);

  const timer = setTimeout(
    () => fail(new Stop(`ไม่ได้รับคำตอบจากหน้าของ Google ใน ${CONSENT_MINUTES} นาที`)),
    CONSENT_MINUTES * 60_000,
  );
  try {
    return { code: await answer, redirectUri };
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

/** Prints the page to open, then the refresh token. */
async function authorize({ clientId, clientSecret }: Values) {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const { code, redirectUri } = await waitForConsent(clientId, challenge);
  const { refresh_token: refreshToken, scope = '' } = await requestTokens({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (scope !== SCOPE) throw new Stop('สิทธิ์ที่ได้ไม่ใช่ drive.file อย่างเดียว');
  if (!refreshToken) throw new Stop('Google ไม่ได้ให้ refresh token มาด้วย');
  console.log(refreshToken);
}

async function refusal(response: Response): Promise<Stop> {
  const { error } = (await response.json().catch(() => ({}))) as {
    error?: { errors?: { reason?: string }[] };
  };
  const reason = error?.errors?.[0]?.reason;
  return new Stop(
    reason === 'accessNotConfigured'
      ? 'project นี้ยังไม่ได้เปิด Google Drive API ถ้าเพิ่งเปิด รอสัก 2-3 นาที'
      : `Google Drive ไม่รับคำขอ (${response.status}${reason ? ` ${reason}` : ''})`,
  );
}

type DriveRequest = (url: string, init?: RequestInit, seconds?: number) => Promise<Response>;

/** Signs in with the refresh token, as the Worker will. */
async function openDrive({ clientId, clientSecret, refreshToken }: Values): Promise<DriveRequest> {
  const { access_token: accessToken } = await requestTokens({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  return async (url, init, seconds) => {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    const response = await send(url, { ...init, headers }, seconds);
    if (!response.ok) throw await refusal(response);
    return response;
  };
}

const sendJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
});

async function createFolder(drive: DriveRequest, metadata: Record<string, unknown>) {
  const body = { ...metadata, mimeType: FOLDER_TYPE };
  const response = await drive(`${FILES}?fields=id`, sendJson('POST', body));
  return ((await response.json()) as { id: string }).id;
}

async function moveToTrash(drive: DriveRequest, id: string) {
  const response = await drive(
    `${FILES}/${id}?fields=trashed`,
    sendJson('PATCH', { trashed: true }),
  );
  const { trashed } = (await response.json()) as { trashed: boolean };
  if (!trashed) throw new Stop('Google Drive ไม่ได้ย้ายไฟล์ลงถังขยะ');
}

/** Prints the address of the Google account, then the ID of the folder, or an empty line. */
async function findFolder(values: Values) {
  const drive = await openDrive(values);
  const about = await drive('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
  const { user } = (await about.json()) as { user: { emailAddress: string } };
  const query = new URLSearchParams({
    q: [
      `mimeType='${FOLDER_TYPE}'`,
      'trashed=false',
      `appProperties has { key='${FOLDER_MARK.key}' and value='${FOLDER_MARK.value}' }`,
    ].join(' and '),
    fields: 'files(id)',
  });
  const found = await drive(`${FILES}?${query}`);
  const { files } = (await found.json()) as { files: { id: string }[] };
  if (files.length > 1) {
    throw new Stop(
      `พบโฟลเดอร์ของ Staging ${files.length} โฟลเดอร์ เก็บอันที่มีไฟล์แนบ แล้วย้ายอันอื่นลงถังขยะใน Google Drive`,
    );
  }
  console.log(user.emailAddress);
  console.log(files[0]?.id ?? '');
}

/** Prints the ID of a new folder of Staging. */
async function addFolder(values: Values) {
  const drive = await openDrive(values);
  const appProperties = { [FOLDER_MARK.key]: FOLDER_MARK.value };
  console.log(await createFolder(drive, { name: FOLDER_NAME, appProperties }));
}

async function uploadTestFile(drive: DriveRequest, parent: string, content: Buffer) {
  const metadata = { name: 'ไฟล์ทดสอบ.bin', parents: [parent] };
  const { headers, ...init } = sendJson('POST', metadata);
  const started = await drive(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',
    {
      ...init,
      headers: {
        ...(headers as Record<string, string>),
        'X-Upload-Content-Type': 'application/octet-stream',
        'X-Upload-Content-Length': String(content.length),
      },
    },
  );
  const session = started.headers.get('Location');
  if (!session) throw new Stop('Google Drive ไม่ได้ให้ที่อยู่สำหรับส่งไฟล์');
  const sent = await drive(session, { method: 'PUT', body: new Uint8Array(content) }, 300);
  return ((await sent.json()) as { id: string }).id;
}

/** Does with Drive what the Worker will do, and reports each step. */
async function tryDrive(values: Values) {
  const done = (step: string) => console.log(`  ✓ ${step}`);
  const folderName = `ทดสอบการเชื่อมต่อ ${new Date().toISOString()}`;
  const content = randomBytes(TEST_FILE_BYTES);

  const drive = await openDrive(values);
  done('ใช้ refresh token ขอ access token ได้');
  const folder = await createFolder(drive, { name: folderName, parents: [values.folderId] });
  const cleanUp = async () => {
    try {
      await moveToTrash(drive, folder);
    } catch (error) {
      console.error(`  ⚠ ย้ายโฟลเดอร์ "${folderName}" ลงถังขยะไม่ได้ ลบเองใน Google Drive`);
      throw error;
    }
  };
  try {
    done('สร้างโฟลเดอร์ย่อยได้');
    const file = await uploadTestFile(drive, folder, content);
    done(`ส่งไฟล์ทดสอบ ${TEST_FILE_BYTES / 1024 / 1024} MB แบบ resumable ได้`);
    const read = await drive(`${FILES}/${file}?alt=media`, {}, 300);
    if (!Buffer.from(await read.arrayBuffer()).equals(content)) {
      throw new Stop('ไฟล์ที่อ่านกลับมาไม่ตรงกับที่ส่งไป');
    }
    done('อ่านไฟล์กลับมาได้ครบและตรงกัน');
    await moveToTrash(drive, file);
  } catch (error) {
    // The first problem is the one to report.
    await cleanUp().catch(() => {});
    throw error;
  }
  await cleanUp();
  done('ย้ายไฟล์ทดสอบและโฟลเดอร์ย่อยลงถังขยะได้');
}

/** Prints the request that changes the four secrets together, so the Worker never has half of them. */
function printSecrets({ clientId, clientSecret, refreshToken, folderId }: Values) {
  const secrets = {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_REFRESH_TOKEN: refreshToken,
    GOOGLE_DRIVE_FOLDER_ID: folderId,
  };
  const entries = Object.entries(secrets).map(([name, value]) => {
    if (!value) throw new Stop(`ยังไม่มีค่าของ ${name}`);
    return [name, { name, type: 'secret_text', text: value }];
  });
  console.log(JSON.stringify({ secrets: Object.fromEntries(entries) }));
}

const steps: Record<string, (values: Values) => void | Promise<void>> = {
  authorize,
  'find-folder': findFolder,
  'add-folder': addFolder,
  try: tryDrive,
  'print-secrets': printSecrets,
};

try {
  const step = steps[process.argv[2] ?? ''];
  if (!step) throw new Stop('ไฟล์นี้ใช้ผ่าน ./scripts/setup-google-drive.sh เท่านั้น');
  const [clientId = '', clientSecret = '', refreshToken = '', folderId = ''] = (
    await text(process.stdin)
  ).split('\n');
  await step({ clientId, clientSecret, refreshToken, folderId });
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(`  ⚠ ${error.message}`);
  process.exitCode = error instanceof ClientRefused ? 3 : 1;
}
