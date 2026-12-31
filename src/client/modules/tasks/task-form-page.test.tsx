import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import type { TaskDetails } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { sheetIsGone } from '@/test/sheet';
import { EditTaskPage } from './edit-task-page';
import { TaskFormPage } from './task-form-page';
import { TaskPage } from './task-page';

// Still Tuesday 15 December in UTC, and already Wednesday the 16th in Thailand.
const NOW = '2026-12-15T17:30:00.000Z';

beforeEach(() => {
  // Only the date, so that waiting for the page still works.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const person = (id: number, name: string, department: string | null): StaffDirectoryEntry => ({
  id,
  name,
  departmentId: department ? 1 : null,
  department,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  birthday: null,
});

const HEAD = person(5, 'นายตัวอย่าง นำทาง', null);
const HELPER = person(9, 'นางตัวแทน ช่วยเหลือ', 'กลุ่มงานบริหาร');
const CALM = person(3, 'นายทดลอง ใจเย็น', 'กลุ่มงานส่งเสริมสุขภาพ');

const directoryOf = (staff: StaffDirectoryEntry[]) => () => Response.json({ staff });

const SAVED_TASK: TaskDetails = {
  id: 41,
  title: 'ประชุมทีม',
  startDate: '2026-12-18',
  endDate: '2026-12-18',
  startTime: null,
  endTime: null,
  location: '',
  description: '',
  status: 'confirmed',
  isAllStaff: false,
  assignees: [],
  creator: { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' },
  attachments: [],
  removedAttachments: [],
  updatedAt: '2026-12-15T17:30:00.000Z',
  actions: ['edit', 'cancel'],
};

const DIRECTORY = 'GET /api/staff/directory';
const LOCATIONS = 'GET /api/tasks/locations';
const ADD = 'POST /api/tasks';

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{pathname + search}</output>;
}

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;

/** Stands in for the button of the browser or the phone, which a modal does not cover. */
function WayBack() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => void navigate(-1)}>ย้อนกลับ</button>
      <button onClick={() => void navigate(1)}>ไปข้างหน้า</button>
    </>
  );
}
// Without moving the focus, as the real one.
const goBack = () => fireEvent.click(screen.getByText('ย้อนกลับ'));
const goForward = () => fireEvent.click(screen.getByText('ไปข้างหน้า'));

/** A tap beside a sheet closes it only once it cannot be the second of the two that opened it. */
const pastDoubleTap = () => new Promise((resolve) => setTimeout(resolve, 550));

/** Opens the form. `sent` holds the body of each request to save. */
async function openForm(
  answers: Parameters<typeof fakeApi>[0] = {},
  state?: object,
  path = '/new-task',
) {
  const { pathname, search } = new URL(path, 'http://localhost');
  const user = userEvent.setup();
  const sent: unknown[] = [];
  const api = fakeApi({
    [DIRECTORY]: directoryOf([HEAD, HELPER, CALM]),
    [LOCATIONS]: () => Response.json({ locations: ['ห้องประชุมชั้น 2', 'ศาลาตัวอย่าง'] }),
    [ADD]: (body) => {
      sent.push(body);
      return Response.json({ id: 41 }, { status: 201 });
    },
    'GET /api/tasks/41': () => Response.json({ task: SAVED_TASK }),
    ...answers,
  });
  renderWithProviders(
    <>
      <Routes>
        <Route path="/new-task" element={<TaskFormPage />} />
        <Route path="/tasks/:id" element={<TaskPage showsHistory={false} />} />
        <Route path="/tasks/:id/edit" element={<EditTaskPage />} />
      </Routes>
      <Address />
      <WayBack />
    </>,
    ['/before', { pathname, search, state }],
  );
  return { user, api, sent };
}

type User = Awaited<ReturnType<typeof openForm>>['user'];

const field = (name: string) => screen.getByRole('textbox', { name: new RegExp(`^${name}`) });
const titleField = () => screen.findByRole('textbox', { name: 'ชื่องาน' });
const dateButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const button = (name: string) => screen.getByRole('button', { name });
const box = ({ name }: { name: string }) =>
  screen.getByRole('checkbox', { name: new RegExp(`^${name}`) });
const chosen = () =>
  within(screen.getByRole('list', { name: 'ผู้รับผิดชอบที่เลือก' }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('p')?.textContent);

async function pickDate(user: User, name: string, day: RegExp) {
  await user.click(dateButton(name));
  await user.click(within(screen.getByRole('grid')).getByRole('button', { name: day }));
  await sheetIsGone();
}

async function fillRequired(user: User) {
  await user.type(await titleField(), 'ประชุมทีม');
  await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
}

describe('saving a new task', () => {
  it('needs only a title and a first day, and leads to the page of the confirmed task', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await user.click(button('บันทึกและยืนยัน'));

    expect(await screen.findByRole('heading', { level: 1, name: 'ประชุมทีม' })).toBeInTheDocument();
    expect(address()).toBe('/tasks/41');
    const notice = screen.getByText('บันทึกและยืนยันงาน ประชุมทีม แล้ว').closest('[role=status]');
    expect(notice).toHaveFocus();
    expect(sent).toEqual([
      {
        title: 'ประชุมทีม',
        startDate: '2026-12-18',
        endDate: '2026-12-18',
        startTime: null,
        endTime: null,
        location: '',
        description: '',
        status: 'confirmed',
        isAllStaff: false,
        assigneeIds: [],
      },
    ]);
  });

  it('keeps a draft with the other button, and sends every field as it was filled in', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await pickDate(user, 'วันสิ้นสุด', /^เสาร์ 19 /);
    await user.type(field('เวลาเริ่ม'), '930');
    await user.type(field('เวลาสิ้นสุด'), '13.05');
    await user.type(screen.getByRole('combobox', { name: /^สถานที่/ }), ' ศาลาตัวอย่าง');
    await user.click(box(CALM));
    await user.click(box(HEAD));
    await user.type(field('รายละเอียด'), 'บรรทัดแรก{Enter}บรรทัดที่สอง');
    await user.click(button('บันทึกเป็นร่าง'));

    expect(await screen.findByText('บันทึกร่างงาน ประชุมทีม แล้ว')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        title: 'ประชุมทีม',
        startDate: '2026-12-18',
        endDate: '2026-12-19',
        startTime: '09:30',
        endTime: '13:05',
        location: 'ศาลาตัวอย่าง',
        description: 'บรรทัดแรก\nบรรทัดที่สอง',
        status: 'draft',
        isAllStaff: false,
        assigneeIds: [CALM.id, HEAD.id],
      },
    ]);
  });

  it('is under way once, however often the buttons are pressed', async () => {
    const { user } = await openForm({ [ADD]: () => new Promise(() => {}) });
    await fillRequired(user);
    await user.click(button('บันทึกเป็นร่าง'));

    expect(button('กำลังบันทึก…')).toBeDisabled();
    expect(button('บันทึกและยืนยัน')).toBeDisabled();
  });
});

describe('what cannot be saved', () => {
  it('is named above the form and under each field, and nothing is sent', async () => {
    const { user, sent } = await openForm();
    await titleField();
    await user.click(button('บันทึกและยืนยัน'));

    expect(screen.getByRole('alert')).toHaveTextContent('ยังบันทึกงานไม่ได้');
    expect(field('ชื่องาน')).toHaveFocus();
    expect(field('ชื่องาน')).toHaveAccessibleDescription('กรอกชื่องาน');
    expect(dateButton('วันเริ่ม')).toHaveAccessibleDescription('เลือกวันเริ่ม');
    expect(sent).toEqual([]);
  });

  it('is an end that comes before the start', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await pickDate(user, 'วันสิ้นสุด', /^พฤหัสบดี 17 /);
    await user.type(field('เวลาเริ่ม'), '1300');
    await user.type(field('เวลาสิ้นสุด'), '1200');
    await user.click(button('บันทึกและยืนยัน'));

    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleDescription(/วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่ม/);
    expect(field('เวลาสิ้นสุด')).toHaveAccessibleDescription(/เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม/);
    expect(dateButton('วันสิ้นสุด')).toHaveFocus();

    await user.click(button('ล้างวันสิ้นสุด'));
    await user.clear(field('เวลาเริ่ม'));
    await user.click(button('บันทึกและยืนยัน'));
    expect(field('เวลาเริ่ม')).toHaveAccessibleDescription(/กรอกเวลาเริ่ม หรือล้างเวลาสิ้นสุด/);
    expect(sent).toEqual([]);
  });

  it('is more than 31 days, or a first day over 2 years ahead', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await user.click(dateButton('วันสิ้นสุด'));
    await user.click(button('เดือนถัดไป'));
    await user.click(within(screen.getByRole('grid')).getByRole('button', { name: /^จันทร์ 18 / }));
    await user.click(button('บันทึกและยืนยัน'));
    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleDescription(/งานหนึ่งยาวได้ไม่เกิน 31 วัน/);

    await user.click(button('ล้างวันสิ้นสุด'));
    await user.click(dateButton('วันเริ่ม'));
    // The list of months reaches one year at a time.
    await user.selectOptions(screen.getByRole('combobox', { name: 'เดือน' }), 'ธันวาคม 2570');
    await user.selectOptions(screen.getByRole('combobox', { name: 'เดือน' }), 'ธันวาคม 2571');
    await user.click(within(screen.getByRole('grid')).getByRole('button', { name: /^อาทิตย์ 17 / }));
    await user.click(button('บันทึกและยืนยัน'));
    expect(dateButton('วันเริ่ม')).toHaveAccessibleDescription('วันเริ่มอยู่ล่วงหน้าได้ไม่เกิน 2 ปี');
    expect(sent).toEqual([]);
  });

  it('is a time that makes no sense, which stays as it was typed', async () => {
    const { user } = await openForm();
    await fillRequired(user);
    await user.type(field('เวลาเริ่ม'), '9');
    await user.type(field('เวลาสิ้นสุด'), '13.5');
    await user.click(button('บันทึกและยืนยัน'));

    expect(field('เวลาเริ่ม')).toHaveValue('09:00');
    expect(field('เวลาสิ้นสุด')).toHaveValue('13.5');
    expect(field('เวลาสิ้นสุด')).toHaveAccessibleDescription(/กรอกเวลาแบบ 24 ชั่วโมง เช่น 09:00/);
  });

  it.each([
    ['the connection fails', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
  ])('says why when %s, and keeps what was filled in', async (_, failure, advice) => {
    const { user } = await openForm({ [ADD]: failure });
    await fillRequired(user);
    await user.click(box(CALM));
    await user.click(button('บันทึกและยืนยัน'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังบันทึกงานไม่ได้');
    expect(alert).toHaveTextContent(advice);
    expect(alert).toHaveFocus();
    expect(field('ชื่องาน')).toHaveValue('ประชุมทีม');
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม ศุกร์ 18 ธันวาคม 2569');
    expect(chosen()).toEqual([CALM.name]);
    expect(button('บันทึกและยืนยัน')).toBeEnabled();
  });

  it('names an assignee who has left since the form opened, to be taken out', async () => {
    const { user, api, sent } = await openForm();
    const save = api[ADD]!;
    await fillRequired(user);
    await user.click(box(HELPER));
    await user.click(box(CALM));
    api[ADD] = errorAnswer(409, 'ASSIGNEE_UNAVAILABLE');
    api[DIRECTORY] = directoryOf([HEAD, HELPER]);
    await user.click(button('บันทึกและยืนยัน'));

    const people = screen.getByRole('group', { name: /^ผู้รับผิดชอบ/ });
    await waitFor(() => expect(people).toHaveFocus());
    expect(people).toHaveAccessibleDescription('มีคนที่ไม่ปฏิบัติงานแล้ว เอาคนนั้นออกแล้วบันทึกอีกครั้ง');
    expect(await within(people).findByText('ไม่ปฏิบัติงาน')).toBeInTheDocument();
    expect(chosen()).toEqual([HELPER.name, CALM.name]);
    expect(screen.queryByRole('checkbox', { name: /^นายทดลอง/ })).not.toBeInTheDocument();

    api[ADD] = save;
    await user.click(button(`เอา ${CALM.name} ออก`));
    await user.click(button('บันทึกและยืนยัน'));
    expect(await screen.findByRole('heading', { level: 1, name: 'ประชุมทีม' })).toBeInTheDocument();
    expect(sent).toMatchObject([{ assigneeIds: [HELPER.id] }]);
  });
});

describe('the days', () => {
  it('come from a calendar over the page, which opens at the day chosen before', async () => {
    const { user } = await openForm();
    await titleField();
    await user.click(dateButton('วันเริ่ม'));
    const sheet = screen.getByRole('dialog', { name: 'เลือกวันเริ่ม' });
    expect(within(sheet).getByRole('button', { name: /^พุธ 16 ธันวาคม 2569/ })).toHaveFocus();

    // As an impatient person does.
    await user.click(button('เดือนถัดไป'));
    await user.dblClick(within(sheet).getByRole('button', { name: /^จันทร์ 4 มกราคม 2570/ }));
    await sheetIsGone();
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม จันทร์ 4 มกราคม 2570');
    expect(dateButton('วันเริ่ม')).toHaveFocus();
    expect(address()).toBe('/new-task');

    await user.click(dateButton('วันเริ่ม'));
    expect(screen.getByRole('button', { name: /^จันทร์ 4 มกราคม 2570/ })).toHaveFocus();
  });

  it.each<[string, (user: User) => Promise<void>]>([
    ['its button', (user) => user.click(button('ปิด'))],
    [
      'a tap on the page around it',
      async (user) => {
        await pastDoubleTap();
        await user.click(screen.getByRole('dialog'));
      },
    ],
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['the way back of the browser', async () => void goBack()],
  ])('stay as they were when the calendar is closed with %s', async (_way, close) => {
    const { user } = await openForm({}, { schedule: '?month=2027-03' });
    await fillRequired(user);
    await user.click(dateButton('วันเริ่ม'));
    await user.click(button('เดือนถัดไป'));

    await close(user);
    await sheetIsGone();
    expect(dateButton('วันเริ่ม')).toHaveFocus();
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม ศุกร์ 18 ธันวาคม 2569');
    expect(field('ชื่องาน')).toHaveValue('ประชุมทีม');
    expect(screen.getByRole('link', { name: 'ยกเลิกการเพิ่ม' })).toHaveAttribute(
      'href',
      '/tasks?month=2027-03',
    );

    // Nothing is left to close, so the next one leaves the form.
    goBack();
    expect(address()).toBe('/before');
  });

  it('come from its own calendar in the Buddhist Era, and no field is the browser’s own', async () => {
    const { user } = await openForm();
    await titleField();
    await user.click(dateButton('วันเริ่ม'));

    expect(screen.getByRole('grid', { name: 'ธันวาคม 2569' })).toBeInTheDocument();
    expect(document.querySelector('[type=date], [type=time], [type=datetime-local]')).toBeNull();
  });

  it('may have passed, which the form says and still saves', async () => {
    const { user, sent } = await openForm();
    const passed = 'วันที่นี้ผ่านไปแล้ว งานจะบันทึกเป็นงานย้อนหลัง';
    await user.type(await titleField(), 'ประชุมย้อนหลัง');
    await pickDate(user, 'วันเริ่ม', /^อังคาร 15 /);
    expect(screen.getByText(passed)).toBeInTheDocument();

    // It still runs today.
    await pickDate(user, 'วันสิ้นสุด', /^พุธ 16 /);
    expect(screen.queryByText(passed)).not.toBeInTheDocument();

    await user.click(button('ล้างวันสิ้นสุด'));
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toMatchObject([{ startDate: '2026-12-15' }]));
  });
});

describe('the hours', () => {
  const listOf = (name: string) => screen.getByRole('listbox', { name: `เลือก${name}` });
  const time = (name: string) => screen.getByRole('option', { name });
  const openList = (user: User, name: string) => user.click(button(`เลือก${name}จากรายการ`));

  it('can be chosen from a list of every half hour, which opens at the start of a working day', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await openList(user, 'เวลาเริ่ม');
    expect(screen.getByRole('dialog', { name: 'เลือกเวลาเริ่ม' })).toContainElement(listOf('เวลาเริ่ม'));
    const times = within(listOf('เวลาเริ่ม')).getAllByRole('option');
    expect(times).toHaveLength(48);
    expect([times[0], times[1], times[47]].map((each) => each?.textContent)).toEqual([
      '00:00',
      '00:30',
      '23:30',
    ]);
    expect(time('08:00')).toHaveFocus();
    expect(screen.queryByRole('option', { selected: true })).not.toBeInTheDocument();

    await user.dblClick(time('13:30'));
    await sheetIsGone();
    expect(field('เวลาเริ่ม')).toHaveValue('13:30');
    expect(button('เลือกเวลาเริ่มจากรายการ')).toHaveFocus();

    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toMatchObject([{ startTime: '13:30', endTime: null }]));
  });

  it.each([
    ['at the time in the field', '1330', 'เวลาเริ่ม', '13:30', true],
    ['at the half hour before a time that is not in it', '9:47', 'เวลาเริ่ม', '09:30', false],
    [
      'at the start of a working day when the field makes no sense',
      '9:7',
      'เวลาเริ่ม',
      '08:00',
      false,
    ],
    ['after the start, for the end', '1330', 'เวลาสิ้นสุด', '14:00', false],
    ['after a start that is not in it, for the end', '9:47', 'เวลาสิ้นสุด', '10:00', false],
    ['at the last one, for the end of what starts then', '2345', 'เวลาสิ้นสุด', '23:30', false],
  ])('open the list %s', async (_where, start, name, opensAt, isSelected) => {
    const { user } = await openForm();
    await titleField();
    await user.type(field('เวลาเริ่ม'), start);
    await openList(user, name);

    expect(time(opensAt)).toHaveFocus();
    expect(time(opensAt)).toHaveAttribute('aria-selected', String(isSelected));
  });

  it('can be reached in the list with the keys', async () => {
    const { user } = await openForm();
    await titleField();
    await openList(user, 'เวลาเริ่ม');
    await user.keyboard('{ArrowRight}');
    expect(time('08:30')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(time('10:30')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowLeft}{ArrowLeft}');
    expect(time('07:30')).toHaveFocus();
    await user.keyboard('{Home}{ArrowLeft}{ArrowUp}');
    expect(time('00:00')).toHaveFocus();
    await user.keyboard('{End}{ArrowRight}{ArrowDown}');
    expect(time('23:30')).toHaveFocus();

    await user.keyboard('{Enter}');
    await sheetIsGone();
    expect(field('เวลาเริ่ม')).toHaveValue('23:30');
  });

  it('stay as they were when the list is closed, and can be emptied again', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await user.type(field('เวลาเริ่ม'), '9.30');
    await openList(user, 'เวลาเริ่ม');
    goBack();
    await sheetIsGone();
    expect(address()).toBe('/new-task');
    expect(field('เวลาเริ่ม')).toHaveValue('09:30');
    expect(button('เลือกเวลาเริ่มจากรายการ')).toHaveFocus();

    await user.clear(field('เวลาเริ่ม'));
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toMatchObject([{ startTime: null }]));
  });
});

describe('a sheet', () => {
  it('stays for the second tap of a double tap, which would land on the page under it', async () => {
    const { user } = await openForm();
    await titleField();
    await user.click(dateButton('วันเริ่ม'));
    await user.click(screen.getByRole('button', { name: /^พฤหัสบดี 31 ธันวาคม 2569/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await sheetIsGone();

    await user.click(button('เลือกเวลาเริ่มจากรายการ'));
    await user.click(screen.getByRole('option', { name: '23:30' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await sheetIsGone();
  });

  it('does not open while the task is being saved, or the way back would lead to an empty form', async () => {
    const { user } = await openForm({ [ADD]: () => new Promise<never>(() => undefined) });
    await fillRequired(user);
    await user.click(button('บันทึกและยืนยัน'));

    expect(dateButton('วันเริ่ม')).toBeDisabled();
    expect(dateButton('วันสิ้นสุด')).toBeDisabled();
    expect(button('เลือกเวลาเริ่มจากรายการ')).toBeDisabled();
    expect(button('เลือกเวลาสิ้นสุดจากรายการ')).toBeDisabled();
  });

  it('is not there again on the way forward from the saved task', async () => {
    const { user } = await openForm();
    await fillRequired(user);
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(address()).not.toBe('/new-task'));

    goForward();
    await titleField();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the assignees', () => {
  it('are offered in the order of the directory', async () => {
    await openForm();
    await titleField();
    expect(
      screen.getAllByRole('checkbox').map((each) => each.closest('label')?.textContent),
    ).toEqual([
      'นายตัวอย่าง นำทาง ไม่สังกัดกลุ่มงาน',
      'นางตัวแทน ช่วยเหลือ กลุ่มงานบริหาร',
      'นายทดลอง ใจเย็น กลุ่มงานส่งเสริมสุขภาพ',
    ]);
  });

  it('stand in the order they were ticked, which the buttons change', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    for (const each of [HELPER, HEAD, CALM]) {
      await user.click(box(each));
    }
    expect(chosen()).toEqual([HELPER.name, HEAD.name, CALM.name]);

    await user.click(button(`เลื่อน ${CALM.name} ขึ้น`));
    expect(chosen()).toEqual([HELPER.name, CALM.name, HEAD.name]);
    expect(button(`เลื่อน ${CALM.name} ขึ้น`)).toHaveFocus();
    expect(screen.getByText(`${CALM.name} อยู่ลำดับที่ 2 จาก 3`)).toBeInTheDocument();
    await user.click(button(`เลื่อน ${HELPER.name} ลง`));
    expect(chosen()).toEqual([CALM.name, HELPER.name, HEAD.name]);
    // At either end the button just pressed can no longer be used.
    await user.click(button(`เลื่อน ${HELPER.name} ลง`));
    expect(button(`เลื่อน ${HELPER.name} ขึ้น`)).toHaveFocus();

    await user.click(box(HEAD));
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toMatchObject([{ assigneeIds: [CALM.id, HELPER.id] }]));
  });

  it('are either everyone or a list, never both', async () => {
    const { user, sent } = await openForm();
    await fillRequired(user);
    await user.click(box(CALM));
    await user.click(screen.getByRole('radio', { name: 'ทุกคน' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toMatchObject([{ isAllStaff: true, assigneeIds: [] }]));
  });
});

describe('opening the form', () => {
  it('suggests locations in the order that the API gives', async () => {
    await openForm();
    await titleField();
    const location = screen.getByRole<HTMLInputElement>('combobox', { name: /^สถานที่/ });
    await waitFor(() =>
      expect([...location.list!.options].map((option) => option.value)).toEqual([
        'ห้องประชุมชั้น 2',
        'ศาลาตัวอย่าง',
      ]),
    );
  });

  it('goes on without suggestions when they do not load', async () => {
    const { user, sent } = await openForm({ [LOCATIONS]: noConnection });
    await fillRequired(user);
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('says so when the names do not load, and loads them again on request', async () => {
    const { user, api } = await openForm({ [DIRECTORY]: noConnection });
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิดฟอร์มเพิ่มงานไม่สำเร็จ');

    api[DIRECTORY] = directoryOf([HEAD]);
    await user.click(button('โหลดฟอร์มอีกครั้ง'));
    expect(await titleField()).toBeInTheDocument();
  });

  it('leads back to the month of the Schedule that it came from', async () => {
    await openForm({}, { schedule: '?month=2027-03' });
    await titleField();
    for (const name of ['ตารางงาน', 'ยกเลิกการเพิ่ม']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/tasks?month=2027-03');
    }
  });
});

describe('editing a task', () => {
  const TASK_PATH = 'GET /api/tasks/41';
  const SAVE = 'PUT /api/tasks/41';
  const NEWER = '2026-12-16T02:00:00.000Z';

  const KEPT: TaskDetails = {
    ...SAVED_TASK,
    title: 'ลงพื้นที่',
    startDate: '2026-12-10',
    endDate: '2026-12-11',
    startTime: '09:00',
    location: 'ศาลาตัวอย่าง',
    description: 'เตรียมอุปกรณ์',
    assignees: [
      { id: 6, name: 'นายจำลอง ย้ายแล้ว', isActive: false },
      { id: CALM.id, name: CALM.name, isActive: true },
    ],
  };
  const answerWith =
    (values: Partial<TaskDetails> = {}) =>
    () =>
      Response.json({ task: { ...KEPT, ...values } });

  async function openEdit(task: Partial<TaskDetails> = {}, state?: object) {
    const saved: unknown[] = [];
    const opened = await openForm(
      {
        [TASK_PATH]: answerWith(task),
        [SAVE]: (body) => {
          saved.push(body);
          const { title, status } = body as TaskDetails;
          const after = answerWith({ title, status, updatedAt: NEWER });
          opened.api[TASK_PATH] = after;
          return after();
        },
      },
      state,
      '/tasks/41/edit',
    );
    return { ...opened, saved };
  }

  it('starts from the values of the task, and sends all of them with the version it saw', async () => {
    const { user, saved } = await openEdit();
    expect(await titleField()).toHaveValue('ลงพื้นที่');
    expect(screen.getByRole('heading', { level: 1, name: 'แก้ไขงาน' })).toBeInTheDocument();
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม พฤหัสบดี 10 ธันวาคม 2569');
    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleName(/11 ธันวาคม 2569/);
    expect(field('เวลาเริ่ม')).toHaveValue('09:00');
    expect(chosen()).toEqual(['นายจำลอง ย้ายแล้ว', CALM.name]);

    await user.clear(await titleField());
    await user.type(await titleField(), 'ลงพื้นที่รอบสอง');
    // A confirmed task has nothing left to choose.
    expect(screen.queryByRole('button', { name: /ร่าง|ยืนยัน/ })).not.toBeInTheDocument();
    await user.click(button('บันทึกงาน'));

    expect(await screen.findByText('บันทึกงาน ลงพื้นที่รอบสอง แล้ว')).toBeInTheDocument();
    expect(address()).toBe('/tasks/41');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ลงพื้นที่รอบสอง');
    expect(saved).toEqual([
      {
        title: 'ลงพื้นที่รอบสอง',
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        startTime: '09:00',
        endTime: null,
        location: 'ศาลาตัวอย่าง',
        description: 'เตรียมอุปกรณ์',
        status: 'confirmed',
        isAllStaff: false,
        assigneeIds: [6, CALM.id],
        updatedAt: KEPT.updatedAt,
      },
    ]);
  });

  it('marks an assignee who has left, who can be taken out and not chosen again', async () => {
    const { user, saved } = await openEdit();
    await titleField();
    const people = screen.getByRole('group', { name: /^ผู้รับผิดชอบ/ });
    expect(within(people).getAllByText('ไม่ปฏิบัติงาน')).toHaveLength(1);
    await user.click(button('เอา นายจำลอง ย้ายแล้ว ออก'));
    expect(screen.queryByRole('checkbox', { name: /^นายจำลอง/ })).not.toBeInTheDocument();
    await user.click(button('บันทึกงาน'));
    await waitFor(() => expect(saved).toMatchObject([{ assigneeIds: [CALM.id] }]));
  });

  it.each([
    ['บันทึกเป็นร่าง', 'draft', 'บันทึกร่างงาน ลงพื้นที่ แล้ว'],
    ['บันทึกและยืนยัน', 'confirmed', 'บันทึกและยืนยันงาน ลงพื้นที่ แล้ว'],
  ])('keeps a draft or confirms it: %s', async (name, status, message) => {
    const { user, saved } = await openEdit({ status: 'draft', actions: ['edit', 'confirm'] });
    await titleField();
    await user.click(button(name));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(saved).toMatchObject([{ status }]);
  });

  it('lets a long Imported Task keep its days, and limits only new ones', async () => {
    const long = { startDate: '2026-10-01', endDate: '2026-12-11', creator: null };
    const { user, saved } = await openEdit(long);
    await titleField();
    await pickDate(user, 'วันสิ้นสุด', /^เสาร์ 12 /);
    await user.click(button('บันทึกงาน'));
    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleDescription(/งานหนึ่งยาวได้ไม่เกิน 31 วัน/);
    expect(saved).toEqual([]);

    await pickDate(user, 'วันสิ้นสุด', /^ศุกร์ 11 /);
    await user.click(button('บันทึกงาน'));
    await waitFor(() => expect(saved).toHaveLength(1));
  });

  it('keeps what was typed when someone else saved first, until the latest is asked for', async () => {
    const { user, api, saved } = await openEdit();
    const save = api[SAVE]!;
    await user.type(await titleField(), ' ของฉัน');
    api[SAVE] = errorAnswer(409, 'CHANGED_MEANWHILE');
    api[TASK_PATH] = answerWith({ title: 'ของคนอื่น', updatedAt: NEWER });
    await user.click(button('บันทึกงาน'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('มีคนแก้งานนี้ไปก่อนแล้ว');
    expect(alert).toHaveFocus();
    expect(field('ชื่องาน')).toHaveValue('ลงพื้นที่ ของฉัน');

    api[SAVE] = save;
    await user.click(button('โหลดข้อมูลล่าสุด'));
    const loaded = await screen.findByText('โหลดข้อมูลล่าสุดแล้ว');
    expect(field('ชื่องาน')).toHaveValue('ของคนอื่น');
    expect(loaded.closest('[role=status]')).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(field('ชื่องาน'), ' และของฉัน');
    await user.click(button('บันทึกงาน'));
    await waitFor(() =>
      expect(saved).toMatchObject([{ title: 'ของคนอื่น และของฉัน', updatedAt: NEWER }]),
    );
  });

  it('says why it was not saved, and keeps what was typed', async () => {
    const { user, api } = await openEdit();
    await user.type(await titleField(), ' ของฉัน');
    api[SAVE] = errorAnswer(404, 'TASK_NOT_FOUND');
    await user.click(button('บันทึกงาน'));
    expect(await screen.findByRole('alert')).toHaveTextContent('ไม่พบงานนี้แล้ว');
    expect(field('ชื่องาน')).toHaveValue('ลงพื้นที่ ของฉัน');
  });

  it('keeps what was typed when someone comes back to the tab', async () => {
    const { user, api, saved } = await openEdit();
    await user.type(await titleField(), ' ต่อ');
    api[TASK_PATH] = answerWith({ title: 'ของคนอื่น', updatedAt: NEWER });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await user.click(button('บันทึกงาน'));
    await waitFor(() =>
      expect(saved).toMatchObject([{ title: 'ลงพื้นที่ ต่อ', updatedAt: KEPT.updatedAt }]),
    );
    focusManager.setFocused(undefined);
  });

  it.each([
    ['cancelled', { status: 'cancelled', actions: ['restore'] }, 'กู้งานกลับก่อน'],
    ['of someone else', { actions: [] }, 'ผู้สร้างกับผู้ดูแลตารางงาน'],
  ] as [string, Partial<TaskDetails>, string][])(
    'is not offered for a task that is %s',
    async (_what, task, reason) => {
      await openEdit(task);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'แก้ไขงานนี้ไม่ได้' }),
      ).toBeInTheDocument();
      expect(screen.getByText(new RegExp(reason))).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'กลับไปหน้าของงาน' })).toHaveAttribute(
        'href',
        '/tasks/41',
      );
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    },
  );

  it.each([
    ['one that does not exist, or a draft of someone else', '/tasks/41/edit'],
    ['an address that names none', '/tasks/abc/edit'],
  ])('is not possible without a task: %s', async (_what, pathname) => {
    await openForm({ [TASK_PATH]: errorAnswer(404, 'TASK_NOT_FOUND') }, undefined, pathname);
    expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบงานนี้' })).toBeInTheDocument();
  });

  it('says so when the task does not load, and loads it again on request', async () => {
    const { user, api } = await openForm(
      { [TASK_PATH]: noConnection },
      undefined,
      '/tasks/41/edit',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิดฟอร์มแก้ไขงานไม่สำเร็จ');
    api[TASK_PATH] = answerWith();
    await user.click(button('โหลดฟอร์มอีกครั้ง'));
    expect(await titleField()).toHaveValue('ลงพื้นที่');
    expect(screen.queryByText('โหลดข้อมูลล่าสุดแล้ว')).not.toBeInTheDocument();
  });

  it('leads back to the task, and from there to the month that it came from', async () => {
    const { user } = await openEdit({}, { schedule: '?month=2027-03' });
    await titleField();
    expect(screen.getByRole('link', { name: 'ลงพื้นที่' })).toHaveAttribute('href', '/tasks/41');
    await user.click(screen.getByRole('link', { name: 'ยกเลิกการแก้ไข' }));
    expect(await screen.findByRole('link', { name: 'ตารางงาน' })).toHaveAttribute(
      'href',
      '/tasks?month=2027-03',
    );
  });
});

describe('copying a task', () => {
  const ORIGINAL_PATH = 'GET /api/tasks/7';
  const ORIGINAL: TaskDetails = {
    ...SAVED_TASK,
    id: 7,
    title: 'ประชุมประจำเดือน',
    startDate: '2026-11-18',
    endDate: '2026-11-19',
    startTime: '09:00',
    endTime: '12:00',
    location: 'ห้องประชุมชั้น 2',
    description: 'เตรียมผลงาน',
    status: 'cancelled',
    assignees: [
      { id: CALM.id, name: CALM.name, isActive: true },
      { id: 6, name: 'นายจำลอง ย้ายแล้ว', isActive: false },
      { id: HEAD.id, name: HEAD.name, isActive: true },
    ],
    creator: { id: 8, name: 'นายคนอื่น สมมติ' },
    actions: [],
  };
  const originalWith =
    (values: Partial<TaskDetails> = {}) =>
    () =>
      Response.json({ task: { ...ORIGINAL, ...values } });
  const openCopy = (answers: Parameters<typeof fakeApi>[0] = {}, state?: object, copy = '7') =>
    openForm({ [ORIGINAL_PATH]: originalWith(), ...answers }, state, `/new-task?copy=${copy}`);

  it('fills in all but the days, leaves out who has left, and adds a new task', async () => {
    const { user, sent } = await openCopy();
    expect(await titleField()).toHaveValue('ประชุมประจำเดือน');
    expect(screen.getByRole('heading', { level: 1, name: 'เพิ่มงาน' })).toBeInTheDocument();
    expect(
      screen.getByText('สำเนาจาก ประชุมประจำเดือน เลือกวันที่ใหม่ก่อนบันทึก ไฟล์แนบไม่ถูกคัดลอก'),
    ).toBeInTheDocument();
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม ยังไม่เลือก');
    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleName(/ยังไม่เลือก/);
    expect(chosen()).toEqual([CALM.name, HEAD.name]);

    await user.click(button('บันทึกและยืนยัน'));
    expect(dateButton('วันเริ่ม')).toHaveAccessibleDescription('เลือกวันเริ่ม');
    expect(sent).toEqual([]);

    await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
    await user.click(button('บันทึกเป็นร่าง'));
    expect(await screen.findByText('บันทึกร่างงาน ประชุมประจำเดือน แล้ว')).toBeInTheDocument();
    expect(address()).toBe('/tasks/41');
    expect(sent).toEqual([
      {
        title: 'ประชุมประจำเดือน',
        startDate: '2026-12-18',
        endDate: '2026-12-18',
        startTime: '09:00',
        endTime: '12:00',
        location: 'ห้องประชุมชั้น 2',
        description: 'เตรียมผลงาน',
        status: 'draft',
        isAllStaff: false,
        assigneeIds: [CALM.id, HEAD.id],
      },
    ]);
  });

  it('stays for everyone when the original is', async () => {
    const { user, sent } = await openCopy({
      [ORIGINAL_PATH]: originalWith({ isAllStaff: true, assignees: [] }),
    });
    await titleField();
    await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
    await user.click(button('บันทึกและยืนยัน'));
    await waitFor(() =>
      expect(sent).toMatchObject([{ isAllStaff: true, assigneeIds: [], status: 'confirmed' }]),
    );
  });

  it('keeps what was typed when someone comes back to the tab, whatever became of the original', async () => {
    const { user, api } = await openCopy();
    await user.type(await titleField(), ' รอบสอง');
    api[ORIGINAL_PATH] = errorAnswer(404, 'TASK_NOT_FOUND');
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await user.type(await titleField(), ' และสาม');
    expect(field('ชื่องาน')).toHaveValue('ประชุมประจำเดือน รอบสอง และสาม');
    focusManager.setFocused(undefined);
  });

  it.each([
    ['one that does not exist, or a draft of someone else', '7'],
    ['an address that names none', 'abc'],
    ['an address that names nothing', ''],
  ])('is not possible without a task: %s', async (_what, copy) => {
    await openCopy({ [ORIGINAL_PATH]: errorAnswer(404, 'TASK_NOT_FOUND') }, undefined, copy);
    expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบงานนี้' })).toBeInTheDocument();
  });

  it('says so when the original does not load, and loads it again on request', async () => {
    const { user, api } = await openCopy({ [ORIGINAL_PATH]: noConnection });
    expect(await screen.findByRole('alert')).toHaveTextContent('เปิดฟอร์มเพิ่มงานไม่สำเร็จ');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    api[ORIGINAL_PATH] = originalWith();
    await user.click(button('โหลดฟอร์มอีกครั้ง'));
    expect(await titleField()).toHaveValue('ประชุมประจำเดือน');
  });

  it('leads back to the month of the Schedule that it came from', async () => {
    await openCopy({}, { schedule: '?month=2026-11' });
    await titleField();
    for (const name of ['ตารางงาน', 'ยกเลิกการเพิ่ม']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/tasks?month=2026-11');
    }
  });
});
