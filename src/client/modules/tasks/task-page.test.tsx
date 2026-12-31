import type { Change, ChangeList } from '@shared/schemas/audit';
import type { TaskDetails } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { SchedulePage } from './schedule-page';
import { TaskPage } from './task-page';

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

const TASK: TaskDetails = {
  id: 7,
  title: 'ประชุมประจำเดือน',
  startDate: '2026-12-16',
  endDate: '2026-12-16',
  startTime: '09:00',
  endTime: '12:00',
  location: 'ห้องประชุมชั้น 2',
  description: 'เตรียมผลงาน\nส่งไฟล์ก่อนวันประชุม',
  status: 'confirmed',
  isAllStaff: false,
  assignees: [
    { id: 9, name: 'นางตัวแทน ช่วยเหลือ', isActive: true },
    { id: 3, name: 'นายทดลอง ใจเย็น', isActive: true },
  ],
  creator: { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' },
  attachments: [],
  removedAttachments: [],
  updatedAt: '2026-12-14T03:20:00.000Z',
  actions: [],
};

const PATH = 'GET /api/tasks/7';
const answerWith = (values: Partial<TaskDetails>) => () =>
  Response.json({ task: { ...TASK, ...values } });

function open(
  answers: Parameters<typeof fakeApi>[0],
  state?: object,
  pathname = '/tasks/7',
  showsHistory = false,
) {
  const api = fakeApi(answers);
  renderWithProviders(
    <Routes>
      <Route path="/tasks" element={<SchedulePage viewerId={2} />} />
      <Route path="/tasks/:id" element={<TaskPage showsHistory={showsHistory} />} />
    </Routes>,
    [{ pathname, state }],
  );
  return api;
}

const pageOf = (title: string) => screen.findByRole('heading', { level: 1, name: title });

/** What the page says about one thing, a line for each value. */
const fact = (term: string) => {
  const values: (string | null)[] = [];
  let next = screen.getByText(term, { selector: 'dt' }).nextElementSibling;
  for (; next?.tagName === 'DD'; next = next.nextElementSibling) {
    values.push(next.textContent);
  }
  return values;
};

describe('the page of a task', () => {
  it('shows every field, the creator, and when it was last changed', async () => {
    open({ [PATH]: answerWith({}) });
    await pageOf('ประชุมประจำเดือน');

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'สถานะ',
      'วันที่',
      'เวลา',
      'สถานที่',
      'ผู้รับผิดชอบ',
      'รายละเอียด',
      'ผู้สร้าง',
      'แก้ไขล่าสุด',
    ]);
    expect(fact('สถานะ')).toEqual(['ยืนยันแล้ว']);
    expect(fact('วันที่')).toEqual(['พุธ 16 ธันวาคม 2569']);
    expect(fact('เวลา')).toEqual(['09:00 ถึง 12:00 น.']);
    expect(fact('สถานที่')).toEqual(['ห้องประชุมชั้น 2']);
    expect(fact('ผู้รับผิดชอบ')).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายทดลอง ใจเย็น']);
    expect(fact('รายละเอียด')).toEqual(['เตรียมผลงาน\nส่งไฟล์ก่อนวันประชุม']);
    expect(fact('ผู้สร้าง')).toEqual(['นางสาวสมมติ ตั้งใจงาน']);
    expect(fact('แก้ไขล่าสุด')).toEqual(['14 ธันวาคม 2569 เวลา 10:20 น.']);
  });

  it('says what was not given, and that an Imported Task has no creator', async () => {
    const empty = { startTime: null, endTime: null, location: '', description: '' };
    open({ [PATH]: answerWith({ ...empty, assignees: [], creator: null }) });
    await pageOf('ประชุมประจำเดือน');

    expect(fact('เวลา')).toEqual(['ทั้งวัน']);
    for (const term of ['สถานที่', 'ผู้รับผิดชอบ', 'รายละเอียด']) {
      expect(fact(term)).toEqual(['ไม่ได้ระบุ']);
    }
    expect(fact('ผู้สร้าง')).toEqual(['นำเข้าจากระบบเดิม']);
  });

  it('tells the days and the hours of a task for everyone that takes several days', async () => {
    open({
      [PATH]: answerWith({ endDate: '2026-12-18', endTime: null, isAllStaff: true, assignees: [] }),
    });
    await pageOf('ประชุมประจำเดือน');

    expect(fact('วันที่')).toEqual(['16 ธันวาคม 2569 ถึง 18 ธันวาคม 2569 (3 วัน)']);
    expect(fact('เวลา')).toEqual(['09:00 น. ทุกวัน']);
    expect(fact('ผู้รับผิดชอบ')).toEqual(['ทุกคน']);
  });

  it.each([
    ['draft', 'ร่างเห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน'],
    ['cancelled', 'ยกเลิกแก้ไขและแนบไฟล์ไม่ได้จนกว่าจะกู้งานกลับ'],
  ] as const)('says what it means to be %s', async (status, words) => {
    open({ [PATH]: answerWith({ status }) });
    await pageOf('ประชุมประจำเดือน');
    expect(fact('สถานะ')).toEqual([words]);
  });

  it('leads back to the month of the Schedule that it was opened from', async () => {
    open({ [PATH]: answerWith({}) }, { schedule: '?month=2027-03', saved: 'บันทึกแล้ว' });
    await pageOf('ประชุมประจำเดือน');
    expect(screen.getByText('บันทึกแล้ว')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ตารางงาน' })).toHaveAttribute(
      'href',
      '/tasks?month=2027-03',
    );
  });
});

const button = (name: string) => screen.getByRole('button', { name });
const COPY = 'ทำสำเนางาน';
/** What someone can press on the page, apart from the way back. */
const choices = () =>
  [...screen.queryAllByRole('button'), ...screen.queryAllByRole('link')]
    .map((each) => each.textContent)
    .filter((name) => name !== 'ตารางงาน');

describe('an assignee who has left', () => {
  it('stays in the task with a mark', async () => {
    const [here, left] = TASK.assignees;
    open({ [PATH]: answerWith({ assignees: [here!, { ...left!, isActive: false }] }) });
    await pageOf('ประชุมประจำเดือน');
    expect(fact('ผู้รับผิดชอบ')).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายทดลอง ใจเย็น ไม่ปฏิบัติงาน']);
  });
});

describe('what can be done with a task', () => {
  const STATUS = 'PUT /api/tasks/7/status';
  const NEWER = '2026-12-16T02:00:00.000Z';
  const DRAFT = { status: 'draft', actions: ['edit', 'confirm'] } as const;
  const CONFIRMED = { status: 'confirmed', actions: ['edit', 'cancel'] } as const;
  const CANCELLED = { status: 'cancelled', actions: ['restore'] } as const;
  type State = typeof DRAFT | typeof CONFIRMED | typeof CANCELLED;
  const taskAs = ({ status, actions }: State, updatedAt = TASK.updatedAt) =>
    answerWith({ status, actions: [...actions], updatedAt });

  /** Opens the page of a task that the next change turns into `after`. */
  async function openToChange(before: State, after: State) {
    const sent: unknown[] = [];
    const api = open({
      [PATH]: taskAs(before),
      [STATUS]: (body) => {
        sent.push(body);
        api[PATH] = taskAs(after, NEWER);
        return taskAs(after, NEWER)();
      },
    });
    await pageOf('ประชุมประจำเดือน');
    return { api, sent, user: userEvent.setup() };
  }

  it.each([
    ['draft', DRAFT, ['ยืนยันงาน', 'แก้ไขงาน', COPY]],
    ['confirmed', CONFIRMED, ['ยกเลิกงาน', 'แก้ไขงาน', COPY]],
    ['cancelled', CANCELLED, ['กู้งานกลับ', COPY]],
  ])('is what the API allows, for a %s one', async (_status, state, names) => {
    open({ [PATH]: taskAs(state) });
    await pageOf('ประชุมประจำเดือน');
    expect(choices().toSorted()).toEqual(names.toSorted());
  });

  it.each(['draft', 'confirmed', 'cancelled'] as const)(
    'is only to copy it for someone else, when it is %s',
    async (status) => {
      open({ [PATH]: answerWith({ status, actions: [] }) }, { schedule: '?month=2026-12' });
      await pageOf('ประชุมประจำเดือน');
      expect(choices()).toEqual([COPY]);
      expect(screen.getByRole('link', { name: COPY })).toHaveAttribute('href', '/new-task?copy=7');
    },
  );

  it.each([
    ['ยืนยันงาน', DRAFT, CONFIRMED, 'ยืนยันงาน ประชุมประจำเดือน แล้ว'],
    ['กู้งานกลับ', CANCELLED, CONFIRMED, 'กู้งาน ประชุมประจำเดือน กลับแล้ว'],
  ])('is done with one press: %s', async (name, before, after, message) => {
    const { sent, user } = await openToChange(before, after);
    await user.click(button(name));

    const notice = (await screen.findByText(message)).closest('[role=status]');
    expect(notice).toHaveFocus();
    expect(sent).toEqual([{ status: 'confirmed', updatedAt: TASK.updatedAt }]);
    expect(fact('สถานะ')).toEqual(['ยืนยันแล้ว']);
    expect(button('ยกเลิกงาน')).toBeInTheDocument();
  });

  it('asks before cancelling, and says what follows', async () => {
    const { sent, user } = await openToChange(CONFIRMED, CANCELLED);
    await user.click(button('ยกเลิกงาน'));
    expect(
      screen.getByRole('group', {
        name: 'ยกเลิกงาน ประชุมประจำเดือน ทุกคนจะเห็นงานนี้แบบขีดฆ่าในตารางงาน และกู้กลับได้ภายหลัง',
      }),
    ).toHaveFocus();
    await user.click(button('ไม่ยกเลิก'));
    expect(sent).toEqual([]);

    await user.click(button('ยกเลิกงาน'));
    await user.click(button('ยกเลิกงาน'));
    expect(await screen.findByText('ยกเลิกงาน ประชุมประจำเดือน แล้ว')).toBeInTheDocument();
    expect(sent).toEqual([{ status: 'cancelled', updatedAt: TASK.updatedAt }]);
    expect(choices()).toEqual(['กู้งานกลับ', COPY]);
  });

  it('is under way once, however often it is pressed', async () => {
    const { api, user } = await openToChange(DRAFT, CONFIRMED);
    api[STATUS] = () => new Promise(() => {});
    await user.click(button('ยืนยันงาน'));
    expect(button('กำลังยืนยัน…')).toBeDisabled();
  });

  it('waits for the latest task when someone else changed it first', async () => {
    const { api, user } = await openToChange(DRAFT, CONFIRMED);
    api[STATUS] = errorAnswer(409, 'CHANGED_MEANWHILE');
    await user.click(button('ยืนยันงาน'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('มีคนแก้งานนี้ไปก่อนแล้ว');
    expect(alert).toHaveFocus();

    api[PATH] = answerWith({
      ...DRAFT,
      actions: [...DRAFT.actions],
      title: 'ชื่อใหม่',
      updatedAt: NEWER,
    });
    await user.click(button('โหลดข้อมูลล่าสุด'));
    await pageOf('ชื่อใหม่');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('โหลดข้อมูลล่าสุดแล้ว').closest('[role=status]')).toHaveFocus();

    const sent: unknown[] = [];
    api[STATUS] = (body) => {
      sent.push(body);
      return answerWith({ title: 'ชื่อใหม่' })();
    };
    await user.click(button('ยืนยันงาน'));
    await screen.findByText('ยืนยันงาน ชื่อใหม่ แล้ว');
    expect(sent).toEqual([{ status: 'confirmed', updatedAt: NEWER }]);
  });

  it('says why it was not done, and takes back what is no longer allowed', async () => {
    const { api, user } = await openToChange(CONFIRMED, CANCELLED);
    api[STATUS] = noConnection;
    await user.click(button('ยกเลิกงาน'));
    await user.click(button('ยกเลิกงาน'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังยกเลิกงานไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    api[STATUS] = errorAnswer(403, 'FORBIDDEN');
    api[PATH] = answerWith({});
    await user.click(button('ยกเลิกงาน'));
    await waitFor(() => expect(choices()).toEqual([COPY]));
    expect(screen.getByRole('alert')).toHaveTextContent('ไม่มีสิทธิ์ทำรายการนี้');
  });
});

describe('deleting a task', () => {
  const DELETE = `DELETE /api/tasks/7?updatedAt=${encodeURIComponent(TASK.updatedAt)}&fileCount=0`;
  const MONTH = 'GET /api/tasks?month=2026-12';
  const DRAFT = { status: 'draft', actions: ['edit', 'confirm', 'delete'] } as const;
  const OTHER = { ...TASK, id: 8, title: 'งานอื่น' };

  /** Opens the page from December, where the task stands until it is deleted. */
  async function openToDelete(values: Partial<TaskDetails>) {
    let tasks = [TASK, OTHER];
    const deleted: string[] = [];
    const api = open(
      {
        [PATH]: answerWith(values),
        [MONTH]: () =>
          Response.json({
            tasks: tasks.map((task) => ({ ...task, attachmentCount: 0 })),
            isCut: false,
          }),
        [DELETE]: () => {
          deleted.push(TASK.updatedAt);
          tasks = [OTHER];
          api[PATH] = errorAnswer(404, 'TASK_NOT_FOUND');
          return new Response(null, { status: 204 });
        },
      },
      { schedule: '?month=2026-12' },
    );
    await pageOf('ประชุมประจำเดือน');
    return { api, deleted, user: userEvent.setup() };
  }
  const draft = { status: DRAFT.status, actions: [...DRAFT.actions] };

  it.each([
    ['a draft', draft, 'ลบงานนี้', ['ลบงาน']],
    [
      'a confirmed one, to a schedule manager',
      { actions: ['edit', 'cancel', 'delete'] },
      'ยกเลิกหรือลบงาน',
      ['ยกเลิกงาน', 'ลบงาน'],
    ],
    [
      'a cancelled one, to a schedule manager',
      { status: 'cancelled', actions: ['restore', 'delete'] },
      'ลบงานนี้',
      ['ลบงาน'],
    ],
    ['a confirmed one, to its creator', { actions: ['edit', 'cancel'] }, 'ยกเลิกงานนี้', ['ยกเลิกงาน']],
  ] as [string, Partial<TaskDetails>, string, string[]][])(
    'stands in a card that names only what can be done: %s',
    async (_what, values, title, names) => {
      open({ [PATH]: answerWith(values) });
      const card = await screen.findByRole('region', { name: title });
      expect(
        within(card)
          .getAllByRole('button')
          .map((each) => each.textContent),
      ).toEqual(names);
    },
  );

  it('asks first, naming the task and that it cannot come back, and for no reason', async () => {
    const { deleted, user } = await openToDelete(draft);
    await user.click(button('ลบงาน'));
    expect(
      screen.getByRole('group', {
        name: 'ลบงาน ประชุมประจำเดือน งานจะหายจากตารางงานและกู้คืนไม่ได้',
      }),
    ).toHaveFocus();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(button('เก็บงานไว้'));
    expect(button('ลบงาน')).toHaveFocus();
    expect(deleted).toEqual([]);
  });

  it('says in the same step that its files go to the trash of Google Drive', async () => {
    const file = {
      fileName: 'วาระการประชุม.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2049,
      isRemovable: false,
    } as const;
    const { api, user } = await openToDelete({
      ...draft,
      attachments: [1, 2, 3].map((id) => ({ ...file, id })),
    });
    await user.click(button('ลบงาน'));
    expect(
      screen.getByRole('group', {
        name: 'ลบงาน ประชุมประจำเดือน งานจะหายจากตารางงานและกู้คืนไม่ได้ ไฟล์แนบ 3 ไฟล์จะย้ายไปถังขยะของ Google Drive',
      }),
    ).toHaveFocus();

    // The API hears how many files the person was told of.
    api[DELETE.replace('fileCount=0', 'fileCount=3')] = api[DELETE]!;
    await user.click(button('ลบงาน'));
    await pageOf('ตารางงาน');
  });

  it('leads back to the month it was opened from, which no longer has it', async () => {
    const { deleted, user } = await openToDelete(draft);
    // The month is known from before.
    await user.click(screen.getByRole('link', { name: 'ตารางงาน' }));
    await user.click(await screen.findByRole('link', { name: 'ประชุมประจำเดือน' }));
    await pageOf('ประชุมประจำเดือน');
    await user.click(button('ลบงาน'));
    await user.click(button('ลบงาน'));

    await pageOf('ตารางงาน');
    const notice = screen.getByText('ลบงาน ประชุมประจำเดือน แล้ว').closest('[role=status]');
    expect(notice).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'ประชุมประจำเดือน' })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'งานอื่น' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'เดือน' })).toHaveDisplayValue('ธันวาคม 2569');
    expect(deleted).toEqual([TASK.updatedAt]);
  });

  it('takes the task out of a month that was opened while it was under way', async () => {
    const { api, user } = await openToDelete(draft);
    const answer = api[DELETE]!;
    let finish = () => {};
    api[DELETE] = async (body) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return answer(body);
    };
    await user.click(button('ลบงาน'));
    await user.click(button('ลบงาน'));
    await user.click(screen.getByRole('link', { name: 'ตารางงาน' }));
    expect(await screen.findByRole('link', { name: 'ประชุมประจำเดือน' })).toBeInTheDocument();

    finish();
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'ประชุมประจำเดือน' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'งานอื่น' })).toBeInTheDocument();
  });

  it('is under way once, and holds back every other change', async () => {
    const { api, user } = await openToDelete(draft);
    api[DELETE] = () => new Promise(() => {});
    await user.click(button('ลบงาน'));
    await user.click(button('ลบงาน'));
    expect(button('กำลังลบ…')).toBeDisabled();
    expect(button('ยืนยันงาน')).toBeDisabled();
  });

  it('waits for the latest task when someone else changed it first', async () => {
    const { api, user } = await openToDelete(draft);
    api[DELETE] = errorAnswer(409, 'CHANGED_MEANWHILE');
    await user.click(button('ลบงาน'));
    await user.click(button('ลบงาน'));
    expect(await screen.findByRole('alert')).toHaveTextContent('มีคนแก้งานนี้ไปก่อนแล้ว');
    expect(button('โหลดข้อมูลล่าสุด')).toBeInTheDocument();
  });

  it('says why it was not deleted, and takes back what is no longer allowed', async () => {
    const { api, user } = await openToDelete(draft);
    api[DELETE] = errorAnswer(403, 'FORBIDDEN');
    api[PATH] = answerWith({ actions: ['edit', 'cancel'] });
    await user.click(button('ลบงาน'));
    await user.click(button('ลบงาน'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังลบงานไม่ได้');
    expect(alert).toHaveTextContent('ไม่มีสิทธิ์ทำรายการนี้');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'ลบงาน' })).not.toBeInTheDocument(),
    );
  });
});

describe('a task that cannot be shown', () => {
  it.each([
    ['one that does not exist, or a draft of someone else', '/tasks/7'],
    ['an address that names none', '/tasks/abc'],
  ])('is not found: %s', async (_what, pathname) => {
    open({ [PATH]: errorAnswer(404, 'TASK_NOT_FOUND') }, undefined, pathname);
    await pageOf('ไม่พบงานนี้');
    expect(screen.getByRole('link', { name: 'กลับไปตารางงาน' })).toHaveAttribute('href', '/tasks');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes when it is gone by the time someone comes back to the tab', async () => {
    const api = open({ [PATH]: answerWith({}) });
    await pageOf('ประชุมประจำเดือน');
    api[PATH] = errorAnswer(404, 'TASK_NOT_FOUND');
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await pageOf('ไม่พบงานนี้');
    expect(screen.queryByText('ห้องประชุมชั้น 2')).not.toBeInTheDocument();
  });

  it('says why it did not load, and loads it again on request', async () => {
    const user = userEvent.setup();
    const api = open({ [PATH]: noConnection });
    expect(screen.getByText('กำลังโหลดงาน')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดงานไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    api[PATH] = answerWith({});
    await user.click(screen.getByRole('button', { name: 'โหลดงานอีกครั้ง' }));
    await pageOf('ประชุมประจำเดือน');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('the history of a task', () => {
  const HISTORY = 'GET /api/audit/tasks/7';
  const values = {
    title: 'ประชุมทีม',
    startDate: '2026-12-16',
    endDate: '2026-12-16',
    startTime: '09:00',
    endTime: null,
    location: '',
    description: '',
    status: 'draft',
    isAllStaff: false,
    assigneeIds: [9, 3],
  } as const;
  const added: Change = {
    id: 40,
    occurredAt: '2026-12-13T18:05:00.000Z',
    actor: { kind: 'staff', staffId: 2 },
    note: '',
    entityType: 'task',
    entityId: 7,
    action: 'task.create',
    before: null,
    after: { ...values, assigneeIds: [...values.assigneeIds] },
  };
  const confirmed: Change = {
    ...added,
    id: 41,
    actor: { kind: 'staff', staffId: 9 },
    action: 'task.confirm',
    before: added.after,
    after: { ...added.after, status: 'confirmed', assigneeIds: [3, 9] },
  };
  const historyWith =
    (changes: Change[], nextBefore: number | null = null) =>
    () =>
      Response.json({ changes, nextBefore } satisfies ChangeList);
  const answers = {
    [PATH]: answerWith({}),
    'GET /api/staff/names': () =>
      Response.json({
        staff: [
          { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' },
          { id: 9, name: 'นางตัวแทน ช่วยเหลือ' },
          { id: 3, name: 'นายทดลอง ใจเย็น' },
        ],
      }),
  };
  const openWithHistory = (
    history: () => Response | Promise<Response>,
    task: Partial<TaskDetails> = {},
  ) =>
    open({ ...answers, [PATH]: answerWith(task), [HISTORY]: history }, undefined, undefined, true);
  const section = () => screen.findByRole('region', { name: 'ประวัติการแก้ไข' });
  const titlesIn = (history: HTMLElement) =>
    within(history)
      .getAllByRole('heading', { level: 3 })
      .map((row) => row.textContent);

  it('stands on its page, newest first, with only what changed, in words', async () => {
    openWithHistory(historyWith([confirmed, added]));

    const history = await section();
    // The page says which task it is.
    expect(titlesIn(history)).toEqual(['ยืนยันงาน', 'เพิ่มงาน']);
    const [first] = within(history).getAllByRole('listitem');
    expect(first).toHaveTextContent('โดย นางตัวแทน ช่วยเหลือ');
    expect(first).toHaveTextContent('14 ธันวาคม 2569 เวลา 01:05 น.');
    expect(
      within(first!)
        .getAllByRole('definition')
        .map((value) => value.textContent),
    ).toEqual([
      'เดิม นางตัวแทน ช่วยเหลือ, นายทดลอง ใจเย็น',
      'ใหม่ นายทดลอง ใจเย็น, นางตัวแทน ช่วยเหลือ',
      'เดิม ร่าง',
      'ใหม่ ยืนยันแล้ว',
    ]);
  });

  it('is neither shown to anyone else nor asked for', async () => {
    open(answers);
    await pageOf('ประชุมประจำเดือน');
    expect(screen.queryByText('ประวัติการแก้ไข')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes on from the last row on request, and moves there', async () => {
    const user = userEvent.setup();
    const api = openWithHistory(historyWith([confirmed], 41));
    api[`${HISTORY}?before=41`] = historyWith([added]);

    const history = await section();
    await user.click(within(history).getByRole('button', { name: 'ดูเพิ่ม' }));
    await waitFor(() => expect(titlesIn(history)).toEqual(['ยืนยันงาน', 'เพิ่มงาน']));
    expect(within(history).getAllByRole('listitem')[1]).toHaveFocus();
    expect(within(history).queryByRole('button', { name: 'ดูเพิ่ม' })).not.toBeInTheDocument();
  });

  it('holds what was just done on the page', async () => {
    const user = userEvent.setup();
    const api = openWithHistory(historyWith([added]), { status: 'draft', actions: ['confirm'] });
    const history = await section();

    api['PUT /api/tasks/7/status'] = answerWith({ status: 'confirmed' });
    api[PATH] = answerWith({ status: 'confirmed' });
    api[HISTORY] = historyWith([confirmed, added]);
    await user.click(button('ยืนยันงาน'));
    await waitFor(() => expect(titlesIn(history)).toEqual(['ยืนยันงาน', 'เพิ่มงาน']));
  });

  it('holds what someone else did first, once the latest task is asked for', async () => {
    const user = userEvent.setup();
    const api = openWithHistory(historyWith([added]), { status: 'draft', actions: ['confirm'] });
    const history = await section();

    api['PUT /api/tasks/7/status'] = errorAnswer(409, 'CHANGED_MEANWHILE');
    await user.click(button('ยืนยันงาน'));
    api[PATH] = answerWith({ status: 'confirmed' });
    api[HISTORY] = historyWith([confirmed, added]);
    await user.click(await screen.findByRole('button', { name: 'โหลดข้อมูลล่าสุด' }));
    await waitFor(() => expect(titlesIn(history)).toEqual(['ยืนยันงาน', 'เพิ่มงาน']));
  });

  it('says so when nothing is recorded, as for a task that was imported', async () => {
    openWithHistory(historyWith([]));
    expect(await section()).toHaveTextContent('ยังไม่มีประวัติการแก้ไขของงานนี้');
  });

  it('says why it did not load, beside a task that did, and loads again', async () => {
    const user = userEvent.setup();
    const api = openWithHistory(noConnection);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดประวัติการแก้ไขไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(fact('สถานที่')).toEqual(['ห้องประชุมชั้น 2']);

    api[HISTORY] = historyWith([added]);
    await user.click(button('โหลดประวัติอีกครั้ง'));
    expect(titlesIn(await section())).toEqual(['เพิ่มงาน']);
  });
});
