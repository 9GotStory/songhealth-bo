import {
  ASSIGNED_POSITIONS_MAX,
  NAME_PREFIXES,
  STAFF_CODE_MAX_LENGTH,
  STAFF_TEXT_MAX_LENGTH,
  type Category,
  type NewStaff,
  type StaffChange,
  type StaffRecord,
} from '@shared/schemas/staff';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { FormField, OptionalMark } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { ApiError, failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { THAI_MONTHS } from '@/lib/thai-date';
import {
  assignedInputName,
  assignedRowsOf,
  repeatedRow,
  rowPastLimit,
  titlesOf,
  type AssignedRows,
} from './assigned-positions';
import { AssignedPositionsField } from './assigned-positions-field';
import { birthDateParts, readBirthDate, type BirthDateParts } from './birth-date';
import { useAddStaff, useChangeStaff } from './queries';
import { staffName } from './staff-name';

/** What the form offers to choose from. */
export interface FormChoices {
  departments: Category[];
  employmentTypes: Category[];
  /** Positions that people have, to spell a new one the same way. */
  positions: string[];
}

interface StaffFormProps extends FormChoices {
  /** Who is being edited. Without it the form adds someone. */
  person?: StaffRecord;
}

/** As the fields hold them: a choice not made yet is empty. */
interface FormValues extends BirthDateParts {
  code: string;
  prefix: string;
  name: string;
  departmentId: string;
  position: string;
  assigned: AssignedRows;
  employmentTypeId: string;
}

const NO_DEPARTMENT = 'none';

const valuesOf = (person: StaffRecord | undefined): FormValues => ({
  code: person?.code ?? '',
  prefix: person?.prefix ?? '',
  name: person ? `${person.firstName} ${person.lastName}` : '',
  ...birthDateParts(person?.birthDate ?? null),
  departmentId: person ? String(person.departmentId ?? NO_DEPARTMENT) : '',
  position: person?.position ?? '',
  assigned: assignedRowsOf(person?.assignedPositions ?? []),
  employmentTypeId: person ? String(person.employmentTypeId) : '',
});

/** What is wrong, by the name of the field, in the order the fields stand. */
type Problems = Record<string, string>;

function problemsIn(values: FormValues, person: StaffRecord | undefined): Problems {
  const problems: Problems = {};
  if (!values.code.trim()) {
    problems.code = 'กรอกรหัสบุคลากร';
  }
  if (!values.prefix) {
    problems.prefix = 'เลือกคำนำหน้า';
  }
  if (!values.name.trim()) {
    problems.name = 'กรอกชื่อและนามสกุล';
  } else if (!splitName(values.name, person).lastName) {
    problems.name = 'กรอกนามสกุลต่อจากชื่อ โดยเว้นวรรคคั่น';
  }
  const birthDate = readBirthDate(values);
  if ('problem' in birthDate) {
    Object.assign(problems, birthDate.problem);
  }
  if (!values.departmentId) {
    problems.departmentId = 'เลือกกลุ่มงาน หรือเลือก “ไม่สังกัดกลุ่มงาน”';
  }
  if (!values.position.trim()) {
    problems.position = 'กรอกตำแหน่งจริง';
  }
  const repeated = repeatedRow(values.assigned);
  if (repeated !== undefined) {
    problems[assignedInputName(repeated)] = 'ตำแหน่งนี้ซ้ำกับตำแหน่งข้างบน แก้หรือลบออก';
  }
  const extra = rowPastLimit(values.assigned);
  if (extra !== undefined) {
    problems[assignedInputName(extra)] =
      `ใส่ได้ไม่เกิน ${ASSIGNED_POSITIONS_MAX} ตำแหน่ง ลบตำแหน่งที่ไม่ใช้ออก`;
  }
  if (!values.employmentTypeId) {
    problems.employmentTypeId = 'เลือกประเภทบุคลากร';
  }
  return problems;
}

/**
 * The first word is the first name, unless the name still starts with the first name that the person has.
 * A last name may be several words, as in `ณ ตัวอย่าง`.
 */
function splitName(
  name: string,
  person?: StaffRecord,
): Pick<StaffRecord, 'firstName' | 'lastName'> {
  if (person && name.startsWith(`${person.firstName} `)) {
    const lastName = name.slice(person.firstName.length).trim();
    // Untouched, it stays as it is, spaces included.
    return {
      firstName: person.firstName,
      lastName: lastName === person.lastName ? lastName : lastName.replace(/\s+/g, ' '),
    };
  }
  const [firstName = '', ...rest] = name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
}

/** For values that have no problems. */
function toStaff(values: FormValues, person: StaffRecord | undefined): NewStaff {
  const birthDate = readBirthDate(values);
  return {
    code: values.code.trim(),
    // The field offers no other prefix, except the one that this person has already.
    prefix: values.prefix as NewStaff['prefix'],
    ...splitName(values.name, person),
    departmentId: values.departmentId === NO_DEPARTMENT ? null : Number(values.departmentId),
    position: values.position.trim(),
    assignedPositions: titlesOf(values.assigned),
    employmentTypeId: Number(values.employmentTypeId),
    birthDate: 'date' in birthDate ? birthDate.date : null,
  };
}

const changesTo = (person: StaffRecord, staff: NewStaff) =>
  Object.fromEntries(
    Object.entries(staff).filter(
      ([field, value]) => JSON.stringify(value) !== JSON.stringify(person[field as keyof NewStaff]),
    ),
  ) as StaffChange;

/** What the API refuses for a reason that belongs to one field. */
function problemsFrom(error: Error | null): Problems {
  switch (error instanceof ApiError && error.code) {
    case 'STAFF_CODE_TAKEN':
      return { code: 'มีบุคลากรคนอื่นใช้รหัสนี้แล้ว รวมถึงคนที่ไม่ปฏิบัติงาน ใส่รหัสอื่น' };
    case 'DEPARTMENT_UNAVAILABLE':
      return { departmentId: 'กลุ่มงานนี้ปิดใช้แล้ว เลือกกลุ่มงานอื่น' };
    case 'EMPLOYMENT_TYPE_UNAVAILABLE':
      return { employmentTypeId: 'ประเภทบุคลากรนี้ปิดใช้แล้ว เลือกประเภทอื่น' };
    default:
      return {};
  }
}

export function StaffForm({ departments, employmentTypes, positions, person }: StaffFormProps) {
  const navigate = useNavigate();
  const { search: filters } = useLocation();
  const add = useAddStaff();
  const change = useChangeStaff();
  const save = person ? change : add;
  const formRef = useRef<HTMLFormElement>(null);
  const suggestions = useId();
  // Only what this person touched, so the rest follows when someone else changes it.
  const [edits, setEdits] = useState<Partial<FormValues>>({});
  const [missing, setMissing] = useState<Problems>({});

  const values = { ...valuesOf(person), ...edits };
  const edit = (edited: Partial<FormValues>) => setEdits({ ...edits, ...edited });
  const problems = { ...missing, ...problemsFrom(save.error) };
  const hasProblems = Object.keys(problems).length > 0;

  const focusFirst = (found: Problems) => {
    const field = formRef.current?.elements.namedItem(Object.keys(found)[0] ?? '');
    if (field instanceof HTMLElement) {
      field.focus();
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = problemsIn(values, person);
    setMissing(found);
    if (Object.keys(found).length > 0) {
      save.reset();
      focusFirst(found);
      return;
    }

    const answer = {
      // Someone new may not match the filters, so the way back from adding drops them.
      onSuccess: (staff: StaffRecord) =>
        void navigate(`/staff${person ? filters : ''}`, { state: { saved: staffName(staff) } }),
      onError: (error: Error) => focusFirst(problemsFrom(error)),
    };
    const staff = toStaff(values, person);
    if (person) {
      change.mutate({ id: person.id, change: changesTo(person, staff) }, answer);
    } else {
      add.mutate(staff, answer);
    }
  };

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className="max-w-3xl">
      {(hasProblems || save.isError) && (
        <Notice tone="error" title="ยังบันทึกบุคลากรไม่ได้" ref={hasProblems ? undefined : focusOnMount}>
          {hasProblems ? 'แก้ช่องที่มีข้อความสีแดง แล้วบันทึกอีกครั้ง' : failureAdvice(save.error)}
        </Notice>
      )}
      <datalist id={suggestions}>
        {positions.map((position) => (
          <option key={position} value={position} />
        ))}
      </datalist>
      <Card className="space-y-8 p-5 sm:p-7">
        <section className="space-y-6">
          <h2 className="text-card-title">ตัวบุคลากร</h2>
          <FormField
            label="รหัสบุคลากร"
            hint="รหัสที่หน่วยงานกำหนด เจ้าตัวใช้รหัสนี้ขอผูก LINE"
            error={problems.code}
          >
            {(control) => (
              <Input
                {...control}
                name="code"
                value={values.code}
                onChange={(event) => edit({ code: event.target.value })}
                required
                maxLength={STAFF_CODE_MAX_LENGTH}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="sm:max-w-60"
              />
            )}
          </FormField>
          <div className="grid gap-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <FormField label="คำนำหน้า" error={problems.prefix}>
              {(control) => (
                <NativeSelect
                  {...control}
                  name="prefix"
                  value={values.prefix}
                  onChange={(event) => edit({ prefix: event.target.value })}
                  required
                >
                  {!person && <option value="">{NOT_CHOSEN}</option>}
                  {[...new Set([...NAME_PREFIXES, ...(person ? [person.prefix] : [])])].map(
                    (prefix) => (
                      <option key={prefix}>{prefix}</option>
                    ),
                  )}
                </NativeSelect>
              )}
            </FormField>
            <FormField label="ชื่อและนามสกุล" error={problems.name}>
              {(control) => (
                <Input
                  {...control}
                  name="name"
                  value={values.name}
                  onChange={(event) => edit({ name: event.target.value })}
                  required
                  maxLength={STAFF_TEXT_MAX_LENGTH}
                  autoComplete="off"
                />
              )}
            </FormField>
          </div>
          <fieldset className="min-w-0">
            <legend className="font-medium text-brand-dark">
              วันเกิด
              <OptionalMark />
            </legend>
            <div className="mt-1 flex flex-wrap gap-2 sm:max-w-md">
              <FormField label="วันที่" error={problems.birthDay} className="flex-[1_1_4rem]">
                {(control) => (
                  <Input
                    {...control}
                    name="birthDay"
                    value={values.birthDay}
                    onChange={(event) => edit({ birthDay: event.target.value })}
                    inputMode="numeric"
                    maxLength={2}
                    autoComplete="off"
                    className="px-3"
                  />
                )}
              </FormField>
              <FormField label="เดือน" error={problems.birthMonth} className="flex-[3_1_8rem]">
                {(control) => (
                  <NativeSelect
                    {...control}
                    name="birthMonth"
                    value={values.birthMonth}
                    onChange={(event) => edit({ birthMonth: event.target.value })}
                    className="[&_select]:pr-9 [&_select]:pl-3"
                  >
                    <option value="">{NOT_CHOSEN}</option>
                    {THAI_MONTHS.map((month, index) => (
                      <option key={month} value={index + 1}>
                        {month}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              <FormField label="ปี พ.ศ." error={problems.birthYear} className="flex-[1_1_5.5rem]">
                {(control) => (
                  <Input
                    {...control}
                    name="birthYear"
                    value={values.birthYear}
                    onChange={(event) => edit({ birthYear: event.target.value })}
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="off"
                    className="px-3"
                  />
                )}
              </FormField>
            </div>
          </fieldset>
        </section>
        <section className="space-y-6 border-t pt-8">
          <h2 className="text-card-title">งานและตำแหน่ง</h2>
          <FormField label="กลุ่มงาน" error={problems.departmentId}>
            {(control) => (
              <NativeSelect
                {...control}
                name="departmentId"
                value={values.departmentId}
                onChange={(event) => edit({ departmentId: event.target.value })}
                required
              >
                {!person && <option value="">{NOT_CHOSEN}</option>}
                <CategoryOptions
                  categories={departments}
                  kept={[person?.departmentId, Number(values.departmentId)]}
                />
                <option value={NO_DEPARTMENT}>ไม่สังกัดกลุ่มงาน</option>
              </NativeSelect>
            )}
          </FormField>
          <FormField label="ตำแหน่งจริง" error={problems.position}>
            {(control) => (
              <Input
                {...control}
                name="position"
                list={suggestions}
                value={values.position}
                onChange={(event) => edit({ position: event.target.value })}
                required
                maxLength={STAFF_TEXT_MAX_LENGTH}
                autoComplete="off"
              />
            )}
          </FormField>
          <AssignedPositionsField
            value={values.assigned}
            onChange={(assigned) => edit({ assigned })}
            suggestions={suggestions}
            errorOf={(inputName) => problems[inputName]}
          />
          <FormField label="ประเภทบุคลากร" error={problems.employmentTypeId}>
            {(control) => (
              <NativeSelect
                {...control}
                name="employmentTypeId"
                value={values.employmentTypeId}
                onChange={(event) => edit({ employmentTypeId: event.target.value })}
                required
                className="sm:max-w-80"
              >
                {!person && <option value="">{NOT_CHOSEN}</option>}
                <CategoryOptions
                  categories={employmentTypes}
                  kept={[person?.employmentTypeId, Number(values.employmentTypeId)]}
                />
              </NativeSelect>
            )}
          </FormField>
        </section>
        <div className="flex flex-col gap-3 border-t pt-6 sm:flex-row">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'กำลังบันทึก…' : 'บันทึกบุคลากร'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={`/staff${filters}`}>{person ? 'ยกเลิกการแก้ไข' : 'ยกเลิกการเพิ่ม'}</Link>
          </Button>
        </div>
      </Card>
    </form>
  );
}

const NOT_CHOSEN = 'ยังไม่เลือก';

interface CategoryOptionsProps {
  categories: Category[];
  /** The one this person is in and the one chosen here stay in sight even when closed. */
  kept: (number | null | undefined)[];
}

function CategoryOptions({ categories, kept }: CategoryOptionsProps) {
  return categories
    .filter(({ id, isActive }) => isActive || kept.includes(id))
    .map(({ id, name, isActive }) => (
      <option key={id} value={id}>
        {isActive ? name : `${name} (ปิดใช้)`}
      </option>
    ));
}
