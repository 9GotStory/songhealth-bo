import { z } from 'zod';

const VERIFY_URL = 'https://api.line.me/oauth2/v2.1/verify';
const TIMEOUT_MS = 10_000;

/** The part of LINE's answer that this system uses. */
const verifiedTokenSchema = z.object({
  sub: z.string().min(1),
  /** Left out when the channel may not read profiles. */
  name: z.string().default(''),
});

export interface LineAccount {
  userId: string;
  displayName: string;
}

export type LineTokenCheck =
  | { result: 'verified'; account: LineAccount }
  /** Expired, issued for another channel, or not a token of LINE at all. */
  | { result: 'rejected' }
  /** LINE did not say, so nothing is known about the person. */
  | { result: 'unavailable' };

/**
 * Asks LINE whose ID token this is. LINE itself checks that the token was issued for `channelId` and
 * has not expired. This file is the only code that calls LINE.
 */
export async function verifyLineToken(idToken: string, channelId: string): Promise<LineTokenCheck> {
  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 400) {
      return { result: 'rejected' };
    }
    if (!response.ok) {
      throw new Error(`LINE answered with status ${response.status}`);
    }
    const { sub, name } = verifiedTokenSchema.parse(await response.json());
    return { result: 'verified', account: { userId: sub, displayName: name } };
  } catch (error) {
    console.error('LINE could not verify a token', error);
    return { result: 'unavailable' };
  }
}
