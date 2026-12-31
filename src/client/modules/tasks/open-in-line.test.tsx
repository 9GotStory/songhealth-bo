import type { Attachment } from '@shared/schemas/attachments';
import type { TaskDetails } from '@shared/schemas/tasks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { errorAnswer, fakeApi, noConnection, ordinaryStaff, signedInAs } from '@/test/api';
import { liff, openedByLine, resetLiff, whenLiffStarts } from '@/test/liff';
import { firstPage } from '@/test/render';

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

const PICTURE: Attachment = {
  id: 11,
  fileName: 'ผังห้อง.png',
  mimeType: 'image/png',
  sizeBytes: 2049,
  isRemovable: false,
};
const AGENDA: Attachment = {
  id: 12,
  fileName: 'วาระการประชุม.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2049,
  isRemovable: false,
};
const OFFICE = 'application/vnd.openxmlformats-officedocument';
const OFFICE_FILES: Attachment[] = [
  {
    ...AGENDA,
    id: 13,
    fileName: 'แผน.docx',
    mimeType: `${OFFICE}.wordprocessingml.document`,
  },
  { ...AGENDA, id: 14, fileName: 'งบ.xlsx', mimeType: `${OFFICE}.spreadsheetml.sheet` },
  { ...AGENDA, id: 15, fileName: 'สรุป.pptx', mimeType: `${OFFICE}.presentationml.presentation` },
];
const TASK: TaskDetails = {
  id: 7,
  title: 'ประชุมประจำเดือน',
  startDate: '2026-12-16',
  endDate: '2026-12-16',
  startTime: null,
  endTime: null,
  location: '',
  description: '',
  status: 'confirmed',
  isAllStaff: true,
  assignees: [],
  creator: { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' },
  attachments: [PICTURE, AGENDA],
  removedAttachments: [],
  updatedAt: '2026-12-14T03:20:00.000Z',
  actions: [],
};

const linkOf = ({ id }: Attachment) => `POST /api/tasks/7/attachments/${id}/links`;
const pathOf = ({ id }: Attachment) => `/api/tasks/attachment-links/link-to-${id}`;
const outside = (attachment: Attachment) => ({
  url: window.location.origin + pathOf(attachment),
  external: true,
});
const SENT = 'เปิดไฟล์ในเบราว์เซอร์ของเครื่องแล้ว ถ้าไม่เห็นไฟล์ ให้แตะชื่อไฟล์อีกครั้ง';

/** As the browser does, because LIFF reads the address itself. */
const renderApp = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
    </QueryClientProvider>,
  );

const taskPage = () => screen.findByRole('heading', { level: 1, name: TASK.title });

/** The page of the task in the LINE app, for someone who is signed in already. */
async function open(
  {
    attachments = TASK.attachments,
    ...opened
  }: { attachments?: Attachment[] } & Parameters<typeof openedByLine>[1] = {},
  answers: Parameters<typeof fakeApi>[0] = {},
) {
  const api = fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/auth/line': () => Response.json({ liffId: '1234567890-Test' }),
    'GET /api/tasks/7': () => Response.json({ task: { ...TASK, attachments } }),
    ...Object.fromEntries(
      attachments.map((file) => [
        linkOf(file),
        () => Response.json({ path: pathOf(file) }, { status: 201 }),
      ]),
    ),
    ...answers,
  });
  openedByLine('/tasks/7', opened);
  const page = renderApp();
  await taskPage();
  return { api, page, user: userEvent.setup() };
}

const row = ({ fileName }: Attachment) =>
  within(screen.getByRole('region', { name: 'ไฟล์แนบ' }))
    .getAllByRole('listitem')
    .find((item) => item.textContent.includes(fileName))!;
const nameOf = (file: Attachment) => within(row(file)).getByRole('button', { name: file.fileName });
const openButton = (file: Attachment) =>
  within(row(file)).queryByRole('button', { name: `เปิดไฟล์ ${file.fileName}` });
const requests = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(
      ([input, init]) =>
        `${init?.method ?? 'GET'} ${input instanceof Request ? input.url : input.toString()}`,
    );

describe('in the LINE app on Android', () => {
  it.each([AGENDA, ...OFFICE_FILES])(
    'opens $fileName in the browser of the phone by itself, and says so in the row',
    async (file) => {
      let answer = () => {};
      const { user } = await open(
        { attachments: [file] },
        {
          [linkOf(file)]: () =>
            new Promise((resolve) => {
              answer = () => resolve(Response.json({ path: pathOf(file) }, { status: 201 }));
            }),
        },
      );
      await user.click(nameOf(file));
      expect(row(file)).toHaveTextContent('กำลังเปิดไฟล์…');
      expect(liff.openWindow).not.toHaveBeenCalled();

      answer();
      await waitFor(() => expect(row(file)).toHaveTextContent(SENT));
      expect(liff.openWindow).toHaveBeenCalledExactlyOnceWith(outside(file));
      expect(openButton(file)).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/tasks/7');
    },
  );

  it('starts LIFF before any tap, once, and only where a file needs it', async () => {
    const { page } = await open();
    await waitFor(() => expect(liff.init).toHaveBeenCalledOnce());
    expect(window.location.hash).toBe('');
    page.unmount();

    resetLiff();
    await open({ attachments: [PICTURE] });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(liff.init).not.toHaveBeenCalled();
  });

  it('starts LIFF with what LINE gave the first page, even after another page and a reload', async () => {
    fakeApi({
      ...signedInAs(ordinaryStaff),
      'GET /api/auth/line': () => Response.json({ liffId: '1234567890-Test' }),
    });
    openedByLine('/');
    const page = renderApp();
    await firstPage();
    expect(window.location.hash).toBe('');
    page.unmount();

    const { user } = await open({ handsOver: false });
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(row(AGENDA)).toHaveTextContent(SENT));
    expect(window.location.hash).toBe('');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('secret-');
  });

  it('starts LIFF once, even when the tap comes before LIFF is ready', async () => {
    let start = () => {};
    whenLiffStarts(() => new Promise((resolve) => (start = resolve)));
    let answer = () => {};
    const { user } = await open(
      {},
      {
        [linkOf(AGENDA)]: () =>
          new Promise((resolve) => {
            answer = () => resolve(Response.json({ path: pathOf(AGENDA) }, { status: 201 }));
          }),
      },
    );
    await waitFor(() => expect(liff.init).toHaveBeenCalled());
    await user.click(nameOf(AGENDA));
    await act(async () => {
      start();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    answer();
    await waitFor(() => expect(row(AGENDA)).toHaveTextContent(SENT));
    expect(liff.init).toHaveBeenCalledOnce();
  });

  it('lets a slow LIFF still find what LINE gave it, or it would leave for LINE', async () => {
    let start = () => {};
    whenLiffStarts(() => new Promise((resolve) => (start = resolve)));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    await waitFor(() => expect(liff.init).toHaveBeenCalled());
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(window.location.hash).toContain('feature_token');

    await act(async () => {
      start();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(window.location.hash).toBe('');
  });

  it('says that it cannot open the file when LIFF does not start, and tries again', async () => {
    whenLiffStarts(() => Promise.reject(new Error('INIT_FAILED')));
    const { user } = await open();
    await user.click(nameOf(AGENDA));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('เปิด วาระการประชุม.pdf ไม่ได้');
    expect(alert).toHaveTextContent('ให้เปิดระบบนี้ในเบราว์เซอร์ของเครื่อง');
    expect(alert).toHaveFocus();
    expect(row(AGENDA)).not.toHaveTextContent('กำลังเปิดไฟล์');
    expect(row(AGENDA)).not.toHaveTextContent(SENT);
    expect(window.location.hash).toBe('');
    // The rest of the page still works.
    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'ปิดรูป' }));

    whenLiffStarts(async () => {});
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(row(AGENDA)).toHaveTextContent(SENT));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never leaves for LINE when LINE gave nothing to start with', async () => {
    const { user } = await open({ handsOver: false });
    await user.click(nameOf(AGENDA));
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิด วาระการประชุม.pdf ไม่ได้');
    expect(liff.init).not.toHaveBeenCalled();
  });

  it('says so when the LINE app refuses a moment later', async () => {
    const { user } = await open();
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(row(AGENDA)).toHaveTextContent(SENT));
    const reject = (reason: object) =>
      act(() => {
        window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
      });

    // What LIFF does with an answer of the LINE app that holds no data, though the file opened.
    reject({ type: 'openWindow', callbackId: 'abc' });
    expect(row(AGENDA)).toHaveTextContent(SENT);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    reject({ code: 'FORBIDDEN', message: 'Invalid featureToken' });
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิด วาระการประชุม.pdf ไม่ได้');
    expect(row(AGENDA)).not.toHaveTextContent(SENT);
  });

  it.each([
    ['ATTACHMENT_NOT_IN_DRIVE', 404, 'ไม่พบไฟล์นี้ใน Google Drive'],
    ['DRIVE_UNAVAILABLE', 503, 'แนบและเปิดไฟล์ไม่ได้ในขณะนี้'],
    ['ATTACHMENT_NOT_FOUND', 404, 'ไม่พบไฟล์นี้แล้ว'],
  ])('stays on the page and says why: %s', async (code, status, words) => {
    const { user } = await open({}, { [linkOf(AGENDA)]: errorAnswer(status, code) });
    await user.click(nameOf(AGENDA));
    expect(await screen.findByText(new RegExp(words))).toBeVisible();
    expect(liff.openWindow).not.toHaveBeenCalled();
  });

  it('says when there is no connection', async () => {
    const { user } = await open({}, { [linkOf(AGENDA)]: noConnection });
    await user.click(nameOf(AGENDA));
    expect(await screen.findByRole('alert')).toHaveTextContent('เชื่อมต่อระบบไม่ได้');
  });

  it('opens a picture in the page, without a link', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(requests()).not.toContain(linkOf(PICTURE));
    expect(liff.openWindow).not.toHaveBeenCalled();
  });
});

describe('in the LINE app on an iPhone', () => {
  it('offers a button once the file is there, and opens it during the tap itself', async () => {
    const { user } = await open({ phone: 'iphone' });
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(openButton(AGENDA)).toHaveFocus());
    expect(liff.openWindow).not.toHaveBeenCalled();

    // Without waiting for anything, or an iPhone would refuse.
    act(() => openButton(AGENDA)!.click());
    expect(liff.openWindow).toHaveBeenCalledExactlyOnceWith(outside(AGENDA));
    expect(row(AGENDA)).toHaveTextContent(SENT);
    expect(openButton(AGENDA)).not.toBeInTheDocument();
    expect(nameOf(AGENDA)).toHaveFocus();
  });

  it('takes the button away when the link is over, and the name starts again', async () => {
    const { user } = await open({ phone: 'iphone' });
    await waitFor(() => expect(liff.init).toHaveBeenCalled());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    act(() => nameOf(AGENDA).click());
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());

    await act(() => vi.advanceTimersByTimeAsync(4 * 60_000));
    expect(openButton(AGENDA)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(openButton(AGENDA)).not.toBeInTheDocument();
    expect(nameOf(AGENDA)).toHaveFocus();
    vi.useRealTimers();

    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());
    expect(requests().filter((request) => request === linkOf(AGENDA))).toHaveLength(2);
  });

  it('gets another link when the phone slept past the end of this one', async () => {
    const { user } = await open({ phone: 'iphone' });
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());

    // A phone that sleeps holds back the timers of a page.
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ['Date'] });
    act(() => openButton(AGENDA)!.click());
    expect(liff.openWindow).not.toHaveBeenCalled();
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());
    act(() => openButton(AGENDA)!.click());
    expect(liff.openWindow).toHaveBeenCalledOnce();
    expect(requests().filter((request) => request === linkOf(AGENDA))).toHaveLength(2);
  });

  it('leaves the focus where the person is by the time the link is over', async () => {
    await open({ phone: 'iphone' });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    act(() => nameOf(AGENDA).click());
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());
    const elsewhere = screen.getByRole('button', { name: PICTURE.fileName });
    act(() => elsewhere.focus());
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(openButton(AGENDA)).not.toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });

  it('says so when the browser of the phone cannot be opened', async () => {
    const { user } = await open({ phone: 'iphone', handsOver: false });
    await user.click(nameOf(AGENDA));
    await waitFor(() => expect(openButton(AGENDA)).toBeInTheDocument());
    await user.click(openButton(AGENDA)!);
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิด วาระการประชุม.pdf ไม่ได้');
    expect(openButton(AGENDA)).not.toBeInTheDocument();
  });
});
