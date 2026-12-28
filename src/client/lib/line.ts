// The only code that calls LIFF, the LINE SDK for web pages.

type Liff = (typeof import('./liff-sdk'))['liff'];

const TIMEOUT_MS = 15_000;

/** LINE did not answer, so nothing is known about the person. */
export class LineUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super('LINE could not be reached', options);
    this.name = 'LineUnavailableError';
  }
}

/** The person refused in LINE, or came back without finishing. */
export class LineCancelledError extends Error {
  constructor() {
    super('Sign-in was not finished in LINE');
    this.name = 'LineCancelledError';
  }
}

const RETURN_PARAMETERS = [
  'code',
  'state',
  'liffClientId',
  'liffRedirectUri',
  'error',
  'error_description',
  'liffOAuth2Error',
];

/** Whether LINE's own sign-in page has just sent the person back, with an answer in the address. */
const isBackFromLine = (query: URLSearchParams) =>
  query.has('liffClientId') || query.has('liffOAuth2Error');

/** The query of an address without what LINE added to it. */
export function withoutLineParameters(search: string): string {
  const query = new URLSearchParams(search);
  const isBack = isBackFromLine(query);
  const added = [...query.keys()].filter(
    (name) => name.startsWith('liff.') || (isBack && RETURN_PARAMETERS.includes(name)),
  );
  if (added.length === 0) {
    return search;
  }
  added.forEach((name) => query.delete(name));
  return query.size > 0 ? `?${query}` : '';
}

/** The page is open inside the LINE app, where signing in needs no button. */
export const isInLineApp = () => /\bLine\/\S+ LIFF\b/.test(navigator.userAgent);

/** The person has just been to LINE and back, and waits for the answer. */
export const hasReturnedFromLine = () =>
  isBackFromLine(new URLSearchParams(window.location.search));

/** Must wait until LIFF has started, which reads these parameters. */
function cleanAddress() {
  const { pathname, search } = window.location;
  const clean = withoutLineParameters(search);
  if (clean !== search) {
    window.history.replaceState(window.history.state, '', pathname + clean);
  }
}

/** For a page on its way to LINE. Settles only if the Back button brings the page back as it was. */
const leaving = () =>
  new Promise<never>((_, reject) => {
    window.addEventListener('pageshow', ({ persisted }) => {
      if (persisted) {
        reject(new LineCancelledError());
      }
    });
  });

/** Rejects when LIFF does not start, or takes too long to say. */
async function start(liff: Liff, liffId: string) {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('LIFF did not start in time')), TIMEOUT_MS);
  });
  try {
    await Promise.race([liff.init({ liffId }), timeout]);
  } catch (cause) {
    throw new LineUnavailableError({ cause });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Gets an ID token that tells the Worker whose LINE account this is. In an ordinary browser this first
 * leaves for LINE, and the page that opens on the way back calls it again.
 */
export async function getLineToken(
  liffId: string,
  { renew }: { /** LINE has refused the token that LIFF holds. */ renew: boolean },
): Promise<string> {
  if (new URLSearchParams(window.location.search).has('liffOAuth2Error')) {
    cleanAddress();
    throw new LineCancelledError();
  }

  const { liff } = await import('./liff-sdk');
  if (renew) {
    // Without a token, starting again makes LIFF fetch a new one in the LINE app.
    liff.logout();
  }
  await start(liff, liffId);
  cleanAddress();

  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: window.location.href });
    return leaving();
  }
  const token = liff.getIDToken();
  if (!liff.isInClient()) {
    // An ordinary browser would keep LINE's tokens, and let the next person in after a sign-out.
    liff.logout();
  }
  if (!token) {
    throw new Error('LIFF gave no ID token. The LIFF app needs the openid scope.');
  }
  return token;
}
