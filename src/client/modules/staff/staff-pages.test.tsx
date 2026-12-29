import type { Category, StaffListEntry, StaffRecord } from '@shared/schemas/staff';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { filterButton, openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
import { StaffPages } from './staff-pages';

afterEach(() => {
  vi.restoreAllMocks();
});

const health: Category = { id: 11, name: 'กลุ่มงานส่งเสริมสุขภาพ', isActive: true };
const disease: Category = { id: 12, name: 'กลุ่มงานควบคุมโรค', isActive: true };
const closedDepartment: Category = { id: 13, name: 'กลุ่มงานเดิม', isActive: false };
const official: Category = { id: 21, name: 'ข้าราชการ', isActive: true };
const temporary: Category = { id: 22, name: 'ลูกจ้างชั่วคราว', isActive: true };
const closedType: Category = { id: 23, name: 'ประเภทเดิม', isActive: false };

const head: StaffListEntry = {
  id: 1,
  code: 'EX001',
  name: 'นายตัวอย่าง นำทาง',
  departmentId: null,
  department: null,
  position: 'นักวิชาการสาธารณสุขชำนาญการพิเศษ',
  assignedPositions: ['สาธารณสุขอำเภอ', 'กรรมการ'],
  roles: ['admin'],
  status: 'active',
};
const officer: StaffListEntry = {
  id: 2,
  code: 'EX002',
  name: 'นางสาวสมมติ ตั้งใจงาน',
  departmentId: 11,
  department: health.name,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  roles: ['admin', 'schedule_manager'],
  status: 'active',
};
const former: StaffListEntry = {
  id: 6,
  code: 'EX006',
  name: 'นายจำลอง ย้ายแล้ว',
  departmentId: 12,
  department: disease.name,
  position: 'เจ้าพนักงานสาธารณสุข',
  assignedPositions: [],
  roles: ['admin'],
  status: 'inactive',
};

const answers = () => ({
  'GET /api/staff': () => Response.json({ staff: [head, officer, former] }),
  'GET /api/staff/departments': () =>
    Response.json({ categories: [health, disease, closedDepartment] }),
  'GET /api/staff/employment-types': () =>
    Response.json({ categories: [official, temporary, closedType] }),
});

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{decodeURIComponent(pathname + search)}</output>;
}

const open = (path = '') =>
  renderWithProviders(
    <>
      <Routes>
        <Route path="/staff/*" element={<StaffPages />} />
      </Routes>
      <Address />
    </>,
    [`/staff${path}`],
  );

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;
const names = () => screen.queryAllByRole('heading', { level: 2 }).map((row) => row.textContent);

describe('the list', () => {
  const searchBox = () => screen.findByRole('searchbox', { name: 'ค้นหาบุคลากร' });

  it('shows who works here, with one position each', async () => {
    fakeApi(answers());
    open();

    const row = (await screen.findByRole('link', { name: 'นายตัวอย่าง นำทาง' })).closest('li')!;
    expect(row).toHaveTextContent('EX001');
    expect(row).toHaveTextContent('สาธารณสุขอำเภอ');
    expect(row).not.toHaveTextContent('นักวิชาการสาธารณสุขชำนาญการพิเศษ');
    expect(row).toHaveTextContent('ไม่สังกัดกลุ่มงาน');
    expect(names()).toEqual(['นายตัวอย่าง นำทาง', 'นางสาวสมมติ ตั้งใจงาน']);
    expect(screen.getByText('พบ 2 คนที่ปฏิบัติงานอยู่')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'บุคลากร' })).toBeInTheDocument();
  });

  it.each([
    ['part of a name', 'ตั้งใจ'],
    ['a code in another case', ' ex002 '],
  ])('is searched by %s', async (_what, words) => {
    const user = userEvent.setup();
    fakeApi(answers());
    open();

    await user.type(await searchBox(), words);
    expect(names()).toEqual(['นางสาวสมมติ ตั้งใจงาน']);
    expect(screen.getByText('พบ 1 คนที่ปฏิบัติงานอยู่')).toBeInTheDocument();
  });

  it('keeps its filters folded until the button opens them, and until it or Escape folds them', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open();

    const button = await filterButton();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.selectOptions(screen.getByRole('combobox', { name: 'สถานะ' }), 'ไม่ปฏิบัติงาน');
    expect(screen.getByRole('combobox', { name: 'กลุ่มงาน' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    await user.click(button);
    await user.click(button);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('keeps the search when Escape folds the filters', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('?q=นาย');

    await openFilters(user);
    // A browser empties a search box on Escape unless told not to, which `false` says here.
    expect(fireEvent.keyDown(await searchBox(), { key: 'Escape' })).toBe(false);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    // With nothing left to fold, Escape is the browser's own again.
    expect(fireEvent.keyDown(await searchBox(), { key: 'Escape' })).toBe(true);
  });

  it('is narrowed by department and status', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open();

    await openFilters(user);
    const department = screen.getByRole('combobox', { name: 'กลุ่มงาน' });
    await user.selectOptions(department, 'กลุ่มงานส่งเสริมสุขภาพ');
    expect(names()).toEqual(['นางสาวสมมติ ตั้งใจงาน']);

    await user.selectOptions(department, 'ทุกกลุ่มงาน');
    const status = screen.getByRole('combobox', { name: 'สถานะ' });
    await user.selectOptions(status, 'ไม่ปฏิบัติงาน');
    expect(names()).toEqual(['นายจำลอง ย้ายแล้ว']);
    expect(screen.getByRole('link', { name: 'นายจำลอง ย้ายแล้ว' }).closest('li')).toHaveTextContent(
      'ไม่ปฏิบัติงาน',
    );

    await user.selectOptions(status, 'ทุกสถานะ');
    expect(names()).toHaveLength(3);
  });

  it('says on the button how many filters are set, and clears one through its tag', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('?q=นาย&department=12&status=inactive');

    // Folded although filters came with the address. The search is in sight, so it is not counted.
    const button = await filterButton();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAccessibleName('กรอง (2)');
    expect(names()).toEqual(['นายจำลอง ย้ายแล้ว']);

    await user.click(screen.getByRole('button', { name: 'เลิกกรอง ไม่ปฏิบัติงาน' }));
    expect(address()).toBe('/staff?q=นาย&department=12');
    expect(button).toHaveAccessibleName('กรอง (1)');
    expect(button).toHaveFocus();

    await user.click(button);
    expect(screen.queryByRole('button', { name: /^เลิกกรอง/ })).not.toBeInTheDocument();
    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'เลิกกรอง กลุ่มงานควบคุมโรค' }));
    expect(button).toHaveAccessibleName('กรอง');
    expect(address()).toBe('/staff?q=นาย');
  });

  it('still says that it is filtered when the address names a department that is not there', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('?department=99');

    await user.click(await screen.findByRole('button', { name: 'เลิกกรอง กลุ่มงานที่ไม่มีในรายการ' }));
    expect(names()).toHaveLength(2);
  });

  it('says that it counts only who works here, until another status is chosen', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('?department=11');

    expect(await screen.findByText('พบ 1 คนที่ปฏิบัติงานอยู่')).toBeInTheDocument();
    await openFilters(user);
    await user.selectOptions(screen.getByRole('combobox', { name: 'สถานะ' }), 'ทุกสถานะ');
    expect(screen.getByText('พบ 1 คน')).toBeInTheDocument();
  });

  it('finds who belongs to no department', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open();

    await openFilters(user);
    await user.selectOptions(screen.getByRole('combobox', { name: 'กลุ่มงาน' }), 'ไม่สังกัดกลุ่มงาน');
    expect(names()).toEqual(['นายตัวอย่าง นำทาง']);
    expect(address()).toBe('/staff?department=none');
  });

  it('keeps what was chosen in the address, on the way to a person and back', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...answers(),
      'GET /api/staff/6': () => Response.json({ staff: formerRecord }),
    });
    open('?q=จำลอง&department=12&status=inactive');

    expect(await searchBox()).toHaveValue('จำลอง');
    await openFilters(user);
    expect(screen.getByRole('combobox', { name: 'กลุ่มงาน' })).toHaveDisplayValue('กลุ่มงานควบคุมโรค');
    expect(screen.getByRole('combobox', { name: 'สถานะ' })).toHaveDisplayValue('ไม่ปฏิบัติงาน');

    await user.click(screen.getByRole('link', { name: 'นายจำลอง ย้ายแล้ว' }));
    expect(address()).toBe('/staff/6?q=จำลอง&department=12&status=inactive');
    await user.click(await screen.findByRole('link', { name: 'บุคลากร' }));
    expect(address()).toBe('/staff?q=จำลอง&department=12&status=inactive');
  });

  it('marks who holds a Role Grant', async () => {
    fakeApi(answers());
    open();

    const row = (await screen.findByRole('link', { name: officer.name })).closest('li')!;
    expect(within(row).getByText('admin')).toBeInTheDocument();
    expect(within(row).getByText('ผู้ดูแลตารางงาน')).toBeInTheDocument();
  });

  it('warns by name when one admin is left, whatever the filters, and not while there are two', async () => {
    const api = fakeApi(answers());
    const { unmount } = open();
    await searchBox();
    expect(screen.queryByText('เหลือ admin คนเดียว')).not.toBeInTheDocument();
    unmount();

    // The one who left is an admin too, but cannot manage anything.
    api['GET /api/staff'] = () =>
      Response.json({ staff: [head, { ...officer, roles: [] }, former] });
    open('?status=inactive');
    const warning = (await screen.findByText('เหลือ admin คนเดียว')).closest('[role=note]');
    expect(warning).toHaveTextContent('นายตัวอย่าง นำทาง');
    expect(warning).toHaveTextContent('ให้สิทธิ์ admin กับบุคลากรอีกคน');
  });

  it('offers a way back when nothing matches', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('?department=12');

    expect(
      await screen.findByRole('heading', { name: 'ไม่พบบุคลากรที่ตรงกับตัวกรอง' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));

    expect(names()).toHaveLength(2);
    expect(address()).toBe('/staff');
    expect(await searchBox()).toHaveFocus();
  });

  it('announces loading', () => {
    fakeApi({ ...answers(), 'GET /api/staff': () => new Promise(() => {}) });
    open();
    expect(screen.getByText('กำลังโหลดรายชื่อบุคลากร')).toBeInTheDocument();
  });

  it.each(['GET /api/staff', 'GET /api/staff/departments'])(
    'says why it did not load when %s fails, and loads again on request',
    async (request) => {
      const user = userEvent.setup();
      const api = fakeApi({ ...answers(), [request]: noConnection });
      open();

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('โหลดรายชื่อบุคลากรไม่สำเร็จ');
      expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

      Object.assign(api, answers());
      await user.click(screen.getByRole('button', { name: 'โหลดรายชื่ออีกครั้ง' }));
      expect(await screen.findByRole('link', { name: 'นายตัวอย่าง นำทาง' })).toBeInTheDocument();
    },
  );
});

const officerRecord: StaffRecord = {
  id: 2,
  code: 'EX002',
  prefix: 'นางสาว',
  firstName: 'สมมติ',
  lastName: 'ตั้งใจงาน',
  departmentId: 11,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
  employmentTypeId: 21,
  birthDate: '1985-04-02',
  status: 'active',
  roles: ['admin', 'schedule_manager'],
};
const formerRecord: StaffRecord = {
  ...officerRecord,
  id: 6,
  code: 'EX006',
  prefix: 'นาย',
  firstName: 'จำลอง',
  lastName: 'ย้ายแล้ว',
  departmentId: 13,
  employmentTypeId: 23,
  assignedPositions: [],
  birthDate: null,
  status: 'inactive',
  roles: ['admin'],
};

const field = (name: string) => screen.getByRole('textbox', { name });
/** A field that suggests what others use. */
const suggesting = (name: string) => screen.getByRole('combobox', { name });
const choice = suggesting;
const save = () => screen.getByRole('button', { name: 'บันทึกบุคลากร' });
const formReady = () => screen.findByRole('button', { name: 'บันทึกบุคลากร' });

describe('adding a Staff', () => {
  async function fillIn(user: ReturnType<typeof userEvent.setup>) {
    await formReady();
    await user.type(field('รหัสบุคลากร'), ' EX007 ');
    await user.selectOptions(choice('คำนำหน้า'), 'นาง');
    await user.type(field('ชื่อและนามสกุล'), ' ทดสอบ  ณ ตัวอย่าง ');
    await user.selectOptions(choice('กลุ่มงาน'), 'ไม่สังกัดกลุ่มงาน');
    await user.type(suggesting('ตำแหน่งจริง'), 'นักวิชาการสาธารณสุข');
    await user.selectOptions(choice('ประเภทบุคลากร'), 'ลูกจ้างชั่วคราว');
  }
  const filledIn = {
    code: 'EX007',
    prefix: 'นาง',
    firstName: 'ทดสอบ',
    lastName: 'ณ ตัวอย่าง',
    departmentId: null,
    position: 'นักวิชาการสาธารณสุข',
    assignedPositions: [],
    employmentTypeId: 22,
    birthDate: null,
  };
  const added = () =>
    vi.fn((body: unknown) =>
      Response.json(
        { staff: { id: 7, ...(body as object), status: 'active', roles: [] } },
        { status: 201 },
      ),
    );

  it('sends what was filled in, and the list says who was saved', async () => {
    const user = userEvent.setup();
    const post = added();
    fakeApi({ ...answers(), 'POST /api/staff': post });
    open('?status=inactive');

    await user.click(await screen.findByRole('link', { name: 'เพิ่มบุคลากร' }));
    expect(screen.getByRole('heading', { level: 1, name: 'เพิ่มบุคลากร' })).toBeInTheDocument();
    await fillIn(user);
    await user.click(save());

    expect(await screen.findByText('บันทึก นางทดสอบ ณ ตัวอย่าง แล้ว')).toBeInTheDocument();
    expect(post).toHaveBeenCalledExactlyOnceWith(filledIn);
    // Whoever was just added works here, so the filter that hides them is gone.
    expect(address()).toBe('/staff');
  });

  it('takes a birth date in the Buddhist Era', async () => {
    const user = userEvent.setup();
    const post = added();
    fakeApi({ ...answers(), 'POST /api/staff': post });
    open('/new');

    await fillIn(user);
    const birthDate = screen.getByRole('group', { name: /วันเกิด/ });
    await user.type(within(birthDate).getByRole('textbox', { name: 'วันที่' }), '2');
    await user.selectOptions(within(birthDate).getByRole('combobox'), 'เมษายน');
    await user.type(within(birthDate).getByRole('textbox', { name: 'ปี พ.ศ.' }), '2528');
    await user.click(save());

    expect(await screen.findByText(/^บันทึก .* แล้ว$/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledExactlyOnceWith({ ...filledIn, birthDate: '1985-04-02' });
  });

  it.each([
    ['a missing day', ['', 'เมษายน', '2528'], 'วันที่', 'กรอกวันที่'],
    ['a missing month', ['2', 'ยังไม่เลือก', '2528'], 'เดือน', 'เลือกเดือน'],
    ['a missing year', ['2', 'เมษายน', ''], 'ปี พ.ศ.', 'กรอกปี พ.ศ.'],
    ['a day that the month does not have', ['30', 'กุมภาพันธ์', '2533'], 'วันที่', 'ไม่มีวันที่นี้'],
    ['a year in the other era', ['2', 'เมษายน', '1985'], 'ปี พ.ศ.', 'ตรวจปี พ.ศ.'],
    ['a year that has not come yet', ['2', 'เมษายน', '3000'], 'ปี พ.ศ.', 'ตรวจปี พ.ศ.'],
  ])('refuses a birth date with %s', async (_what, [day, month, year], name, message) => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('/new');

    await fillIn(user);
    const part = within(screen.getByRole('group', { name: /วันเกิด/ }));
    if (day) await user.type(part.getByRole('textbox', { name: 'วันที่' }), day);
    await user.selectOptions(part.getByRole('combobox', { name: 'เดือน' }), month!);
    if (year) await user.type(part.getByRole('textbox', { name: 'ปี พ.ศ.' }), year);
    await user.click(save());

    const wrong = part.getByLabelText(name);
    expect(wrong).toHaveAccessibleDescription(message);
    expect(wrong).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('ยังบันทึกบุคลากรไม่ได้');
  });

  it('names each problem beside its field, moves to the first and sends nothing', async () => {
    const user = userEvent.setup();
    fakeApi(answers());
    open('/new');

    await user.type(await screen.findByRole('textbox', { name: 'ชื่อและนามสกุล' }), 'ทดสอบ');
    await user.click(save());

    expect(screen.getByRole('alert')).toHaveTextContent('ยังบันทึกบุคลากรไม่ได้');
    expect(field('รหัสบุคลากร')).toHaveFocus();
    expect(field('รหัสบุคลากร')).toHaveAccessibleDescription(/กรอกรหัสบุคลากร/);
    expect(choice('คำนำหน้า')).toHaveAccessibleDescription('เลือกคำนำหน้า');
    expect(field('ชื่อและนามสกุล')).toHaveAccessibleDescription(/กรอกนามสกุล/);
    expect(choice('กลุ่มงาน')).toHaveAccessibleDescription(/เลือกกลุ่มงาน/);
    expect(suggesting('ตำแหน่งจริง')).toHaveAccessibleDescription('กรอกตำแหน่งจริง');
    expect(choice('ประเภทบุคลากร')).toHaveAccessibleDescription('เลือกประเภทบุคลากร');
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  });

  it('offers only what is open, and the positions that people have', async () => {
    fakeApi(answers());
    open('/new');
    await formReady();

    const options = (name: string) =>
      within(choice(name))
        .getAllByRole('option')
        .map((option) => option.textContent);
    expect(options('กลุ่มงาน')).toEqual(['ยังไม่เลือก', health.name, disease.name, 'ไม่สังกัดกลุ่มงาน']);
    expect(options('ประเภทบุคลากร')).toEqual(['ยังไม่เลือก', official.name, temporary.name]);

    // The list is no more than a help, so the form does not wait for it.
    await vi.waitFor(() =>
      expect(
        Array.from(
          (suggesting('ตำแหน่งจริง') as HTMLInputElement).list?.options ?? [],
          ({ value }) => value,
        ),
      ).toEqual(['กรรมการ', 'นักวิชาการสาธารณสุข', 'นักวิชาการสาธารณสุขชำนาญการพิเศษ', 'สาธารณสุขอำเภอ']),
    );
  });

  it('works without the suggestions when the list does not load', async () => {
    const user = userEvent.setup();
    const post = added();
    fakeApi({ ...answers(), 'GET /api/staff': noConnection, 'POST /api/staff': post });
    open('/new');

    await fillIn(user);
    await user.click(save());
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  });

  it.each([
    ['STAFF_CODE_TAKEN', 'รหัสบุคลากร', /มีบุคลากรคนอื่นใช้รหัสนี้แล้ว/],
    ['DEPARTMENT_UNAVAILABLE', 'กลุ่มงาน', /ปิดใช้แล้ว/],
    ['EMPLOYMENT_TYPE_UNAVAILABLE', 'ประเภทบุคลากร', /ปิดใช้แล้ว/],
  ])('says beside the field why the API refused with %s', async (code, name, message) => {
    const user = userEvent.setup();
    fakeApi({ ...answers(), 'POST /api/staff': errorAnswer(409, code) });
    open('/new');

    await fillIn(user);
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent('ยังบันทึกบุคลากรไม่ได้');
    expect(screen.getByLabelText(name)).toHaveAccessibleDescription(message);
    expect(screen.getByLabelText(name)).toHaveFocus();
    expect(field('ชื่อและนามสกุล')).toHaveValue(' ทดสอบ  ณ ตัวอย่าง ');
  });

  it('says why nothing was saved when the connection fails, and cannot be sent twice', async () => {
    const user = userEvent.setup();
    let fail = () => {};
    const post = vi.fn(
      () =>
        new Promise<Response>((_, reject) => {
          fail = () => reject(new TypeError('Failed to fetch'));
        }),
    );
    fakeApi({ ...answers(), 'POST /api/staff': post });
    open('/new');

    await fillIn(user);
    await user.click(save());
    expect(screen.getByRole('button', { name: 'กำลังบันทึก…' })).toBeDisabled();
    fail();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(alert).toHaveFocus();
    expect(save()).toBeEnabled();
    expect(post).toHaveBeenCalledOnce();
  });
});

describe('changing a Staff', () => {
  const changed = (record = officerRecord) =>
    vi.fn((body: unknown) => Response.json({ staff: { ...record, ...(body as object) } }));
  const officerAnswers = () => ({
    ...answers(),
    'GET /api/staff/2': () => Response.json({ staff: officerRecord }),
  });

  it('shows an admin everything, the year of birth included, and sends only what changed', async () => {
    const user = userEvent.setup();
    const patch = changed();
    fakeApi({ ...officerAnswers(), 'PATCH /api/staff/2': patch });
    open('/2?status=all');

    await formReady();
    expect(screen.getByRole('heading', { level: 1, name: 'แก้ไขบุคลากร' })).toBeInTheDocument();
    expect(field('รหัสบุคลากร')).toHaveValue('EX002');
    expect(choice('คำนำหน้า')).toHaveDisplayValue('นางสาว');
    expect(field('ชื่อและนามสกุล')).toHaveValue('สมมติ ตั้งใจงาน');
    expect(field('วันที่')).toHaveValue('2');
    expect(choice('เดือน')).toHaveDisplayValue('เมษายน');
    expect(field('ปี พ.ศ.')).toHaveValue('2528');
    expect(choice('กลุ่มงาน')).toHaveDisplayValue(health.name);
    expect(suggesting('ตำแหน่งจริง')).toHaveValue('นักวิชาการสาธารณสุข');
    expect(choice('ประเภทบุคลากร')).toHaveDisplayValue(official.name);

    await user.type(suggesting('ตำแหน่งจริง'), 'ชำนาญการ');
    await user.click(save());

    expect(await screen.findByText('บันทึก นางสาวสมมติ ตั้งใจงาน แล้ว')).toBeInTheDocument();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ position: 'นักวิชาการสาธารณสุขชำนาญการ' });
    expect(address()).toBe('/staff?status=all');
  });

  it('keeps a first name of two words together when the last name changes', async () => {
    const user = userEvent.setup();
    const record = { ...officerRecord, firstName: 'สมมติ เอ' };
    const patch = changed(record);
    fakeApi({
      ...answers(),
      'GET /api/staff/2': () => Response.json({ staff: record }),
      'PATCH /api/staff/2': patch,
    });
    open('/2');

    await formReady();
    await user.type(field('ชื่อและนามสกุล'), 'ดี');
    await user.click(save());
    await vi.waitFor(() => expect(patch).toHaveBeenCalledExactlyOnceWith({ lastName: 'ตั้งใจงานดี' }));
  });

  it('keeps showing a closed category that the person is still in', async () => {
    fakeApi({ ...answers(), 'GET /api/staff/6': () => Response.json({ staff: formerRecord }) });
    open('/6');

    await formReady();
    expect(choice('กลุ่มงาน')).toHaveDisplayValue('กลุ่มงานเดิม (ปิดใช้)');
    expect(choice('ประเภทบุคลากร')).toHaveDisplayValue('ประเภทเดิม (ปิดใช้)');
  });

  describe('Assigned Positions', () => {
    async function openPositions() {
      const user = userEvent.setup();
      const patch = changed();
      fakeApi({ ...officerAnswers(), 'PATCH /api/staff/2': patch });
      open('/2');
      await formReady();
      const saved = async () => {
        await user.click(save());
        await vi.waitFor(() => expect(patch).toHaveBeenCalledOnce());
        return patch.mock.calls[0]?.[0];
      };
      return { user, saved };
    }
    const main = (row: number) => screen.getByRole('radio', { name: `ตำแหน่งหลัก คือตำแหน่งที่ ${row}` });

    it('gain one, and another becomes the main one', async () => {
      const { user, saved } = await openPositions();
      expect(suggesting('ตำแหน่งที่ 1')).toHaveValue('หัวหน้ากลุ่มงาน');
      expect(main(1)).toBeChecked();

      await user.click(screen.getByRole('button', { name: 'เพิ่มตำแหน่งที่ได้รับมอบหมาย' }));
      expect(suggesting('ตำแหน่งที่ 3')).toHaveFocus();
      await user.keyboard(' กรรมการ ');
      await user.click(main(2));

      expect(await saved()).toEqual({
        assignedPositions: ['เลขานุการ', 'หัวหน้ากลุ่มงาน', 'กรรมการ'],
      });
    });

    it('lose the main one, and the next takes its place', async () => {
      const { user, saved } = await openPositions();
      await user.click(screen.getByRole('button', { name: 'ลบตำแหน่งที่ 1' }));

      expect(suggesting('ตำแหน่งที่ 1')).toHaveValue('เลขานุการ');
      expect(screen.queryByRole('radio', { name: /ตำแหน่งหลัก/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'เพิ่มตำแหน่งที่ได้รับมอบหมาย' })).toHaveFocus();
      expect(await saved()).toEqual({ assignedPositions: ['เลขานุการ'] });
    });

    it('leave out a row that nothing was typed in', async () => {
      const { user, saved } = await openPositions();
      await user.click(screen.getByRole('button', { name: 'เพิ่มตำแหน่งที่ได้รับมอบหมาย' }));
      expect(await saved()).toEqual({});
    });

    it('cannot be the same twice', async () => {
      const { user } = await openPositions();
      await user.click(screen.getByRole('button', { name: 'เพิ่มตำแหน่งที่ได้รับมอบหมาย' }));
      await user.keyboard('เลขานุการ');
      await user.click(save());

      expect(suggesting('ตำแหน่งที่ 3')).toHaveAccessibleDescription(/ซ้ำ/);
      expect(suggesting('ตำแหน่งที่ 3')).toHaveFocus();
    });

    it('cannot be more than the API takes', async () => {
      const user = userEvent.setup();
      const assignedPositions = Array.from({ length: 20 }, (_, index) => `กรรมการชุดที่ ${index + 1}`);
      fakeApi({
        ...answers(),
        'GET /api/staff/2': () => Response.json({ staff: { ...officerRecord, assignedPositions } }),
      });
      open('/2');
      await formReady();
      await user.click(screen.getByRole('button', { name: 'เพิ่มตำแหน่งที่ได้รับมอบหมาย' }));
      await user.keyboard('เลขานุการ');
      await user.click(save());

      expect(suggesting('ตำแหน่งที่ 21')).toHaveAccessibleDescription(/ไม่เกิน 20 ตำแหน่ง/);
      expect(suggesting('ตำแหน่งที่ 21')).toHaveFocus();
    });
  });

  it('asks before someone stops working here, says what follows, and can be left', async () => {
    const user = userEvent.setup();
    const patch = changed();
    const api = fakeApi({ ...officerAnswers(), 'PATCH /api/staff/2': patch });
    open('/2');

    await user.click(await screen.findByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));
    const question = screen.getByRole('group', { name: /เปลี่ยน นางสาวสมมติ ตั้งใจงาน เป็นไม่ปฏิบัติงาน/ });
    expect(question).toHaveFocus();
    expect(question).toHaveTextContent('หลุดจากระบบทันที');
    await user.click(within(question).getByRole('button', { name: 'ยกเลิกการเปลี่ยน' }));
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).toHaveFocus();
    expect(patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));
    api['GET /api/staff/2'] = () =>
      Response.json({ staff: { ...officerRecord, status: 'inactive' } });
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));

    const notice = await screen.findByText('เปลี่ยน นางสาวสมมติ ตั้งใจงาน เป็นไม่ปฏิบัติงานแล้ว');
    expect(notice.closest('[role=status]')).toHaveFocus();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ status: 'inactive' });
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นปฏิบัติงานอยู่' })).toBeInTheDocument();
  });

  it('brings someone back in one step, and keeps what was typed in the form', async () => {
    const user = userEvent.setup();
    const patch = changed(formerRecord);
    const api = fakeApi({
      ...answers(),
      'GET /api/staff/6': () => Response.json({ staff: formerRecord }),
      'PATCH /api/staff/6': patch,
    });
    open('/6');

    await user.type(await screen.findByRole('textbox', { name: 'ชื่อและนามสกุล' }), 'กลับมา');
    api['GET /api/staff/6'] = () => Response.json({ staff: { ...formerRecord, status: 'active' } });
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นปฏิบัติงานอยู่' }));

    expect(await screen.findByText('เปลี่ยน นายจำลอง ย้ายแล้ว เป็นปฏิบัติงานอยู่แล้ว')).toBeInTheDocument();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ status: 'active' });
    expect(field('ชื่อและนามสกุล')).toHaveValue('จำลอง ย้ายแล้วกลับมา');
  });

  it('tells every change of status, and asks from the start after a return', async () => {
    const consoleError = vi.spyOn(console, 'error');
    const user = userEvent.setup();
    let record = officerRecord;
    fakeApi({
      ...officerAnswers(),
      'GET /api/staff/2': () => Response.json({ staff: record }),
      'PATCH /api/staff/2': (body: unknown) => {
        record = { ...record, ...(body as object) };
        return Response.json({ staff: record });
      },
    });
    open('/2');

    await user.click(await screen.findByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));
    const left = await screen.findByText('เปลี่ยน นางสาวสมมติ ตั้งใจงาน เป็นไม่ปฏิบัติงานแล้ว');
    expect(left.closest('[role=status]')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นปฏิบัติงานอยู่' }));
    const returned = await screen.findByText('เปลี่ยน นางสาวสมมติ ตั้งใจงาน เป็นปฏิบัติงานอยู่แล้ว');
    expect(returned.closest('[role=status]')).toHaveFocus();
    expect(left).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /เป็นไม่ปฏิบัติงาน/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).toBeEnabled();

    // React warns here about siblings that share a key.
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('says so when the status could not be changed', async () => {
    const user = userEvent.setup();
    fakeApi({ ...officerAnswers(), 'PATCH /api/staff/2': noConnection });
    open('/2');

    await user.click(await screen.findByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังเปลี่ยนสถานะไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(alert).toHaveFocus();
  });

  it.each(['GET /api/staff/2', 'GET /api/staff/departments', 'GET /api/staff/employment-types'])(
    'says why the form did not load when %s fails, and loads again on request',
    async (request) => {
      const user = userEvent.setup();
      const api = fakeApi({ ...officerAnswers(), [request]: noConnection });
      open('/2');

      expect(await screen.findByRole('alert')).toHaveTextContent('โหลดข้อมูลบุคลากรไม่สำเร็จ');
      Object.assign(api, officerAnswers());
      await user.click(screen.getByRole('button', { name: 'โหลดข้อมูลอีกครั้ง' }));
      expect(await formReady()).toBeInTheDocument();
    },
  );

  it.each(['/99', '/abc'])('answers an address that names nobody: %s', async (path) => {
    fakeApi({ ...answers(), 'GET /api/staff/99': errorAnswer(404, 'STAFF_NOT_FOUND') });
    open(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeInTheDocument();
  });
});

describe('Role Grants', () => {
  const onlyScheduleManager = { ...officerRecord, roles: ['schedule_manager'] } as StaffRecord;
  const answersFor = (record: StaffRecord, others: StaffListEntry[] = [head]) => ({
    ...answers(),
    'GET /api/staff': () =>
      Response.json({ staff: [...others, { ...officer, roles: record.roles }, former] }),
    'GET /api/staff/2': () => Response.json({ staff: record }),
  });
  const card = async () =>
    within((await screen.findByRole('heading', { name: 'สิทธิ์เสริม' })).parentElement!);

  it('are given in one step, beside the one that is held', async () => {
    const user = userEvent.setup();
    const put = vi.fn(() => Response.json({ staff: officerRecord }));
    const api = fakeApi({
      ...answersFor(onlyScheduleManager),
      'PUT /api/staff/2/roles/admin': put,
    });
    open('/2');

    const grants = await card();
    expect(grants.getByRole('button', { name: 'ถอนสิทธิ์ผู้ดูแลตารางงาน' })).toBeInTheDocument();
    Object.assign(api, answersFor(officerRecord));
    await user.click(grants.getByRole('button', { name: 'ให้สิทธิ์ admin' }));

    const notice = await screen.findByText('ให้สิทธิ์ admin กับ นางสาวสมมติ ตั้งใจงาน แล้ว');
    expect(notice.closest('[role=status]')).toHaveFocus();
    expect(put).toHaveBeenCalledOnce();
    expect(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' })).toBeInTheDocument();
  });

  it('are taken away only after a question that says what follows', async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => Response.json({ staff: onlyScheduleManager }));
    const api = fakeApi({
      ...answersFor(officerRecord, [head, { ...head, id: 3 }]),
      'DELETE /api/staff/2/roles/admin': remove,
    });
    open('/2');

    const grants = await card();
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));
    const question = grants.getByRole('group', { name: /ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน/ });
    expect(question).toHaveFocus();
    expect(question).toHaveTextContent('ใช้หน้าของ admin ไม่ได้ทันที');
    expect(question).not.toHaveTextContent('เหลือ admin คนเดียว');
    await user.click(within(question).getByRole('button', { name: 'ยกเลิกการถอน' }));
    expect(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' })).toHaveFocus();
    expect(remove).not.toHaveBeenCalled();

    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));
    Object.assign(api, answersFor(onlyScheduleManager));
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));

    const notice = await screen.findByText('ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน แล้ว');
    expect(notice.closest('[role=status]')).toHaveFocus();
    expect(remove).toHaveBeenCalledOnce();
    expect(grants.getByRole('button', { name: 'ให้สิทธิ์ admin' })).toBeInTheDocument();
  });

  it.each(['ถอนสิทธิ์ admin', 'เปลี่ยนเป็นไม่ปฏิบัติงาน'])(
    'warn before one admin is left by: %s',
    async (action) => {
      const user = userEvent.setup();
      fakeApi(answersFor(officerRecord));
      open('/2');

      await screen.findByRole('heading', { name: 'สิทธิ์เสริม' });
      await user.click(screen.getByRole('button', { name: action }));
      expect(screen.getByRole('group', { name: /นางสาวสมมติ/ })).toHaveTextContent(
        'หลังจากนี้จะเหลือ admin คนเดียว',
      );
    },
  );

  it('keep the last admin, and say what to do first', async () => {
    fakeApi(answersFor(officerRecord, [{ ...head, roles: [] }]));
    open('/2');

    const grants = await card();
    expect(await grants.findByText(/เป็น admin คนเดียว/)).toHaveTextContent(
      'ให้สิทธิ์ admin กับบุคลากรอีกคนก่อน',
    );
    expect(grants.queryByRole('button', { name: 'ถอนสิทธิ์ admin' })).not.toBeInTheDocument();
    expect(grants.getByRole('button', { name: 'ถอนสิทธิ์ผู้ดูแลตารางงาน' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).not.toBeInTheDocument();
    expect(screen.getByText(/จึงเปลี่ยนเป็นไม่ปฏิบัติงานไม่ได้/)).toBeInTheDocument();
  });

  it.each([
    ['DELETE /api/staff/2/roles/admin', 'ถอนสิทธิ์ admin', 'ยังเปลี่ยนสิทธิ์ไม่ได้'],
    ['PATCH /api/staff/2', 'เปลี่ยนเป็นไม่ปฏิบัติงาน', 'ยังเปลี่ยนสถานะไม่ได้'],
  ])('say why when the API keeps the last admin from %s', async (request, action, title) => {
    const user = userEvent.setup();
    fakeApi({ ...answersFor(officerRecord), [request]: errorAnswer(409, 'LAST_ADMIN') });
    open('/2');

    await screen.findByRole('heading', { name: 'สิทธิ์เสริม' });
    await user.click(screen.getByRole('button', { name: action }));
    await user.click(screen.getByRole('button', { name: action }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent('ให้สิทธิ์ admin กับบุคลากรอีกคนก่อน');
    expect(alert).toHaveFocus();
  });

  it('show the reason in place of the buttons once the API has refused', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answersFor(officerRecord));
    open('/2');

    const grants = await card();
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));
    // The other admin left after this page had loaded.
    api['DELETE /api/staff/2/roles/admin'] = errorAnswer(409, 'LAST_ADMIN');
    Object.assign(api, answersFor(officerRecord, [{ ...head, roles: [] }]));
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));

    expect(await grants.findByText(/จึงถอนสิทธิ์ไม่ได้/)).toBeInTheDocument();
    expect(grants.queryByRole('button', { name: 'ถอนสิทธิ์ admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('ยังเปลี่ยนสิทธิ์ไม่ได้');
  });

  it('never call a Role Grant that has just gone one that is being given', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      ...answersFor(officerRecord),
      'DELETE /api/staff/2/roles/admin': () => Response.json({ staff: onlyScheduleManager }),
    });
    open('/2');

    const grants = await card();
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));
    // The person has loaded again, and the list has not.
    Object.assign(api, answersFor(onlyScheduleManager), {
      'GET /api/staff': () => new Promise(() => {}),
    });
    await user.click(grants.getByRole('button', { name: 'ถอนสิทธิ์ admin' }));

    expect(await grants.findByRole('button', { name: 'ให้สิทธิ์ admin' })).toBeDisabled();
  });

  it('wait for each other and for the status, so no failure goes untold', async () => {
    const user = userEvent.setup();
    let fail = () => {};
    fakeApi({
      ...answersFor({ ...officerRecord, roles: [] }),
      'PUT /api/staff/2/roles/admin': () =>
        new Promise((_, reject) => {
          fail = () => reject(new TypeError('Failed to fetch'));
        }),
    });
    open('/2');

    const grants = await card();
    await user.click(grants.getByRole('button', { name: 'ให้สิทธิ์ admin' }));
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).toBeDisabled();
    fail();
    expect(await screen.findByRole('alert')).toHaveTextContent('ยังเปลี่ยนสิทธิ์ไม่ได้');
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นไม่ปฏิบัติงาน' })).toBeEnabled();
  });

  it('cannot be sent twice while one is under way', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...answersFor({ ...officerRecord, roles: [] }),
      'PUT /api/staff/2/roles/admin': () => new Promise(() => {}),
    });
    open('/2');

    const grants = await card();
    await user.click(grants.getByRole('button', { name: 'ให้สิทธิ์ admin' }));
    expect(grants.getByRole('button', { name: 'กำลังให้สิทธิ์…' })).toBeDisabled();
    expect(grants.getByRole('button', { name: 'ให้สิทธิ์ผู้ดูแลตารางงาน' })).toBeDisabled();
  });

  it('of someone who left are said to wait for their return', async () => {
    fakeApi({ ...answers(), 'GET /api/staff/6': () => Response.json({ staff: formerRecord }) });
    open('/6');
    expect((await card()).getByText(/สิทธิ์จะใช้ได้เมื่อเปลี่ยนกลับเป็นปฏิบัติงานอยู่/)).toBeInTheDocument();
  });
});
