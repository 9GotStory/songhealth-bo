import { env } from 'cloudflare:workers';

let added = 0;

interface NewStaff {
  firstName?: string;
  status?: 'active' | 'inactive';
  department?: string;
  roles?: string[];
  /** In order: the first is the main one. */
  assignedPositions?: string[];
}

/** Adds one fictional Staff directly to D1, for tests that need someone to act as. */
export async function addStaff({
  firstName = 'สมมติ',
  status = 'active',
  department,
  roles = [],
  assignedPositions = [],
}: NewStaff = {}): Promise<number> {
  added += 1;
  const db = env.DB;

  await db.batch([
    db.prepare("INSERT OR IGNORE INTO employment_types (name) VALUES ('ข้าราชการ')"),
    db
      .prepare('INSERT OR IGNORE INTO departments (name) SELECT ?1 WHERE ?1 IS NOT NULL')
      .bind(department ?? null),
  ]);

  const row = await db
    .prepare(
      `INSERT INTO staff (staff_code, prefix, first_name, last_name, department_id, position, employment_type_id, status)
       VALUES (?1, 'นาย', ?2, 'ทดสอบ', (SELECT id FROM departments WHERE name = ?3), 'นักวิชาการสาธารณสุข',
               (SELECT id FROM employment_types WHERE name = 'ข้าราชการ'), ?4)
       RETURNING id`,
    )
    .bind(`TEST-${added}`, firstName, department ?? null, status)
    .first<{ id: number }>();
  if (!row) {
    throw new Error('Failed to add staff');
  }

  for (const role of roles) {
    await db
      .prepare('INSERT INTO role_grants (staff_id, role) VALUES (?1, ?2)')
      .bind(row.id, role)
      .run();
  }
  // Written last to first, so a test notices when the order does not come from sort_order.
  for (const [index, title] of [...assignedPositions.entries()].reverse()) {
    await db
      .prepare(
        'INSERT INTO staff_assigned_positions (staff_id, title, sort_order) VALUES (?1, ?2, ?3)',
      )
      .bind(row.id, title, index)
      .run();
  }

  return row.id;
}
