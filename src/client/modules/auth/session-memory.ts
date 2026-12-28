// Remembers on this device that someone was signed in, so the sign-in page can say why they must
// sign in again. The session cookie cannot tell: scripts cannot read it, and the browser drops it on
// time. This holds no personal data and opens nothing.
const KEY = 'was-signed-in';
// Remembers in this tab that the person signed out, so the LINE app does not sign them in again by
// itself. Opening the system from LINE anew starts without it.
const SIGNED_OUT_KEY = 'signed-out';

/** Some browsers refuse storage altogether. Then only the explanation is lost. */
function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}

export const rememberSignIn = () => {
  attempt(() => localStorage.setItem(KEY, '1'));
  attempt(() => sessionStorage.removeItem(SIGNED_OUT_KEY));
};
/** The person chose to sign out. */
export const forgetSignIn = () => {
  attempt(() => localStorage.removeItem(KEY));
  attempt(() => sessionStorage.setItem(SIGNED_OUT_KEY, '1'));
};
export const wasSignedIn = () => attempt(() => localStorage.getItem(KEY)) === '1';
export const hasSignedOut = () => attempt(() => sessionStorage.getItem(SIGNED_OUT_KEY)) === '1';
