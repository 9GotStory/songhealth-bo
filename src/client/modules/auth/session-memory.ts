import { forgetTripToLine } from '@/lib/line';
import { attempt } from '@/lib/storage';

// Remembers on this device that someone was signed in, so the sign-in page can say why they must
// sign in again. The session cookie cannot tell: scripts cannot read it, and the browser drops it on
// time. This holds no personal data and opens nothing.
const WAS_SIGNED_IN_KEY = 'was-signed-in';
// Remembers in this tab that the person signed out, so the LINE app does not sign them in again by
// itself. Opening the system from LINE anew starts without it.
const SIGNED_OUT_KEY = 'signed-out';

// Without storage, the explanation is lost, and the LINE app signs people in again by itself even after
// they sign out.

export const rememberSignIn = () => {
  attempt(() => localStorage.setItem(WAS_SIGNED_IN_KEY, '1'));
  attempt(() => sessionStorage.removeItem(SIGNED_OUT_KEY));
  // Another tab may have finished what this one left for.
  forgetTripToLine();
};
export const rememberSignOut = () => {
  attempt(() => localStorage.removeItem(WAS_SIGNED_IN_KEY));
  attempt(() => sessionStorage.setItem(SIGNED_OUT_KEY, '1'));
};
export const wasSignedIn = () => attempt(() => localStorage.getItem(WAS_SIGNED_IN_KEY)) === '1';
export const hasSignedOut = () => attempt(() => sessionStorage.getItem(SIGNED_OUT_KEY)) === '1';
