import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { DateField } from '@/components/date-field';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { addMonths, monthOf } from '@/lib/calendar-date';
import { readClockTime } from '@/lib/clock-time';
import { AssigneesField } from './assignees-field';
import { lengthOf, ME, staffOf, TASKS, TODAY, type SampleTask } from './sample-tasks';

const FIELDS = ['title', 'startDate', 'endDate', 'startTime', 'endTime'] as const;

type Problems = Partial<Record<(typeof FIELDS)[number], string>>;

// Only of confirmed tasks, the most used first. The API sends this list to the real form.
const USED_PLACES = TASKS.flatMap(({ status, place }) =>
  status === 'confirmed' && place ? [place] : [],
);
const timesUsed = (place: string) => USED_PLACES.filter((used) => used === place).length;
const PLACES = [...new Set(USED_PLACES)].toSorted(
  (one, other) => timesUsed(other) - timesUsed(one),
);

const UNREADABLE_TIME = 'กรอกเวลาแบบ 24 ชั่วโมง เช่น 09:00';

const EMPTY = {
  title: '',
  startDate: '',
  endDate: '',
  startTime: '',
  endTime: '',
  place: '',
  details: '',
  isForEveryone: false,
  assignees: [] as string[],
};

type FormValues = typeof EMPTY;

const valuesOf = (task: SampleTask): FormValues => ({
  ...EMPTY,
  ...task,
  endDate: task.endDate === task.startDate ? '' : task.endDate,
});

/** The same task on another day. Whoever has left is not given it again. */
const copyOf = (task: SampleTask): FormValues => ({
  ...valuesOf(task),
  startDate: '',
  endDate: '',
  assignees: task.assignees.filter((code) => staffOf(code)?.status === 'active'),
});

function problemsIn({ title, startDate, endDate, startTime, endTime }: FormValues): Problems {
  const problems: Problems = {};
  const [from, to] = [startTime, endTime].map((time) => (time ? readClockTime(time) : ''));

  if (!title.trim()) {
    problems.title = 'กรอกชื่องาน';
  }
  if (!startDate) {
    problems.startDate = 'เลือกวันเริ่ม';
  } else if (startDate > `${addMonths(monthOf(TODAY), 24)}${TODAY.slice(7)}`) {
    problems.startDate = 'วันเริ่มอยู่ล่วงหน้าได้ไม่เกิน 2 ปี';
  }
  if (startDate && endDate && endDate < startDate) {
    problems.endDate = 'วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่ม';
  } else if (startDate && endDate && lengthOf({ startDate, endDate }) > 31) {
    problems.endDate = 'งานหนึ่งยาวได้ไม่เกิน 31 วัน';
  }
  if (from === undefined) {
    problems.startTime = UNREADABLE_TIME;
  } else if (from === '' && to) {
    problems.startTime = 'กรอกเวลาเริ่ม หรือล้างเวลาสิ้นสุด';
  }
  if (to === undefined) {
    problems.endTime = UNREADABLE_TIME;
  } else if (from && to && to <= from) {
    problems.endTime = 'เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม';
  }
  return problems;
}

/** Adds a task, changes one, or starts from a copy of one. */
export function TaskFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const find = (wanted: string | null | undefined) =>
    TASKS.find((task) => String(task.id) === wanted);
  const task = find(id);
  const original = find(params.get('copy'));

  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(task ? valuesOf(task) : original ? copyOf(original) : EMPTY);
  const [problems, setProblems] = useState<Problems>({});
  const isConfirmed = task?.status === 'confirmed';

  const change = (changes: Partial<FormValues>) =>
    setValues((current) => ({ ...current, ...changes }));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = problemsIn(values);
    setProblems(found);
    const first = FIELDS.find((field) => found[field]);
    if (first) {
      const control = formRef.current?.elements.namedItem(first);
      if (control instanceof HTMLElement) {
        control.focus();
      }
      return;
    }

    const { submitter } = event.nativeEvent as SubmitEvent;
    const isDraft = submitter?.getAttribute('value') === 'draft';
    const title = values.title.trim();
    const kept: SampleTask = {
      ...values,
      id: task?.id ?? 0,
      title,
      endDate: values.endDate || values.startDate,
      startTime: readClockTime(values.startTime),
      endTime: readClockTime(values.endTime),
      place: values.place.trim() || undefined,
      details: values.details.trim() || undefined,
      status: isDraft ? 'draft' : 'confirmed',
      creator: task ? task.creator : ME,
      updatedAt: `${TODAY}T03:00:00.000Z`,
      files: task?.files ?? [],
    };
    const saved = isDraft
      ? `บันทึกร่างงาน ${title} แล้ว`
      : isConfirmed
        ? `บันทึกงาน ${title} แล้ว`
        : `บันทึกและยืนยันงาน ${title} แล้ว`;
    void navigate(`/design/tasks/${kept.id}`, { state: { task: kept, saved } });
  };

  const timeField = (name: 'startTime' | 'endTime', label: string, hint: string) => (
    <FormField label={label} hint={hint} error={problems[name]} optional>
      {(control) => (
        <Input
          {...control}
          name={name}
          value={values[name]}
          onChange={(event) => change({ [name]: event.target.value })}
          onBlur={() => change({ [name]: readClockTime(values[name]) ?? values[name] })}
          // Digits alone are enough, so a phone can show its number keys.
          inputMode="numeric"
          autoComplete="off"
          className="sm:max-w-40"
        />
      )}
    </FormField>
  );

  return (
    <>
      <PageHeader
        title={task ? 'แก้ไขงาน' : 'เพิ่มงาน'}
        lead={original && `สำเนาจาก ${original.title} เลือกวันที่ใหม่ก่อนบันทึก ไฟล์แนบไม่ถูกคัดลอก`}
        back={
          task
            ? { to: `/design/tasks/${task.id}`, label: task.title }
            : { to: '/design/tasks', label: 'ตารางงาน' }
        }
      />
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="max-w-3xl">
        {Object.keys(problems).length > 0 && (
          <Notice tone="error" title="ยังบันทึกงานไม่ได้">
            แก้ช่องที่มีข้อความสีแดง แล้วบันทึกอีกครั้ง
          </Notice>
        )}
        <Card className="space-y-8 p-5 sm:p-7">
          <FormField label="ชื่องาน" error={problems.title}>
            {(control) => (
              <Input
                {...control}
                name="title"
                value={values.title}
                onChange={(event) => change({ title: event.target.value })}
                required
                maxLength={300}
                autoComplete="off"
              />
            )}
          </FormField>
          <section className="space-y-6 border-t pt-8">
            <h2 className="text-card-title">วันและเวลา</h2>
            <div>
              <DateField
                label="วันเริ่ม"
                name="startDate"
                value={values.startDate}
                onChange={(startDate) => change({ startDate })}
                today={TODAY}
                error={problems.startDate}
              />
              <p role="status" className="text-15 not-empty:mt-1">
                {values.startDate &&
                  (values.endDate || values.startDate) < TODAY &&
                  'วันที่นี้ผ่านไปแล้ว งานจะบันทึกเป็นงานย้อนหลัง'}
              </p>
            </div>
            <DateField
              label="วันสิ้นสุด"
              name="endDate"
              value={values.endDate}
              onChange={(endDate) => change({ endDate })}
              today={TODAY}
              near={values.startDate}
              hint="เว้นไว้ถ้าเป็นงานวันเดียว"
              error={problems.endDate}
              optional
            />
            <div className="grid gap-6 sm:grid-cols-2">
              {timeField('startTime', 'เวลาเริ่ม', 'แบบ 24 ชั่วโมง เช่น 09:00 เว้นไว้ถ้าเป็นงานทั้งวัน')}
              {timeField('endTime', 'เวลาสิ้นสุด', 'แบบ 24 ชั่วโมง เช่น 13:30 เว้นไว้ถ้ายังไม่รู้')}
            </div>
          </section>
          <section className="space-y-6 border-t pt-8">
            <h2 className="text-card-title">สถานที่และผู้รับผิดชอบ</h2>
            <FormField label="สถานที่" optional>
              {(control) => (
                <>
                  <Input
                    {...control}
                    name="place"
                    list="places"
                    value={values.place}
                    onChange={(event) => change({ place: event.target.value })}
                    maxLength={200}
                    autoComplete="off"
                  />
                  <datalist id="places">
                    {PLACES.map((place) => (
                      <option key={place} value={place} />
                    ))}
                  </datalist>
                </>
              )}
            </FormField>
            <AssigneesField value={values} onChange={change} />
          </section>
          <div className="border-t pt-8">
            <FormField label="รายละเอียด" optional>
              {(control) => (
                <Textarea
                  {...control}
                  name="details"
                  rows={5}
                  value={values.details}
                  onChange={(event) => change({ details: event.target.value })}
                  maxLength={5000}
                />
              )}
            </FormField>
          </div>
          <div className="space-y-4 border-t pt-6">
            {!isConfirmed && (
              <p className="max-w-[65ch] text-15 text-text-secondary">
                งานที่ยืนยันแล้วขึ้นตารางงานของทุกคนทันที ส่วนงานร่างเห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน แนบไฟล์ได้หลังบันทึก
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button type="submit" value="confirmed">
                {isConfirmed ? 'บันทึกงาน' : 'บันทึกและยืนยัน'}
              </Button>
              {!isConfirmed && (
                <Button type="submit" variant="outline" value="draft">
                  บันทึกเป็นร่าง
                </Button>
              )}
              <Button asChild variant="ghost">
                <Link to={task ? `/design/tasks/${task.id}` : '/design/tasks'}>
                  {task ? 'ยกเลิกการแก้ไข' : 'ยกเลิกการเพิ่ม'}
                </Link>
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </>
  );
}
