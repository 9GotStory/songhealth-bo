import { env } from 'cloudflare:workers';
import { vi } from 'vitest';

const FOLDER_TYPE = 'application/vnd.google-apps.folder';

export const ROOT_FOLDER = 'drive-root-folder';

interface DriveFile {
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  content?: Uint8Array<ArrayBuffer>;
}

/** What goes wrong. Nothing does unless a test says so. */
type Trouble =
  /** The refresh token no longer works. */
  | 'refusesToken'
  /** An access token stopped working before its time. */
  | 'refusesAccess'
  /** The connection drops while the file is being sent. */
  | 'cutsUpload'
  /** Google takes the start of the file and then no more. */
  | 'stallsUpload'
  /** An answer begins and never ends. */
  | 'stallsAnswer'
  /** The whole file arrives, and Google never says so. */
  | 'keepsQuietAfterUpload'
  /** No file goes to the trash. */
  | 'refusesTrash'
  /** No file comes back from the trash. */
  | 'refusesUntrash'
  /** It answers as if all went well, and the file is still in the trash. */
  | 'leavesInTrash'
  /** Nothing is answered at all. */
  | 'isSilent';

export interface FakeGoogle {
  /** Bindings of an environment that keeps its files in this Google account. */
  bindings: Cloudflare.Env;
  files: Map<string, DriveFile>;
  /** Every request that reached Google, as in `GET /drive/v3/files`. */
  requests: string[];
  trouble?: Trouble;
  /** Runs once a whole file has arrived, before Google says so. */
  onUpload?: () => Promise<void>;
  /** Runs when a file is about to go to the trash. */
  beforeTrash?: () => Promise<void>;
  /** Runs once a file is in the trash, before Google says so. */
  onTrash?: () => Promise<void>;
  /** Runs once a file is out of the trash, before Google says so. */
  onUntrash?: () => Promise<void>;
  /** Everything that must never leave the Worker. */
  secrets: () => string[];
  /** Files that are no folder and not in the trash, by their path. */
  paths: () => string[];
}

let accounts = 0;

const refusal = (status: number, reason: string) =>
  Response.json(
    { error: { code: status, errors: [{ reason }], message: `Refused: ${reason}` } },
    { status },
  );

/** Never answers, and fails as `fetch` does when the one who asks gives up. */
const silence = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

/**
 * Stands in for one Google account where requests leave the Worker. It answers as Google does, and
 * refuses a request that the real one would.
 */
export function fakeGoogle({ appEnv = 'staging' }: { appEnv?: string } = {}): FakeGoogle {
  accounts += 1;
  const name = `google-${accounts}`;
  const accessToken = `${name}-access-token`;
  const uploads = new Map<string, { id: string; size: number; file: DriveFile }>();
  const ids = new Set<string>();
  let given = 0;

  const google: FakeGoogle = {
    bindings: {
      ...env,
      APP_ENV: appEnv,
      GOOGLE_CLIENT_ID: `${name}-client-id`,
      GOOGLE_CLIENT_SECRET: `${name}-client-secret`,
      GOOGLE_REFRESH_TOKEN: `${name}-refresh-token`,
      GOOGLE_DRIVE_FOLDER_ID: ROOT_FOLDER,
    },
    files: new Map(),
    requests: [],
    secrets: () => [name, ROOT_FOLDER, 'googleapis.com', ...ids],
    paths: () =>
      [...google.files.values()]
        .filter((file) => file.content && !file.trashed)
        .map((file) => pathOf(file)),
  };
  const pathOf = ({ name: own, parents: [parent = ''] }: DriveFile): string => {
    const folder = google.files.get(parent);
    return folder ? `${pathOf(folder)}/${own}` : own;
  };
  const newId = () => {
    const id = `${name}-file-${(given += 1)}`;
    ids.add(id);
    return id;
  };

  async function token(request: Request) {
    const form = new URLSearchParams(await request.text());
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = google.bindings;
    if (
      google.trouble === 'refusesToken' ||
      form.get('grant_type') !== 'refresh_token' ||
      form.get('client_id') !== GOOGLE_CLIENT_ID ||
      form.get('client_secret') !== GOOGLE_CLIENT_SECRET ||
      form.get('refresh_token') !== GOOGLE_REFRESH_TOKEN
    ) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    return Response.json({ access_token: accessToken, expires_in: 3599, token_type: 'Bearer' });
  }

  async function startUpload(request: Request, url: URL) {
    const { id, ...metadata } = await request.json<{
      id: string;
      name: string;
      parents: string[];
    }>();
    if (url.searchParams.get('uploadType') !== 'resumable' || !ids.has(id)) {
      return refusal(400, 'badRequest');
    }
    const session = crypto.randomUUID();
    uploads.set(session, {
      id,
      size: Number(request.headers.get('x-upload-content-length')),
      file: {
        ...metadata,
        mimeType: request.headers.get('x-upload-content-type') ?? '',
        trashed: false,
      },
    });
    url.searchParams.set('upload_id', session);
    return new Response(null, { headers: { location: url.href } });
  }

  async function takeUpload(request: Request, session: string) {
    const upload = uploads.get(session);
    if (!upload) {
      return refusal(404, 'notFound');
    }
    if (google.trouble === 'cutsUpload') {
      await request.body?.getReader().read();
      throw new TypeError('Network connection lost.');
    }
    if (google.trouble === 'stallsUpload') {
      return silence(request.signal);
    }
    const content = new Uint8Array(await request.arrayBuffer());
    if (content.length !== upload.size) {
      return refusal(400, 'badContent');
    }
    google.files.set(upload.id, { ...upload.file, content });
    await google.onUpload?.();
    return google.trouble === 'keepsQuietAfterUpload'
      ? silence(request.signal)
      : Response.json({ id: upload.id });
  }

  /** Understands the one question that the Worker asks. */
  function find(query: string) {
    const [, parent, wanted, mimeType] =
      /^'(.+)' in parents and name='(.+)' and mimeType='(.+)' and trashed=false$/.exec(query) ?? [];
    if (!parent) {
      return refusal(400, 'invalid');
    }
    if (parent !== ROOT_FOLDER && !google.files.has(parent)) {
      return refusal(404, 'notFound');
    }
    const files = [...google.files]
      .filter(([, file]) => file.parents.includes(parent) && file.name === wanted)
      .filter(([, file]) => file.mimeType === mimeType && !file.trashed);
    return Response.json({ files: files.map(([id]) => ({ id })) });
  }

  async function drive(request: Request, url: URL) {
    if (
      google.trouble === 'refusesAccess' ||
      request.headers.get('authorization') !== `Bearer ${accessToken}`
    ) {
      return refusal(401, 'authError');
    }
    const [, id = ''] = url.pathname.split('/files/');
    const file = google.files.get(id);
    switch (`${request.method} ${url.pathname.replace(id || '?', ':id')}`) {
      case 'POST /upload/drive/v3/files':
        return startUpload(request, url);
      case 'GET /drive/v3/files':
        return find(url.searchParams.get('q') ?? '');
      case 'POST /drive/v3/files': {
        const folder = await request.json<Omit<DriveFile, 'trashed'>>();
        if (folder.mimeType !== FOLDER_TYPE) {
          return refusal(400, 'badRequest');
        }
        const added = newId();
        google.files.set(added, { ...folder, trashed: false });
        return Response.json({ id: added });
      }
      case 'PATCH /drive/v3/files/:id': {
        if (!file) {
          return refusal(404, 'notFound');
        }
        const change = await request.json<Partial<DriveFile>>();
        if (google.trouble === (change.trashed ? 'refusesTrash' : 'refusesUntrash')) {
          return refusal(500, 'internalError');
        }
        if (google.trouble === 'leavesInTrash') {
          return Response.json({ id, trashed: true });
        }
        if (change.trashed) {
          await google.beforeTrash?.();
        }
        Object.assign(file, change);
        const answer = Response.json({ id, trashed: file.trashed });
        await (change.trashed ? google.onTrash : google.onUntrash)?.();
        return answer;
      }
      case 'GET /drive/v3/files/:id':
        if (id === 'generateIds') {
          return Response.json({ ids: [newId()] });
        }
        if (!file) {
          return refusal(404, 'notFound');
        }
        // It hands out the content of a file in the trash too, and only this tells that it is there.
        return file.content && url.searchParams.get('alt') === 'media'
          ? new Response(file.content, { headers: { 'content-type': file.mimeType } })
          : Response.json({ id, trashed: file.trashed });
      default:
        return refusal(404, 'notFound');
    }
  }

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    google.requests.push(`${request.method} ${url.pathname}`);
    if (google.trouble === 'isSilent') {
      return silence(request.signal);
    }
    if (google.trouble === 'stallsAnswer') {
      // `fetch` ends the body of its answer too when the one who asks gives up.
      const body = new ReadableStream({
        start: (controller) =>
          request.signal.addEventListener('abort', () => controller.error(request.signal.reason)),
      });
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }
    if (request.url === 'https://oauth2.googleapis.com/token') {
      return token(request);
    }
    if (url.origin !== 'https://www.googleapis.com') {
      throw new Error(`Unexpected request to ${request.method} ${request.url}`);
    }
    const session = url.searchParams.get('upload_id');
    return session ? takeUpload(request, session) : drive(request, url);
  });
  return google;
}

/** For a test in which something is meant to go wrong. */
export const silenceErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

/** Runs `attempt` with every time limit at its end from the start. */
export async function inNoTime<Result>(attempt: () => Promise<Result>) {
  const { setTimeout } = globalThis;
  const hurry = vi
    .spyOn(globalThis, 'setTimeout')
    .mockImplementation(((run: () => void) => setTimeout(run, 20)) as typeof setTimeout);
  try {
    return await attempt();
  } finally {
    hurry.mockRestore();
  }
}
