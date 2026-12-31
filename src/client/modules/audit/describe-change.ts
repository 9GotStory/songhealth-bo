import { kindOfMimeType, type AttachmentValues } from '@shared/schemas/attachments';
import type { Change, ChangedType, ChangeFilter } from '@shared/schemas/audit';
import { FILE_KIND_LABELS, sizeInWords } from '@/lib/file-kind';
import { accountName } from '@/lib/line-account';
import { IMPORTED_LABEL, TASK_STATUS_LABELS } from '@/lib/task-status';
import { formatThaiDate } from '@/lib/thai-date';
import { CATEGORY_NOUNS, GRANT_NAMES, STATUS_LABELS } from '../staff';

/** The names of today, by id. The history keeps ids. */
export interface Names {
  staff: Map<number, string>;
  departments: Map<number, string>;
  employmentTypes: Map<number, string>;
}

/** What the screen calls each kind of item. */
export const TYPE_LABELS: Record<ChangeFilter, string> = {
  staff: 'บุคลากร',
  line_binding: 'การผูก LINE',
  role_grant: 'สิทธิ์เสริม',
  department: CATEGORY_NOUNS.departments,
  employment_type: CATEGORY_NOUNS['employment-types'],
  task: 'งาน',
  attachment: 'ไฟล์แนบ',
};

/** A value in words. `before` is missing for something new, and `after` for something gone. */
export interface ChangedValue {
  label: string;
  before?: string;
  after?: string;
}

interface ChangeInWords {
  title: string;
  /** The same without the name of the item, for a page that is about that item alone. */
  titleOnItemPage?: string;
  /** Only the values that differ. */
  values: ChangedValue[];
}

type AttachmentChange = Extract<Change, { action: `attachment.${string}` }>;

/** A change of the Task itself, which is also what the history of its files is under. */
type TaskChange = Exclude<Extract<Change, { entityType: 'task' }>, AttachmentChange>;

type ValuesOf<Type extends ChangedType> = NonNullable<
  Extract<Exclude<Change, AttachmentChange>, { entityType: Type }>['before']
>;

const isAboutFile = <Any extends Pick<Change, 'action'>>(
  change: Any,
): change is Extract<Any, { action: AttachmentChange['action'] }> =>
  change.action.startsWith('attachment.');

/** A label for each value that the history keeps, and how to say it, in the order they are shown. */
type Fields<Values> = {
  [Key in keyof Values]-?: { label: string; say: (value: NonNullable<Values>[Key]) => string };
};

export const nameOf = (names: Map<number, string>, id: number) =>
  names.get(id) ?? `รายการที่ไม่พบชื่อ (เลขที่ ${id})`;

const asItIs = (value: string | number | undefined) => String(value);

const staffFields = (names: Names): Fields<Required<ValuesOf<'staff'>>> => ({
  code: { label: 'รหัสบุคลากร', say: asItIs },
  prefix: { label: 'คำนำหน้า', say: asItIs },
  firstName: { label: 'ชื่อ', say: asItIs },
  lastName: { label: 'นามสกุล', say: asItIs },
  departmentId: {
    label: 'กลุ่มงาน',
    say: (id) => (id === null ? 'ไม่สังกัดกลุ่มงาน' : nameOf(names.departments, id)),
  },
  position: { label: 'ตำแหน่งจริง', say: asItIs },
  assignedPositions: {
    label: 'ตำแหน่งที่ได้รับมอบหมาย',
    say: (titles) => (titles.length > 0 ? titles.join(', ') : 'ไม่มี'),
  },
  employmentTypeId: { label: 'ประเภทบุคลากร', say: (id) => nameOf(names.employmentTypes, id) },
  birthDate: {
    label: 'วันเกิด',
    say: (date) => (date === null ? 'ยังไม่มีในระบบ' : formatThaiDate(date)),
  },
  status: { label: 'สถานะ', say: (status) => STATUS_LABELS[status] },
});

const CATEGORY_FIELDS: Fields<Required<ValuesOf<'department'>>> = {
  name: { label: 'ชื่อ', say: asItIs },
  isActive: { label: 'สถานะ', say: (isActive) => (isActive ? 'ใช้อยู่' : 'ปิดใช้') },
  position: { label: 'ลำดับในรายการ', say: asItIs },
};

const NOT_GIVEN = 'ไม่ได้ระบุ';

const timeOrNot = (time: string | null) => (time === null ? NOT_GIVEN : `${time} น.`);

const taskFields = (names: Names): Fields<Required<ValuesOf<'task'>>> => ({
  title: { label: 'ชื่องาน', say: asItIs },
  startDate: { label: 'วันเริ่ม', say: formatThaiDate },
  endDate: { label: 'วันสิ้นสุด', say: formatThaiDate },
  startTime: { label: 'เวลาเริ่ม', say: timeOrNot },
  endTime: { label: 'เวลาสิ้นสุด', say: timeOrNot },
  location: { label: 'สถานที่', say: (location) => location || NOT_GIVEN },
  isAllStaff: { label: 'มอบหมายให้ทุกคน', say: (isAllStaff) => (isAllStaff ? 'ใช่' : 'ไม่ใช่') },
  assigneeIds: {
    label: 'ผู้รับผิดชอบ',
    say: (ids) => ids.map((id) => nameOf(names.staff, id)).join(', ') || NOT_GIVEN,
  },
  description: { label: 'รายละเอียด', say: (description) => description || NOT_GIVEN },
  status: { label: 'สถานะ', say: (status) => TASK_STATUS_LABELS[status] },
  creatorId: {
    label: 'ผู้สร้าง',
    say: (id) => (id === null ? IMPORTED_LABEL : nameOf(names.staff, id)),
  },
  fileNames: { label: 'ไฟล์แนบ', say: (fileNames) => fileNames.join(', ') || 'ไม่มี' },
});

/** The name of the file is in the title. */
const FILE_FIELDS: Fields<Omit<AttachmentValues, 'fileName'>> = {
  mimeType: { label: 'ชนิดไฟล์', say: (type) => FILE_KIND_LABELS[kindOfMimeType(type)] },
  sizeBytes: { label: 'ขนาด', say: sizeInWords },
};

function changedValues<Values extends object>(
  fields: Fields<Required<Values>>,
  before: Values | null,
  after: Values | null,
): ChangedValue[] {
  const keys = Object.keys(fields) as (keyof Values)[];
  return keys
    .map((key) => {
      const { label, say } = fields[key];
      const inWords = (values: Values | null) => {
        const value = values?.[key];
        return value === undefined ? undefined : say(value as Required<Values>[typeof key]);
      };
      return { label, before: inWords(before), after: inWords(after) };
    })
    .filter((value) => value.before !== value.after);
}

/** Whether the change tells of someone or something that the names do not hold. */
export function lacksName({ actor, ...change }: Change, names: Names): boolean {
  const isMissing = (list: Map<number, string>, id: number | null | undefined) =>
    id !== null && id !== undefined && !list.has(id);

  if (isMissing(names.staff, actor.staffId)) {
    return true;
  }
  switch (change.entityType) {
    case 'role_grant':
      return isMissing(names.staff, change.entityId);
    case 'line_binding':
      return isMissing(names.staff, change.after?.staffId);
    case 'department':
      return isMissing(names.departments, change.entityId);
    case 'employment_type':
      return isMissing(names.employmentTypes, change.entityId);
    case 'staff':
      return (
        isMissing(names.staff, change.entityId) ||
        [change.before, change.after].some(
          (values) =>
            isMissing(names.departments, values?.departmentId) ||
            isMissing(names.employmentTypes, values?.employmentTypeId),
        )
      );
    case 'task':
      if (isAboutFile(change)) {
        return false;
      }
      return [change.before, change.after].some(
        (values) =>
          isMissing(names.staff, values?.creatorId) ||
          values?.assigneeIds?.some((id) => isMissing(names.staff, id)),
      );
  }
}

const REVIEWS: Record<Extract<Change, { entityType: 'line_binding' }>['action'], string> = {
  'line_binding.approve': 'อนุมัติคำขอผูก LINE',
  'line_binding.reject': 'ปฏิเสธคำขอผูก LINE',
  'line_binding.revoke': 'ถอนการผูก LINE',
};

const TASK_VERBS: Record<TaskChange['action'], string> = {
  'task.create': 'เพิ่ม',
  'task.update': 'แก้ไข',
  'task.confirm': 'ยืนยัน',
  'task.cancel': 'ยกเลิก',
  'task.restore': 'กู้',
  'task.delete': 'ลบ',
};

export function describeChange(change: Change, names: Names): ChangeInWords {
  switch (change.entityType) {
    case 'role_grant': {
      const person = nameOf(names.staff, change.entityId);
      const role = (change.after ?? change.before)?.role;
      const grant = role ? GRANT_NAMES[role] : TYPE_LABELS.role_grant;
      return {
        title:
          change.action === 'role_grant.create'
            ? `ให้${grant} กับ ${person}`
            : `ถอน${grant} ของ ${person}`,
        values: [],
      };
    }
    case 'line_binding': {
      const { staffId, displayName, enteredCode } = change.after ?? {};
      return {
        title: `${REVIEWS[change.action]}${staffId ? ` ของ ${nameOf(names.staff, staffId)}` : ''}`,
        // A review never changes these. They tell which account it was about.
        values: [
          { label: 'ชื่อใน LINE', after: accountName(displayName) },
          { label: 'รหัสที่ผู้ขอพิมพ์', after: enteredCode },
        ],
      };
    }
    case 'staff':
      return {
        title: `${verbOf(change)}บุคลากร ${nameOf(names.staff, change.entityId)}`,
        values: changedValues(staffFields(names), change.before, change.after),
      };
    case 'department':
    case 'employment_type': {
      const list = change.entityType === 'department' ? names.departments : names.employmentTypes;
      return {
        title: `${verbOf(change)}${TYPE_LABELS[change.entityType]} ${nameOf(list, change.entityId)}`,
        values: changedValues(CATEGORY_FIELDS, change.before, change.after),
      };
    }
    case 'task': {
      if (isAboutFile(change)) {
        const { fileName = '' } = change.after ?? change.before ?? {};
        // The name of the file in Drive starts with this number too.
        const task = `งานเลขที่ ${change.entityId}`;
        return {
          ...{
            'attachment.create': {
              title: `แนบไฟล์ ${fileName} ใน${task}`,
              titleOnItemPage: `แนบไฟล์ ${fileName}`,
            },
            'attachment.delete': {
              title: `เอาไฟล์ ${fileName} ออกจาก${task}`,
              titleOnItemPage: `เอาไฟล์ ${fileName} ออก`,
            },
            'attachment.restore': {
              title: `กู้คืนไฟล์ ${fileName} ใน${task}`,
              titleOnItemPage: `กู้คืนไฟล์ ${fileName}`,
            },
          }[change.action],
          values: changedValues<Omit<AttachmentValues, 'fileName'>>(
            FILE_FIELDS,
            change.before,
            change.after,
          ),
        };
      }
      // The history keeps the title, because the Task itself may be gone.
      const title = (change.after ?? change.before)?.title ?? `(เลขที่ ${change.entityId})`;
      const action = `${TASK_VERBS[change.action]}${TYPE_LABELS.task}`;
      return {
        title: `${action} ${title}`,
        titleOnItemPage: action,
        values: changedValues(taskFields(names), change.before, change.after),
      };
    }
  }
}

const verbOf = ({ before }: Change) => (before === null ? 'เพิ่ม' : 'แก้ไข');

/** What the screen calls those who are no Staff. */
export const ACTOR_LABELS = { owner: 'เจ้าของระบบ', legacy: 'ระบบเดิม', system: 'ระบบ' };

export function describeActor({ kind, staffId }: Change['actor'], names: Names): string {
  if (staffId !== null) {
    return nameOf(names.staff, staffId);
  }
  // The database lets no row of a Staff be without one.
  return ACTOR_LABELS[kind === 'staff' ? 'system' : kind];
}
