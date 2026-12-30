import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router';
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
import { liff, openedByLine, openedInLine, resetLiff, whenLiffStarts } from '@/test/liff';

vi.mock('@/lib/liff-sdk', async () => ({ liff: (await import('@/test/liff')).liff }));

beforeEach(() => {
  vi.stubEnv('DEV', false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetLiff();
  localStorage.clear();
  sessionStorage.clear();
});

const LIFF_ID = '1234567890-Test';
const KINDS = ['pdf', 'word', 'excel', 'powerpoint'];

const trialAnswers = {
  'GET /api/auth/line': () => Response.json({ liffId: LIFF_ID }),
  'GET /api/open-trial': () => Response.json({ kinds: KINDS }),
};

/** As the browser does, because LIFF reads the address itself. */
const openApp = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
    </QueryClientProvider>,
  );

const trialPage = () => screen.findByRole('textbox', { name: 'ผลลอง' });
const method = (name: string) => within(screen.getByRole('region', { name }));
const report = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'ผลลอง' }).value;
const started = () => waitFor(() => expect(report()).toMatch(/\d\d:\d\d:\d\d LIFF เริ่มแล้ว/));

/** The trial as the LINE app opens it for someone who is signed in already. */
async function openTrial() {
  fakeApi({ ...signedInAs(ordinaryStaff), ...trialAnswers });
  openedByLine('/open-trial');
  const page = openApp();
  await trialPage();
  return page;
}

describe('opening the trial', () => {
  it('opens from the link in LINE for someone who is signed in already, and starts LIFF there', async () => {
    fakeApi({ ...signedInAs(ordinaryStaff), ...trialAnswers });
    openedByLine('/?liff.state=%2Fopen-trial');
    openApp();

    await trialPage();
    await started();
    expect(liff.init).toHaveBeenCalledWith({ liffId: LIFF_ID });
    expect(window.location.pathname).toBe('/open-trial');
    expect(report()).toContain('แอป LINE: ใช่');
    expect(report()).toContain('15.21.0');
    expect(report()).toContain('Android 16');
  });

  it('starts LIFF again after signing in on the page', async () => {
    const api = fakeApi({ 'GET /api/auth/session': signInRequired, ...trialAnswers });
    api['POST /api/auth/line/sign-in'] = () => {
      Object.assign(api, signedInAs(ordinaryStaff));
      return Response.json({ outcome: 'signed-in', staff: ordinaryStaff });
    };
    openedInLine('line-id-token');
    window.history.replaceState(null, '', '/open-trial');
    openApp();

    await trialPage();
    await started();
  });

  it('does not start LIFF when that would take the person away from the page', async () => {
    fakeApi({ ...signedInAs(ordinaryStaff), ...trialAnswers });
    openedByLine('/open-trial', { handsOver: false });
    openApp();

    await trialPage();
    await waitFor(() => expect(report()).toContain('LIFF เริ่มไม่ได้'));
    expect(liff.init).not.toHaveBeenCalled();
  });

  it('has no link in the menu', async () => {
    fakeApi({ ...signedInAs({ ...ordinaryStaff, roles: ['admin'] }), ...trialAnswers });
    window.history.replaceState(null, '', '/open-trial');
    openApp();

    await trialPage();
    const links = within(screen.getByRole('navigation', { name: 'เมนูหลัก' })).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).not.toContain('/open-trial');
  });

  it('is no page at all where the API does not have the trial', async () => {
    fakeApi({
      ...signedInAs(ordinaryStaff),
      ...trialAnswers,
      'GET /api/open-trial': errorAnswer(404, 'NOT_FOUND'),
    });
    window.history.replaceState(null, '', '/open-trial');
    openApp();

    expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeVisible();
    expect(liff.init).not.toHaveBeenCalled();
  });

  it('tells why it could not load, and loads again on request', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      ...signedInAs(ordinaryStaff),
      ...trialAnswers,
      'GET /api/open-trial': noConnection,
    });
    window.history.replaceState(null, '', '/open-trial');
    openApp();

    expect(await screen.findByRole('alert')).toHaveTextContent('เชื่อมต่อระบบไม่ได้');
    Object.assign(api, trialAnswers);
    await user.click(screen.getByRole('button', { name: 'โหลดไฟล์ทดลองอีกครั้ง' }));
    await trialPage();
  });
});

describe('trying a way to open a file', () => {
  it('has a plain link to each file, at the address that needs a session', async () => {
    await openTrial();
    await started();

    const links = method('1. ลิงก์ธรรมดา').getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      KINDS.map((kind) => `/api/open-trial/files/${kind}`),
    );
    links.forEach((link) => {
      expect(link).not.toHaveAttribute('download');
      expect(link).not.toHaveAttribute('target');
    });
    // jsdom has nowhere to go.
    links[0]?.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(links[0]!);
    expect(report()).toMatch(/\d\d:\d\d:\d\d แตะ PDF ลิงก์ธรรมดา/);
  });

  it('opens a file in the browser of the phone during the tap itself', async () => {
    await openTrial();
    await started();

    for (const [index, name] of ['PDF', 'Word', 'Excel', 'PowerPoint'].entries()) {
      // Without waiting for anything, as an iPhone asks.
      fireEvent.click(
        method('2. เบราว์เซอร์ของเครื่องทันที').getByRole('button', { name: new RegExp(`เปิด ${name}`) }),
      );
      expect(liff.openWindow).toHaveBeenLastCalledWith({
        url: `${window.location.origin}/api/open-trial/public-files/${KINDS[index]}`,
        external: true,
      });
      expect(report()).toContain(`แตะ ${name} เบราว์เซอร์ของเครื่องทันที`);
    }
  });

  it('opens a file in the browser of the phone two seconds after the tap', async () => {
    await openTrial();
    await started();
    vi.useFakeTimers();

    fireEvent.click(
      method('3. เบราว์เซอร์ของเครื่องหลังรอ 2 วินาที').getByRole('button', { name: /เปิด Word/ }),
    );
    await act(() => vi.advanceTimersByTimeAsync(1_900));
    expect(liff.openWindow).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(liff.openWindow).toHaveBeenCalledExactlyOnceWith({
      url: `${window.location.origin}/api/open-trial/public-files/word`,
      external: true,
    });
  });
});

describe('the report', () => {
  it('tells why LIFF did not start and what each tap threw, without a token or a name', async () => {
    const token = `eyJ${'a1B2'.repeat(20)}`;
    whenLiffStarts(() =>
      Promise.reject(Object.assign(new Error(`Bad ${token}`), { code: 'INIT_FAILED' })),
    );
    liff.openWindow.mockImplementationOnce(() => {
      throw Object.assign(new Error('Not allowed'), { code: 'FORBIDDEN' });
    });
    await openTrial();
    await waitFor(() => expect(report()).toContain('LIFF เริ่มไม่ได้ INIT_FAILED Bad'));

    // It can still be tried, because what happens then is worth knowing.
    fireEvent.click(method('2. เบราว์เซอร์ของเครื่องทันที').getByRole('button', { name: /เปิด PDF/ }));
    expect(report()).toContain('เปิด PDF เบราว์เซอร์ของเครื่องทันที ไม่ได้ FORBIDDEN Not allowed');

    // On Android, LIFF tells of a failure in a promise that nobody holds.
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('unhandledrejection'), {
          reason: { code: 'FORBIDDEN', message: 'Invalid featureToken' },
        }),
      );
    });
    expect(report()).toContain(
      'ข้อผิดพลาดหลังแตะ PDF เบราว์เซอร์ของเครื่องทันที FORBIDDEN Invalid featureToken',
    );

    for (const secret of [token, 'secret-', ordinaryStaff.name]) {
      expect(report()).not.toContain(secret);
    }
  });

  it('is still there after the page is loaded again', async () => {
    const page = await openTrial();
    await started();
    fireEvent.click(method('2. เบราว์เซอร์ของเครื่องทันที').getByRole('button', { name: /เปิด Excel/ }));
    page.unmount();

    openApp();
    await trialPage();
    expect(report()).toContain('แตะ Excel เบราว์เซอร์ของเครื่องทันที');
  });

  it('is copied with one button', async () => {
    const user = userEvent.setup();
    await openTrial();
    await started();
    await user.click(screen.getByRole('button', { name: 'คัดลอกผลลอง' }));

    expect(await screen.findByText('คัดลอกผลลองแล้ว')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe(report());
  });

  it('is selected for copying by hand when the browser refuses to copy', async () => {
    const user = userEvent.setup();
    await openTrial();
    await started();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'คัดลอกผลลอง' }));

    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'ผลลอง' });
    await waitFor(() => expect(box).toHaveFocus());
    expect(box.selectionEnd - box.selectionStart).toBe(box.value.length);
  });
});
