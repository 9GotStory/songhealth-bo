import { openTrialResponseSchema } from '@shared/schemas/open-trial';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { addAttachment } from '../../test/attachments';
import { errorCodeOf, get, signInAs } from '../../test/client';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

const PRIVATE = '/api/open-trial/files';
const PUBLIC = '/api/open-trial/public-files';

const OFFICE = 'application/vnd.openxmlformats-officedocument';
const FILES = [
  { kind: 'pdf', name: 'ไฟล์ทดลอง.pdf', type: 'application/pdf', start: '%PDF-' },
  {
    kind: 'word',
    name: 'ไฟล์ทดลอง.docx',
    type: `${OFFICE}.wordprocessingml.document`,
    start: 'PK\x03\x04',
  },
  {
    kind: 'excel',
    name: 'ไฟล์ทดลอง.xlsx',
    type: `${OFFICE}.spreadsheetml.sheet`,
    start: 'PK\x03\x04',
  },
  {
    kind: 'powerpoint',
    name: 'ไฟล์ทดลอง.pptx',
    type: `${OFFICE}.presentationml.presentation`,
    start: 'PK\x03\x04',
  },
];

const signedIn = async () => signInAs(await addStaff());

/** Every header but those that tell one file from another. */
function commonHeaders({ headers }: Response) {
  const common = new Headers(headers);
  ['content-type', 'content-disposition', 'content-length'].forEach((name) => common.delete(name));
  return Object.fromEntries(common);
}

it('lists the four files for whoever is signed in', async () => {
  const response = await get('/api/open-trial', await signedIn());

  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  expect(openTrialResponseSchema.parse(body)).toEqual(body);
  expect(body).toEqual({ files: FILES.map(({ kind, name }) => ({ kind, fileName: name })) });
});

describe.each([
  ['with a session', PRIVATE, signedIn],
  ['without one', PUBLIC, async () => ''],
])('a file that opens %s', (_, address, cookie) => {
  it.each(FILES)('is the $kind file, to download', async ({ kind, name, type, start }) => {
    const response = await get(`${address}/${kind}`, await cookie());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(type);
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    );
    const content = new TextDecoder().decode(await response.arrayBuffer());
    expect(content.startsWith(start)).toBe(true);
  });

  it('is one of the four and nothing else', async () => {
    for (const other of ['image', '1', 'pdf.pdf', '..%2Fpdf', 'constructor']) {
      expect((await get(`${address}/${other}`, await cookie())).status, other).toBe(400);
    }
  });
});

it('sends a file with the headers of an Attachment', async () => {
  const staffId = await addStaff();
  const cookie = await signInAs(staffId);
  const taskId = await addTask({ startDate: '2026-12-30', createdBy: staffId });
  const driveFileId = 'sample-document';
  const id = await addAttachment({ taskId, uploadedBy: staffId, driveFileId });
  const attachment = await get(`/api/tasks/${taskId}/attachments/${id}`, cookie);
  expect(attachment.status).toBe(200);

  for (const address of [`${PRIVATE}/pdf`, `${PUBLIC}/pdf`]) {
    expect(commonHeaders(await get(address, cookie)), address).toEqual(commonHeaders(attachment));
  }
});

it('keeps the address that needs a session closed without one', async () => {
  const response = await get(`${PRIVATE}/pdf`);
  expect(response.status).toBe(401);
  expect(await errorCodeOf(response)).toBe('UNAUTHENTICATED');
});

it('opens the public address with what LIFF adds to it on an iPhone', async () => {
  const response = await get(`${PUBLIC}/pdf?is_liff_external_open_window=true`);
  expect(response.status).toBe(200);
});

it('works on Staging', async () => {
  const bindings = { ...env, APP_ENV: 'staging' };
  expect((await get('/api/open-trial', await signedIn(), bindings)).status).toBe(200);
  expect((await get(`${PUBLIC}/pdf`, '', bindings)).status).toBe(200);
});

// Only the names of Staging and of a developer's machine open it, so a misspelled one keeps it closed.
it.each(['production', 'Staging', ''])(
  'does not exist when the environment is "%s"',
  async (APP_ENV) => {
    const bindings = { ...env, APP_ENV };
    const cookie = await signedIn();

    for (const path of ['/api/open-trial', `${PRIVATE}/pdf`, `${PUBLIC}/pdf`, `${PUBLIC}/image`]) {
      const response = await get(path, cookie, bindings);
      expect(response.status, path).toBe(404);
      expect(await errorCodeOf(response), path).toBe('NOT_FOUND');
    }
  },
);
