import { env } from 'cloudflare:workers';
import { vi } from 'vitest';
import type { LineBinding } from '../modules/auth/repository';

export const LINE_CHANNEL_ID = '1234567890';

/** Bindings of an environment that signs in with LINE. */
export const lineEnv: Cloudflare.Env = { ...env, LINE_LOGIN_CHANNEL_ID: LINE_CHANNEL_ID };

interface Issued {
  userId: string;
  /** `null` when the channel may not read profiles. */
  displayName?: string | null;
  channelId?: string;
  expired?: boolean;
}

const refusal = (description: string) =>
  Response.json({ error: 'invalid_request', error_description: description }, { status: 400 });

/**
 * Stands in for LINE where requests leave the Worker, and refuses tokens in the order and words of the
 * real one. Each key of `issued` is an ID token that LINE gave out.
 */
export function fakeLine(issued: Record<string, Issued>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (`${request.method} ${request.url}` !== 'POST https://api.line.me/oauth2/v2.1/verify') {
      throw new Error(`Unexpected request to ${request.method} ${request.url}`);
    }
    const form = new URLSearchParams(await request.text());
    const token = issued[form.get('id_token') ?? ''];
    if (!token) {
      return refusal('Invalid IdToken.');
    }
    const {
      userId,
      displayName = 'ชื่อใน LINE',
      channelId = LINE_CHANNEL_ID,
      expired = false,
    } = token;
    if (form.get('client_id') !== channelId) {
      return refusal('Invalid IdToken Audience.');
    }
    if (expired) {
      return refusal('IdToken expired.');
    }
    return Response.json({
      iss: 'https://access.line.me',
      sub: userId,
      aud: channelId,
      exp: 1_800_003_600,
      iat: 1_800_000_000,
      amr: ['linesso'],
      ...(displayName !== null && { name: displayName }),
    });
  });
}

let added = 0;

interface NewBinding {
  lineUserId: string;
  staffId?: number | null;
  status: LineBinding['status'];
  requestedAt?: string;
  displayName?: string;
  /** What the admin wrote when they decided. */
  note?: string;
  /** As the owner of the account typed it. */
  enteredCode?: string;
}

/** Adds one LINE Binding directly to D1, as a Binding Request and its review would leave it. Returns its id. */
export async function addLineBinding({
  lineUserId,
  staffId = null,
  status,
  requestedAt = '2027-01-01T00:00:00.000Z',
  displayName = '',
  note = '',
  enteredCode = 'TEST',
}: NewBinding): Promise<number> {
  added += 1;
  const id = await env.DB.prepare(
    `INSERT INTO line_bindings
       (staff_id, entered_staff_code, line_user_id, status, request_id, requested_at, line_display_name, review_note)
     VALUES (?1, ?8, ?2, ?3, ?4, ?5, ?6, ?7)
     RETURNING id`,
  )
    .bind(
      staffId,
      lineUserId,
      status,
      `test-request-${added}`,
      requestedAt,
      displayName,
      note,
      enteredCode,
    )
    .first<number>('id');
  if (id === null) {
    throw new Error('Failed to add a LINE Binding');
  }
  return id;
}
