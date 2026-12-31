import { vi } from 'vitest';

/** What the fake LIFF SDK knows. A test sets it up through `openedInLine` and the like. */
const state = {
  inClient: false,
  /** The ID token that LIFF holds. `null` when it holds none. */
  idToken: null as string | null,
  /** What LINE gives for the code in the address. `null` when LIFF cannot ask for it. */
  tokenForCode: null as string | null,
  /** Loads the page again, at the address that the window has by then. */
  reload: () => {},
  init: async (): Promise<void> => {},
  hasStarted: false,
};

const leaves = () => new Promise<never>(() => {});

/** Stands in for the LIFF SDK. A test file puts it in place with `vi.mock('@/lib/liff-sdk', ...)`. */
export const liff = {
  init: vi.fn<(config: { liffId: string }) => Promise<void>>(async ({ liffId }) => {
    const query = new URLSearchParams(window.location.search);
    await state.init();
    if (query.has('code') && state.idToken === null) {
      state.idToken = state.tokenForCode;
    }
    const handedOver = new URLSearchParams(window.location.hash.slice(1));
    if (state.inClient && handedOver.has('access_token') && handedOver.has('feature_token')) {
      state.idToken = handedOver.get('id_token');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (state.inClient && state.idToken !== null) {
      sessionStorage.setItem(`LIFF_STORE:${liffId}:accessToken`, '"access"');
    }
    // `init` keeps the token, then loads the page that `liff.state` names, and never ends.
    const page = query.get('liff.state');
    if (page !== null) {
      window.history.replaceState(null, '', new URL(page, window.location.origin));
      state.reload();
      await leaves();
    }
    // In some Android browsers, `init` of someone back from LINE never ends without this parameter.
    if (query.has('liffClientId') && !query.has('liffIsEscapedFromApp')) {
      await leaves();
    }
    // In the LINE app, `init` itself takes someone without a token to LINE and back.
    if (state.inClient && state.idToken === null) {
      await leaves();
    }
    state.hasStarted = true;
  }),
  isInClient: () => state.inClient,
  isLoggedIn: () => state.idToken !== null,
  getIDToken: () => state.idToken,
  openWindow: vi.fn<(params: { url: string; external?: boolean }) => void>(() => {
    if (!state.hasStarted) {
      throw new Error('LIFF has not started');
    }
  }),
  login: vi.fn<(config: { redirectUri: string }) => void>(),
  logout: vi.fn(() => {
    state.idToken = null;
  }),
};

const LINE_APPS = {
  android: 'Mozilla/5.0 (Linux; Android 16) Mobile Safari/537.36 Line/15.21.0 LIFF',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari Line/15.21.0 LIFF',
};
type Phone = keyof typeof LINE_APPS;

/** The page is open inside the LINE app, where LIFF gets a token without asking. */
export function openedInLine(idToken: string, phone: Phone = 'android') {
  state.inClient = true;
  state.idToken = idToken;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(LINE_APPS[phone]);
}

/**
 * The LINE app has just opened the page at `path`. It hands the tokens over in the address, and LIFF
 * holds nothing yet. Without them, starting LIFF would take the person to LINE and back.
 */
export function openedByLine(
  path: string,
  { handsOver = true, phone = 'android' }: { handsOver?: boolean; phone?: Phone } = {},
) {
  state.inClient = true;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(LINE_APPS[phone]);
  const tokens = '#access_token=secret-access&feature_token=secret-feature&id_token=secret-id';
  window.history.replaceState(null, '', path + (handsOver ? tokens : ''));
}

/**
 * The page is open in an ordinary browser, back from LINE's own sign-in page. `null` when LIFF has lost
 * what it needs to get the token. `path` is the page that was open before.
 */
export function backFromLine(
  idToken: string | null,
  path = '/',
  {
    address = path,
  }: { /** Where LINE sends the person, before it adds the answer. */ address?: string } = {},
) {
  state.tokenForCode = idToken;
  const query = new URLSearchParams({
    code: 'one-time',
    state: 'abc',
    liffClientId: '1234567890',
    liffRedirectUri: window.location.origin + path,
  });
  window.history.replaceState(null, '', `${address}${address.includes('?') ? '&' : '?'}${query}`);
}

/** The page is open in an ordinary browser that still holds the token of whoever used it before. */
export function openedAfterSomeoneElse(idToken: string) {
  state.idToken = idToken;
}

/** Back from LINE, after the person refused to let this system use their LINE account. */
export function refusedInLine() {
  window.history.replaceState(
    null,
    '',
    '/?error=ACCESS_DENIED&error_description=denied&state=abc&liffOAuth2Error=true',
  );
}

export function whenLiffStarts(init: () => Promise<void>) {
  state.init = init;
}

/** What a browser does when LIFF loads another page, or the same one again. */
export function whenPageReloads(reload: () => void) {
  state.reload = reload;
}

export function resetLiff() {
  Object.assign(state, {
    inClient: false,
    idToken: null,
    tokenForCode: null,
    reload: () => {},
    init: async () => {},
    hasStarted: false,
  });
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
}
