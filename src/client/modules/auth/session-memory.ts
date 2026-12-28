// Remembers on this device that someone was signed in, so the sign-in page can say why they must
// sign in again. The session cookie cannot tell: scripts cannot read it, and the browser drops it on
// time. This holds no personal data and opens nothing.
const KEY = 'was-signed-in';

/** Some browsers refuse storage altogether. Then only the explanation is lost. */
function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}

export const rememberSignIn = () => attempt(() => localStorage.setItem(KEY, '1'));
export const forgetSignIn = () => attempt(() => localStorage.removeItem(KEY));
export const wasSignedIn = () => attempt(() => localStorage.getItem(KEY)) === '1';
