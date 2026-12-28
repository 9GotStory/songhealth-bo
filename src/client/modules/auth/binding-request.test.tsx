import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import {
  errorAnswer,
  fakeApi,
  noConnection,
  ordinaryStaff,
  signedInAs,
  signInRequired,
} from '@/test/api';
import { liff, openedInLine, resetLiff } from '@/test/liff';
import { renderWithProviders } from '@/test/render';

vi.mock('@/lib/liff-sdk', async () => ({ liff: (await import('@/test/liff')).liff }));

beforeEach(() => {
  vi.stubEnv('DEV', false);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetLiff();
  localStorage.clear();
  sessionStorage.clear();
});

const SIGN_IN = 'POST /api/auth/line/sign-in';
const SEND = 'POST /api/auth/line/binding-requests';
const WITHDRAW = 'POST /api/auth/line/binding-requests/withdraw';

const answer = (body: object) => () => Response.json(body);

/** Opens the system in the LINE app, for someone whose LINE account is in this state. */
function openAs(state: object) {
  openedInLine('token');
  const api = fakeApi({
    'GET /api/auth/session': signInRequired,
    'GET /api/auth/line': answer({ liffId: '1234567890-Test' }),
    [SIGN_IN]: answer(state),
  });
  /** Everything sent to one address, in order. */
  const sentTo = (address: string, reply: () => Response | Promise<Response>) => {
    const sent: unknown[] = [];
    api[address] = (body) => {
      sent.push(body);
      return reply();
    };
    return sent;
  };
  renderWithProviders(<App />, ['/me']);
  return { api, sentTo };
}

const codeField = () => screen.findByRole('textbox', { name: 'รหัสบุคลากร' });
const sendButton = () => screen.getByRole('button', { name: 'ส่งคำขอผูก LINE' });

async function sendCode(code: string) {
  const user = userEvent.setup();
  await user.type(await codeField(), code);
  await user.click(sendButton());
}

describe('someone who has never asked', () => {
  it('sends their Staff Code, and is told that the request waits', async () => {
    const { sentTo } = openAs({ outcome: 'unbound' });
    expect(await screen.findByText('บัญชี LINE นี้ยังไม่ได้ผูกกับบุคลากร')).toBeInTheDocument();
    const sent = sentTo(SEND, answer({ outcome: 'pending' }));

    await sendCode(' EX002 ');

    const title = await screen.findByText('คำขอผูก LINE รออนุมัติ');
    expect(title.closest('[tabindex]')).toHaveFocus();
    // A mistyped code shows at once.
    expect(title.closest('[role]')).toHaveTextContent('EX002');
    expect(sent).toEqual([
      { idToken: 'token', staffCode: 'EX002', requestId: expect.any(String) as string },
    ]);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('is asked for the code before anything is sent', async () => {
    const user = userEvent.setup();
    openAs({ outcome: 'unbound' });
    const field = await codeField();
    await user.type(field, '  ');
    await user.click(sendButton());

    expect(field).toHaveAccessibleDescription(/กรอกรหัสบุคลากร/);
    expect(field).toHaveFocus();
  });

  it('cannot send twice while the first is under way', async () => {
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = () => new Promise(() => {});
    await sendCode('EX002');
    expect(await screen.findByRole('button', { name: 'กำลังส่งคำขอ…' })).toBeDisabled();
  });

  it('sends the same request again after a lost connection, and a new one for another code', async () => {
    const user = userEvent.setup();
    const { sentTo } = openAs({ outcome: 'unbound' });
    const sent = sentTo(SEND, noConnection) as { requestId: string }[];
    await sendCode('EX002');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังส่งคำขอไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(alert).toHaveFocus();
    expect(await codeField()).toHaveValue('EX002');

    await user.click(sendButton());
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await user.type(await codeField(), '1');
    await user.click(sendButton());
    await vi.waitFor(() => expect(sent).toHaveLength(3));

    expect(sent[1]?.requestId).toBe(sent[0]?.requestId);
    expect(sent[2]?.requestId).not.toBe(sent[0]?.requestId);
  });

  it('gets in at once when the request turns out to be approved already', async () => {
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = () => {
      Object.assign(api, signedInAs(ordinaryStaff));
      return Response.json({ outcome: 'signed-in', staff: ordinaryStaff });
    };
    await sendCode('EX002');
    expect(await screen.findByText('EX002')).toBeInTheDocument();
  });
});

describe('a refused request', () => {
  it('says that five an hour is the limit', async () => {
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = errorAnswer(429, 'TOO_MANY_BINDING_REQUESTS');
    await sendCode('EX002');
    expect(await screen.findByRole('alert')).toHaveTextContent('ครบ 5 ครั้งในหนึ่งชั่วโมง');
    expect(sendButton()).toBeEnabled();
  });

  it('shows the request that waits already, which can be withdrawn', async () => {
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = errorAnswer(409, 'BINDING_REQUEST_PENDING');
    await sendCode('EX002');

    const title = await screen.findByText('คำขอผูก LINE รออนุมัติ');
    expect(title.closest('[tabindex]')).toHaveFocus();
    expect(screen.getByText(/มีคำขอที่ส่งไว้ก่อนแล้ว/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ยกเลิกคำขอ' })).toBeEnabled();
  });

  it('leads to sign-in when the account is bound already', async () => {
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = errorAnswer(409, 'LINE_ACCOUNT_BOUND');
    await sendCode('EX002');

    expect(await screen.findByText('บัญชี LINE นี้ผูกกับบุคลากรแล้ว')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เข้าใช้ด้วย LINE' })).toBeEnabled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('leads back to LINE when the token has expired meanwhile', async () => {
    const user = userEvent.setup();
    const { api } = openAs({ outcome: 'unbound' });
    api[SEND] = errorAnswer(401, 'LINE_TOKEN_REJECTED');
    await sendCode('EX002');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('การยืนยันตัวกับ LINE หมดอายุแล้ว');
    expect(alert).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'เข้าใช้ด้วย LINE' }));
    // Without the old token, LIFF fetches a new one.
    await vi.waitFor(() => expect(liff.logout).toHaveBeenCalled());
  });
});

describe('someone whose request waits', () => {
  it('withdraws it after a confirmation, and can send another', async () => {
    const user = userEvent.setup();
    const { sentTo } = openAs({ outcome: 'pending' });
    const withdrawn = sentTo(WITHDRAW, answer({ outcome: 'unbound' }));

    await user.click(await screen.findByRole('button', { name: 'ยกเลิกคำขอ' }));
    const question = screen.getByRole('group');
    expect(withdrawn).toEqual([]);
    await user.click(within(question).getByRole('button', { name: 'ยกเลิกคำขอ' }));

    const title = await screen.findByText('ยกเลิกคำขอแล้ว');
    expect(title.closest('[tabindex]')).toHaveFocus();
    expect(withdrawn).toEqual([{ idToken: 'token' }]);

    sentTo(SEND, answer({ outcome: 'pending' }));
    await sendCode('EX003');
    expect(await screen.findByText('คำขอผูก LINE รออนุมัติ')).toBeInTheDocument();
  });

  it('cannot sign in while the withdrawal is under way, which would show the old status', async () => {
    const user = userEvent.setup();
    const { api } = openAs({ outcome: 'pending' });
    api[WITHDRAW] = () => new Promise(() => {});
    await user.click(await screen.findByRole('button', { name: 'ยกเลิกคำขอ' }));
    await user.click(screen.getByRole('button', { name: 'ยกเลิกคำขอ' }));

    expect(await screen.findByRole('button', { name: 'กำลังยกเลิก…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'เข้าใช้ด้วย LINE' })).toBeDisabled();
  });

  it('is told why the request could not be withdrawn', async () => {
    const user = userEvent.setup();
    const { api } = openAs({ outcome: 'pending' });
    api[WITHDRAW] = noConnection;
    await user.click(await screen.findByRole('button', { name: 'ยกเลิกคำขอ' }));
    await user.click(screen.getByRole('button', { name: 'ยกเลิกคำขอ' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังยกเลิกคำขอไม่ได้');
    expect(alert).toHaveFocus();
    expect(screen.getByText('คำขอผูก LINE รออนุมัติ')).toBeInTheDocument();
  });

  it('sees the decision when an admin made it first', async () => {
    const user = userEvent.setup();
    const { api } = openAs({ outcome: 'pending' });
    api[WITHDRAW] = answer({ outcome: 'rejected', note: 'รหัสนี้เป็นของคนอื่น' });
    await user.click(await screen.findByRole('button', { name: 'ยกเลิกคำขอ' }));
    await user.click(screen.getByRole('button', { name: 'ยกเลิกคำขอ' }));
    expect(await screen.findByText(/รหัสนี้เป็นของคนอื่น/)).toBeInTheDocument();
  });
});

describe('someone whose request was rejected', () => {
  it('reads what the admin wrote, and can send another', async () => {
    const { sentTo } = openAs({ outcome: 'rejected', note: 'รหัสไม่ตรงกับชื่อ' });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('คำขอผูก LINE ถูกปฏิเสธ');
    expect(alert).toHaveTextContent('หมายเหตุจาก admin: รหัสไม่ตรงกับชื่อ');

    const sent = sentTo(SEND, answer({ outcome: 'pending' }));
    await sendCode('EX002');
    expect(await screen.findByText('คำขอผูก LINE รออนุมัติ')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it('is told whom to ask when the admin wrote nothing', async () => {
    openAs({ outcome: 'rejected', note: '' });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ถ้าไม่ทราบเหตุ ให้ถาม admin');
    expect(alert).not.toHaveTextContent('หมายเหตุ');
  });
});
