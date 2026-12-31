import type { Attachment, RemovedAttachment } from '@shared/schemas/attachments';
import type { TaskDetails } from '@shared/schemas/tasks';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shrinkPicture } from '@/lib/shrink-picture';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { TaskPage } from './task-page';

// jsdom cannot read pictures. Unless a test says otherwise, every picture is small enough already.
vi.mock('@/lib/shrink-picture', () => ({
  shrinkPicture: vi.fn<typeof shrinkPicture>(async (picture) => picture),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(shrinkPicture).mockReset();
});

const PICTURE: Attachment = {
  id: 11,
  fileName: 'ผังห้อง.png',
  mimeType: 'image/png',
  sizeBytes: 1.25 * 1024 * 1024,
  isRemovable: false,
};
const AGENDA: Attachment = {
  id: 12,
  fileName: 'วาระการประชุม.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2049,
  isRemovable: true,
};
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
  attachments: [],
  removedAttachments: [],
  updatedAt: '2026-12-14T03:20:00.000Z',
  actions: ['attach'],
};

const TASK_PATH = 'GET /api/tasks/7';
const uploadOf = (fileName: string) =>
  `POST /api/tasks/7/attachments?${new URLSearchParams({ fileName })}`;
const openingOf = ({ id }: Attachment) => `GET /api/tasks/7/attachments/${id}`;
const removalOf = ({ id }: Attachment) => `DELETE /api/tasks/7/attachments/${id}`;
const driveDown = errorAnswer(503, 'DRIVE_UNAVAILABLE');

/** Stands in for the button of the browser or the phone, which a modal does not cover. */
function WayBack() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)}>ย้อนกลับ</button>;
}
// Without moving the focus, as the real one.
const goBack = () => fireEvent.click(screen.getByText('ย้อนกลับ'));

/** A tap beside a picture closes it only once it cannot be the second of the two that opened it. */
const pastDoubleTap = () => new Promise((resolve) => setTimeout(resolve, 550));

/** Opens the page of the task. What the fake API answers can be changed through `api` and `task`. */
async function open(
  values: Partial<TaskDetails> = {},
  answers: Parameters<typeof fakeApi>[0] = {},
  /** The picture that was open when the page was loaded again. */
  openPicture?: Attachment,
) {
  const task = { ...TASK, ...values };
  const api = fakeApi({ [TASK_PATH]: () => Response.json({ task }), ...answers });
  const page = { pathname: '/tasks/7', state: { schedule: '?month=2027-03' } };
  renderWithProviders(
    <>
      <WayBack />
      <Routes>
        <Route path="/tasks" element="หน้าก่อนนี้" />
        <Route path="/tasks/:id" element={<TaskPage showsHistory={false} />} />
      </Routes>
    </>,
    [
      '/tasks?month=2027-03',
      page,
      ...(openPicture
        ? [{ ...page, state: { ...page.state, layer: `picture-${openPicture.id}` } }]
        : []),
    ],
  );
  await screen.findByRole('heading', { level: 1, name: task.title });
  return { user: userEvent.setup(), api, task };
}

const card = () => screen.getByRole('region', { name: 'ไฟล์แนบ' });
const rowOf = (name: string) =>
  within(card())
    .getAllByRole('listitem')
    .find((row) => row.textContent.includes(name))!;
const chooser = () => screen.getByLabelText<HTMLInputElement>('เลือกไฟล์ที่จะแนบ');
const attachButton = () => within(card()).queryByRole('button', { name: 'แนบไฟล์' });
const fileOf = (name: string, size?: number) => {
  const file = new File(['x'], name);
  if (size !== undefined) {
    Object.defineProperty(file, 'size', { value: size });
  }
  return file;
};
/** The bodies that were sent, in order. */
const sentFiles = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(([, init]) => init?.body)
    .filter((body) => body instanceof File);

describe('the files of a task', () => {
  it('are listed by name, type and size, with no picture until one is opened', async () => {
    await open({ attachments: [PICTURE, AGENDA] });
    expect(card()).toHaveTextContent('2 จาก 10 ไฟล์');
    expect(rowOf('ผังห้อง.png')).toHaveTextContent('รูป · 1.3 MB');
    expect(rowOf('วาระการประชุม.pdf')).toHaveTextContent('PDF · 3 KB');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('come after what the task says and before cancelling it', async () => {
    await open({ actions: ['edit', 'cancel', 'attach'] });
    expect(screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)).toEqual([
      'ข้อมูลงาน',
      'ไฟล์แนบ',
      'ยกเลิกงานนี้',
    ]);
  });

  it('say so when there are none, and offer nothing to those who may not attach', async () => {
    await open({ actions: [] });
    expect(card()).toHaveTextContent('ยังไม่มีไฟล์แนบ');
    expect(attachButton()).not.toBeInTheDocument();
  });

  it('say that the task is full in place of the button', async () => {
    const attachments = Array.from({ length: 10 }, (_, id) => ({ ...AGENDA, id: id + 1 }));
    await open({ attachments });
    expect(card()).toHaveTextContent('10 จาก 10 ไฟล์');
    expect(card()).toHaveTextContent('งานนี้มีไฟล์ครบ 10 ไฟล์แล้ว เอาไฟล์อื่นออกก่อนจึงแนบเพิ่มได้');
    expect(attachButton()).not.toBeInTheDocument();
  });
});

describe('attaching', () => {
  it('sends each file by itself, and shows it in the task once it is there', async () => {
    let finish: (answer: Response) => void = () => {};
    const { user, task } = await open(
      { attachments: [PICTURE] },
      {
        [uploadOf(AGENDA.fileName)]: () => new Promise<Response>((resolve) => (finish = resolve)),
      },
    );
    expect(chooser().multiple).toBe(true);
    const file = fileOf(AGENDA.fileName);
    await user.upload(chooser(), file);

    expect(rowOf(AGENDA.fileName)).toHaveTextContent('กำลังส่ง…');
    expect(card()).toHaveTextContent('2 จาก 10 ไฟล์');
    expect(sentFiles()).toEqual([file]);

    task.attachments = [PICTURE, AGENDA];
    finish(Response.json({ attachment: AGENDA }, { status: 201 }));
    expect(await screen.findByText('แนบ วาระการประชุม.pdf แล้ว')).toBeInTheDocument();
    expect(within(rowOf(AGENDA.fileName)).getByRole('link')).toBeInTheDocument();
    expect(within(card()).getAllByRole('listitem')).toHaveLength(2);
    expect(card()).toHaveTextContent('2 จาก 10 ไฟล์');
  });

  it('sends several files one after another', async () => {
    const finish: Record<string, () => void> = {};
    const names = ['หนึ่ง.pdf', 'สอง.pdf'];
    const { user } = await open(
      {},
      Object.fromEntries(
        names.map((fileName, index) => [
          uploadOf(fileName),
          () =>
            new Promise<Response>((resolve) => {
              const attachment = { ...AGENDA, id: 20 + index, fileName };
              finish[fileName] = () => resolve(Response.json({ attachment }, { status: 201 }));
            }),
        ]),
      ),
    );
    await user.upload(
      chooser(),
      names.map((name) => fileOf(name)),
    );
    for (const name of names) {
      expect(rowOf(name)).toHaveTextContent('กำลังส่ง…');
    }
    expect(sentFiles().map(({ name }) => name)).toEqual(['หนึ่ง.pdf']);
    finish['หนึ่ง.pdf']?.();
    await waitFor(() =>
      expect(sentFiles().map(({ name }) => name)).toEqual(['หนึ่ง.pdf', 'สอง.pdf']),
    );
  });

  it('says before sending why a file cannot be attached, and sends the others', async () => {
    const eight = Array.from({ length: 8 }, (_, id) => ({ ...AGENDA, id: id + 1 }));
    const pending = () => new Promise<Response>(() => {});
    const { user } = await open(
      { attachments: eight },
      { [uploadOf('พอดี.jpg')]: pending, [uploadOf('แผน.docx')]: pending },
    );
    // The chooser of the browser would leave out a type that is not accepted, but a person can turn that off.
    await userEvent
      .setup({ applyAccept: false })
      .upload(chooser(), [
        fileOf('รวม.zip'),
        fileOf('ใหญ่.pdf', 10 * 1024 * 1024 + 1),
        fileOf('ว่าง.pdf', 0),
        fileOf('พอดี.jpg', 10 * 1024 * 1024),
        fileOf('แผน.docx'),
        fileOf('เกิน.pdf'),
      ]);

    for (const [name, reason] of [
      ['รวม.zip', 'ระบบไม่รับไฟล์ชนิดนี้'],
      ['ใหญ่.pdf', 'ไฟล์ใหญ่เกิน 10 MB'],
      ['ว่าง.pdf', 'ไฟล์นี้ไม่มีเนื้อหา'],
      ['เกิน.pdf', 'งานนี้มีไฟล์ครบ 10 ไฟล์แล้ว'],
    ] as const) {
      expect(rowOf(name)).toHaveTextContent(`แนบไม่ได้ ${reason}`);
      expect(within(rowOf(name)).queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
    }
    for (const name of ['พอดี.jpg', 'แผน.docx']) {
      expect(rowOf(name)).toHaveTextContent('กำลังส่ง…');
    }
    expect(sentFiles().map(({ name }) => name)).toEqual(['พอดี.jpg']);

    await user.click(screen.getByRole('button', { name: 'ปิดรายการ รวม.zip' }));
    expect(card()).not.toHaveTextContent('รวม.zip');
    expect(screen.getByRole('heading', { name: 'ไฟล์แนบ' })).toHaveFocus();
  });

  it('says why a file was not sent, and sends it again', async () => {
    const path = uploadOf(AGENDA.fileName);
    const { user, api } = await open({}, { [path]: noConnection });
    await user.upload(chooser(), fileOf(AGENDA.fileName));

    await waitFor(() => expect(rowOf(AGENDA.fileName)).toHaveTextContent('ส่งไม่สำเร็จ'));
    expect(rowOf(AGENDA.fileName)).toHaveTextContent('เชื่อมต่อระบบไม่ได้');
    expect(within(rowOf(AGENDA.fileName)).getByRole('alert')).toBeInTheDocument();
    expect(card()).not.toHaveTextContent('แนบและเปิดไฟล์ไม่ได้ในขณะนี้');

    api[path] = () => Response.json({ attachment: AGENDA }, { status: 201 });
    await user.click(screen.getByRole('button', { name: 'ส่งอีกครั้ง วาระการประชุม.pdf' }));
    expect(await screen.findByText('แนบ วาระการประชุม.pdf แล้ว')).toBeInTheDocument();
  });

  it.each([
    ['FILE_TYPE_NOT_ACCEPTED', 415, 'เนื้อไฟล์ไม่ตรงกับนามสกุลของไฟล์'],
    ['TOO_MANY_ATTACHMENTS', 409, 'งานนี้มีไฟล์ครบ 10 ไฟล์แล้ว'],
  ])('offers no second try for what would be refused again: %s', async (code, status, reason) => {
    const { user } = await open({}, { [uploadOf(AGENDA.fileName)]: errorAnswer(status, code) });
    await user.upload(chooser(), fileOf(AGENDA.fileName));
    await waitFor(() => expect(rowOf(AGENDA.fileName)).toHaveTextContent(`แนบไม่ได้ ${reason}`));
    expect(screen.queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
  });

  it('takes the button away when the task was cancelled in the meantime', async () => {
    const { user, task } = await open(
      {},
      { [uploadOf(AGENDA.fileName)]: errorAnswer(409, 'TASK_CANCELLED') },
    );
    Object.assign(task, { status: 'cancelled', actions: [] });
    await user.upload(chooser(), fileOf(AGENDA.fileName));

    await waitFor(() => expect(attachButton()).not.toBeInTheDocument());
    expect(rowOf(AGENDA.fileName)).toHaveTextContent('งานนี้ถูกยกเลิกแล้ว');
    expect(screen.queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
  });

  it('says to tell the admin when Google Drive cannot be reached, and lets people try again', async () => {
    const { user } = await open({}, { [uploadOf(AGENDA.fileName)]: driveDown });
    await user.upload(chooser(), fileOf(AGENDA.fileName));

    const title = await screen.findByText('แนบและเปิดไฟล์ไม่ได้ในขณะนี้');
    expect(title.closest('[role=alert]')).toHaveTextContent('แจ้ง admin');
    expect(rowOf(AGENDA.fileName)).toHaveTextContent('ส่งไม่สำเร็จ ติดต่อ Google Drive ไม่ได้');
    expect(attachButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: /^ส่งอีกครั้ง/ })).toBeEnabled();
  });
});

describe('attaching a picture', () => {
  const shrunk = new Blob(['smaller'], { type: 'image/jpeg' });
  const PHOTO: Attachment = {
    ...PICTURE,
    id: 13,
    fileName: 'กิจกรรม.1.jpg',
    mimeType: 'image/jpeg',
  };
  const attached = () => Response.json({ attachment: PHOTO }, { status: 201 });

  it('sends the shrunk one in its place, named as the JPEG that it is', async () => {
    vi.mocked(shrinkPicture).mockResolvedValue(shrunk);
    const { user } = await open({}, { [uploadOf('กิจกรรม.1.jpg')]: attached });
    await user.upload(chooser(), fileOf('กิจกรรม.1.png'));

    expect(await screen.findByText('แนบ กิจกรรม.1.jpg แล้ว')).toBeInTheDocument();
    expect(await sentFiles()[0]?.text()).toBe('smaller');
  });

  it('counts the size after shrinking, and only then says that it is too large', async () => {
    const large = 10 * 1024 * 1024 + 1;
    vi.mocked(shrinkPicture).mockResolvedValueOnce(shrunk);
    const { user } = await open({}, { [uploadOf('กิจกรรม.1.jpg')]: attached });
    await user.upload(chooser(), [fileOf('กิจกรรม.1.jpg', large), fileOf('ละเอียด.png', large)]);

    expect(await screen.findByText('แนบ กิจกรรม.1.jpg แล้ว')).toBeInTheDocument();
    await waitFor(() => expect(rowOf('ละเอียด.png')).toHaveTextContent('แนบไม่ได้ ไฟล์ใหญ่เกิน 10 MB'));
    expect(within(rowOf('ละเอียด.png')).queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
    expect(sentFiles()).toHaveLength(1);
  });

  it.each(['กิจกรรม.1.HEIC', 'กิจกรรม.1.heif'])('sends %s as a JPEG, however small', async (name) => {
    vi.mocked(shrinkPicture).mockImplementation(async (picture, { alwaysJpeg }) =>
      alwaysJpeg ? shrunk : picture,
    );
    const { user } = await open({}, { [uploadOf('กิจกรรม.1.jpg')]: attached });
    // The chooser offers it, or this would choose nothing.
    await user.upload(chooser(), fileOf(name));
    expect(await screen.findByText('แนบ กิจกรรม.1.jpg แล้ว')).toBeInTheDocument();
  });

  it('asks for a JPEG when the browser cannot read a HEIC, and sends nothing', async () => {
    vi.mocked(shrinkPicture).mockResolvedValue(undefined);
    const { user } = await open();
    await user.upload(chooser(), fileOf('จากไอโฟน.heic'));
    await waitFor(() =>
      expect(rowOf('จากไอโฟน.heic')).toHaveTextContent(
        'แนบไม่ได้ เบราว์เซอร์นี้แปลงรูป HEIC ไม่ได้ บันทึกรูปเป็น JPEG แล้วแนบใหม่',
      ),
    );
    expect(rowOf('จากไอโฟน.heic')).toHaveTextContent('รูป · 1 KB');
    expect(screen.queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
    expect(sentFiles()).toEqual([]);
  });

  it('does not send any other picture that the browser cannot read', async () => {
    vi.mocked(shrinkPicture).mockResolvedValue(undefined);
    const { user } = await open();
    await user.upload(chooser(), fileOf('เสีย.jpg'));
    await waitFor(() =>
      expect(rowOf('เสีย.jpg')).toHaveTextContent('แนบไม่ได้ เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่รูป'),
    );
    expect(screen.queryByText('ส่งอีกครั้ง')).not.toBeInTheDocument();
    expect(sentFiles()).toEqual([]);
  });

  it('never sends the original when shrinking fails, and lets people try again', async () => {
    vi.mocked(shrinkPicture).mockRejectedValueOnce(new Error('out of memory'));
    const { user } = await open({}, { [uploadOf('กิจกรรม.1.jpg')]: attached });
    await user.upload(chooser(), fileOf('กิจกรรม.1.jpg'));
    await waitFor(() =>
      expect(rowOf('กิจกรรม.1.jpg')).toHaveTextContent(
        'ส่งไม่สำเร็จ ย่อรูปไม่สำเร็จ ลองอีกครั้ง ถ้ายังไม่ได้ ให้โหลดหน้านี้ใหม่',
      ),
    );
    expect(sentFiles()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'ส่งอีกครั้ง กิจกรรม.1.jpg' }));
    expect(await screen.findByText('แนบ กิจกรรม.1.jpg แล้ว')).toBeInTheDocument();
  });

  it('leaves files that are not pictures alone', async () => {
    const { user } = await open(
      {},
      {
        [uploadOf(AGENDA.fileName)]: () => Response.json({ attachment: AGENDA }, { status: 201 }),
      },
    );
    await user.upload(chooser(), fileOf(AGENDA.fileName));
    expect(await screen.findByText('แนบ วาระการประชุม.pdf แล้ว')).toBeInTheDocument();
    expect(shrinkPicture).not.toHaveBeenCalled();
  });
});

describe('opening a file', () => {
  it('shows a picture over the page, by its name, and says so until it is there', async () => {
    const { user } = await open({ attachments: [PICTURE], actions: [], status: 'cancelled' });
    await user.click(screen.getByRole('button', { name: 'ผังห้อง.png' }));

    const dialog = screen.getByRole('dialog', { name: 'ผังห้อง.png' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(within(dialog).getByRole('status')).toHaveTextContent('กำลังเปิดไฟล์…');
    const picture = within(dialog).getByAltText('ผังห้อง.png');
    expect(picture).toHaveAttribute('src', '/api/tasks/7/attachments/11');
    expect(picture).not.toBeVisible();

    fireEvent.load(picture);
    expect(picture).toBeVisible();
    expect(dialog).not.toHaveTextContent('กำลังเปิดไฟล์…');
  });

  it.each<[string, (user: UserEvent) => Promise<void>]>([
    ['its button', (user) => user.click(screen.getByRole('button', { name: 'ปิดรูป' }))],
    [
      'a tap beside the picture',
      async (user) => {
        await pastDoubleTap();
        await user.click(screen.getByRole('dialog'));
      },
    ],
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['the way back of the browser', async () => void goBack()],
  ])('closes the picture with %s, and goes back to its name', async (_way, close) => {
    const { user } = await open({ attachments: [AGENDA, PICTURE] });
    const name = screen.getByRole('button', { name: PICTURE.fileName });
    await user.click(name);
    const picture = screen.getByAltText(PICTURE.fileName);
    fireEvent.load(picture);
    await user.click(picture);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await close(user);
    await waitFor(() => expect(screen.queryByAltText(PICTURE.fileName)).not.toBeInTheDocument());
    expect(name).toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: TASK.title })).toBeInTheDocument();
  });

  it('leaves the page on the way back once the picture is closed, and keeps where it was opened from', async () => {
    const { user } = await open({ attachments: [PICTURE] });
    const scheduleLink = () => screen.getByRole('link', { name: 'ตารางงาน' });
    expect(scheduleLink()).toHaveAttribute('href', '/tasks?month=2027-03');
    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    expect(scheduleLink()).toHaveAttribute('href', '/tasks?month=2027-03');
    // As an impatient person does.
    await user.dblClick(screen.getByRole('button', { name: 'ปิดรูป' }));
    await waitFor(() => expect(screen.queryByAltText(PICTURE.fileName)).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: TASK.title })).toBeInTheDocument();

    goBack();
    expect(await screen.findByText('หน้าก่อนนี้')).toBeInTheDocument();
  });

  it('gives the focus to the name even when a tap did not, as on an iPhone', async () => {
    const { user } = await open({ attachments: [PICTURE] });
    const name = screen.getByRole('button', { name: PICTURE.fileName });
    fireEvent.click(name);
    expect(await screen.findByRole('button', { name: 'ปิดรูป' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByAltText(PICTURE.fileName)).not.toBeInTheDocument());
    expect(name).toHaveFocus();
  });

  it('is still open after loading the page again, and closes to its name', async () => {
    const { user } = await open({ attachments: [PICTURE] }, {}, PICTURE);
    expect(screen.getByRole('dialog', { name: PICTURE.fileName })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByAltText(PICTURE.fileName)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: PICTURE.fileName })).toHaveFocus();
  });

  it('stays open for the second tap of a double tap, and when its name is selected past the edge', async () => {
    const { user } = await open({ attachments: [PICTURE] });
    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(dialog.open).toBe(true);

    await pastDoubleTap();
    fireEvent.pointerDown(within(dialog).getByRole('heading'));
    fireEvent.click(dialog);
    expect(dialog.open).toBe(true);

    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(dialog.open).toBe(false);
  });

  it('stays on the page when the picture fails just as it is closed', async () => {
    const { user } = await open({ attachments: [PICTURE] }, { [openingOf(PICTURE)]: driveDown });
    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    const picture = screen.getByAltText(PICTURE.fileName);
    fireEvent.click(screen.getByRole('button', { name: 'ปิดรูป' }));
    fireEvent.error(picture);

    await waitFor(() => expect(picture).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: TASK.title })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('downloads anything else by its own name', async () => {
    const downloaded: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded.push(`${this.getAttribute('href')} ${this.download}`);
    });
    const { user } = await open(
      { attachments: [AGENDA] },
      { [openingOf(AGENDA)]: () => new Response('%PDF-') },
    );
    await user.click(screen.getByRole('link', { name: AGENDA.fileName }));
    await waitFor(() =>
      expect(downloaded).toEqual(['/api/tasks/7/attachments/12 วาระการประชุม.pdf']),
    );
  });

  it('says what is wrong each time that Google Drive cannot be reached', async () => {
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    const { user } = await open(
      { attachments: [PICTURE, AGENDA] },
      { [openingOf(PICTURE)]: driveDown, [openingOf(AGENDA)]: driveDown },
    );
    await user.click(screen.getByRole('link', { name: AGENDA.fileName }));
    const first = await screen.findByRole('alert');
    expect(first).toHaveTextContent('แนบและเปิดไฟล์ไม่ได้ในขณะนี้');
    expect(first).toHaveFocus();
    expect(download).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: PICTURE.fileName }));
    fireEvent.error(screen.getByAltText(PICTURE.fileName));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['a document', AGENDA, () => screen.getByRole('link', { name: AGENDA.fileName })],
    ['a picture', PICTURE, () => screen.getByRole('button', { name: PICTURE.fileName })],
  ])(
    'marks %s that is no longer in Google Drive, which nobody can open again',
    async (_kind, file, opener) => {
      const { user, api } = await open(
        { attachments: [{ ...file, isRemovable: true }] },
        { [openingOf(file)]: errorAnswer(404, 'ATTACHMENT_NOT_IN_DRIVE') },
      );
      expect(rowOf(file.fileName)).not.toHaveTextContent('ไม่พบไฟล์นี้');
      await user.click(opener());
      const picture = screen.queryByAltText(file.fileName);
      if (picture) {
        fireEvent.error(picture);
      }

      const alert = await within(rowOf(file.fileName)).findByRole('alert');
      expect(alert).toHaveTextContent('ไม่พบไฟล์นี้ใน Google Drive');
      const name = within(rowOf(file.fileName)).getByText(file.fileName);
      expect(name).toHaveFocus();
      expect(name.closest('a, button')).toBeNull();

      await user.click(screen.getByRole('button', { name: `เอาออก ${file.fileName}` }));
      expect(
        screen.getByRole('group', { name: `เอา ${file.fileName} ออกจากงานนี้ รายการนี้จะหายจากงาน` }),
      ).toHaveFocus();

      api[removalOf(file)] = () => new Response(null, { status: 204 });
      await user.click(screen.getByRole('button', { name: 'เอาออก' }));
      const said = await screen.findByText(`เอา ${file.fileName} ออกแล้ว`);
      expect(said.closest('[role=status]')).not.toHaveTextContent('กู้คืน');
    },
  );

  it('names the file that is not there any more', async () => {
    const { user } = await open(
      { attachments: [AGENDA] },
      { [openingOf(AGENDA)]: errorAnswer(404, 'ATTACHMENT_NOT_FOUND') },
    );
    await user.click(screen.getByRole('link', { name: AGENDA.fileName }));
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('เปิด วาระการประชุม.pdf ไม่ได้');
    expect(notice).toHaveTextContent('ไม่พบไฟล์นี้แล้ว');
  });
});

describe('taking a file out', () => {
  const remove = (name = AGENDA.fileName) =>
    screen.queryByRole('button', { name: `เอาออก ${name}` });
  const confirm = () => screen.getByRole('button', { name: 'เอาออก' });
  const QUESTION =
    'เอา วาระการประชุม.pdf ออกจากงานนี้ ไฟล์จะย้ายไปถังขยะของ Google Drive กู้คืนจากหน้านี้ได้ภายใน 30 วัน';

  it('is offered for the files that this person may take out, and asks first by name', async () => {
    const { user } = await open({ attachments: [PICTURE, AGENDA] });
    expect(remove(PICTURE.fileName)).not.toBeInTheDocument();
    await user.click(remove()!);
    expect(screen.getByRole('group', { name: QUESTION })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'เก็บไฟล์ไว้' }));
    expect(remove()).toHaveFocus();
    expect(rowOf(AGENDA.fileName)).toBeInTheDocument();
  });

  it('takes it off the page, says so, and makes room for another', async () => {
    const nine = Array.from({ length: 9 }, (_, id) => ({ ...PICTURE, id: id + 1 }));
    let finish = () => {};
    const { user, task } = await open(
      { attachments: [...nine, AGENDA] },
      {
        [removalOf(AGENDA)]: () =>
          new Promise<Response>((resolve) => {
            finish = () => resolve(new Response(null, { status: 204 }));
          }),
      },
    );
    await user.click(remove()!);
    await user.click(confirm());
    expect(screen.getByRole('button', { name: 'กำลังเอาออก…' })).toBeDisabled();

    task.attachments = nine;
    finish();
    const notice = (await screen.findByText('เอา วาระการประชุม.pdf ออกแล้ว')).closest(
      '[role=status]',
    );
    expect(notice).toHaveFocus();
    expect(notice).toHaveTextContent('กู้คืนได้จากรายการไฟล์ที่เอาออกด้านล่าง');
    expect(rowOf(AGENDA.fileName)).toBeUndefined();
    expect(card()).toHaveTextContent('9 จาก 10 ไฟล์');
    expect(attachButton()).toBeInTheDocument();
  });

  it('says why it was not taken out, and takes back what is no longer allowed', async () => {
    const { user, task } = await open(
      { attachments: [AGENDA] },
      { [removalOf(AGENDA)]: errorAnswer(409, 'TASK_CANCELLED') },
    );
    Object.assign(task, {
      status: 'cancelled',
      actions: [],
      attachments: [{ ...AGENDA, isRemovable: false }],
    });
    await user.click(remove()!);
    await user.click(confirm());

    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('เอา วาระการประชุม.pdf ออกไม่ได้');
    expect(notice).toHaveTextContent('งานนี้ถูกยกเลิกแล้ว');
    expect(notice).toHaveFocus();
    await waitFor(() => expect(screen.queryByText('เอาออก')).not.toBeInTheDocument());
    expect(rowOf(AGENDA.fileName)).toBeInTheDocument();
  });

  it('drops a file that someone else took out first', async () => {
    const { user, task } = await open(
      { attachments: [AGENDA] },
      { [removalOf(AGENDA)]: errorAnswer(404, 'ATTACHMENT_NOT_FOUND') },
    );
    task.attachments = [];
    await user.click(remove()!);
    await user.click(confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent('เอา วาระการประชุม.pdf ออกไม่ได้');
    await waitFor(() => expect(card()).toHaveTextContent('ยังไม่มีไฟล์แนบ'));
  });
});

describe('the files that were taken out', () => {
  const REMOVED: RemovedAttachment = {
    id: 12,
    fileName: AGENDA.fileName,
    mimeType: 'application/pdf',
    sizeBytes: 2049,
    removedBy: 'นางตัวแทน ช่วยเหลือ',
    // Already the next day in Thailand.
    removedAt: '2026-12-31T18:30:00.000Z',
    restorableUntil: '2027-01-30T18:30:00.000Z',
  };
  const OLDER: RemovedAttachment = {
    ...REMOVED,
    id: 9,
    fileName: 'แผนผัง.jpg',
    mimeType: 'image/jpeg',
    removedBy: null,
    removedAt: '2026-12-20T03:15:00.000Z',
    restorableUntil: '2027-01-19T03:15:00.000Z',
  };
  const LAST: Attachment = { ...AGENDA, id: 13, fileName: 'สรุป.pdf' };
  const FULL = 'งานนี้มีไฟล์ครบ 10 ไฟล์แล้ว เอาไฟล์อื่นออกก่อนจึงกู้คืนได้';

  const RESTORING = 'POST /api/tasks/7/attachments/12/restore';
  const heading = () => within(card()).queryByText(/^ไฟล์ที่เอาออก/);
  const restoreButton = (name = REMOVED.fileName) =>
    screen.getByRole('button', { name: `กู้คืน ${name}` });

  async function openRemoved(
    values: Partial<TaskDetails> = {},
    answers: Parameters<typeof open>[1] = {},
  ) {
    const opened = await open({ removedAttachments: [REMOVED, OLDER], ...values }, answers);
    await opened.user.click(heading()!);
    return opened;
  }

  it('are not spoken of when none can come back', async () => {
    await open({ attachments: [AGENDA] });
    expect(heading()).not.toBeInTheDocument();
  });

  it('are folded under how many there are, and tell who, when and until when', async () => {
    await open({ attachments: [PICTURE], removedAttachments: [REMOVED, OLDER] });
    expect(heading()).toHaveTextContent('ไฟล์ที่เอาออก (2)');
    expect(heading()!.closest('details')).not.toHaveAttribute('open');
    // They take no place.
    expect(card()).toHaveTextContent('1 จาก 10 ไฟล์');

    await userEvent.click(heading()!);
    expect(heading()!.closest('details')).toHaveAttribute('open');
    const row = rowOf(REMOVED.fileName);
    expect(row).toHaveTextContent('PDF · 3 KB');
    expect(row).toHaveTextContent('นางตัวแทน ช่วยเหลือ เอาออกเมื่อ 1 มกราคม 2570 เวลา 01:30 น.');
    expect(row).toHaveTextContent('กู้คืนได้ถึง 31 ม.ค. 2570');
    // Only restoring it opens it.
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    expect(within(row).getAllByRole('button')).toEqual([restoreButton()]);

    const older = rowOf(OLDER.fileName);
    expect(within(older).getByText('เอาออกเมื่อ 20 ธันวาคม 2569 เวลา 10:15 น.')).toBeInTheDocument();
  });

  it('come back to their place, and it says so', async () => {
    let finish = () => {};
    const { user, task } = await openRemoved(
      { attachments: [PICTURE, LAST] },
      {
        [RESTORING]: () =>
          new Promise<Response>((resolve) => {
            finish = () => resolve(Response.json({ attachment: AGENDA }));
          }),
      },
    );
    await user.click(restoreButton());

    const waiting = screen.getByRole('button', { name: `กำลังกู้คืน ${REMOVED.fileName}` });
    expect(waiting).toHaveTextContent('กำลังกู้คืน…');
    expect(waiting).toBeDisabled();
    expect(restoreButton(OLDER.fileName)).toBeDisabled();
    expect(screen.getByRole('button', { name: `เอาออก ${LAST.fileName}` })).toBeDisabled();

    task.attachments = [PICTURE, AGENDA, LAST];
    task.removedAttachments = [OLDER];
    finish();
    const said = await screen.findByText('กู้คืน วาระการประชุม.pdf แล้ว');
    expect(said.closest('[role=status]')).toHaveFocus();
    const names = within(card())
      .getAllByRole('listitem')
      .map((row) => row.querySelector('a, button, p')?.textContent);
    expect(names).toEqual([PICTURE.fileName, AGENDA.fileName, LAST.fileName, OLDER.fileName]);
    expect(within(rowOf(AGENDA.fileName)).getByRole('link')).toBeInTheDocument();
    expect(heading()).toHaveTextContent('ไฟล์ที่เอาออก (1)');
    expect(screen.getByRole('button', { name: `เอาออก ${LAST.fileName}` })).toBeEnabled();
  });

  it('stay out of a full task, which says what to do first', async () => {
    const attachments = Array.from({ length: 10 }, (_, id) => ({ ...LAST, id: id + 20 }));
    await openRemoved({ attachments });
    expect(within(card()).getByText(FULL)).toBeInTheDocument();
    expect(restoreButton()).toBeDisabled();
  });

  it.each([
    [
      'is gone from Google Drive for good',
      errorAnswer(404, 'ATTACHMENT_NOT_IN_DRIVE'),
      'ไฟล์ถูกลบถาวรจาก Google Drive แล้ว',
      { removedAttachments: [OLDER] },
    ],
    [
      'cannot be reached in Google Drive',
      errorAnswer(503, 'DRIVE_UNAVAILABLE'),
      'ระบบติดต่อ Google Drive ไม่ได้ ลองอีกครั้งภายหลัง ถ้ายังไม่ได้ให้แจ้ง admin',
      {},
    ],
    [
      'was restored by someone else first',
      errorAnswer(404, 'ATTACHMENT_NOT_FOUND'),
      'ไม่พบไฟล์นี้ในรายการไฟล์ที่เอาออกแล้ว อาจมีคนกู้คืนไปก่อน หรือครบ 30 วันแล้ว',
      { attachments: [AGENDA], removedAttachments: [OLDER] },
    ],
    [
      'has no place any more',
      errorAnswer(409, 'TOO_MANY_ATTACHMENTS'),
      FULL,
      { attachments: Array.from({ length: 10 }, (_, id) => ({ ...LAST, id: id + 20 })) },
    ],
    [
      'belongs to a task that was cancelled',
      errorAnswer(409, 'TASK_CANCELLED'),
      'งานนี้ถูกยกเลิกแล้ว ต้องกู้งานกลับก่อน',
      { status: 'cancelled', actions: [], removedAttachments: [] },
    ],
  ] satisfies [string, () => Response, string, Partial<TaskDetails>][])(
    'say why one did not come back, and show the task as it is now: it %s',
    async (_why, answer, advice, now) => {
      const { user, task } = await openRemoved({}, { [RESTORING]: answer });
      Object.assign(task, now);
      await user.click(restoreButton());

      const notice = await screen.findByRole('alert');
      expect(notice).toHaveTextContent('กู้คืน วาระการประชุม.pdf ไม่ได้');
      expect(notice).toHaveTextContent(advice);
      expect(notice).toHaveFocus();
      const left = task.removedAttachments.length;
      await waitFor(() =>
        expect(heading()?.textContent).toBe(left > 0 ? `ไฟล์ที่เอาออก (${left})` : undefined),
      );
      if (task.attachments.length === 1) {
        await waitFor(() => expect(within(rowOf(AGENDA.fileName)).getByRole('link')).toBeVisible());
      }
    },
  );
});
