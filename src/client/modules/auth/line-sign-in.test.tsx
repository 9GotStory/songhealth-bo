import { screen } from '@testing-library/react';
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
import {
  backFromLine,
  liff,
  openedAfterSomeoneElse,
  openedInLine,
  refusedInLine,
  resetLiff,
  whenLiffStarts,
  whenPageReloads,
} from '@/test/liff';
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

const LIFF_ID = '1234567890-Test';

/** The Worker, for someone without a session whose LINE account gets `outcome`. */
function fakeWorker(answer: () => Response | Promise<Response>) {
  const tokens: unknown[] = [];
  const api = fakeApi({
    'GET /api/auth/session': signInRequired,
    'GET /api/auth/line': () => Response.json({ liffId: LIFF_ID }),
  });
  api['POST /api/auth/line/sign-in'] = (body) => {
    tokens.push(body);
    return answer();
  };
  return {
    api,
    tokens,
    signsIn: () => {
      Object.assign(api, signedInAs(ordinaryStaff));
      return Response.json({ outcome: 'signed-in', staff: ordinaryStaff });
    },
  };
}

/** Opens the page at the window's address, and again whenever it loads anew, as a browser does. */
function openPage() {
  const open = () =>
    renderWithProviders(<App />, [window.location.pathname + window.location.search]);
  let page = open();
  const reload = () => {
    page.unmount();
    page = open();
  };
  whenPageReloads(reload);
  return { reload };
}

const lineButton = () => screen.findByRole('button', { name: 'เข้าใช้ด้วย LINE' });

describe('opened in the LINE app', () => {
  it('signs in by itself and opens the page that was asked for, sending only the token', async () => {
    openedInLine('token-1');
    const worker = fakeWorker(() => worker.signsIn());
    renderWithProviders(<App />, ['/me']);

    expect(await screen.findByText('EX002')).toBeInTheDocument();
    expect(liff.init).toHaveBeenCalledWith({ liffId: LIFF_ID });
    expect(worker.tokens).toEqual([{ idToken: 'token-1' }]);
  });

  it.each([
    ['straight away', () => window.history.replaceState(null, '', '/?liff.state=%2Fdirectory')],
    [
      'after LINE has asked who this is',
      () => backFromLine('token-1', '/', { address: '/?liff.state=%2Fdirectory' }),
    ],
  ])('lets LIFF open the page that a link in LINE names, %s', async (_, open) => {
    open();
    openedInLine('token-1');
    const worker = fakeWorker(() => worker.signsIn());
    worker.api['GET /api/staff/directory'] = () => Response.error();
    openPage();

    expect(await screen.findByRole('heading', { name: 'ทำเนียบบุคลากร' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/directory');
    expect(liff.init).toHaveBeenCalledTimes(2);
  });
});

describe('opened in an ordinary browser', () => {
  it('goes to LINE when asked to, and not before', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/directory?q=test');
    fakeWorker(() => Response.error());
    renderWithProviders(<App />, ['/directory?q=test']);

    const button = await lineButton();
    expect(screen.getByText(/ส่วนนี้สำหรับบุคลากร/)).toBeInTheDocument();
    expect(liff.init).not.toHaveBeenCalled();

    await user.click(button);
    await vi.waitFor(() =>
      expect(liff.login).toHaveBeenCalledWith({
        redirectUri: 'http://localhost:3000/directory?q=test',
      }),
    );
    expect(screen.getByRole('button', { name: 'กำลังเข้าใช้…' })).toBeDisabled();
  });

  it('signs in by itself once back from LINE, and leaves no token or code behind', async () => {
    backFromLine('token-2', '/me?q=test');
    const worker = fakeWorker(() => worker.signsIn());
    renderWithProviders(<App />, ['/me?q=test']);

    expect(await screen.findByText('EX002')).toBeInTheDocument();
    expect(worker.tokens).toEqual([{ idToken: 'token-2' }]);
    expect(liff.isLoggedIn()).toBe(false);
    expect(window.location.search).toBe('?q=test');
  });

  it('asks LINE who this is, whoever used the browser before', async () => {
    const user = userEvent.setup();
    openedAfterSomeoneElse('token-of-someone-else');
    const worker = fakeWorker(() => Response.error());
    renderWithProviders(<App />);

    await user.click(await lineButton());
    await vi.waitFor(() => expect(liff.login).toHaveBeenCalled());
    expect(liff.isLoggedIn()).toBe(false);
    expect(worker.tokens).toEqual([]);
  });

  it('leaves no token behind when LIFF fails half-way, and starts afresh on the next try', async () => {
    const user = userEvent.setup();
    backFromLine('token-3', '/?q=test');
    whenLiffStarts(() => Promise.reject(new Error('INIT_FAILED')));
    fakeWorker(() => Response.error());
    renderWithProviders(<App />, ['/?q=test']);

    expect(await screen.findByRole('alert')).toHaveTextContent('ติดต่อ LINE ไม่ได้');
    expect(liff.isLoggedIn()).toBe(false);
    // The code in the address works once, so trying again with it would fail for ever.
    expect(window.location.search).toBe('?q=test');

    whenLiffStarts(async () => {});
    await user.click(await lineButton());
    await vi.waitFor(() => expect(liff.login).toHaveBeenCalled());
  });
});

describe('back from LINE with `liff.state` in the address', () => {
  it.each([
    ['on the page that was open', '/me?q=test&liff.state=%2Fme%3Fq%3Dtest'],
    ['on the first page', '/?liff.state=%2Fme%3Fq%3Dtest'],
  ])('gets in with one press after an approval, %s', async (_, address) => {
    const user = userEvent.setup();
    backFromLine('token-1', '/me?q=test');
    const worker = fakeWorker(() => Response.json({ outcome: 'pending' }));
    const { reload } = openPage();
    await screen.findByText('คำขอผูก LINE รออนุมัติ');
    expect(liff.isLoggedIn()).toBe(false);

    worker.api['POST /api/auth/line/sign-in'] = () => worker.signsIn();
    await user.click(await lineButton());
    await vi.waitFor(() =>
      expect(liff.login).toHaveBeenCalledWith({ redirectUri: 'http://localhost:3000/me?q=test' }),
    );
    backFromLine('token-2', '/me?q=test', { address });
    reload();

    expect(await screen.findByText('EX002')).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe('/me?q=test');
    expect(liff.login).toHaveBeenCalledTimes(1);
    expect(liff.isLoggedIn()).toBe(false);
  });
});

describe('back from LINE without what signing in needs', () => {
  const expectAdvice = async () => {
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('กลับจาก LINE แล้วยังเข้าใช้ไม่ได้');
    expect(alert).toHaveTextContent(
      'กดเข้าใช้ด้วย LINE อีกครั้ง ถ้ายังกลับมาหน้านี้ ให้เปิดระบบจากแอป LINE หรือใช้เบราว์เซอร์อื่น',
    );
    expect(alert).toHaveFocus();
  };

  it('says so when LIFF gets no token, and leaves for LINE only when asked to', async () => {
    const user = userEvent.setup();
    backFromLine(null, '/me?q=test');
    fakeWorker(() => Response.error());
    openPage();

    await expectAdvice();
    expect(liff.login).not.toHaveBeenCalled();
    expect(liff.isLoggedIn()).toBe(false);
    expect(window.location.search).toBe('?q=test');

    await user.click(await lineButton());
    await vi.waitFor(() => expect(liff.login).toHaveBeenCalledTimes(1));
  });

  it('says so once when the page opens anew without an answer from LINE', async () => {
    const user = userEvent.setup();
    localStorage.setItem('was-signed-in', '1');
    fakeWorker(() => Response.error());
    const { reload } = openPage();
    await user.click(await lineButton());
    await vi.waitFor(() => expect(liff.login).toHaveBeenCalled());

    reload();
    await expectAdvice();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(await lineButton()).toBeEnabled();

    reload();
    await lineButton();
    expect(screen.queryByText('กลับจาก LINE แล้วยังเข้าใช้ไม่ได้')).not.toBeInTheDocument();
  });
});

it('forgets the trip to LINE once another tab has signed the person in', async () => {
  const user = userEvent.setup();
  const worker = fakeWorker(() => Response.error());
  const { reload } = openPage();
  await user.click(await lineButton());
  await vi.waitFor(() => expect(liff.login).toHaveBeenCalled());

  worker.signsIn();
  reload();
  await screen.findByText('EX002');
  worker.api['POST /api/auth/sign-out'] = () => {
    worker.api['GET /api/auth/session'] = signInRequired;
    return new Response(null, { status: 204 });
  };
  await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));

  expect(await lineButton()).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

describe('an account that gets no session', () => {
  it.each([
    ['unbound', 'บัญชี LINE นี้ยังไม่ได้ผูกกับบุคลากร', 'ส่งคำขอผูก LINE'],
    ['pending', 'คำขอผูก LINE รออนุมัติ', 'เข้าใช้ด้วย LINE'],
    ['rejected', 'คำขอผูก LINE ถูกปฏิเสธ', 'ส่งคำขอผูก LINE'],
    ['inactive', 'บัญชี LINE นี้เข้าใช้ไม่ได้', 'เข้าใช้ด้วย LINE'],
  ])('is told that it is "%s", and what to do next', async (outcome, words, action) => {
    openedInLine('token');
    fakeWorker(() => Response.json({ outcome, note: '' }));
    renderWithProviders(<App />);

    const title = await screen.findByText(words);
    // Read out at once, although nobody pressed anything.
    expect(title.closest('[tabindex]')).toHaveFocus();
    expect(screen.queryByText(/ติดต่อ LINE ไม่ได้/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: action })).toBeEnabled();
  });

  it('gets in with one press once an admin has approved', async () => {
    const user = userEvent.setup();
    openedInLine('token');
    const worker = fakeWorker(() => Response.json({ outcome: 'pending' }));
    renderWithProviders(<App />);
    await screen.findByText('คำขอผูก LINE รออนุมัติ');

    worker.api['POST /api/auth/line/sign-in'] = () => worker.signsIn();
    await user.click(await lineButton());
    expect(await screen.findByText('EX002')).toBeInTheDocument();
  });
});

describe('when LINE has a problem', () => {
  it.each([
    ['the Worker gets no answer from LINE', () => {}, errorAnswer(503, 'LINE_UNAVAILABLE')],
    [
      'LIFF does not start',
      () => whenLiffStarts(() => Promise.reject(new Error('INIT_FAILED'))),
      () => Response.error(),
    ],
  ])('says so and asks to try again, not that access is gone: %s', async (_, fail, answer) => {
    const user = userEvent.setup();
    openedInLine('token');
    fail();
    const worker = fakeWorker(answer);
    renderWithProviders(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ติดต่อ LINE ไม่ได้');
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent('สิทธิ์ยังอยู่เหมือนเดิม');
    expect(alert).toHaveTextContent('ลองอีกครั้ง');

    whenLiffStarts(async () => {});
    worker.api['POST /api/auth/line/sign-in'] = () => worker.signsIn();
    await user.click(await lineButton());
    expect(await screen.findByText('EX002')).toBeInTheDocument();
  });

  it('does not wait forever for LIFF', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      openedInLine('token');
      whenLiffStarts(() => new Promise(() => {}));
      fakeWorker(() => Response.error());
      renderWithProviders(<App />);
      await vi.waitFor(() => expect(liff.init).toHaveBeenCalled());

      await vi.advanceTimersByTimeAsync(15_000);
      expect(await screen.findByRole('alert')).toHaveTextContent('ติดต่อ LINE ไม่ได้');
    } finally {
      vi.useRealTimers();
    }
  });
});

it('gets a new token when LINE refuses the one it had', async () => {
  const user = userEvent.setup();
  openedInLine('expired-token');
  fakeWorker(errorAnswer(401, 'LINE_TOKEN_REJECTED'));
  renderWithProviders(<App />);

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('ยังเข้าใช้ไม่ได้');
  expect(alert).toHaveTextContent('เข้าใช้อีกครั้ง');
  expect(liff.logout).not.toHaveBeenCalled();

  await user.click(await lineButton());
  // LIFF now has no token, so starting it takes the person to LINE and back.
  await vi.waitFor(() => expect(liff.init).toHaveBeenCalledTimes(2));
  expect(liff.isLoggedIn()).toBe(false);
});

it.each([
  ['the connection is lost', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
  ['there were too many tries', errorAnswer(429, 'RATE_LIMITED'), 'รอ 1 นาทีแล้วลองอีกครั้ง'],
])('says what to do when %s', async (_, answer, advice) => {
  openedInLine('token');
  fakeWorker(answer);
  renderWithProviders(<App />);

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('ยังเข้าใช้ไม่ได้');
  expect(alert).toHaveTextContent(advice);
});

it('lets someone who refused in LINE try again', async () => {
  const user = userEvent.setup();
  refusedInLine();
  fakeWorker(() => Response.error());
  renderWithProviders(<App />);

  expect(await screen.findByRole('alert')).toHaveTextContent('ยังไม่ได้อนุญาตใน LINE');
  await user.click(await lineButton());
  await vi.waitFor(() =>
    expect(liff.login).toHaveBeenCalledWith({ redirectUri: 'http://localhost:3000/' }),
  );
});

it('offers the button again to someone who comes back from LINE with the Back button', async () => {
  const user = userEvent.setup();
  fakeWorker(() => Response.error());
  const { reload } = openPage();
  await user.click(await lineButton());
  await vi.waitFor(() => expect(liff.login).toHaveBeenCalled());

  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ยังไม่ได้อนุญาตใน LINE');
  expect(await lineButton()).toBeEnabled();

  // The trip is over, so a page that opens later has nothing to say about it.
  reload();
  expect(await lineButton()).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

describe('in the LINE app, after an earlier session', () => {
  it('does not sign the person in again when they have just signed out', async () => {
    const user = userEvent.setup();
    openedInLine('token');
    const worker = fakeWorker(() => worker.signsIn());
    const page = renderWithProviders(<App />);
    await screen.findByText('EX002');
    worker.api['POST /api/auth/sign-out'] = () => {
      worker.api['GET /api/auth/session'] = signInRequired;
      return new Response(null, { status: 204 });
    };

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    expect(await lineButton()).toBeEnabled();

    // Nor when the page loads again.
    page.unmount();
    renderWithProviders(<App />);
    await user.click(await lineButton());
    expect(await screen.findByText('EX002')).toBeInTheDocument();
    expect(worker.tokens).toHaveLength(2);
  });

  it('signs in again by itself when the session has ended', async () => {
    localStorage.setItem('was-signed-in', '1');
    openedInLine('token');
    let startLiff = () => {};
    whenLiffStarts(() => new Promise((resolve) => (startLiff = resolve)));
    const worker = fakeWorker(() => worker.signsIn());
    renderWithProviders(<App />);

    await screen.findByRole('button', { name: 'กำลังเข้าใช้…' });
    expect(screen.queryByText('การเข้าใช้ครั้งก่อนสิ้นสุดแล้ว')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(liff.init).toHaveBeenCalled());
    startLiff();
    expect(await screen.findByText('EX002')).toBeInTheDocument();
  });
});

it('says in an ordinary browser that the last session has ended', async () => {
  localStorage.setItem('was-signed-in', '1');
  fakeWorker(() => Response.error());
  renderWithProviders(<App />);

  expect(await lineButton()).toBeEnabled();
  expect(screen.getByRole('alert')).toHaveTextContent('การเข้าใช้ครั้งก่อนสิ้นสุดแล้ว');
});
