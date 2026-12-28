// What `set-admin.ts` does, apart from how it reaches the terminal and D1. Both the tests and Node run
// this file as it is, so it imports with the file extension and uses nothing of Node or of a Worker.

import {
  CATEGORY_NAME_MAX_LENGTH,
  NAME_PREFIXES,
  newCategorySchema,
  newStaffSchema,
  STAFF_CODE_MAX_LENGTH,
  STAFF_TEXT_MAX_LENGTH,
  type NewStaff,
} from '../src/shared/schemas/staff.ts';

export interface Statement {
  sql: string;
  /** Text only, because that is all the API of D1 takes. */
  params?: string[];
}

type Row = Record<string, unknown>;

export interface Tools {
  /** Runs the statements in order as one D1 batch, and returns the rows of each. */
  batch(statements: Statement[]): Promise<Row[][]>;
  /** Returns the line that the System Owner types. */
  ask(question: string): Promise<string>;
  say(line: string): void;
}

/** What the command asks about someone who is not in the system yet. An admin adds the rest later. */
type NewPerson = Pick<NewStaff, 'code' | 'prefix' | 'firstName' | 'lastName' | 'position'> & {
  employmentType: { name: string; isNew: boolean };
};

interface PendingRequest {
  id: number;
  staffId: number | null;
  displayName: string;
  enteredCode: string;
  requestedAt: string;
}

interface State {
  /** Whoever has the Staff Code. */
  staff: { id: number; name: string; isActive: number; isAdmin: number } | undefined;
  /** The LINE Binding that they sign in with now. */
  current: { id: number; staffId: number; displayName: string } | undefined;
  /** The Binding Requests that wait for them, oldest first. */
  pending: PendingRequest[];
}

const stateQueries = (code: string): Statement[] => [
  {
    sql: `SELECT id, prefix || first_name || ' ' || last_name AS name, status = 'active' AS isActive,
                 EXISTS (SELECT 1 FROM role_grants WHERE staff_id = staff.id AND role = 'admin') AS isAdmin
            FROM staff
           WHERE staff_code = ?1`,
    params: [code],
  },
  {
    sql: `SELECT id, staff_id AS staffId, line_display_name AS displayName
            FROM line_bindings
           WHERE status = 'approved' AND staff_id = (SELECT id FROM staff WHERE staff_code = ?1)`,
    params: [code],
  },
  {
    // A request sent before the person was added names nobody, only the code as it was typed.
    sql: `SELECT id, staff_id AS staffId, line_display_name AS displayName,
                 entered_staff_code AS enteredCode, requested_at AS requestedAt
            FROM line_bindings
           WHERE status = 'pending'
             AND (staff_id = (SELECT id FROM staff WHERE staff_code = ?1)
                  OR (staff_id IS NULL AND entered_staff_code = ?1 COLLATE NOCASE))
           ORDER BY requested_at, id
           LIMIT 50`,
    params: [code],
  },
];

const readState = ([staff, current, pending]: Row[][]) =>
  ({ staff: staff?.[0], current: current?.[0], pending: pending ?? [] }) as unknown as State;

const isYes = (answer: string) => /^y(es)?$/i.test(answer.trim());

/** Asks until the answer passes. */
async function askUntil<Value>(
  { ask, say }: Tools,
  question: string,
  schema: { safeParse(answer: string): { success: true; data: Value } | { success: false } },
  hint: string,
): Promise<Value> {
  for (;;) {
    const answer = schema.safeParse(await ask(question));
    if (answer.success) {
      return answer.data;
    }
    say(hint);
  }
}

async function askPerson(tools: Tools, code: string): Promise<NewPerson> {
  const { firstName, lastName, position } = newStaffSchema.shape;
  const askText = (question: string, schema: typeof firstName) =>
    askUntil(tools, question, schema, `พิมพ์ 1 ถึง ${STAFF_TEXT_MAX_LENGTH} ตัวอักษร`);

  const prefixes = NAME_PREFIXES.map((prefix, index) => `${index + 1} ${prefix}`).join(', ');
  let prefix: NewPerson['prefix'] | undefined;
  while (!prefix) {
    prefix = NAME_PREFIXES[Number(await tools.ask(`เลขของคำนำหน้า (${prefixes}):`)) - 1];
  }
  return {
    code,
    prefix,
    firstName: await askText('ชื่อ:', firstName),
    lastName: await askText('นามสกุล:', lastName),
    position: await askText('ตำแหน่งจริง:', position),
    employmentType: await askEmploymentType(tools),
  };
}

/** Returns the name of one that is open, or of a new one. */
async function askEmploymentType(tools: Tools): Promise<NewPerson['employmentType']> {
  const [rows = []] = await tools.batch([
    {
      sql: 'SELECT name, is_active AS isActive FROM employment_types ORDER BY sort_order LIMIT 200',
    },
  ]);
  const types = rows as { name: string; isActive: number }[];
  const open = types.filter(({ isActive }) => isActive).map(({ name }) => name);
  if (open.length > 0) {
    tools.say(`ประเภทบุคลากรที่มีอยู่: ${open.join(', ')}`);
  }
  for (;;) {
    const name = await askUntil(
      tools,
      'ประเภทบุคลากร เช่น ข้าราชการ:',
      newCategorySchema.shape.name,
      `พิมพ์ 1 ถึง ${CATEGORY_NAME_MAX_LENGTH} ตัวอักษร`,
    );
    const known = types.find((type) => type.name === name);
    if (!known || known.isActive) {
      return { name, isNew: !known };
    }
    tools.say(`"${name}" ปิดใช้แล้ว เลือกประเภทอื่น`);
  }
}

/** Anyone can choose their name in LINE, so it must not move the cursor or start a line of its own. */
const accountName = ({ displayName }: { displayName: string }) =>
  `"${displayName.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '') || 'LINE ไม่ได้บอกชื่อ'}"`;

const thaiTime = (moment: string) =>
  new Date(moment).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    dateStyle: 'long',
    timeStyle: 'short',
  });

const describeRequest = (request: PendingRequest) =>
  `${accountName(request)} ส่งเมื่อ ${thaiTime(request.requestedAt)}`;

/**
 * The request to approve. A single one goes without a question, because the System Owner agrees to
 * everything at the end. Anyone can send a request with this code, so nothing else is picked for them.
 */
async function pickRequest(
  { ask, say }: Tools,
  { current, pending }: State,
): Promise<PendingRequest | undefined> {
  if (pending.length === 0 || (pending.length === 1 && !current)) {
    return pending[0];
  }
  if (current) {
    say(`ตอนนี้ผูกอยู่กับบัญชี LINE ${accountName(current)} ถ้าอนุมัติคำขอใหม่ บัญชีนี้จะถูกถอน`);
  }
  say('คำขอผูก LINE ที่รออยู่:');
  pending.forEach((request, index) => say(`${index + 1}. ${describeRequest(request)}`));
  for (;;) {
    const answer = (await ask('เลขของคำขอที่จะอนุมัติ (กด Enter ถ้าไม่อนุมัติรายการใด):')).trim();
    const picked = pending[Number(answer) - 1];
    if (picked || answer === '') {
      return picked;
    }
  }
}

// The history rows below have the shape that `recordChange` of the `audit` Module writes and
// `changeSchema` reads. Each one directly follows its write, and is left out when that changed nothing.

const addEmploymentType = (name: string): Statement[] => [
  {
    sql: `INSERT INTO employment_types (name, sort_order)
          SELECT ?1, coalesce(max(sort_order), 0) + 1 FROM employment_types WHERE true
          ON CONFLICT (name) DO NOTHING`,
    params: [name],
  },
  {
    sql: `INSERT INTO audit_log (actor_kind, action, entity_type, entity_id, after_json)
          SELECT 'owner', 'employment_type.create', 'employment_type', CAST(last_insert_rowid() AS TEXT),
                 json_object('name', ?1, 'isActive', json('true'))
           WHERE changes() > 0`,
    params: [name],
  },
];

const addStaff = (person: NewPerson): Statement[] => [
  {
    sql: `INSERT INTO staff (staff_code, prefix, first_name, last_name, position, employment_type_id)
          SELECT ?1 ->> 'code', ?1 ->> 'prefix', ?1 ->> 'firstName', ?1 ->> 'lastName', ?1 ->> 'position', id
            FROM employment_types
           WHERE name = ?1 ->> '$.employmentType.name' AND is_active = 1
          ON CONFLICT (staff_code) DO NOTHING`,
    params: [JSON.stringify(person)],
  },
  {
    sql: `INSERT INTO audit_log (actor_kind, action, entity_type, entity_id, after_json)
          SELECT 'owner', 'staff.create', 'staff', CAST(id AS TEXT),
                 json_object('code', staff_code, 'prefix', prefix, 'firstName', first_name,
                             'lastName', last_name, 'departmentId', department_id, 'position', position,
                             'assignedPositions', json('[]'), 'employmentTypeId', employment_type_id,
                             'birthDate', birth_date, 'status', status)
            FROM staff
           WHERE id = last_insert_rowid() AND changes() > 0`,
  },
];

/** Whom the System Owner agreed to, as the writes below take them: by id, or by what was typed. */
const personParam = (staff: State['staff'], person: NewPerson | null) =>
  JSON.stringify(staff ? { id: staff.id } : person);

/**
 * Their id, from `personParam` as ?1. Never by the code alone: an admin may give the code to someone
 * else while the System Owner reads the last question.
 */
const PERSON_ID = `(SELECT id FROM staff
                     WHERE status = 'active'
                       AND iif(?1 ->> 'id' IS NOT NULL,
                               id = ?1 ->> 'id',
                               staff_code = ?1 ->> 'code' AND first_name = ?1 ->> 'firstName'
                                 AND last_name = ?1 ->> 'lastName'))`;

/** Approves the request, and revokes the LINE Binding that the person has. Does both or neither. */
const approve = (
  person: string,
  request: PendingRequest,
  current: State['current'],
): Statement[] => [
  ...(current
    ? [
        {
          sql: `UPDATE line_bindings
                   SET status = 'revoked', reviewed_by_staff_id = NULL,
                       reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), review_note = ''
                 WHERE id = ?2 AND status = 'approved' AND staff_id = ${PERSON_ID}
                   AND EXISTS (SELECT 1 FROM line_bindings WHERE id = ?3 AND status = 'pending')`,
          params: [person, String(current.id), String(request.id)],
        },
        recordReview('revoke', current.id, { status: 'approved', staffId: current.staffId }),
      ]
    : []),
  {
    sql: `UPDATE line_bindings
             SET status = 'approved', staff_id = person.id, reviewed_by_staff_id = NULL,
                 reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), review_note = ''
            FROM (SELECT ${PERSON_ID} AS id) AS person
           WHERE line_bindings.id = ?2 AND line_bindings.status = 'pending' AND person.id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM line_bindings WHERE staff_id = person.id AND status = 'approved')`,
    params: [person, String(request.id)],
  },
  recordReview('approve', request.id, { status: 'pending', staffId: request.staffId }),
];

/** `before` holds the two values that a review can change. */
const recordReview = (
  action: 'approve' | 'revoke',
  id: number,
  before: { status: string; staffId: number | null },
): Statement => ({
  sql: `INSERT INTO audit_log (actor_kind, action, entity_type, entity_id, before_json, after_json)
        SELECT 'owner', 'line_binding.' || ?2, 'line_binding', CAST(id AS TEXT),
               json_object('staffId', ?3 ->> 'staffId', 'displayName', line_display_name,
                           'enteredCode', entered_staff_code, 'status', ?3 ->> 'status'),
               json_object('staffId', staff_id, 'displayName', line_display_name,
                           'enteredCode', entered_staff_code, 'status', status)
          FROM line_bindings
         WHERE id = ?1 AND changes() > 0`,
  params: [String(id), action, JSON.stringify(before)],
});

/** With a request, only once it is approved. Else another account could be the one that signs in. */
const grantAdmin = (person: string, request: PendingRequest | undefined): Statement[] => [
  {
    sql: `INSERT INTO role_grants (staff_id, role)
          SELECT id, 'admin' FROM staff
           WHERE id = ${PERSON_ID}
             AND (?2 = '' OR EXISTS (SELECT 1 FROM line_bindings
                                      WHERE id = ?2 AND staff_id = staff.id AND status = 'approved'))
          ON CONFLICT (staff_id, role) DO NOTHING`,
    params: [person, String(request?.id ?? '')],
  },
  {
    sql: `INSERT INTO audit_log (actor_kind, action, entity_type, entity_id, after_json)
          SELECT 'owner', 'role_grant.create', 'role_grant', CAST(id AS TEXT), '{"role":"admin"}'
            FROM staff
           WHERE id = ${PERSON_ID} AND changes() > 0`,
    params: [person],
  },
];

/** What is in place for the person after the writes. */
const outcomeQuery = (person: string): Statement => ({
  sql: `SELECT EXISTS (SELECT 1 FROM role_grants WHERE staff_id = ${PERSON_ID} AND role = 'admin') AS isAdmin,
               (SELECT id FROM line_bindings WHERE staff_id = ${PERSON_ID} AND status = 'approved') AS bindingId`,
  params: [person],
});

interface Step {
  /** What it does, in words. */
  says: string;
  writes: Statement[];
}

/** Returns whether everything that the System Owner agreed to is in place at the end. */
export async function setAdmin(tools: Tools): Promise<boolean> {
  const { ask, say, batch } = tools;
  const code = await askUntil(
    tools,
    'รหัสบุคลากร:',
    newStaffSchema.shape.code,
    `พิมพ์ 1 ถึง ${STAFF_CODE_MAX_LENGTH} ตัวอักษร`,
  );
  const state = readState(await batch(stateQueries(code)));
  const { staff, current } = state;

  if (staff && !staff.isActive) {
    say(`${staff.name} ไม่ปฏิบัติงานแล้ว จึงเข้าใช้ไม่ได้ ใช้รหัสของบุคลากรที่ปฏิบัติงานอยู่แทน`);
    return false;
  }
  if (!staff && !isYes(await ask(`ยังไม่มีบุคลากรรหัส ${code} ต้องการเพิ่มหรือไม่ (y/N):`))) {
    say('หยุดแล้ว ไม่มีอะไรเปลี่ยน');
    return false;
  }
  const person = staff ? null : await askPerson(tools, code);
  const name = staff?.name ?? `${person?.prefix}${person?.firstName} ${person?.lastName}`;
  const request = await pickRequest(tools, state);
  const param = personParam(staff, person);

  const steps: Step[] = [];
  if (person?.employmentType.isNew) {
    const type = person.employmentType.name;
    steps.push({ says: `เพิ่มประเภทบุคลากรใหม่ "${type}"`, writes: addEmploymentType(type) });
  }
  if (person) {
    steps.push({ says: `เพิ่มบุคลากร ${name} รหัส ${code}`, writes: addStaff(person) });
  }
  if (request) {
    const replacing = current ? ` และถอนบัญชีเดิม ${accountName(current)}` : '';
    steps.push({
      says: `อนุมัติให้ ${name} เข้าใช้ด้วยบัญชี LINE ${describeRequest(request)}${replacing}`,
      writes: approve(param, request, current),
    });
  }
  if (!staff?.isAdmin) {
    steps.push({ says: `ให้สิทธิ์ admin กับ ${name}`, writes: grantAdmin(param, request) });
  }

  if (steps.length === 0) {
    say(`ไม่มีอะไรต้องทำ ${name} เป็น admin อยู่แล้ว`);
  } else {
    say('คำสั่งนี้จะ');
    steps.forEach(({ says }) => say(`- ${says}`));
    if (!isYes(await ask('ทำตามนี้หรือไม่ (y/N):'))) {
      say('หยุดแล้ว ไม่มีอะไรเปลี่ยน');
      return false;
    }
    const results = await batch([...steps.flatMap(({ writes }) => writes), outcomeQuery(param)]);
    const outcome = results.at(-1)?.[0];
    if (!outcome?.isAdmin || (request && outcome.bindingId !== request.id)) {
      say('ทำได้ไม่ครบ เพราะมีคนแก้ข้อมูลหรือยกเลิกคำขอในเวลาเดียวกัน รันคำสั่งนี้อีกครั้ง');
      return false;
    }
    say(`เสร็จแล้ว ${name} เป็น admin`);
  }
  if (!request && !current) {
    say(`${name} ยังเข้าใช้ไม่ได้ เพราะยังไม่ได้อนุมัติบัญชี LINE ใด`);
    say(`เปิดระบบจาก LINE ส่งคำขอผูก LINE ด้วยรหัส ${code} ถ้ายังไม่ได้ส่ง แล้วรันคำสั่งนี้อีกครั้ง`);
  }
  return true;
}
