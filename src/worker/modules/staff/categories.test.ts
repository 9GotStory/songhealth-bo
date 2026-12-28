import {
  categoryListResponseSchema,
  categoryResponseSchema,
  staffProfileResponseSchema,
} from '@shared/schemas/staff';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { historyLength, historyOf } from '../../test/audit';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { addStaff } from '../../test/staff';

let adminId = 0;
let admin = '';

beforeEach(async () => {
  adminId = await addStaff({ roles: ['admin'] });
  admin = await signInAs(adminId);
});

describe.each([
  ['departments', '/api/staff/departments', 'department', 'department'],
  ['employment_types', '/api/staff/employment-types', 'employment_type', 'employmentType'],
] as const)('%s', (table, path, entityType, profileField) => {
  const add = (name: unknown, cookie = admin) => sendJson('POST', path, { name }, { cookie });

  async function list() {
    const response = await get(path, admin);
    expect(response.status).toBe(200);
    return categoryListResponseSchema.parse(await response.json()).categories;
  }

  const categoryIn = async (response: Response) =>
    categoryResponseSchema.parse(await response.json()).category;

  /** Runs `attempt` while no history can be written. */
  async function withoutHistory(attempt: () => Response | Promise<Response>) {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await env.DB.prepare(
      `CREATE TRIGGER refuse_history BEFORE INSERT ON audit_log
       BEGIN SELECT RAISE(ABORT, 'no history today'); END`,
    ).run();
    try {
      return await attempt();
    } finally {
      await env.DB.prepare('DROP TRIGGER refuse_history').run();
      vi.restoreAllMocks();
    }
  }

  it('are added by an admin at the end of the list', async () => {
    const before = await list();

    const first = await add('  รายการสมมติ ก  ');
    const second = await add('รายการสมมติ ข');
    expect(first.status).toBe(201);
    const a = await categoryIn(first);
    const b = await categoryIn(second);

    expect(a).toEqual({ id: expect.any(Number), name: 'รายการสมมติ ก', isActive: true });
    expect(await list()).toEqual([...before, a, b]);
  });

  it.each([
    ['someone without a Role Grant', []],
    ['a schedule manager', ['schedule_manager']],
  ])('are closed to %s', async (_who, roles) => {
    const cookie = await signInAs(await addStaff({ roles }));

    // An invalid body is refused for the same reason, so nobody learns more than that.
    for (const response of [
      await get(path, cookie),
      await add('ใครก็ได้', cookie),
      await add('', cookie),
    ]) {
      expect(response.status).toBe(403);
      expect(await errorCodeOf(response)).toBe('FORBIDDEN');
    }
  });

  it('leave one row of history when added', async () => {
    const { id } = await categoryIn(await add('รายการมีประวัติ'));
    expect(await historyOf(entityType, id)).toEqual([
      {
        actor: adminId,
        action: `${entityType}.create`,
        before: null,
        after: { name: 'รายการมีประวัติ', isActive: true },
      },
    ]);
  });

  it('refuse a name that is taken, and leave no history of it', async () => {
    await add('รายการซ้ำ');
    const before = { list: await list(), history: await historyLength() };

    const response = await add(' รายการซ้ำ ');
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('NAME_TAKEN');
    expect({ list: await list(), history: await historyLength() }).toEqual(before);
  });

  it.each([
    ['a blank name', '   '],
    ['a name longer than 100 characters', 'ก'.repeat(101)],
    ['no name', undefined],
  ])('refuse %s', async (_what, name) => {
    const history = await historyLength();
    const response = await add(name);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
    expect(await historyLength()).toBe(history);
  });

  it('are not added when their history cannot be written', async () => {
    const before = await list();
    expect((await withoutHistory(() => add('รายการไร้ประวัติ'))).status).toBe(500);
    expect(await list()).toEqual(before);
  });

  describe('when changed', () => {
    const change = (id: number, body: unknown, options: Parameters<typeof sendJson>[3] = {}) =>
      sendJson('PATCH', `${path}/${id}`, body, { cookie: admin, ...options });
    const names = async () => (await list()).map(({ name }) => name);

    // Three at the end of the list, with names that no other test uses.
    let [a, b, c] = [0, 0, 0];
    let [nameA, nameB, nameC, newName] = ['', '', '', ''];
    let round = 0;

    beforeEach(async () => {
      round += 1;
      [nameA, nameB, nameC, newName] = [`ก ${round}`, `ข ${round}`, `ค ${round}`, `ใหม่ ${round}`];
      a = (await categoryIn(await add(nameA))).id;
      b = (await categoryIn(await add(nameB))).id;
      c = (await categoryIn(await add(nameC))).id;
    });

    const lastChange = async (id: number) => (await historyOf(entityType, id)).slice(1);

    it('take a new name', async () => {
      const position = (await names()).indexOf(nameB) + 1;

      const response = await change(b, { name: ` ${newName} ` });
      expect(response.status).toBe(200);
      expect(await categoryIn(response)).toEqual({ id: b, name: newName, isActive: true });
      expect((await names()).slice(-3)).toEqual([nameA, newName, nameC]);
      expect(await lastChange(b)).toEqual([
        {
          actor: adminId,
          action: `${entityType}.update`,
          before: { name: nameB, isActive: true, position },
          after: { name: newName, isActive: true, position },
        },
      ]);
    });

    it('close and open again, and keep their name for the people already in them', async () => {
      const person = await addStaff();
      await env.DB.prepare(`UPDATE staff SET ${entityType}_id = ?1 WHERE id = ?2`)
        .bind(a, person)
        .run();

      expect(await categoryIn(await change(a, { isActive: false }))).toMatchObject({
        name: nameA,
        isActive: false,
      });
      expect(await list()).toContainEqual({ id: a, name: nameA, isActive: false });
      const response = await get('/api/staff/me', await signInAs(person));
      const { profile } = staffProfileResponseSchema.parse(await response.json());
      expect(profile[profileField]).toBe(nameA);

      await change(a, { isActive: true });
      expect(await list()).toContainEqual({ id: a, name: nameA, isActive: true });
      expect(await lastChange(a)).toMatchObject([
        { before: { isActive: true }, after: { isActive: false } },
        { before: { isActive: false }, after: { isActive: true } },
      ]);
    });

    it('move to the top or behind another one', async () => {
      const others = (await names()).slice(0, -3);

      await change(c, { afterId: null });
      expect(await names()).toEqual([nameC, ...others, nameA, nameB]);
      await change(c, { afterId: a });
      expect(await names()).toEqual([...others, nameA, nameC, nameB]);

      // Only what was moved has a history of it. The others just make room.
      const last = others.length + 3;
      expect(await lastChange(c)).toMatchObject([
        { before: { position: last }, after: { position: 1 } },
        { before: { position: 1 }, after: { position: last - 1 } },
      ]);
      expect(await lastChange(a)).toEqual([]);
      expect(await lastChange(b)).toEqual([]);
    });

    it('leave one row of history for everything saved together', async () => {
      await change(c, { name: newName, isActive: false, afterId: null });
      expect((await list())[0]).toEqual({ id: c, name: newName, isActive: false });
      expect(await lastChange(c)).toMatchObject([
        { after: { name: newName, isActive: false, position: 1 } },
      ]);
    });

    it('leave no history when nothing is different', async () => {
      const response = await change(b, { name: nameB, isActive: true, afterId: a });
      expect(response.status).toBe(200);
      expect(await lastChange(b)).toEqual([]);
    });

    it.each<[string, () => [number, unknown], number, string]>([
      ['a name that another one has', () => [b, { name: nameA }], 409, 'NAME_TAKEN'],
      ['a blank name', () => [b, { name: ' ' }], 400, 'VALIDATION_ERROR'],
      ['one that does not exist', () => [999_999, { name: newName }], 404, 'CATEGORY_NOT_FOUND'],
      ['a place behind nothing', () => [b, { afterId: 999_999 }], 404, 'CATEGORY_NOT_FOUND'],
      ['a place behind itself', () => [b, { afterId: b }], 404, 'CATEGORY_NOT_FOUND'],
    ])('refuse %s, and leave no history of it', async (_what, attempt, status, code) => {
      const before = { list: await list(), history: await historyLength() };
      const [id, body] = attempt();

      const response = await change(id, body);
      expect(response.status).toBe(status);
      expect(await errorCodeOf(response)).toBe(code);
      expect({ list: await list(), history: await historyLength() }).toEqual(before);
    });

    it('refuse someone who is not an admin', async () => {
      const cookie = await signInAs(await addStaff({ roles: ['schedule_manager'] }));
      const response = await change(b, { name: newName }, { cookie });
      expect(response.status).toBe(403);
      expect(await errorCodeOf(response)).toBe('FORBIDDEN');
      expect(await names()).not.toContain(newName);
    });

    it('stay as they were when their history cannot be written', async () => {
      const before = await list();
      const everything = { name: newName, isActive: false, afterId: null };
      expect((await withoutHistory(() => change(b, everything))).status).toBe(500);
      expect(await list()).toEqual(before);
    });

    it.each<[string, () => Response | Promise<Response>, () => unknown]>([
      ['renames it', () => change(b, { name: newName }), () => ({ isActive: false })],
      ['moves another one', () => change(c, { afterId: null }), () => ({ isActive: false })],
      ['takes the same name', () => change(a, { name: newName }), () => ({ name: newName })],
    ])('refuse a change that overlaps with one that %s', async (_what, overlap, body) => {
      let afterOverlap: unknown;
      const state = async () => ({ list: await list(), history: await historyLength() });
      // The other request is complete just before this one writes, after it has read the list.
      const DB = new Proxy(env.DB, {
        get(db, key) {
          if (key === 'batch') {
            return async (statements: D1PreparedStatement[]) => {
              expect((await overlap()).status).toBe(200);
              afterOverlap = await state();
              return db.batch(statements);
            };
          }
          const value: unknown = Reflect.get(db, key);
          return typeof value === 'function' ? (value.bind(db) as unknown) : value;
        },
      });

      const response = await change(b, body(), { bindings: { ...env, DB } });
      expect(response.status).toBe(409);
      expect(await errorCodeOf(response)).toBe('CHANGED_MEANWHILE');
      expect(await state()).toEqual(afterOverlap);
    });
  });

  it('come 200 at a time at most', async () => {
    await env.DB.prepare(
      `WITH RECURSIVE numbers(value) AS
         (SELECT 1 UNION ALL SELECT value + 1 FROM numbers WHERE value < 201)
       INSERT INTO ${table} (name, sort_order) SELECT 'รายการที่ ' || value, 1000 + value FROM numbers`,
    ).run();
    expect(await list()).toHaveLength(200);
  });
});
