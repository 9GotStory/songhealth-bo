import type { Category } from '@shared/schemas/staff';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { CategoryPages } from './category-pages';

afterEach(() => {
  vi.restoreAllMocks();
});

const first: Category = { id: 11, name: 'รายการหนึ่ง', isActive: true };
const second: Category = { id: 12, name: 'รายการสอง', isActive: true };
const closed: Category = { id: 13, name: 'รายการสาม', isActive: false };

describe.each([
  ['departments', 'กลุ่มงาน'],
  ['employment-types', 'ประเภทบุคลากร'],
] as const)('%s', (type, noun) => {
  const api = `/api/staff/${type}`;
  const answerWith =
    (...categories: Category[]) =>
    () =>
      Response.json({ categories });

  const open = (path = '') =>
    renderWithProviders(
      <Routes>
        <Route path={`/${type}/*`} element={<CategoryPages type={type} />} />
      </Routes>,
      [`/${type}${path}`],
    );
  const nameField = () => screen.findByRole('textbox', { name: `ชื่อ${noun}` });
  const save = () => screen.getByRole('button', { name: `บันทึก${noun}` });

  it('stand in the order the admin gave them, and say which are closed', async () => {
    fakeApi({ [`GET ${api}`]: answerWith(second, closed, first) });
    open();

    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').getAttribute('href'))).toEqual([
      `/${type}/12`,
      `/${type}/13`,
      `/${type}/11`,
    ]);
    expect(screen.getByRole('link', { name: 'รายการสาม' })).toBeInTheDocument();
    expect(rows.map((row) => within(row).queryByText('ปิดใช้') !== null)).toEqual([
      false,
      true,
      false,
    ]);
    expect(screen.getByRole('heading', { level: 1, name: noun })).toBeInTheDocument();
  });

  it('are added by name, and the list then shows the new one', async () => {
    const user = userEvent.setup();
    const answers = fakeApi({ [`GET ${api}`]: answerWith(first) });
    const added = vi.fn(() => {
      answers[`GET ${api}`] = answerWith(first, second);
      return Response.json({ category: second }, { status: 201 });
    });
    answers[`POST ${api}`] = added;
    open();

    await user.click(await screen.findByRole('link', { name: `เพิ่ม${noun}` }));
    expect(screen.getByRole('heading', { level: 1, name: `เพิ่ม${noun}` })).toBeInTheDocument();
    await user.type(await nameField(), ' รายการสอง ');
    await user.click(save());

    expect(await screen.findByRole('status')).toHaveTextContent('บันทึก รายการสอง แล้ว');
    expect(screen.getByRole('link', { name: 'รายการสอง' })).toBeInTheDocument();
    expect(added).toHaveBeenCalledExactlyOnceWith({ name: 'รายการสอง' });
  });

  it.each([
    [
      'a new name',
      async (user: ReturnType<typeof userEvent.setup>) => {
        await user.clear(await nameField());
        await user.type(await nameField(), 'ชื่อใหม่');
      },
      { name: 'ชื่อใหม่' },
    ],
    [
      'the top of the list',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.selectOptions(
          await screen.findByRole('combobox', { name: 'ลำดับในรายการ' }),
          'บนสุดของรายการ',
        ),
      { afterId: null },
    ],
    [
      'a place behind another one',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.selectOptions(
          await screen.findByRole('combobox', { name: 'ลำดับในรายการ' }),
          'ต่อจาก รายการสาม',
        ),
      { afterId: 13 },
    ],
    [
      'the closed state',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.selectOptions(await screen.findByRole('combobox', { name: 'สถานะ' }), 'ปิดใช้'),
      { isActive: false },
    ],
    ['nothing new', async () => nameField(), {}],
  ])('are given %s, and only that is sent', async (_what, edit, change) => {
    const user = userEvent.setup();
    const changed = vi.fn(() => Response.json({ category: second }));
    fakeApi({ [`GET ${api}`]: answerWith(first, second, closed), [`PATCH ${api}/12`]: changed });
    open();

    await user.click(await screen.findByRole('link', { name: 'รายการสอง' }));
    expect(await nameField()).toHaveValue('รายการสอง');
    expect(screen.getByRole('combobox', { name: 'ลำดับในรายการ' })).toHaveDisplayValue(
      'ต่อจาก รายการหนึ่ง',
    );
    expect(screen.getByRole('combobox', { name: 'สถานะ' })).toHaveDisplayValue('ใช้อยู่');
    await edit(user);
    await user.click(save());

    expect(await screen.findByRole('status')).toHaveTextContent('บันทึก รายการสอง แล้ว');
    expect(changed).toHaveBeenCalledExactlyOnceWith(change);
  });

  it('are opened again from the closed state', async () => {
    const user = userEvent.setup();
    const changed = vi.fn(() => Response.json({ category: { ...closed, isActive: true } }));
    fakeApi({ [`GET ${api}`]: answerWith(first, closed), [`PATCH ${api}/13`]: changed });
    open('/13');

    const status = await screen.findByRole('combobox', { name: 'สถานะ' });
    expect(status).toHaveDisplayValue('ปิดใช้');
    expect(status).toHaveAccessibleDescription(/ยังแสดงชื่อเดิม/);
    await user.selectOptions(status, 'ใช้อยู่');
    await user.click(save());

    expect(await screen.findByRole('status')).toHaveTextContent('บันทึก รายการสาม แล้ว');
    expect(changed).toHaveBeenCalledExactlyOnceWith({ isActive: true });
  });

  it('are not saved without a name', async () => {
    const user = userEvent.setup();
    fakeApi({ [`GET ${api}`]: answerWith(first) });
    open('/11');

    await user.clear(await nameField());
    await user.type(await nameField(), '  ');
    await user.click(save());

    expect(screen.getByRole('alert')).toHaveTextContent(`ยังบันทึก${noun}ไม่ได้`);
    expect(await nameField()).toHaveAccessibleDescription(`กรอกชื่อ${noun}`);
    expect(await nameField()).toHaveFocus();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('say beside the name that it is taken, and keep what was typed', async () => {
    const user = userEvent.setup();
    fakeApi({ [`POST ${api}`]: errorAnswer(409, 'NAME_TAKEN') });
    open('/new');

    await user.type(await nameField(), 'รายการหนึ่ง');
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(`ยังบันทึก${noun}ไม่ได้`);
    expect(await nameField()).toHaveAccessibleDescription(new RegExp(`มี${noun}ชื่อนี้แล้ว`));
    expect(await nameField()).toHaveFocus();
    expect(await nameField()).toHaveValue('รายการหนึ่ง');
  });

  it.each([
    ['the connection fails', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
    ['someone else saved first', errorAnswer(409, 'CHANGED_MEANWHILE'), 'มีคนแก้รายการนี้พร้อมกัน'],
    ['the right was withdrawn', errorAnswer(403, 'FORBIDDEN'), 'ไม่มีสิทธิ์ทำรายการนี้'],
  ])('say why nothing was saved when %s', async (_when, failure, advice) => {
    const user = userEvent.setup();
    fakeApi({ [`GET ${api}`]: answerWith(first), [`PATCH ${api}/11`]: failure });
    open('/11');

    await user.type(await nameField(), 'กว่า');
    await user.click(save());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`ยังบันทึก${noun}ไม่ได้`);
    expect(alert).toHaveTextContent(advice);
    expect(alert).toHaveFocus();
    expect(await nameField()).toHaveValue('รายการหนึ่งกว่า');
    expect(save()).toBeEnabled();
  });

  it('cannot be sent twice', async () => {
    const user = userEvent.setup();
    fakeApi({
      [`GET ${api}`]: answerWith(first),
      [`PATCH ${api}/11`]: () => new Promise(() => {}),
    });
    open('/11');

    await nameField();
    await user.click(save());
    expect(screen.getByRole('button', { name: 'กำลังบันทึก…' })).toBeDisabled();
  });

  it.each(['', '/11'])(
    'say why they did not load at "%s", and load again on request',
    async (path) => {
      const user = userEvent.setup();
      const answers = fakeApi({ [`GET ${api}`]: noConnection });
      open(path);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(`โหลด${noun}ไม่สำเร็จ`);
      expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

      answers[`GET ${api}`] = answerWith(first);
      await user.click(screen.getByRole('button', { name: `โหลด${noun}อีกครั้ง` }));
      expect(
        await (path ? nameField() : screen.findByRole('link', { name: 'รายการหนึ่ง' })),
      ).toBeVisible();
    },
  );

  it('announce loading', () => {
    fakeApi({ [`GET ${api}`]: () => new Promise(() => {}) });
    open();
    expect(screen.getByRole('status')).toHaveTextContent(`กำลังโหลด${noun}`);
  });

  it('invite the first one when there is none', async () => {
    fakeApi({ [`GET ${api}`]: answerWith() });
    open();

    expect(await screen.findByRole('heading', { name: `ยังไม่มี${noun}` })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: `เพิ่ม${noun}` })).toHaveLength(1);
  });

  it.each(['/99', '/abc'])('answer an address that names none of them: %s', async (path) => {
    fakeApi({ [`GET ${api}`]: answerWith(first) });
    open(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeInTheDocument();
  });
});
