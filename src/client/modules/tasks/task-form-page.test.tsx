import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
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

const SAVED_TASK = {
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
  updatedAt: '2026-12-15T17:30:00.000Z',
};

const DIRECTORY = 'GET /api/staff/directory';
const LOCATIONS = 'GET /api/tasks/locations';
const ADD = 'POST /api/tasks';

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{pathname + search}</output>;
}

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;

/** Opens the form. `sent` holds the body of each request to save. */
async function openForm(answers: Parameters<typeof fakeApi>[0] = {}, state?: object) {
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
        <Route path="/tasks/:id" element={<TaskPage />} />
      </Routes>
      <Address />
    </>,
    [{ pathname: '/new-task', state }],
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
