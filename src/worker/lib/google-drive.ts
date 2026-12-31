import { z } from 'zod';
import type { Drive, NewDriveFile } from './drive';
import { DriveUnavailable } from './drive-unavailable';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

/** How long Google has for an answer that is not a file. */
const ANSWER_MS = 10_000;
/** How long it has to take the next part of a file, and to say that it has all of it. */
const UPLOAD_STEP_MS = 30_000;
/** An access token this close to its end is not used any more. */
const TOKEN_MARGIN_MS = 60_000;

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number() });
const idSchema = z.object({ id: z.string().min(1) });
const idsSchema = z.object({ ids: z.tuple([z.string().min(1)]) });
const foundSchema = z.object({ files: z.array(idSchema) });
const trashedSchema = z.object({ trashed: z.boolean() });
const refusalSchema = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })) }),
});

type Settings = Pick<
  Cloudflare.Env,
  'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'GOOGLE_REFRESH_TOKEN' | 'GOOGLE_DRIVE_FOLDER_ID'
>;

/** The access token of the last request, which is the same for everyone who uses the system. */
let currentToken: { refreshToken: string; accessToken: string; usableUntil: number } | undefined;

async function accessTokenFor(settings: Settings): Promise<string> {
  const refreshToken = settings.GOOGLE_REFRESH_TOKEN;
  if (currentToken?.refreshToken === refreshToken && Date.now() < currentToken.usableUntil) {
    return currentToken.accessToken;
  }
  const request = {
    method: 'POST',
    body: new URLSearchParams({
      client_id: settings.GOOGLE_CLIENT_ID,
      client_secret: settings.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  };
  const { access_token: accessToken, expires_in: seconds } = await ask(
    TOKEN_URL,
    request,
    async (response) => {
      if (!response.ok) {
        throw new Error(`Google gave no access token (status ${response.status})`);
      }
      return tokenSchema.parse(await response.json());
    },
  );
  currentToken = {
    refreshToken,
    accessToken,
    usableUntil: Date.now() + seconds * 1000 - TOKEN_MARGIN_MS,
  };
  return accessToken;
}

/** The time limit covers `read` too, which takes from the answer what it needs. */
async function ask<Result>(
  url: string,
  init: RequestInit,
  read: (response: Response) => Result | Promise<Result>,
): Promise<Result> {
  const limit = timeLimit(ANSWER_MS);
  limit.start();
  try {
    return await read(await fetch(url, { ...init, signal: limit.signal }));
  } finally {
    limit.stop();
  }
}

/** Gives up through `signal` when the time runs out between `start` and `stop`. */
function timeLimit(ms: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    timer = setTimeout(() => controller.abort(new Error('Google did not answer in time')), ms);
  };
  return { signal: controller.signal, start, stop: () => clearTimeout(timer) };
}

/** Only the code of the reason. Google's own words may name the file or the account. */
async function refusalOf(response: Response): Promise<Error> {
  const body = refusalSchema.safeParse(await response.json().catch(() => undefined));
  const reason = body.data?.error.errors[0]?.reason ?? 'no reason given';
  return new Error(`Google Drive refused (status ${response.status}, ${reason})`);
}

const readTrashed = async (response: Response) =>
  trashedSchema.parse(await response.json()).trashed;

const asJson = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
});

/**
 * The one adapter to Google Drive, and the only code that calls Google. With the `drive.file` scope it
 * reaches only the files that this application added (docs/adr/0007).
 */
export function googleDrive(settings: Settings): Drive {
  /** Asks Drive as the owner of the account. `read` may get a refusal. */
  async function askDrive<Result>(
    url: string,
    { headers, ...init }: RequestInit,
    read: (response: Response) => Result | Promise<Result>,
  ): Promise<Result> {
    const authorization = `Bearer ${await accessTokenFor(settings)}`;
    const withToken = { ...init, headers: { ...(headers as object), authorization } };
    return ask(url, withToken, (response) => {
      if (response.status === 401) {
        // It ended before its time, so the next request asks for another one.
        currentToken = undefined;
      }
      return read(response);
    });
  }

  const askForJson = <T>(schema: z.ZodType<T>, url: string, init: RequestInit = {}): Promise<T> =>
    askDrive(url, init, async (response) => {
      if (!response.ok) {
        throw await refusalOf(response);
      }
      return schema.parse(await response.json());
    });

  /** `null` when there is no such file. */
  const askAboutFile = <Result>(
    path: string,
    init: RequestInit,
    read: (response: Response) => Result | Promise<Result>,
  ): Promise<Result | null> =>
    askDrive(`${FILES_URL}/${path}`, init, async (response) => {
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw await refusalOf(response);
      }
      return read(response);
    });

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
    const request = {
      method: 'POST',
      headers: {
        ...(headers as object),
        'x-upload-content-type': mimeType,
        'x-upload-content-length': String(sizeBytes),
      },
      body,
    };
    return askDrive(`${UPLOAD_URL}?uploadType=resumable&fields=id`, request, async (started) => {
      const address = started.headers.get('location');
      if (!started.ok || !address) {
        throw await refusalOf(started);
      }
      return address;
    });
  }

  async function sendContent(address: string, { content, sizeBytes }: NewDriveFile) {
    // It fails when more or fewer bytes come than it was told, and the request to Google with it.
    const { readable, writable } = new FixedLengthStream(sizeBytes);
    const writer = writable.getWriter();
    // Google has a limit for each part. How long the parts take to get here is up to the person's
    // connection, so no time counts while one is awaited.
    const limit = timeLimit(UPLOAD_STEP_MS);
    const passOn = async () => {
      for await (const part of content) {
        limit.start();
        await writer.write(part);
        limit.stop();
      }
      limit.start();
      await writer.close();
    };
    try {
      await Promise.all([
        passOn().catch(async (error: unknown) => {
          await writer.abort(error);
          throw error;
        }),
        fetch(address, { method: 'PUT', body: readable, signal: limit.signal }).then(
          async (response) => {
            if (!response.ok) {
              throw await refusalOf(response);
            }
          },
        ),
      ]);
    } catch (error) {
      // Whichever failed first, the other one has nothing left to do.
      writer.abort(error).catch(() => undefined);
      throw error;
    } finally {
      limit.stop();
    }
  }

  /** Returns `false` when there is no such file. */
  async function setTrashed(id: string, trashed: boolean): Promise<boolean> {
    const request = { method: 'PATCH', ...asJson({ trashed }) };
    const isTrashed = await askAboutFile(`${id}?fields=trashed`, request, readTrashed);
    if (isTrashed === !trashed) {
      throw new Error('Google Drive left the file where it was');
    }
    return isTrashed !== null;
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
        // Its content may still come when it is in the trash, so this is asked first.
        const isTrashed = await askAboutFile(`${id}?fields=trashed`, {}, readTrashed);
        // Only the start of the answer has a time limit. The file may take longer to pass on.
        return isTrashed === false
          ? askAboutFile(`${id}?alt=media`, {}, (response) => response.body)
          : null;
      }),

    trash: (id) => orUnavailable('move a file to the trash', () => setTrashed(id, true)),

    untrash: (id) => orUnavailable('take a file out of the trash', () => setTrashed(id, false)),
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
