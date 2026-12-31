import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { addAttachment } from './attachments';
import { addStaff } from './staff';
import { addTask } from './tasks';

// Rules that the database keeps no matter which code writes to it, and that no API route can reach yet.
const db = env.DB;

const run = (sql: string, ...values: unknown[]) =>
  db
    .prepare(sql)
    .bind(...values)
    .run();

function addBinding(
  staffId: number | null,
  lineUserId: string,
  status: string,
  requestId: string = crypto.randomUUID(),
) {
  return run(
    `INSERT INTO line_bindings (staff_id, entered_staff_code, line_user_id, status, request_id)
     VALUES (?1, 'TEST', ?2, ?3, ?4)`,
    staffId,
    lineUserId,
    status,
    requestId,
  );
}

const addSession = (staffId: number, tokenHash: string) =>
  run(
    `INSERT INTO sessions (token_hash, staff_id, created_at, expires_at)
     VALUES (?1, ?2, '2027-01-01T00:00:00.000Z', '2027-01-08T00:00:00.000Z')`,
    tokenHash,
    staffId,
  );

async function sessionsOf(staffId: number) {
  const row = await db
    .prepare('SELECT count(*) AS total FROM sessions WHERE staff_id = ?1')
    .bind(staffId)
    .first<{ total: number }>();
  return row?.total;
}

let hashes = 0;
const nextHash = () => (hashes += 1).toString(16).padStart(64, '0');

describe('staff', () => {
  const addWith = (column: string, value: unknown) =>
    addStaff().then((id) => run(`UPDATE staff SET ${column} = ?1 WHERE id = ?2`, value, id));

  it.each([
    ['a birth date that does not exist', 'birth_date', '1990-02-30'],
    ['an unknown status', 'status', 'retired'],
    ['a department that does not exist', 'department_id', 999_999],
    ['no employment type', 'employment_type_id', null],
  ])('rejects %s', async (_name, column, value) => {
    await expect(addWith(column, value)).rejects.toThrow(/constraint/i);
  });

  it('accepts a real birth date', async () => {
    await expect(addWith('birth_date', '1990-02-28')).resolves.toMatchObject({ success: true });
  });

  it('rejects a staff code that differs only in case', async () => {
    const first = await addStaff();
    const second = await addStaff();
    await run("UPDATE staff SET staff_code = 'Same-1' WHERE id = ?1", first);
    await expect(
      run("UPDATE staff SET staff_code = 'sAME-1' WHERE id = ?1", second),
    ).rejects.toThrow(/UNIQUE/);
  });

  it.each(['departments', 'employment_types'])('rejects a blank name in %s', async (table) => {
    await expect(run(`INSERT INTO ${table} (name) VALUES ('  ')`)).rejects.toThrow(/CHECK/);
  });

  it('rejects the same assigned position twice for one person', async () => {
    const staffId = await addStaff({ assignedPositions: ['หัวหน้ากลุ่มงาน'] });
    await expect(
      run(
        "INSERT INTO staff_assigned_positions (staff_id, title) VALUES (?1, 'หัวหน้ากลุ่มงาน')",
        staffId,
      ),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('accepts only the known roles, each once per person', async () => {
    const staffId = await addStaff({ roles: ['admin', 'schedule_manager'] });
    const grant = (role: string) =>
      run('INSERT INTO role_grants (staff_id, role) VALUES (?1, ?2)', staffId, role);
    await expect(grant('super_admin')).rejects.toThrow(/CHECK/);
    await expect(grant('admin')).rejects.toThrow(/UNIQUE/);
  });

  it('refuses to delete a person that other rows point to', async () => {
    const staffId = await addStaff({ roles: ['admin'] });
    await expect(run('DELETE FROM staff WHERE id = ?1', staffId)).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('line_bindings', () => {
  it('allows one approved binding per person and per LINE account', async () => {
    const [first, second] = [await addStaff(), await addStaff()];
    await addBinding(first, 'line-approved', 'approved');
    await expect(addBinding(first, 'line-other', 'approved')).rejects.toThrow(/UNIQUE/);
    await expect(addBinding(second, 'line-approved', 'approved')).rejects.toThrow(/UNIQUE/);
  });

  it('allows one pending request per LINE account, but several per person', async () => {
    const staffId = await addStaff();
    await addBinding(staffId, 'line-pending-1', 'pending');
    await addBinding(staffId, 'line-pending-2', 'pending');
    await expect(addBinding(null, 'line-pending-1', 'pending')).rejects.toThrow(/UNIQUE/);
  });

  it('keeps a request that matches no one, but never approves it', async () => {
    await addBinding(null, 'line-unmatched', 'pending');
    await expect(
      run("UPDATE line_bindings SET status = 'approved' WHERE line_user_id = 'line-unmatched'"),
    ).rejects.toThrow(/CHECK/);
  });

  it('rejects an unknown status and a repeated request id', async () => {
    await expect(addBinding(null, 'line-status', 'cancelled')).rejects.toThrow(/CHECK/);
    await addBinding(null, 'line-repeat-1', 'withdrawn', 'same-request');
    await expect(addBinding(null, 'line-repeat-2', 'withdrawn', 'same-request')).rejects.toThrow(
      /UNIQUE/,
    );
  });
});

describe('sessions', () => {
  it('rejects a token stored without hashing and an expiry before the start', async () => {
    const staffId = await addStaff();
    await expect(addSession(staffId, 'raw-token')).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO sessions (token_hash, staff_id, created_at, expires_at)
         VALUES (?1, ?2, '2027-01-08T00:00:00.000Z', '2027-01-01T00:00:00.000Z')`,
        nextHash(),
        staffId,
      ),
    ).rejects.toThrow(/CHECK/);
  });

  it('end when their person becomes inactive, and only theirs', async () => {
    const [leaving, staying] = [await addStaff(), await addStaff()];
    await addSession(leaving, nextHash());
    await addSession(leaving, nextHash());
    await addSession(staying, nextHash());

    await run("UPDATE staff SET status = 'inactive' WHERE id = ?1", leaving);

    expect(await sessionsOf(leaving)).toBe(0);
    expect(await sessionsOf(staying)).toBe(1);
  });

  it('stay when only other details of the person change', async () => {
    const staffId = await addStaff();
    await addSession(staffId, nextHash());
    await run("UPDATE staff SET last_name = 'เปลี่ยนแล้ว', status = 'active' WHERE id = ?1", staffId);
    expect(await sessionsOf(staffId)).toBe(1);
  });

  it.each(['revoked', 'rejected', 'withdrawn', 'pending'])(
    "end when the approved LINE Binding becomes %s, and only that person's",
    async (status) => {
      const [unbound, bystander] = [await addStaff(), await addStaff()];
      const lineUserId = `line-to-${status}`;
      await addBinding(unbound, lineUserId, 'approved');
      await addSession(unbound, nextHash());
      await addSession(bystander, nextHash());

      await run('UPDATE line_bindings SET status = ?1 WHERE line_user_id = ?2', status, lineUserId);

      expect(await sessionsOf(unbound)).toBe(0);
      expect(await sessionsOf(bystander)).toBe(1);
    },
  );

  it('stay when a request that was never approved is rejected', async () => {
    const staffId = await addStaff();
    await addBinding(staffId, 'line-rejected', 'pending');
    await addSession(staffId, nextHash());

    await run("UPDATE line_bindings SET status = 'rejected' WHERE line_user_id = 'line-rejected'");

    expect(await sessionsOf(staffId)).toBe(1);
  });
});

describe('tasks', () => {
  const day = '2027-03-10';

  it.each([
    ['a whole day', {}],
    [
      'several days with the same hours',
      { endDate: '2027-03-12', startTime: '08:30', endTime: '16:30' },
    ],
    ['a start without an end', { startTime: '23:59' }],
    [
      'the longest texts',
      { title: 'ก'.repeat(300), location: 'ก'.repeat(200), description: 'ก'.repeat(5000) },
    ],
    ['29 February of a leap year', { startDate: '2028-02-29' }],
  ])('accepts %s', async (_name, values) => {
    await expect(addTask({ startDate: day, ...values })).resolves.toBeGreaterThan(0);
  });

  it.each([
    ['a blank title', { title: '  ' }],
    ['a title of 301 characters', { title: 'ก'.repeat(301) }],
    ['a place of 201 characters', { location: 'ก'.repeat(201) }],
    ['details of 5,001 characters', { description: 'ก'.repeat(5001) }],
    ['a start date that does not exist', { startDate: '2027-02-29', endDate: day }],
    ['an end date that does not exist', { endDate: '2027-03-32' }],
    ['an end before the start', { endDate: '2027-03-09' }],
    ['a start time that is no time', { startTime: '24:00' }],
    ['a start time without its zero', { startTime: '9:00' }],
    ['an end time that is no time', { startTime: '09:00', endTime: '12:60' }],
    ['an end time without a start time', { endTime: '12:00' }],
    ['an end time that is the start time', { startTime: '09:00', endTime: '09:00' }],
    ['an end time after midnight', { startTime: '22:00', endTime: '01:00' }],
    ['an unknown status', { status: 'done' as 'draft' }],
    ['a creator who does not exist', { createdBy: 999_999 }],
  ])('rejects %s', async (_name, values) => {
    await expect(addTask({ startDate: day, ...values })).rejects.toThrow(/constraint/i);
  });

  const publicIdOf = (id: number) =>
    db.prepare('SELECT public_id FROM tasks WHERE id = ?1').bind(id).first<string>('public_id');

  it('get a public id each, which nobody can guess and no two share', async () => {
    const [first, second] = [
      await publicIdOf(await addTask({ startDate: day })),
      await publicIdOf(await addTask({ startDate: day })),
    ];
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(second).not.toBe(first);

    const copy = await addTask({ startDate: day });
    await expect(run('UPDATE tasks SET public_id = ?1 WHERE id = ?2', first, copy)).rejects.toThrow(
      /UNIQUE/,
    );
  });

  it('come from one page of the Legacy System only once', async () => {
    const [first, second] = [await addTask({ startDate: day }), await addTask({ startDate: day })];
    const importAs = (id: number) =>
      run("UPDATE tasks SET legacy_notion_page_id = 'page-1' WHERE id = ?1", id);
    await importAs(first);
    await expect(importAs(second)).rejects.toThrow(/UNIQUE/);
  });
});

describe('deleted_tasks', () => {
  it('keeps an id from being given again, however a task is added', async () => {
    const id = await addTask({ startDate: '2027-03-10' });
    await run('DELETE FROM tasks WHERE id = ?1', id);
    // SQLite would choose the same id again.
    await expect(
      run(
        "INSERT INTO tasks (title, start_date, end_date) VALUES ('งาน', '2027-03-10', '2027-03-10')",
      ),
    ).rejects.toThrow(/deleted task/);
    expect(await addTask({ startDate: '2027-03-10' })).toBeGreaterThan(id);
  });
});

describe('task_assignees', () => {
  const assign = (taskId: number, staffId: number) =>
    run('INSERT INTO task_assignees (task_id, staff_id) VALUES (?1, ?2)', taskId, staffId);

  it('names a person once in a task, and only people and tasks that exist', async () => {
    const staffId = await addStaff();
    const taskId = await addTask({ startDate: '2027-03-10', assignees: [staffId] });
    await expect(assign(taskId, staffId)).rejects.toThrow(/UNIQUE/);
    await expect(assign(taskId, 999_999)).rejects.toThrow(/FOREIGN KEY/);
    await expect(assign(999_999, staffId)).rejects.toThrow(/FOREIGN KEY/);
  });

  it('goes with its task, and keeps its person from being deleted', async () => {
    const staffId = await addStaff();
    const taskId = await addTask({ startDate: '2027-03-10', assignees: [staffId] });
    await expect(run('DELETE FROM staff WHERE id = ?1', staffId)).rejects.toThrow(/FOREIGN KEY/);

    await run('DELETE FROM tasks WHERE id = ?1', taskId);
    await expect(run('DELETE FROM staff WHERE id = ?1', staffId)).resolves.toMatchObject({
      success: true,
    });
  });
});

describe('task_attachments', () => {
  const MOST_BYTES = 10 * 1024 * 1024;
  const attach = async (values: Partial<Parameters<typeof addAttachment>[0]> = {}) =>
    addAttachment({
      taskId: await addTask({ startDate: '2027-03-10' }),
      uploadedBy: await addStaff(),
      ...values,
    });

  it.each([
    ['a file on its way', { status: 'uploading' as const }],
    ['the longest name and the largest file', { fileName: 'ก'.repeat(255), sizeBytes: MOST_BYTES }],
    ['a file taken out of a task that is gone', { taskId: null, removedAt: '2027-03-11' }],
    ['a file in the trash of Drive', { removedAt: '2027-03-11', trashedAt: '2027-03-11' }],
  ])('accepts %s', async (_name, values) => {
    await expect(attach(values)).resolves.toBeGreaterThan(0);
  });

  it.each([
    ['a blank name', { fileName: '  ' }],
    ['a name of 256 characters', { fileName: 'ก'.repeat(256) }],
    ['a blank type', { mimeType: ' ' }],
    ['an empty file', { sizeBytes: 0 }],
    ['a file over 10 MB', { sizeBytes: MOST_BYTES + 1 }],
    ['an unknown status', { status: 'lost' as 'stored' }],
    ['a task that does not exist', { taskId: 999_999 }],
    ['someone who does not exist', { uploadedBy: 999_999 }],
    ['a file in use that belongs to no task', { taskId: null }],
    ['a file in use that is in the trash of Drive', { trashedAt: '2027-03-11' }],
    [
      'a file taken out by someone who does not exist',
      { removedAt: '2027-03-11', removedBy: 999_999 },
    ],
  ])('rejects %s', async (_name, values) => {
    await expect(attach(values)).rejects.toThrow(/constraint/i);
  });

  it('stands for one file in Drive each', async () => {
    await attach({ driveFileId: 'same-file' });
    await expect(attach({ driveFileId: 'same-file' })).rejects.toThrow(/UNIQUE/);
  });

  it('keep their task from being deleted until each is taken out, and outlive it then', async () => {
    const taskId = await addTask({ startDate: '2027-03-10' });
    const id = await attach({ taskId });
    const deleteTask = () => run('DELETE FROM tasks WHERE id = ?1', taskId);
    await expect(deleteTask()).rejects.toThrow(/CHECK/);

    await run("UPDATE task_attachments SET removed_at = '2027-03-11' WHERE id = ?1", id);
    await deleteTask();
    const kept = await db
      .prepare('SELECT task_id, drive_file_id FROM task_attachments WHERE id = ?1')
      .bind(id)
      .first();
    expect(kept).toEqual({ task_id: null, drive_file_id: expect.any(String) as string });
  });
});

describe('attachment_links', () => {
  it('rejects a link stored without hashing', async () => {
    const staffId = await addStaff();
    const session = nextHash();
    await addSession(staffId, session);
    const file = await addAttachment({
      taskId: await addTask({ startDate: '2027-03-10' }),
      uploadedBy: staffId,
    });
    const addLink = (tokenHash: string) =>
      run(
        `INSERT INTO attachment_links (token_hash, session_token_hash, attachment_id, expires_at)
         VALUES (?1, ?2, ?3, '2027-03-10T00:00:00.000Z')`,
        tokenHash,
        session,
        file,
      );
    await expect(addLink('raw-token')).rejects.toThrow(/CHECK/);
    await expect(addLink(nextHash())).resolves.toBeDefined();
  });
});

describe('audit_log', () => {
  const addEntry = (entry: Record<string, unknown> = {}) => {
    const row = {
      actor_kind: 'system',
      actor_staff_id: null,
      entity_type: 'staff',
      after_json: '{}',
      request_id: null,
      ...entry,
    };
    return run(
      `INSERT INTO audit_log (actor_kind, actor_staff_id, action, entity_type, entity_id, after_json, request_id)
       VALUES (?1, ?2, 'staff.update', ?3, '1', ?4, ?5)`,
      row.actor_kind,
      row.actor_staff_id,
      row.entity_type,
      row.after_json,
      row.request_id,
    );
  };

  it('can only be added to', async () => {
    await addEntry();
    await expect(run("UPDATE audit_log SET note = 'changed'")).rejects.toThrow(/append-only/);
    await expect(run('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
  });

  it.each([
    ['a staff action without the person', { actor_kind: 'staff' }],
    ['an unknown kind of actor', { actor_kind: 'robot' }],
    ['an unknown kind of entry', { entity_type: 'session' }],
    ['values that are not JSON', { after_json: '{broken' }],
  ])('rejects %s', async (_name, entry) => {
    await expect(addEntry(entry)).rejects.toThrow(/CHECK/);
  });

  it('rejects a system action that names a person', async () => {
    const staffId = await addStaff();
    await expect(addEntry({ actor_staff_id: staffId })).rejects.toThrow(/CHECK/);
    await expect(addEntry({ actor_kind: 'staff', actor_staff_id: staffId })).resolves.toMatchObject(
      { success: true },
    );
  });

  it('rejects a repeated request id', async () => {
    await addEntry({ request_id: 'same-request' });
    await expect(addEntry({ request_id: 'same-request' })).rejects.toThrow(/append-only/);
  });

  // REPLACE deletes the old row without firing delete triggers.
  it.each(['id', 'request_id', 'legacy_key'])(
    'cannot be overwritten through a repeated %s',
    async (column) => {
      const key = column === 'id' ? 777 : `replace-${column}`;
      const write = (verb: string, action: string) =>
        run(
          `${verb} INTO audit_log (${column}, actor_kind, action, entity_type, entity_id)
           VALUES (?1, 'system', ?2, 'staff', '1')`,
          key,
          action,
        );
      await write('INSERT', 'staff.create');

      await expect(write('INSERT OR REPLACE', 'staff.forged')).rejects.toThrow(/append-only/);
      const kept = await db
        .prepare(`SELECT action FROM audit_log WHERE ${column} = ?1`)
        .bind(key)
        .first<string>('action');
      expect(kept).toBe('staff.create');
    },
  );
});
