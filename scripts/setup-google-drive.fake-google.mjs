// Stands in for Google while setup-google-drive.test.ts runs the wizard. Node loads it before the
// wizard's own code, so every request to Google ends here. The file in FAKE_GOOGLE plays the part
// of the Google account, and the content of each file in Drive is a file next to it.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const stateFile = process.env.FAKE_GOOGLE;
const realFetch = globalThis.fetch;
const contentOf = (id) => path.join(path.dirname(stateFile), `drive-${id}`);

const json = (body, status = 200) => Response.json(body, { status });
const refused = (status, reason) =>
  json({ error: { code: status, errors: [{ reason }], message: 'Example message' } }, status);

function token(state, form) {
  const { client, consent } = state;
  if (form.get('client_id') !== client.id || form.get('client_secret') !== client.secret) {
    return json({ error: 'invalid_client' }, 401);
  }
  if (form.get('grant_type') === 'authorization_code') {
    const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
    const asked = consent.asked;
    if (
      form.get('code') !== consent.code ||
      form.get('redirect_uri') !== asked.redirect_uri ||
      asked.code_challenge_method !== 'S256' ||
      asked.code_challenge !== challenge
    ) {
      return json({ error: 'invalid_grant' }, 400);
    }
    return json({
      access_token: `access-${state.refreshToken}`,
      refresh_token: state.refreshToken,
      scope: consent.scope,
    });
  }
  if (form.get('refresh_token') !== state.refreshToken)
    return json({ error: 'invalid_grant' }, 400);
  return json({ access_token: `access-${state.refreshToken}`, expires_in: 3599 });
}

function addFile(state, metadata) {
  const id = `drive-id-${randomUUID()}`;
  state.files[id] = { trashed: false, ...metadata };
  return id;
}

async function drive(state, method, url, request) {
  const upload = url.pathname.startsWith('/upload/');
  const id = url.pathname.split('/files/')[1];
  const uploading = url.searchParams.get('upload_id');

  if (upload && uploading) {
    const { size, metadata } = state.uploads[uploading];
    const content = Buffer.from(await request.arrayBuffer());
    if (content.length !== size) return refused(400, 'badContent');
    const added = addFile(state, { ...metadata, size: String(size) });
    fs.writeFileSync(contentOf(added), state.damagesFiles ? content.subarray(1) : content);
    return json({ id: added, name: metadata.name });
  }
  if (request.headers.get('authorization') !== `Bearer access-${state.refreshToken}`) {
    return refused(401, 'authError');
  }
  if (!state.driveEnabled) return refused(403, 'accessNotConfigured');
  if (upload) {
    // Google takes larger files only through a resumable upload.
    if (url.searchParams.get('uploadType') !== 'resumable') return refused(400, 'uploadTooLarge');
    if (state.refusesUploads) return refused(403, 'storageQuotaExceeded');
    const session = randomUUID();
    state.uploads[session] = {
      size: Number(request.headers.get('x-upload-content-length')),
      metadata: await request.json(),
    };
    return new Response(null, {
      headers: {
        location: `${url.origin}${url.pathname}?uploadType=resumable&upload_id=${session}`,
      },
    });
  }
  if (url.pathname.endsWith('/about')) return json({ user: { emailAddress: state.email } });
  if (method === 'POST') return json({ id: addFile(state, await request.json()) });
  if (method === 'PATCH') {
    if (state.keepsFolders && state.files[id].mimeType) return refused(500, 'backendError');
    Object.assign(state.files[id], await request.json());
    return json({ id, trashed: state.files[id].trashed });
  }
  if (method === 'GET' && id) {
    const content = fs.readFileSync(contentOf(id));
    if (!state.cutsDownloads) return new Response(content);
    const cut = (controller) => controller.error(new TypeError('terminated'));
    return new Response(new ReadableStream({ pull: cut }));
  }
  if (method === 'GET') {
    const terms = url.searchParams.get('q').split(' and appProperties has ');
    const [, key, value] = /^\{ key='(.+)' and value='(.+)' \}$/.exec(terms[1]);
    const files = Object.entries(state.files)
      .filter(([, file]) => file.appProperties?.[key] === value)
      .filter(([, file]) => !file.trashed || !terms[0].includes('trashed=false'))
      .map(([found]) => ({ id: found }));
    return json({ files });
  }
  return refused(404, 'notFound');
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname === '127.0.0.1') return realFetch(request);

  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const answer =
    request.url === 'https://oauth2.googleapis.com/token'
      ? token(state, new URLSearchParams(await request.text()))
      : url.origin === 'https://www.googleapis.com'
        ? await drive(state, request.method, url, request)
        : refused(404, 'notFound');
  state.requests.push(`${request.method} ${url.origin}${url.pathname}`);
  fs.writeFileSync(stateFile, JSON.stringify(state));
  return answer;
};
