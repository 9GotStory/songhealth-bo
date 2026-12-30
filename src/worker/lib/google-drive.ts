import { z } from 'zod';
import type { Drive, NewDriveFile } from './drive';
import { DriveUnavailable } from './drive-unavailable';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

/** How long Google has to begin an answer. */
const ANSWER_MS = 10_000;
/** The same once it has a whole file, which it then has to store. */
const STORED_MS = 30_000;
/** An access token this close to its end is not used any more. */
const TOKEN_MARGIN_MS = 60_000;

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number() });
const idSchema = z.object({ id: z.string().min(1) });
const idsSchema = z.object({ ids: z.tuple([z.string().min(1)]) });
const foundSchema = z.object({ files: z.array(idSchema) });
const trashedSchema = z.object({ trashed: z.literal(true) });
const refusalSchema = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })) }),
});

type Settings = Pick<
  Cloudflare.Env,
  'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'GOOGLE_REFRESH_TOKEN' | 'GOOGLE_DRIVE_FOLDER_ID'
>;

/** The access token of the last request, which is the same for everyone who uses the system. */
let kept: { refreshToken: string; accessToken: string; usableUntil: number } | undefined;

async function accessTokenFor(settings: Settings): Promise<string> {
  const refreshToken = settings.GOOGLE_REFRESH_TOKEN;
  if (kept?.refreshToken === refreshToken && Date.now() < kept.usableUntil) {
    return kept.accessToken;
  }
  const response = await answerWithin(ANSWER_MS, TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: settings.GOOGLE_CLIENT_ID,
      client_secret: settings.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) {
    throw new Error(`Google gave no access token (status ${response.status})`);
  }
  const { access_token: accessToken, expires_in: seconds } = tokenSchema.parse(
    await response.json(),
  );
  kept = { refreshToken, accessToken, usableUntil: Date.now() + seconds * 1000 - TOKEN_MARGIN_MS };
  return accessToken;
}

/** The time limit ends when the answer begins, because a file in it may take longer to pass on. */
async function answerWithin(ms: number, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Google did not answer in time')), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Only the code of the reason. Google's own words may name the file or the account. */
async function refusalOf(response: Response): Promise<Error> {
  const body = refusalSchema.safeParse(await response.json().catch(() => undefined));
  const reason = body.data?.error.errors[0]?.reason ?? 'no reason given';
  return new Error(`Google Drive refused (status ${response.status}, ${reason})`);
}

const asJson = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
});

/**
 * The one adapter to Google Drive, and the only code that calls Google. With the `drive.file` scope it
 * reaches only the files that this application added (docs/adr/0007).
 */
export function googleDrive(settings: Settings): Drive {
  /** Asks Drive as the owner of the account. The answer may be a refusal. */
  async function ask(url: string, { headers, ...init }: RequestInit = {}): Promise<Response> {
    const authorization = `Bearer ${await accessTokenFor(settings)}`;
    const withToken = { ...init, headers: { ...(headers as object), authorization } };
    const response = await answerWithin(ANSWER_MS, url, withToken);
    if (response.status === 401) {
      // It ended before its time, so the next request asks for another one.
      kept = undefined;
    }
    return response;
  }

  async function askForJson<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
    const response = await ask(url, init);
    if (!response.ok) {
      throw await refusalOf(response);
    }
    return schema.parse(await response.json());
  }

  async function findOrAddFolder(name: string, parent: string): Promise<string> {
    const query = new URLSearchParams({
      q: `'${parent}' in parents and name='${name}' and mimeType='${FOLDER_TYPE}' and trashed=false`,
      // Two uploads at once may each have added it. From then on both use the older one.
      orderBy: 'createdTime',
      pageSize: '1',
      fields: 'files(id)',
    });
    const { files } = await askForJson(foundSchema, `${FILES_URL}?${query}`);
    const [found] = files;
    if (found) {
      return found.id;
    }
    const folder = { name, mimeType: FOLDER_TYPE, parents: [parent] };
    const added = await askForJson(idSchema, `${FILES_URL}?fields=id`, {
      method: 'POST',
      ...asJson(folder),
    });
    return added.id;
  }

  /** Google takes a file over 5 MB only this way: first what it is, then its content. */
  async function startUpload({ id, name, folders, mimeType, sizeBytes }: NewDriveFile) {
    let parent = settings.GOOGLE_DRIVE_FOLDER_ID;
    for (const folder of folders) {
      parent = await findOrAddFolder(folder, parent);
    }
    const { headers, body } = asJson({ id, name, parents: [parent] });
    const started = await ask(`${UPLOAD_URL}?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        ...(headers as object),
        'x-upload-content-type': mimeType,
        'x-upload-content-length': String(sizeBytes),
      },
      body,
    });
    const address = started.headers.get('location');
    if (!started.ok || !address) {
      throw await refusalOf(started);
    }
    return address;
  }

  async function sendContent(address: string, { content, sizeBytes }: NewDriveFile) {
    // It fails when more or fewer bytes come than it was told, and the request to Google with it.
    const { readable, writable } = new FixedLengthStream(sizeBytes);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // How long the file takes to get here is up to the person's connection, so the time limit starts
    // after that.
    const passedOn = content.pipeTo(writable).then(() => {
      timer = setTimeout(
        () => controller.abort(new Error('Google did not say that it has the file')),
        STORED_MS,
      );
    });
    passedOn.catch(() => undefined);
    try {
      const { signal } = controller;
      const response = await fetch(address, { method: 'PUT', body: readable, signal });
      if (!response.ok) {
        throw await refusalOf(response);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    newFileId: () =>
      orUnavailable('give an id for a new file', async () => {
        const { ids } = await askForJson(idsSchema, `${FILES_URL}/generateIds?count=1`);
        return ids[0];
      }),

    upload: (file) =>
      orUnavailable('take a file', async () => sendContent(await startUpload(file), file)),

    open: (id) =>
      orUnavailable('open a file', async () => {
        const response = await ask(`${FILES_URL}/${id}?alt=media`);
        if (response.status === 404) {
          return null;
        }
        if (!response.ok) {
          throw await refusalOf(response);
        }
        return response.body;
      }),

    trash: (id) =>
      orUnavailable('move a file to the trash', async () => {
        const response = await ask(`${FILES_URL}/${id}?fields=trashed`, {
          method: 'PATCH',
          ...asJson({ trashed: true }),
        });
        if (response.status === 404) {
          return false;
        }
        if (!response.ok) {
          throw await refusalOf(response);
        }
        return trashedSchema.parse(await response.json()).trashed;
      }),
  };
}

async function orUnavailable<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    console.error(`Google Drive did not ${what}`, error);
    throw new DriveUnavailable(`Google Drive did not ${what}`);
  }
}
