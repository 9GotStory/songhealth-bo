import { vi } from 'vitest';

/** What the fake LIFF SDK knows. A test sets it up through `openedInLine` and the like. */
const state = {
  inClient: false,
  /** The ID token that LIFF holds. `null` when it holds none. */
  idToken: null as string | null,
  init: async (): Promise<void> => {},
};

const leaves = () => new Promise<never>(() => {});

/** Stands in for the LIFF SDK. A test file puts it in place with `vi.mock('@/lib/liff-sdk', ...)`. */
export const liff = {
  init: vi.fn<(config: { liffId: string }) => Promise<void>>(async () => {
    const query = new URLSearchParams(window.location.search);
    await state.init();
    // In some Android browsers, `init` of someone back from LINE never ends without this parameter.
    if (query.has('liffClientId') && !query.has('liffIsEscapedFromApp')) {
      await leaves();
    }
    // In the LINE app, `init` itself takes someone without a token to LINE and back.
    if (state.inClient && state.idToken === null) {
      await leaves();
    }
  }),
  isInClient: () => state.inClient,
  isLoggedIn: () => state.idToken !== null,
  getIDToken: () => state.idToken,
  login: vi.fn<(config: { redirectUri: string }) => void>(),
  logout: vi.fn(() => {
    state.idToken = null;
  }),
};

const LINE_APP = 'Mozilla/5.0 (Linux; Android 16) Mobile Safari/537.36 Line/15.21.0 LIFF';

/** The page is open inside the LINE app, where LIFF gets a token without asking. */
export function openedInLine(idToken: string) {
  state.inClient = true;
  state.idToken = idToken;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(LINE_APP);
}

/** The page is open in an ordinary browser, back from LINE's own sign-in page. */
export function backFromLine(idToken: string, path = '/') {
  state.idToken = idToken;
  const query = 'code=one-time&state=abc&liffClientId=1234567890&liffRedirectUri=https%3A%2F%2Fx';
  window.history.replaceState(null, '', `${path}${path.includes('?') ? '&' : '?'}${query}`);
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

export function resetLiff() {
  Object.assign(state, { inClient: false, idToken: null, init: async () => {} });
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
}
