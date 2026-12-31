import { limitPerAddress } from '../../lib/rate-limit';

export const limitSignIn = limitPerAddress(
  (env) => env.SIGN_IN_LIMITER,
  'Too many sign-in requests from this address',
);
