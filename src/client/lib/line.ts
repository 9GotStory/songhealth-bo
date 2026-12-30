// The only code that calls LIFF, the LINE SDK for web pages.
import { attempt } from './storage';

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

/** The person came back from LINE without what signing in needs. LIFF does not say why. */
export class LineReturnError extends Error {
  constructor() {
    super('The return from LINE gave no token');
    this.name = 'LineReturnError';
  }
}

/** LIFF's own mark that its detour for some Android browsers is done. */
const DETOUR_DONE = 'liffIsEscapedFromApp';

const RETURN_PARAMETERS = [
  'code',
  'state',
  'liffClientId',
  'liffRedirectUri',
  'error',
  'error_description',
  'liffOAuth2Error',
  DETOUR_DONE,
];

/** Whether LINE's own sign-in page has just sent the person back, with an answer in the address. */
const isBackFromLine = (query: URLSearchParams) =>
  query.has('liffClientId') || query.has('liffOAuth2Error');

/** The page is open inside the LINE app, where signing in needs no button. */
export const isInLineApp = () => /\bLine\/\S+ LIFF\b/.test(navigator.userAgent);

/** LIFF takes these as orders. `liff.state` makes it load another page. */
const isLiffOrder = (name: string) => name.startsWith('liff.');

type Page = { pathname: string; search: string };

/**
 * The page that was open before the person left for LINE, which may send them back to another one. In the
 * LINE app, LIFF itself opens the page that a link names.
 */
function pageBeforeLine(query: URLSearchParams): Page | null {
  const address = query.get('liffRedirectUri');
  if (address === null || isInLineApp() || !URL.canParse(address)) {
    return null;
  }
  const { origin, pathname, search } = new URL(address);
  return origin === window.location.origin ? { pathname, search } : null;
}

/** The page that an address stands for, without what LINE did to the address. */
export function pageWithoutLine({ pathname, search }: Page): Page {
  const query = new URLSearchParams(search);
  const isBack = isBackFromLine(query);
  const before = isBack ? pageBeforeLine(query) : null;
  if (before) {
    return before;
  }
  const added = [...query.keys()].filter(
    (name) => isLiffOrder(name) || (isBack && RETURN_PARAMETERS.includes(name)),
  );
  if (added.length === 0) {
    return { pathname, search };
  }
  added.forEach((name) => query.delete(name));
  return { pathname, search: query.size > 0 ? `?${query}` : '' };
}

/** The person has just been to LINE and back, and waits for the answer. */
export const hasReturnedFromLine = () =>
  isBackFromLine(new URLSearchParams(window.location.search));

// Remembers in this tab that the page left for LINE, so a page that opens without an answer can say so.
// It holds no token and no personal data. The sign-in page that opens next forgets it, as do the Back
// button that brings the old page back, and a session from another tab.
const LEFT_FOR_LINE_KEY = 'left-for-line';

const rememberTripToLine = () => attempt(() => sessionStorage.setItem(LEFT_FOR_LINE_KEY, '1'));
export const forgetTripToLine = () => attempt(() => sessionStorage.removeItem(LEFT_FOR_LINE_KEY));

/** This tab has left for LINE from an ordinary browser, and no page has dealt with it since. */
export const hasLeftForLine = () =>
  !isInLineApp() && attempt(() => sessionStorage.getItem(LEFT_FOR_LINE_KEY)) === '1';

function replaceAddress({ pathname, search }: Page) {
  window.history.replaceState(window.history.state, '', pathname + search);
}

/** Must wait until LIFF has started, which reads these parameters. */
function cleanAddress() {
  const { pathname, search } = window.location;
  const clean = pageWithoutLine({ pathname, search });
  if (clean.pathname !== pathname || clean.search !== search) {
    replaceAddress(clean);
  }
}

/**
 * Keeps LIFF on this page while it trades the answer in the address for tokens. Nothing that it leaves
 * the page for is needed to sign in.
 */
function stayOnReturn() {
  const { pathname, search } = window.location;
  const query = new URLSearchParams(search);
  // On Android, LIFF may load the page once more, or load a script that the Content-Security-Policy
  // refuses and wait for it for ever.
  query.set(DETOUR_DONE, 'true');
  if (!isInLineApp()) {
    // LIFF would store the tokens and load a page that cannot tell that the person is back.
    [...query.keys()].filter(isLiffOrder).forEach((name) => query.delete(name));
  }
  replaceAddress({ pathname, search: `?${query}` });
}

/** For a page on its way to LINE. Settles only if the Back button brings the page back as it was. */
const leaving = () =>
  new Promise<never>((_, reject) => {
    window.addEventListener('pageshow', ({ persisted }) => {
      if (persisted) {
        forgetTripToLine();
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
  const started = liff.init({ liffId });
  try {
    await Promise.race([started, timeout]);
  } catch (cause) {
    if (!liff.isInClient()) {
      // LIFF may have stored the tokens before it failed, or do so after the timeout.
      const forgetTokens = () => liff.logout();
      forgetTokens();
      void started.then(forgetTokens, forgetTokens);
      // The code in the address works once, so the next try must fetch another.
      cleanAddress();
    }
    throw new LineUnavailableError({ cause });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Gets an ID token that tells the Worker whose LINE account this is. In an ordinary browser this first
 * leaves for LINE, and the page that opens on the way back calls it again. That call never leaves.
 */
export async function getLineToken(
  liffId: string,
  { renew }: { /** LINE has refused the token that LIFF holds. */ renew: boolean },
): Promise<string> {
  if (new URLSearchParams(window.location.search).has('liffOAuth2Error')) {
    cleanAddress();
    throw new LineCancelledError();
  }

  const isBack = hasReturnedFromLine();
  if (isBack) {
    stayOnReturn();
  }
  const { liff } = await import('./liff-sdk');
  if (renew) {
    // Without a token, starting again makes LIFF fetch a new one in the LINE app.
    liff.logout();
  }
  await start(liff, liffId);
  cleanAddress();

  if (!liff.isInClient() && !isBack) {
    // A token that was here already may belong to whoever used this browser before.
    liff.logout();
  }
  if (!liff.isLoggedIn()) {
    if (isBack && !liff.isInClient()) {
      // Leaving again by itself could go round for ever.
      liff.logout();
      throw new LineReturnError();
    }
    rememberTripToLine();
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

/** Starting LIFF would take the person to LINE's own page, so it was not tried. */
export class LineWouldLeaveError extends Error {
  constructor() {
    super('LIFF holds no token and the address gives none');
    this.name = 'LineWouldLeaveError';
  }
}

/**
 * In the LINE app, LIFF needs an access token and a feature token to start. The app puts both after the
 * `#` of the first page that it opens, and LIFF then keeps them for as long as that window is open.
 * Without them `init` leaves for LINE. LIFF cannot be asked, so this reads what version 2.32.1 reads.
 */
function holdsWhatLiffNeeds(liffId: string) {
  const handedOver = new URLSearchParams(window.location.hash.slice(1));
  const storedToken = attempt(() => sessionStorage.getItem(`LIFF_STORE:${liffId}:accessToken`));
  return (
    Boolean(storedToken) || (handedOver.has('access_token') && handedOver.has('feature_token'))
  );
}

export interface LineWindow {
  /**
   * Opens an address of this system in the phone's own browser. An iPhone may refuse unless a tap calls
   * this directly. On Android LIFF hands the address to the LINE app, and what that refuses reaches the
   * page only as an `unhandledrejection`.
   */
  openOutside: (path: string) => void;
  /** Why LIFF did not start. On Android nothing opens then. */
  failure?: unknown;
}

/** Starts LIFF for someone who is signed in already, and never leaves the page for it. */
export async function startLineWindow(liffId: string): Promise<LineWindow> {
  const { liff } = await import('./liff-sdk');
  const openOutside = (path: string) =>
    liff.openWindow({ url: new URL(path, window.location.origin).href, external: true });
  if (isInLineApp() && !holdsWhatLiffNeeds(liffId)) {
    return { openOutside, failure: new LineWouldLeaveError() };
  }
  try {
    await start(liff, liffId);
    return { openOutside };
  } catch (failure) {
    return { openOutside, failure };
  }
}
