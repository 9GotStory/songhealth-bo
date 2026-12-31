import type { TaskDetails } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorAnswer,
  fakeApi,
  noConnection,
  ordinaryStaff,
  signedInAs,
  signInRequired,
} from '@/test/api';
import { firstPage, renderWithProviders } from '@/test/render';
import { App } from './App';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  focusManager.setFocused(undefined);
});

describe('signing in on a developer machine', () => {
  it('opens the app as the chosen person, with their name, department and position', async () => {
    const user = userEvent.setup();
    const other = { ...ordinaryStaff, id: 1, name: 'นายตัวอย่าง นำทาง' };
    const api = fakeApi({
      'GET /api/auth/session': signInRequired,
      'GET /api/auth/local/staff': () => Response.json({ staff: [other, ordinaryStaff] }),
    });
    api['POST /api/auth/local/sign-in'] = (body) => {
      const { staffId } = body as { staffId: number };
      const staff = [other, ordinaryStaff].find(({ id }) => id === staffId) ?? other;
      Object.assign(api, signedInAs(staff));
      return Response.json({ staff });
    };
    renderWithProviders(<App />);

    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'บุคลากรสมมติ' }),
      screen.getByRole('option', { name: /นางสาวสมมติ ตั้งใจงาน/ }),
    );
    await user.click(screen.getByRole('button', { name: 'เข้าใช้ระบบ' }));

    const header = await screen.findByRole('banner');
    expect(within(header).getByText('นางสาวสมมติ ตั้งใจงาน')).toBeInTheDocument();
    expect(within(header).getByText('กลุ่มงานส่งเสริมสุขภาพ')).toBeInTheDocument();
    expect(within(header).getByText('นักวิชาการสาธารณสุขชำนาญการ')).toBeInTheDocument();
  });
});

it('names someone by their main Assigned Position when they have one', async () => {
  fakeApi(signedInAs({ ...ordinaryStaff, assignedPositions: ['สาธารณสุขอำเภอ', 'เลขานุการ'] }));
  renderWithProviders(<App />);

  const header = await screen.findByRole('banner');
  expect(within(header).getByText('สาธารณสุขอำเภอ')).toBeInTheDocument();
  expect(within(header).queryByText('นักวิชาการสาธารณสุขชำนาญการ')).not.toBeInTheDocument();
});

describe('menu', () => {
  it('shows the admin group to an admin', async () => {
    fakeApi(signedInAs({ ...ordinaryStaff, roles: ['admin'] }));
    renderWithProviders(<App />);

    const menu = await screen.findByRole('navigation', { name: 'เมนูหลัก' });
    expect(within(menu).getByRole('heading', { name: 'สำหรับ admin' })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'บุคลากร' })).toBeInTheDocument();
  });

  it.each([
    ['no Role Grant', ordinaryStaff],
    ['another Role Grant', { ...ordinaryStaff, roles: ['schedule_manager' as const] }],
  ])('hides the admin group and its pages from someone with %s', async (_, staff) => {
    fakeApi(signedInAs(staff));
    renderWithProviders(<App />, ['/staff']);

    const menu = await screen.findByRole('navigation', { name: 'เมนูหลัก' });
    expect(within(menu).getByRole('link', { name: 'ข้อมูลของฉัน' })).toBeInTheDocument();
    expect(within(menu).queryByRole('heading', { name: 'สำหรับ admin' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'บุคลากร' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'หน้านี้สำหรับ admin' })).toBeInTheDocument();
  });

  it.each([
    '/departments',
    '/departments/1',
    '/employment-types/new',
    '/binding-requests',
    '/binding-requests/1',
  ])(
    'says whom %s is for, asks the API for nothing, and leads back to the first page',
    async (path) => {
      const user = userEvent.setup();
      fakeApi(signedInAs(ordinaryStaff));
      renderWithProviders(<App />, [path]);

      expect(
        await screen.findByRole('heading', { level: 1, name: 'หน้านี้สำหรับ admin' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: 'กลับหน้าแรก' }));
      expect(await firstPage()).toBeInTheDocument();
    },
  );
});

describe('the history', () => {
  const answers = {
    'GET /api/audit': () => Response.json({ changes: [], nextBefore: null }),
    'GET /api/staff/names': () => Response.json({ staff: [] }),
    'GET /api/staff/departments': () => Response.json({ categories: [] }),
    'GET /api/staff/employment-types': () => Response.json({ categories: [] }),
  };
  const menuGroups = async () => {
    const menu = await screen.findByRole('navigation', { name: 'เมนูหลัก' });
    expect(within(menu).getAllByRole('link', { name: 'ประวัติการแก้ไข' })).toHaveLength(1);
    return within(menu)
      .getAllByRole('heading')
      .map((heading) => heading.textContent);
  };

  it.each([
    [['schedule_manager'], ['สำหรับผู้ดูแลตารางงาน']],
    [['admin'], ['สำหรับ admin']],
    [['admin', 'schedule_manager'], ['สำหรับ admin']],
  ] as const)('opens from the menu once to someone who is %s', async (roles, groups) => {
    const user = userEvent.setup();
    fakeApi({ ...signedInAs({ ...ordinaryStaff, roles: [...roles] }), ...answers });
    renderWithProviders(<App />);

    expect(await menuGroups()).toEqual(groups);
    await user.click(screen.getByRole('link', { name: 'ประวัติการแก้ไข' }));
    expect(await screen.findByRole('heading', { name: 'ยังไม่มีประวัติการแก้ไข' })).toBeInTheDocument();
  });

  it('says whom it is for to someone without a Role Grant, and asks the API for nothing', async () => {
    fakeApi(signedInAs(ordinaryStaff));
    renderWithProviders(<App />, ['/history']);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'หน้านี้สำหรับผู้ดูแลตารางงานและ admin',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ประวัติการแก้ไข' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows nothing that an admin loaded once they become a schedule manager alone', async () => {
    const added = {
      occurredAt: '2026-12-14T03:20:00.000Z',
      actor: { kind: 'staff', staffId: 2 },
      before: null,
      note: '',
      id: 81,
      entityType: 'department',
      entityId: 1,
      action: 'department.create',
      after: { name: 'กลุ่มงานทดสอบ' },
    };
    const api = fakeApi({
      ...signedInAs({ ...ordinaryStaff, roles: ['admin', 'schedule_manager'] }),
      ...answers,
      'GET /api/staff/departments': () =>
        Response.json({ categories: [{ id: 1, name: 'กลุ่มงานทดสอบ', isActive: true }] }),
      'GET /api/staff/names': () => Response.json({ staff: [{ id: 2, name: ordinaryStaff.name }] }),
      'GET /api/audit': () => Response.json({ changes: [added], nextBefore: null }),
    });
    renderWithProviders(<App />, ['/history']);
    const ofAdmin = { level: 2, name: 'เพิ่มกลุ่มงาน กลุ่มงานทดสอบ' };
    expect(await screen.findByRole('heading', ofAdmin)).toBeInTheDocument();

    Object.assign(api, signedInAs({ ...ordinaryStaff, roles: ['schedule_manager'] }), {
      // The rest of the history is gone before the new answer is here.
      'GET /api/audit': () => new Promise(() => {}),
    });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    await vi.waitFor(() => expect(screen.queryByRole('heading', ofAdmin)).not.toBeInTheDocument());
    expect(screen.getByText('กำลังโหลดประวัติการแก้ไข')).toBeInTheDocument();
  });

  it('goes with the Role Grant of a schedule manager, from the menu, its page and a task', async () => {
    const user = userEvent.setup();
    const task: TaskDetails = {
      id: 7,
      title: 'ประชุมประจำเดือน',
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      startTime: null,
      endTime: null,
      location: '',
      description: '',
      status: 'confirmed',
      isAllStaff: false,
      assignees: [],
      creator: null,
      attachments: [],
      removedAttachments: [],
      updatedAt: '2026-12-14T03:20:00.000Z',
      actions: [],
    };
    const api = fakeApi({
      ...signedInAs({ ...ordinaryStaff, roles: ['schedule_manager'] }),
      'GET /api/tasks/7': () => Response.json({ task }),
      'GET /api/audit/tasks/7': () =>
        Response.json({
          changes: [
            {
              id: 80,
              occurredAt: '2026-12-14T03:20:00.000Z',
              actor: { kind: 'staff', staffId: 2 },
              entityType: 'task',
              entityId: 7,
              action: 'task.create',
              before: null,
              after: {},
              note: '',
            },
          ],
          nextBefore: 80,
        }),
      'GET /api/audit/tasks/7?before=80': errorAnswer(403, 'FORBIDDEN'),
      'GET /api/staff/names': () => Response.json({ staff: [{ id: 2, name: ordinaryStaff.name }] }),
    });
    renderWithProviders(<App />, ['/tasks/7']);
    const history = await screen.findByRole('region', { name: 'ประวัติการแก้ไข' });

    Object.assign(api, signedInAs(ordinaryStaff));
    await user.click(within(history).getByRole('button', { name: 'ดูเพิ่ม' }));

    await vi.waitFor(() => expect(history).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: task.title })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ประวัติการแก้ไข' })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });
});

describe('an admin who has just lost the Role Grant', () => {
  const admin = { ...ordinaryStaff, roles: ['admin' as const] };

  it('loses the menu and the page with the first request that is refused, and stays signed in', async () => {
    const user = userEvent.setup();
    const { api } = await openAs(admin);
    Object.assign(api, signedInAs(ordinaryStaff), {
      'GET /api/staff': errorAnswer(403, 'FORBIDDEN'),
      'GET /api/staff/departments': errorAnswer(403, 'FORBIDDEN'),
    });

    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'หน้านี้สำหรับ admin' }),
    ).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'เมนูหลัก' });
    expect(within(menu).queryByRole('heading', { name: 'สำหรับ admin' })).not.toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'ข้อมูลของฉัน' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('loses the menu with the next page, even one that is open to everyone', async () => {
    const user = userEvent.setup();
    const { api } = await openAs(admin);
    Object.assign(api, signedInAs(ordinaryStaff), {
      'GET /api/staff/directory': () => Response.json({ staff: [] }),
    });

    await user.click(screen.getAllByRole('link', { name: 'ทำเนียบบุคลากร' })[0]!);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'ทำเนียบบุคลากร' }),
    ).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'สำหรับ admin' })).not.toBeInTheDocument(),
    );
  });
});

it('opens on the Schedule, which stands first in the menu and in the bottom bar', async () => {
  fakeApi(signedInAs(ordinaryStaff));
  renderWithProviders(<App />);

  expect(await firstPage()).toBeInTheDocument();
  expect(await screen.findByText('วันนี้ไม่มีงาน')).toBeInTheDocument();

  const bar = screen.getByRole('navigation', { name: 'เมนูลัด' });
  expect(
    within(bar)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['ตารางงาน', 'ข้อมูลของฉัน', 'เพิ่มงาน', 'ทำเนียบ', 'เมนู']);
  const current = within(bar).getByRole('link', { current: 'page' });
  expect(current).toHaveTextContent('ตารางงาน');
  const menu = screen.getByRole('navigation', { name: 'เมนูหลัก' });
  expect(within(menu).getAllByRole('link')[0]).toHaveTextContent('ตารางงาน');
});

it('opens the form of a new task from the bar on a phone and from the head of the Schedule', async () => {
  const user = userEvent.setup();
  fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/staff/directory': () => Response.json({ staff: [] }),
    'GET /api/tasks/locations': () => Response.json({ locations: [] }),
  });
  renderWithProviders(<App />);
  await firstPage();

  const bar = screen.getByRole('navigation', { name: 'เมนูลัด' });
  for (const place of [bar, screen.getByRole('main')]) {
    await user.click(within(place).getByRole('link', { name: 'เพิ่มงาน' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'เพิ่มงาน' })).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'ชื่องาน' })).toBeInTheDocument();
    await user.click(within(bar).getByRole('link', { name: 'ตารางงาน' }));
    await firstPage();
  }
});

it('leads back from the form to the month that the bar opened it from', async () => {
  const user = userEvent.setup();
  fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/tasks?month=2019-03': () => Response.json({ tasks: [], isCut: false }),
    'GET /api/staff/directory': () => Response.json({ staff: [] }),
    'GET /api/tasks/locations': () => Response.json({ locations: [] }),
  });
  renderWithProviders(<App />, ['/tasks?month=2019-03']);
  await firstPage();

  const bar = screen.getByRole('navigation', { name: 'เมนูลัด' });
  await user.click(within(bar).getByRole('link', { name: 'เพิ่มงาน' }));
  // Pressing it again on the form itself forgets nothing.
  await user.click(within(bar).getByRole('link', { name: 'เพิ่มงาน' }));
  expect(await screen.findByRole('link', { name: 'ยกเลิกการเพิ่ม' })).toHaveAttribute(
    'href',
    '/tasks?month=2019-03',
  );
});

it('empties the form of a copy when a new task is asked for instead', async () => {
  const user = userEvent.setup();
  const task = {
    id: 7,
    title: 'ประชุมประจำเดือน',
    startDate: '2019-03-05',
    endDate: '2019-03-05',
    startTime: null,
    endTime: null,
    location: '',
    description: '',
    status: 'confirmed',
    isAllStaff: true,
    assignees: [],
    creator: null,
    attachments: [],
    removedAttachments: [],
    updatedAt: '2019-03-01T03:00:00.000Z',
    actions: [],
  };
  fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/tasks/7': () => Response.json({ task }),
    'GET /api/staff/directory': () => Response.json({ staff: [] }),
    'GET /api/tasks/locations': () => Response.json({ locations: [] }),
  });
  renderWithProviders(<App />, ['/tasks/7']);

  await user.click(await screen.findByRole('link', { name: 'ทำสำเนางาน' }));
  expect(await screen.findByRole('textbox', { name: 'ชื่องาน' })).toHaveValue(task.title);
  const bar = screen.getByRole('navigation', { name: 'เมนูลัด' });
  await user.click(within(bar).getByRole('link', { name: 'เพิ่มงาน' }));
  expect(await screen.findByRole('textbox', { name: 'ชื่องาน' })).toHaveValue('');
  expect(screen.queryByText(/^สำเนาจาก/)).not.toBeInTheDocument();
});

it('leads from a month to a task and back to that month', async () => {
  const user = userEvent.setup();
  const task = {
    id: 7,
    title: 'ประชุมเดือนมีนาคม',
    startDate: '2019-03-05',
    endDate: '2019-03-05',
    startTime: null,
    endTime: null,
    location: '',
    description: '',
    status: 'confirmed',
    isAllStaff: true,
    assignees: [],
    creator: null,
  };
  fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/tasks?month=2019-03': () =>
      Response.json({ tasks: [{ ...task, attachmentCount: 0 }], isCut: false }),
    'GET /api/tasks/7': () =>
      Response.json({
        task: {
          ...task,
          attachments: [],
          removedAttachments: [],
          updatedAt: '2019-03-01T03:00:00.000Z',
          actions: [],
        },
      }),
  });
  renderWithProviders(<App />, ['/tasks?month=2019-03']);

  await user.click(await screen.findByRole('link', { name: 'ประชุมเดือนมีนาคม' }));
  expect(await screen.findByRole('heading', { level: 1, name: task.title })).toBeInTheDocument();
  await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'ตารางงาน' }));

  await firstPage();
  expect(screen.getByRole('combobox', { name: 'เดือน' })).toHaveDisplayValue('มีนาคม 2562');
});

it('opens the Staff Directory from the menu and the bottom bar to someone with no Role Grant', async () => {
  const user = userEvent.setup();
  fakeApi({
    ...signedInAs(ordinaryStaff),
    'GET /api/staff/directory': () =>
      Response.json({
        staff: [
          {
            id: 1,
            name: 'นายตัวอย่าง นำทาง',
            departmentId: null,
            department: null,
            position: 'นักวิชาการสาธารณสุขชำนาญการพิเศษ',
            assignedPositions: [],
            birthday: '01-15',
          },
        ],
      }),
  });
  renderWithProviders(<App />);

  const menu = await screen.findByRole('navigation', { name: 'เมนูหลัก' });
  expect(within(menu).getByRole('link', { name: 'ทำเนียบบุคลากร' })).toBeInTheDocument();
  const bar = screen.getByRole('navigation', { name: 'เมนูลัด' });
  await user.click(within(bar).getByRole('link', { name: 'ทำเนียบ' }));

  expect(
    await screen.findByRole('heading', { level: 1, name: 'ทำเนียบบุคลากร' }),
  ).toBeInTheDocument();
  expect(await screen.findByText('นายตัวอย่าง นำทาง')).toBeInTheDocument();
});

it('moves an admin from the saved form to what it says about the save', async () => {
  const user = userEvent.setup();
  const category = { id: 1, name: 'กลุ่มงานควบคุมโรค', isActive: true };
  fakeApi({
    ...signedInAs({ ...ordinaryStaff, roles: ['admin'] }),
    'GET /api/staff/departments': () => Response.json({ categories: [category] }),
    'PATCH /api/staff/departments/1': () => Response.json({ category }),
  });
  renderWithProviders(<App />);

  await user.click(await screen.findByRole('link', { name: 'กลุ่มงาน' }));
  await user.click(await screen.findByRole('link', { name: 'กลุ่มงานควบคุมโรค' }));
  await user.click(await screen.findByRole('button', { name: 'บันทึกกลุ่มงาน' }));

  const saved = await screen.findByText('บันทึก กลุ่มงานควบคุมโรค แล้ว');
  expect(saved.closest('[role=status]')).toHaveFocus();
});

it('shows the LINE account of a Staff on the page where an admin changes them', async () => {
  const person = {
    id: 3,
    code: 'EX003',
    prefix: 'นาย',
    firstName: 'ทดลอง',
    lastName: 'ใจเย็น',
    departmentId: null,
    position: 'เจ้าพนักงานสาธารณสุข',
    assignedPositions: [],
    employmentTypeId: 1,
    birthDate: null,
    roles: [],
    status: 'active',
  };
  fakeApi({
    ...signedInAs({ ...ordinaryStaff, roles: ['admin'] }),
    'GET /api/staff': () => Response.json({ staff: [] }),
    'GET /api/staff/3': () => Response.json({ staff: person }),
    'GET /api/staff/departments': () => Response.json({ categories: [] }),
    'GET /api/staff/employment-types': () =>
      Response.json({ categories: [{ id: 1, name: 'ข้าราชการ', isActive: true }] }),
    'GET /api/auth/line-bindings/staff/3': () => Response.json({ bindings: [] }),
  });
  renderWithProviders(<App />, ['/staff/3']);

  expect(await screen.findByRole('heading', { name: 'การผูก LINE' })).toBeInTheDocument();
  expect(await screen.findByText('ยังไม่ได้ผูกบัญชี LINE')).toBeInTheDocument();
});

it('keeps the menu on an address that does not exist, and leads back to the first page', async () => {
  const user = userEvent.setup();
  fakeApi(signedInAs(ordinaryStaff));
  renderWithProviders(<App />, ['/does-not-exist']);

  expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'เมนูหลัก' })).toBeInTheDocument();

  await user.click(screen.getByRole('link', { name: 'กลับหน้าแรก' }));
  expect(await firstPage()).toBeInTheDocument();
});

/** The frame of every page behind sign-in. Someone who is signed out never sees it. */
const menuOnScreen = () => screen.queryByRole('navigation', { name: 'เมนูหลัก' });

const SESSION_ENDED = 'การเข้าใช้ครั้งก่อนสิ้นสุดแล้ว';

async function openAs(staff = ordinaryStaff, path = '/me') {
  const api = fakeApi({
    ...signedInAs(staff),
    'GET /api/auth/local/staff': localStaff,
    'GET /api/staff': () => Response.json({ staff: [] }),
    'GET /api/staff/departments': () => Response.json({ categories: [] }),
  });
  const page = renderWithProviders(<App />, [path]);
  await screen.findByText('EX002');
  return { api, page };
}

const localStaff = () => Response.json({ staff: [ordinaryStaff] });

const signInPage = () => screen.findByRole('button', { name: 'เข้าใช้ระบบ' });

describe('signing out', () => {
  it('leads to the sign-in page, and no page opens after that', async () => {
    const user = userEvent.setup();
    const { api, page } = await openAs();
    api['POST /api/auth/sign-out'] = () => {
      api['GET /api/auth/session'] = signInRequired;
      api['GET /api/staff/me'] = signInRequired;
      return new Response(null, { status: 204 });
    };

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    expect(await signInPage()).toBeInTheDocument();
    expect(menuOnScreen()).not.toBeInTheDocument();
    expect(screen.queryByText('EX002')).not.toBeInTheDocument();
    expect(screen.queryByText(SESSION_ENDED)).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();

    page.unmount();
    renderWithProviders(<App />, ['/me']);
    expect(await signInPage()).toBeInTheDocument();
    expect(menuOnScreen()).not.toBeInTheDocument();
    expect(screen.queryByText(SESSION_ENDED)).not.toBeInTheDocument();
  });

  it('shows nothing of the last person to the next one', async () => {
    const user = userEvent.setup();
    const { api } = await openAs({ ...ordinaryStaff, roles: ['admin'] });
    const next = { ...ordinaryStaff, id: 3, name: 'นายทดลอง ใจเย็น' };
    api['POST /api/auth/sign-out'] = () => new Response(null, { status: 204 });
    api['POST /api/auth/local/sign-in'] = () => {
      api['GET /api/auth/session'] = () => Response.json({ staff: next });
      return Response.json({ staff: next });
    };
    api['GET /api/staff/me'] = () => new Promise(() => {});

    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(await signInPage());
    await firstPage();
    expect(screen.getByRole('main')).toHaveFocus();

    await user.click(screen.getAllByRole('link', { name: 'ข้อมูลของฉัน' })[0]!);
    expect(await screen.findByText('กำลังโหลดข้อมูลของฉัน')).toBeInTheDocument();
    expect(screen.queryByText('EX002')).not.toBeInTheDocument();
  });

  it('says so when it did not work, and stays signed in', async () => {
    const user = userEvent.setup();
    const { api } = await openAs();
    api['POST /api/auth/sign-out'] = noConnection;

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังออกจากระบบไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(alert).toHaveFocus();
    expect(menuOnScreen()).toBeInTheDocument();
  });

  it('stops saying that it did not work once another page is open', async () => {
    const user = userEvent.setup();
    const { api } = await openAs({ ...ordinaryStaff, roles: ['admin'] });
    api['POST /api/auth/sign-out'] = noConnection;
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await screen.findByRole('alert');

    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'บุคลากร' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  // On a phone the open menu would cover what the page says next.
  it('puts the menu away at once', async () => {
    const user = userEvent.setup();
    const { api } = await openAs();
    api['POST /api/auth/sign-out'] = () => new Promise(() => {});

    const menuButton = screen.getByRole('button', { name: 'เมนู' });
    await user.click(menuButton);
    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));

    expect(screen.getByRole('button', { name: 'กำลังออกจากระบบ…' })).toBeDisabled();
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('says that it did not work on whatever page is open by then', async () => {
    const user = userEvent.setup();
    const { api } = await openAs({ ...ordinaryStaff, roles: ['admin'] });
    let loseConnection = () => {};
    api['POST /api/auth/sign-out'] = () =>
      new Promise((_, reject) => {
        loseConnection = () => reject(new TypeError('Failed to fetch'));
      });

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));
    loseConnection();

    expect(await screen.findByRole('alert')).toHaveTextContent('ยังออกจากระบบไม่ได้');
  });

  it('gives no other reason when a page learns of the end first', async () => {
    const user = userEvent.setup();
    const { api } = await openAs({ ...ordinaryStaff, roles: ['admin'] });
    api['POST /api/auth/sign-out'] = () => new Promise(() => {});
    api['GET /api/staff/me'] = signInRequired;

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));
    await user.click(screen.getAllByRole('link', { name: 'ข้อมูลของฉัน' })[0]!);

    expect(await signInPage()).toBeInTheDocument();
    expect(screen.queryByText(SESSION_ENDED)).not.toBeInTheDocument();
  });

  it('works when the session had already ended', async () => {
    const user = userEvent.setup();
    const { api } = await openAs();
    api['POST /api/auth/sign-out'] = signInRequired;

    await user.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));

    expect(await signInPage()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('drops what it loaded for one person when another signs in from a second tab', async () => {
  const { api } = await openAs();
  const next = { ...ordinaryStaff, id: 3, name: 'นายทดลอง ใจเย็น' };
  api['GET /api/auth/session'] = () => Response.json({ staff: next });
  api['GET /api/staff/me'] = () => new Promise(() => {});

  // Coming back to this tab loads the session again.
  focusManager.setFocused(false);
  focusManager.setFocused(true);

  expect(await screen.findByText('นายทดลอง ใจเย็น')).toBeInTheDocument();
  expect(screen.queryByText('EX002')).not.toBeInTheDocument();
});

describe('a session that has ended', () => {
  it('leads to the sign-in page with the reason when a page asks for data', async () => {
    const user = userEvent.setup();
    const { api } = await openAs({ ...ordinaryStaff, roles: ['admin'] });
    api['GET /api/staff/me'] = signInRequired;

    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));
    await user.click(screen.getAllByRole('link', { name: 'ข้อมูลของฉัน' })[0]!);

    expect(await signInPage()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(SESSION_ENDED);
    expect(screen.getByRole('alert')).toHaveTextContent('เข้าใช้อีกครั้ง');
    expect(menuOnScreen()).not.toBeInTheDocument();
  });

  it('gives the reason to someone who comes back days later', async () => {
    const { api, page } = await openAs();
    page.unmount();
    api['GET /api/auth/session'] = signInRequired;
    renderWithProviders(<App />);

    expect(await signInPage()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(SESSION_ENDED);
  });
});

it('tells someone who never signed in that this is for staff, whatever the address', async () => {
  fakeApi({ 'GET /api/auth/session': signInRequired, 'GET /api/auth/local/staff': localStaff });
  renderWithProviders(<App />, ['/staff']);

  expect(await screen.findByText(/ส่วนนี้สำหรับบุคลากร/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(menuOnScreen()).not.toBeInTheDocument();
});

describe('opening the app', () => {
  it('announces that it is opening', () => {
    fakeApi({ 'GET /api/auth/session': () => new Promise(() => {}) });
    renderWithProviders(<App />);

    expect(screen.getByRole('status')).toHaveTextContent('กำลังเปิดระบบ');
  });

  it('says why it did not open, and opens on request', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/auth/session': noConnection });
    renderWithProviders(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('เปิดระบบไม่สำเร็จ');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('SongHealth Office');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    Object.assign(api, signedInAs(ordinaryStaff));
    await user.click(screen.getByRole('button', { name: 'เปิดระบบอีกครั้ง' }));
    expect(await firstPage()).toBeInTheDocument();
  });
});
