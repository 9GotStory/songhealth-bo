import type { Change, ChangeList } from '@shared/schemas/audit';
import type { Category, StaffName } from '@shared/schemas/staff';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { filterButton, openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
import { HistoryPage } from './history-page';

afterEach(() => {
  vi.restoreAllMocks();
});

const health: Category = { id: 11, name: 'กลุ่มงานส่งเสริมสุขภาพ', isActive: true };
const disease: Category = { id: 12, name: 'กลุ่มงานควบคุมโรค', isActive: false };
const official: Category = { id: 21, name: 'ข้าราชการ', isActive: true };
const temporary: Category = { id: 22, name: 'ลูกจ้างชั่วคราว', isActive: true };

const admin: StaffName = { id: 4, name: 'นางตัวแทน ช่วยเหลือ' };
const officer: StaffName = { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' };

const names = {
  'GET /api/staff/names': () => Response.json({ staff: [admin, officer] }),
  'GET /api/staff/departments': () => Response.json({ categories: [health, disease] }),
  'GET /api/staff/employment-types': () => Response.json({ categories: [official, temporary] }),
};

const common = {
  occurredAt: '2026-12-28T18:05:09.123Z',
  actor: { kind: 'staff', staffId: admin.id },
  note: '',
} as const;

const staffValues = {
  code: 'EX002',
  prefix: 'นางสาว',
  firstName: 'สมมติ',
  lastName: 'ตั้งใจงาน',
  departmentId: 11,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: ['เลขานุการ', 'กรรมการ'],
  employmentTypeId: 21,
  birthDate: '1985-04-02',
  status: 'active',
} as const;

const added: Change = {
  ...common,
  id: 1,
  entityType: 'staff',
  action: 'staff.create',
  entityId: officer.id,
  before: null,
  after: { ...staffValues, assignedPositions: [...staffValues.assignedPositions] },
};
const moved: Change = {
  ...added,
  id: 2,
  action: 'staff.update',
  before: added.after,
  after: { ...added.after, departmentId: 12, birthDate: null },
};
const granted: Change = {
  ...common,
  id: 3,
  entityType: 'role_grant',
  action: 'role_grant.create',
  entityId: officer.id,
  before: null,
  after: { role: 'schedule_manager' },
};
const revoked: Change = {
  ...granted,
  id: 4,
  action: 'role_grant.delete',
  before: { role: 'admin' },
  after: null,
};
const closed: Change = {
  ...common,
  id: 5,
  entityType: 'department',
  action: 'department.update',
  entityId: disease.id,
  before: { name: 'กลุ่มงานระบาดวิทยา', isActive: true, position: 3 },
  after: { name: disease.name, isActive: false, position: 1 },
};
const addedType: Change = {
  ...common,
  id: 6,
  entityType: 'employment_type',
  action: 'employment_type.create',
  entityId: temporary.id,
  before: null,
  after: { name: 'ลูกจ้าง', isActive: true },
};

const addedTask: Change = {
  ...common,
  id: 7,
  entityType: 'task',
  action: 'task.create',
  entityId: 31,
  before: null,
  after: {
    title: 'ประชุมทีม',
    startDate: '2026-12-29',
    endDate: '2026-12-30',
    startTime: '09:00',
    endTime: null,
    location: 'ห้องประชุมชั้น 2',
    description: '',
    status: 'draft',
    isAllStaff: false,
    assigneeIds: [officer.id, admin.id],
  },
};

const answerWith =
  (changes: Change[], nextBefore: number | null = null) =>
  () =>
    Response.json({ changes, nextBefore } satisfies ChangeList);

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{decodeURIComponent(pathname + search)}</output>;
}

const open = (filters = '', readsEverything = true) =>
  renderWithProviders(
    <>
      <HistoryPage readsEverything={readsEverything} />
      <Address />
    </>,
    [`/history${filters}`],
  );

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;
const titles = () => screen.queryAllByRole('heading', { level: 2 }).map((row) => row.textContent);
const rowOf = async (title: string) =>
  (await screen.findByRole('heading', { level: 2, name: title })).closest('li')!;
/** The values on show in a row, as `name: value, value`. */
const valuesIn = (row: HTMLElement) =>
  within(row)
    .queryAllByRole('term')
    .map((term) => {
      const values = within(term.parentElement!).getAllByRole('definition');
      return `${term.textContent}: ${values.map((value) => value.textContent).join(', ')}`;
    });

describe('one change', () => {
  it('names what was done to whom, who did it and when in Thai time', async () => {
    fakeApi({ ...names, 'GET /api/audit': answerWith([moved]) });
    open();

    const row = await rowOf('แก้ไขบุคลากร นางสาวสมมติ ตั้งใจงาน');
    expect(row).toHaveTextContent('โดย นางตัวแทน ช่วยเหลือ');
    // 18:05 in UTC is already the next day in Thailand.
    expect(row).toHaveTextContent('29 ธันวาคม 2569 เวลา 01:05 น.');
  });

  it('shows only what an edit changed, before and after, in words', async () => {
    fakeApi({ ...names, 'GET /api/audit': answerWith([closed, moved]) });
    open();

    expect(valuesIn(await rowOf('แก้ไขบุคลากร นางสาวสมมติ ตั้งใจงาน'))).toEqual([
      'กลุ่มงาน: เดิม กลุ่มงานส่งเสริมสุขภาพ, ใหม่ กลุ่มงานควบคุมโรค',
      'วันเกิด: เดิม 2 เมษายน 2528, ใหม่ ยังไม่มีในระบบ',
    ]);
    expect(valuesIn(await rowOf('แก้ไขกลุ่มงาน กลุ่มงานควบคุมโรค'))).toEqual([
      'ชื่อ: เดิม กลุ่มงานระบาดวิทยา, ใหม่ กลุ่มงานควบคุมโรค',
      'สถานะ: เดิม ใช้อยู่, ใหม่ ปิดใช้',
      'ลำดับในรายการ: เดิม 3, ใหม่ 1',
    ]);
  });

  it('keeps the values of something new folded until they are asked for', async () => {
    const user = userEvent.setup();
    fakeApi({ ...names, 'GET /api/audit': answerWith([addedType, added]) });
    open();

    const row = await rowOf('เพิ่มบุคลากร นางสาวสมมติ ตั้งใจงาน');
    const fold = within(row).getByRole('group');
    expect(fold).not.toHaveAttribute('open');
    await user.click(within(row).getByText('ดูค่าที่บันทึก'));
    expect(fold).toHaveAttribute('open');
    expect(valuesIn(row)).toEqual([
      'รหัสบุคลากร: EX002',
      'คำนำหน้า: นางสาว',
      'ชื่อ: สมมติ',
      'นามสกุล: ตั้งใจงาน',
      'กลุ่มงาน: กลุ่มงานส่งเสริมสุขภาพ',
      'ตำแหน่งจริง: นักวิชาการสาธารณสุข',
      'ตำแหน่งที่ได้รับมอบหมาย: เลขานุการ, กรรมการ',
      'ประเภทบุคลากร: ข้าราชการ',
      'วันเกิด: 2 เมษายน 2528',
      'สถานะ: ปฏิบัติงานอยู่',
    ]);
    expect(await rowOf('เพิ่มประเภทบุคลากร ลูกจ้างชั่วคราว')).toBeInTheDocument();
  });

  it('tells a new task by its title, with its people by name in their order', async () => {
    fakeApi({ ...names, 'GET /api/audit': answerWith([addedTask]) });
    open();

    expect(valuesIn(await rowOf('เพิ่มงาน ประชุมทีม'))).toEqual([
      'ชื่องาน: ประชุมทีม',
      'วันเริ่ม: 29 ธันวาคม 2569',
      'วันสิ้นสุด: 30 ธันวาคม 2569',
      'เวลาเริ่ม: 09:00 น.',
      'เวลาสิ้นสุด: ไม่ได้ระบุ',
      'สถานที่: ห้องประชุมชั้น 2',
      'มอบหมายให้ทุกคน: ไม่ใช่',
      'ผู้รับผิดชอบ: นางสาวสมมติ ตั้งใจงาน, นางตัวแทน ช่วยเหลือ',
      'รายละเอียด: ไม่ได้ระบุ',
      'สถานะ: ร่าง',
    ]);
  });

  it('says what happened to a task, and shows only what changed', async () => {
    const before = addedTask.after!;
    const confirmed = { ...before, title: 'ประชุมทีมใหญ่', status: 'confirmed' };
    const changes = [
      { action: 'task.update', before, after: { ...before, assigneeIds: [admin.id] } },
      { action: 'task.confirm', before, after: confirmed },
      { action: 'task.cancel', before: confirmed, after: { ...confirmed, status: 'cancelled' } },
      { action: 'task.restore', before: { ...confirmed, status: 'cancelled' }, after: confirmed },
    ].map((change, index) => ({ ...addedTask, id: 10 + index, ...change }) as Change);
    fakeApi({ ...names, 'GET /api/audit': answerWith(changes) });
    open();

    expect(valuesIn(await rowOf('แก้ไขงาน ประชุมทีม'))).toEqual([
      'ผู้รับผิดชอบ: เดิม นางสาวสมมติ ตั้งใจงาน, นางตัวแทน ช่วยเหลือ, ใหม่ นางตัวแทน ช่วยเหลือ',
    ]);
    expect(valuesIn(await rowOf('ยืนยันงาน ประชุมทีมใหญ่'))).toEqual([
      'ชื่องาน: เดิม ประชุมทีม, ใหม่ ประชุมทีมใหญ่',
      'สถานะ: เดิม ร่าง, ใหม่ ยืนยันแล้ว',
    ]);
    expect(valuesIn(await rowOf('ยกเลิกงาน ประชุมทีมใหญ่'))).toEqual(['สถานะ: เดิม ยืนยันแล้ว, ใหม่ ยกเลิก']);
    expect(valuesIn(await rowOf('กู้งาน ประชุมทีมใหญ่'))).toEqual(['สถานะ: เดิม ยกเลิก, ใหม่ ยืนยันแล้ว']);
  });

  it('keeps the copy of a deleted task folded, with who created it', async () => {
    const user = userEvent.setup();
    const deleted: Change = {
      ...common,
      id: 20,
      entityType: 'task',
      action: 'task.delete',
      entityId: 31,
      before: { ...addedTask.after, creatorId: officer.id },
      after: null,
    };
    const imported: Change = {
      ...deleted,
      id: 19,
      before: {
        ...addedTask.after,
        title: 'งานเก่า',
        creatorId: null,
        fileNames: ['แผนงาน.pdf', 'ผังห้อง.png'],
      },
    };
    fakeApi({ ...names, 'GET /api/audit': answerWith([deleted, imported]) });
    open();

    const row = await rowOf('ลบงาน ประชุมทีม');
    const fold = within(row).getByRole('group');
    expect(fold).not.toHaveAttribute('open');
    await user.click(within(row).getByText('ดูค่าก่อนลบ'));
    expect(fold).toHaveAttribute('open');
    expect(valuesIn(row)).toEqual([
      'ชื่องาน: ประชุมทีม',
      'วันเริ่ม: 29 ธันวาคม 2569',
      'วันสิ้นสุด: 30 ธันวาคม 2569',
      'เวลาเริ่ม: 09:00 น.',
      'เวลาสิ้นสุด: ไม่ได้ระบุ',
      'สถานที่: ห้องประชุมชั้น 2',
      'มอบหมายให้ทุกคน: ไม่ใช่',
      'ผู้รับผิดชอบ: นางสาวสมมติ ตั้งใจงาน, นางตัวแทน ช่วยเหลือ',
      'รายละเอียด: ไม่ได้ระบุ',
      'สถานะ: ร่าง',
      'ผู้สร้าง: นางสาวสมมติ ตั้งใจงาน',
    ]);
    // The first one is from before the history kept the names of files.
    expect(valuesIn(await rowOf('ลบงาน งานเก่า')).slice(-2)).toEqual([
      'ผู้สร้าง: นำเข้าจากระบบเดิม',
      'ไฟล์แนบ: แผนงาน.pdf, ผังห้อง.png',
    ]);
  });

  it('says in the title which Role Grant was given or taken away', async () => {
    fakeApi({ ...names, 'GET /api/audit': answerWith([revoked, granted]) });
    open();

    await rowOf('ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน');
    expect(titles()).toEqual([
      'ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน',
      'ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน',
    ]);
  });
});

describe('a LINE Binding', () => {
  const waiting = {
    staffId: officer.id,
    displayName: 'ฟ้าใส',
    enteredCode: 'ex002',
    status: 'pending',
  } as const;
  const approved: Change = {
    ...common,
    id: 7,
    entityType: 'line_binding',
    action: 'line_binding.approve',
    entityId: 31,
    before: waiting,
    after: { ...waiting, status: 'approved' },
  };

  it.each([
    ['line_binding.approve', 'อนุมัติคำขอผูก LINE ของ นางสาวสมมติ ตั้งใจงาน'],
    ['line_binding.reject', 'ปฏิเสธคำขอผูก LINE ของ นางสาวสมมติ ตั้งใจงาน'],
    ['line_binding.revoke', 'ถอนการผูก LINE ของ นางสาวสมมติ ตั้งใจงาน'],
  ] as const)(
    'tells after %s whose it was, which account and the reason',
    async (action, title) => {
      fakeApi({
        ...names,
        'GET /api/audit': answerWith([{ ...approved, action, note: 'โทรถามแล้ว' }]),
      });
      open();

      const row = await rowOf(title);
      expect(valuesIn(row)).toEqual(['ชื่อใน LINE: ฟ้าใส', 'รหัสที่ผู้ขอพิมพ์: ex002']);
      expect(row).toHaveTextContent('เหตุผล: โทรถามแล้ว');
    },
  );

  it('names nobody when the code matched no one', async () => {
    const values = { ...waiting, staffId: null, displayName: '' };
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([
        {
          ...approved,
          action: 'line_binding.reject',
          before: values,
          after: { ...values, status: 'rejected' },
        },
      ]),
    });
    open();

    expect(valuesIn(await rowOf('ปฏิเสธคำขอผูก LINE'))).toContain('ชื่อใน LINE: LINE ไม่ได้บอกชื่อ');
  });
});

it.each([
  ['the System Owner', { kind: 'owner', staffId: null }, 'โดย เจ้าของระบบ'],
  ['the system itself', { kind: 'system', staffId: null }, 'โดย ระบบ'],
  ['nobody known in the Legacy System', { kind: 'legacy', staffId: null }, 'โดย ระบบเดิม'],
  ['someone whose name did not load', { kind: 'staff', staffId: 99 }, 'เลขที่ 99'],
] as const)('says so when it was done by %s', async (_who, actor, words) => {
  fakeApi({ ...names, 'GET /api/audit': answerWith([{ ...granted, actor }]) });
  open();

  expect(await rowOf('ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน')).toHaveTextContent(words);
});

it('tells the reason when one was given', async () => {
  fakeApi({ ...names, 'GET /api/audit': answerWith([{ ...revoked, note: 'ย้ายหน้าที่' }]) });
  open();

  expect(await rowOf('ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน')).toHaveTextContent('เหตุผล: ย้ายหน้าที่');
});

describe('filters', () => {
  it('ask for one kind of item and one person, and stay in the address', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([closed, granted, added]),
      'GET /api/audit?type=role_grant': answerWith([granted]),
      'GET /api/audit?type=role_grant&actor=2': answerWith([revoked]),
    });
    open();

    await openFilters(user);
    const type = screen.getByRole('combobox', { name: 'ประเภทรายการ' });
    expect([...type.children].map((option) => option.textContent)).toEqual([
      'ทุกประเภท',
      'บุคลากร',
      'การผูก LINE',
      'สิทธิ์เสริม',
      'กลุ่มงาน',
      'ประเภทบุคลากร',
      'งาน',
      'ไฟล์แนบ',
    ]);
    await user.selectOptions(type, 'สิทธิ์เสริม');
    await vi.waitFor(() => expect(titles()).toHaveLength(1));
    expect(address()).toBe('/history?type=role_grant');

    await user.selectOptions(screen.getByRole('combobox', { name: 'ผู้ทำ' }), officer.name);
    expect(await rowOf('ถอนสิทธิ์ admin ของ นางสาวสมมติ ตั้งใจงาน')).toBeInTheDocument();
    expect(address()).toBe('/history?type=role_grant&actor=2');
    expect(screen.getByText('พบ 1 รายการ')).toBeInTheDocument();
  });

  it('offer the System Owner beside the people', async () => {
    const user = userEvent.setup();
    const byOwner: Change = { ...granted, actor: { kind: 'owner', staffId: null } };
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([byOwner, added]),
      'GET /api/audit?actor=owner': answerWith([byOwner]),
    });
    open();

    await openFilters(user);
    const actor = screen.getByRole('combobox', { name: 'ผู้ทำ' });
    await user.selectOptions(actor, 'เจ้าของระบบ');

    await vi.waitFor(() => expect(titles()).toHaveLength(1));
    expect(screen.getByText('โดย เจ้าของระบบ')).toBeInTheDocument();
    expect(address()).toBe('/history?actor=owner');
    expect(actor).toHaveDisplayValue('เจ้าของระบบ');
  });

  it('are taken from the address, and what makes no sense there is left out', async () => {
    const user = userEvent.setup();
    fakeApi({ ...names, 'GET /api/audit?actor=4': answerWith([granted]) });
    open('?type=nonsense&actor=4');

    expect(await filterButton()).toHaveAccessibleName('กรอง (1)');
    expect(screen.getByRole('button', { name: `เลิกกรอง ${admin.name}` })).toBeInTheDocument();
    await openFilters(user);
    expect(screen.getByRole('combobox', { name: 'ผู้ทำ' })).toHaveDisplayValue(admin.name);
    expect(screen.getByRole('combobox', { name: 'ประเภทรายการ' })).toHaveDisplayValue('ทุกประเภท');
    await vi.waitFor(() => expect(titles()).toHaveLength(1));
  });

  it('show whom the address names, even someone who is not in the list', async () => {
    fakeApi({ ...names, 'GET /api/audit?actor=99': answerWith([]) });
    open('?actor=99');

    expect(await screen.findByRole('button', { name: /^เลิกกรอง .*เลขที่ 99/ })).toBeInTheDocument();
  });

  it('stay open and in reach while another list loads', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([granted]),
      'GET /api/audit?type=staff': () => new Promise(() => {}),
    });
    open();

    await openFilters(user);
    const type = screen.getByRole('combobox', { name: 'ประเภทรายการ' });
    await user.selectOptions(type, 'บุคลากร');
    expect(await screen.findByText('กำลังโหลดประวัติการแก้ไข')).toBeInTheDocument();
    expect(screen.queryByText(/^พบ/)).not.toBeInTheDocument();
    await user.selectOptions(type, 'ทุกประเภท');
    expect(await screen.findByText('พบ 1 รายการ')).toBeInTheDocument();
  });

  it('offer a way back when nothing matches', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([granted]),
      'GET /api/audit?type=department': answerWith([]),
    });
    open('?type=department');

    expect(
      await screen.findByRole('heading', { name: 'ไม่พบประวัติที่ตรงกับตัวกรอง' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));

    await rowOf('ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน');
    expect(address()).toBe('/history');
    expect(await filterButton()).toHaveFocus();
  });
});

describe('for a schedule manager who is not an admin', () => {
  // Nothing else answers: the lists that name departments and employment types are for an admin.
  const forManager = { 'GET /api/staff/names': names['GET /api/staff/names'] };

  it('offers only the kinds of item that they may see, and names people all the same', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...forManager,
      'GET /api/audit': answerWith([addedTask]),
      'GET /api/audit?type=task': answerWith([addedTask]),
    });
    open('', false);

    expect(await rowOf('เพิ่มงาน ประชุมทีม')).toHaveTextContent('โดย นางตัวแทน ช่วยเหลือ');
    await openFilters(user);
    const type = screen.getByRole('combobox', { name: 'ประเภทรายการ' });
    expect([...type.children].map((option) => option.textContent)).toEqual([
      'ทุกประเภท',
      'งาน',
      'ไฟล์แนบ',
    ]);
    await user.selectOptions(type, 'งาน');
    expect(address()).toBe('/history?type=task');
  });

  it('tells which file was attached to which task, and narrows the list to files', async () => {
    const user = userEvent.setup();
    const attached: Change = {
      ...common,
      id: 21,
      entityType: 'task',
      action: 'attachment.create',
      entityId: 31,
      before: null,
      after: { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: 1536 },
    };
    fakeApi({
      ...forManager,
      'GET /api/audit': answerWith([attached, addedTask]),
      'GET /api/audit?type=attachment': answerWith([attached]),
    });
    open('', false);

    const row = await rowOf('แนบไฟล์ แผนงาน.pdf ในงานเลขที่ 31');
    await user.click(within(row).getByText('ดูค่าที่บันทึก'));
    expect(valuesIn(row)).toEqual(['ชนิดไฟล์: PDF', 'ขนาด: 2 KB']);

    await openFilters(user);
    await user.selectOptions(screen.getByRole('combobox', { name: 'ประเภทรายการ' }), 'ไฟล์แนบ');
    expect(address()).toBe('/history?type=attachment');
    await vi.waitFor(() => expect(titles()).toHaveLength(1));
  });

  it('tells which file was taken out of which task', async () => {
    const removed: Change = {
      ...common,
      id: 22,
      entityType: 'task',
      action: 'attachment.delete',
      entityId: 31,
      before: { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: 1536 },
      after: null,
    };
    fakeApi({ ...forManager, 'GET /api/audit': answerWith([removed]) });
    open('', false);

    const row = await rowOf('เอาไฟล์ แผนงาน.pdf ออกจากงานเลขที่ 31');
    expect(within(row).getByText('ดูค่าก่อนเอาออก')).toBeInTheDocument();
    expect(valuesIn(row)).toEqual(['ชนิดไฟล์: PDF', 'ขนาด: 2 KB']);
  });

  it('tells which file came back to which task', async () => {
    const user = userEvent.setup();
    const restored: Change = {
      ...common,
      id: 23,
      entityType: 'task',
      action: 'attachment.restore',
      entityId: 31,
      before: null,
      after: { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: 1536 },
    };
    fakeApi({ ...forManager, 'GET /api/audit': answerWith([restored]) });
    open('', false);

    const row = await rowOf('กู้คืนไฟล์ แผนงาน.pdf ในงานเลขที่ 31');
    await user.click(within(row).getByText('ดูค่าที่บันทึก'));
    expect(valuesIn(row)).toEqual(['ชนิดไฟล์: PDF', 'ขนาด: 2 KB']);
  });

  it('leaves out a kind in the address that they may not see', async () => {
    fakeApi({ ...forManager, 'GET /api/audit': answerWith([addedTask]) });
    open('?type=staff', false);

    await rowOf('เพิ่มงาน ประชุมทีม');
    expect(await filterButton()).toHaveAccessibleName('กรอง');
  });
});

describe('a long history', () => {
  it('goes on from the last row on request, and moves there', async () => {
    const user = userEvent.setup();
    fakeApi({
      ...names,
      'GET /api/audit': answerWith([closed, revoked], 4),
      'GET /api/audit?before=4': answerWith([granted, moved]),
    });
    open();

    expect(await screen.findByText('แสดง 2 รายการล่าสุด')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ดูเพิ่ม' }));

    const next = await rowOf('ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน');
    expect(titles()).toHaveLength(4);
    expect(next).toHaveFocus();
    expect(screen.getByText('พบ 4 รายการ')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ดูเพิ่ม' })).not.toBeInTheDocument();
  });

  it('keeps what it shows when the next page fails, says why, and tries again', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      ...names,
      'GET /api/audit': answerWith([closed], 5),
      'GET /api/audit?before=5': noConnection,
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'ดูเพิ่ม' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังโหลดรายการเพิ่มไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(titles()).toHaveLength(1);

    api['GET /api/audit?before=5'] = answerWith([granted]);
    await user.click(screen.getByRole('button', { name: 'ดูเพิ่ม' }));
    await vi.waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it.each([
  ['a person', { ...added, entityId: 45 }, 'เพิ่มบุคลากร นายมาใหม่ ทีหลัง'],
  [
    'a department that someone moved to',
    { ...moved, after: { ...moved.after, departmentId: 45 } },
    'ใหม่ กลุ่มงานตั้งใหม่',
  ],
] as [string, Change, string][])(
  'learns the name of %s added after the names were loaded',
  async (_what, change, words) => {
    const user = userEvent.setup();
    const api = fakeApi({
      ...names,
      'GET /api/audit': answerWith([granted]),
      'GET /api/audit?type=staff': answerWith([change]),
    });
    open();
    await rowOf('ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน');

    api['GET /api/staff/names'] = () =>
      Response.json({ staff: [admin, officer, { id: 45, name: 'นายมาใหม่ ทีหลัง' }] });
    api['GET /api/staff/departments'] = () =>
      Response.json({ categories: [health, disease, { ...health, id: 45, name: 'กลุ่มงานตั้งใหม่' }] });
    await openFilters(user);
    await user.selectOptions(screen.getByRole('combobox', { name: 'ประเภทรายการ' }), 'บุคลากร');

    await vi.waitFor(() => expect(screen.getByRole('list')).toHaveTextContent(words));
  },
);

describe('without a list to show', () => {
  it('says so when nothing has changed yet, with nothing to filter', async () => {
    fakeApi({ ...names, 'GET /api/audit': answerWith([]) });
    open();

    expect(await screen.findByRole('heading', { name: 'ยังไม่มีประวัติการแก้ไข' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^กรอง/ })).not.toBeInTheDocument();
  });

  it('announces loading', () => {
    fakeApi({ ...names, 'GET /api/audit': () => new Promise(() => {}) });
    open();

    expect(screen.getByText('กำลังโหลดประวัติการแก้ไข')).toBeInTheDocument();
  });

  it.each([
    ['the history', 'GET /api/audit', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    [
      'the names',
      'GET /api/staff/names',
      errorAnswer(500, 'INTERNAL_SERVER_ERROR'),
      'ถ้ายังไม่ได้ ให้แจ้ง admin',
    ],
  ])('says why when %s did not load, and loads again', async (_what, path, failure, advice) => {
    const user = userEvent.setup();
    const working = { ...names, 'GET /api/audit': answerWith([granted]) };
    const api = fakeApi({ ...working, [path]: failure });
    open();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดประวัติการแก้ไขไม่สำเร็จ');
    expect(alert).toHaveTextContent(advice);

    Object.assign(api, working);
    await user.click(screen.getByRole('button', { name: 'โหลดประวัติอีกครั้ง' }));
    await rowOf('ให้สิทธิ์ผู้ดูแลตารางงาน กับ นางสาวสมมติ ตั้งใจงาน');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
