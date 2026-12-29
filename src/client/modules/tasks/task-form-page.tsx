import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import {
  problemsOfDays,
  problemsOfHours,
  TASK_DAYS_MAX,
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_LOCATION_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  TASK_YEARS_AHEAD_MAX,
  type NewTask,
  type TaskDetails,
} from '@shared/schemas/tasks';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { DateField } from '@/components/date-field';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { failureAdvice, hasErrorCode } from '@/lib/api';
import { readClockTime } from '@/lib/clock-time';
import { focusOnMount } from '@/lib/focus';
import { useThaiToday } from '@/lib/use-thai-today';
import { cn } from '@/lib/utils';
import { staffDirectoryQueryOptions } from '../staff';
import { AssigneesField, type Assigned } from './assignees-field';
import {
  isAssigneeRefusal,
  isStaleRefusal,
  locationsQueryOptions,
  taskQueryOptions,
  useSaveTask,
} from './queries';
import { scheduleAddress, useOpenedFrom } from './schedule-address';
import { StaleTaskNotice } from './stale-task-notice';
import { TaskNotFound } from './task-not-found';
import { useTaskId } from './use-task-id';

/** Adds a Task. */
export function TaskFormPage() {
  const back = scheduleAddress(useOpenedFrom());

  return (
    <>
      <PageHeader title="เพิ่มงาน" back={{ to: back, label: 'ตารางงาน' }} />
      <TaskFormWithLists name="ฟอร์มเพิ่มงาน" />
    </>
  );
}

/** Edits a Task, for a route at `/tasks/:id/edit`. */
export function EditTaskPage() {
  const id = useTaskId();
  return id === null ? <TaskNotFound /> : <EditTaskWithId key={id} id={id} />;
}

const EDIT_FORM = 'ฟอร์มแก้ไขงาน';

function EditTaskWithId({ id }: { id: number }) {
  const openedFrom = useOpenedFrom();
  const [reloads, setReloads] = useState(0);
  const { data, error, refetch, isFetchedAfterMount } = useQuery({
    ...taskQueryOptions(id),
    // The form keeps the version that it opened with, and only the person asks for a newer one.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // What an earlier page left behind may be old by now, and saving from it would only be refused.
  const task = isFetchedAfterMount ? data : undefined;

  if (hasErrorCode(error, 'TASK_NOT_FOUND')) {
    return <TaskNotFound />;
  }
  if (task && !task.actions.includes('edit')) {
    return <CannotEdit task={task} />;
  }

  const reload = async () => {
    const { isSuccess } = await refetch();
    if (isSuccess) {
      setReloads((count) => count + 1);
    }
  };
  return (
    <>
      <PageHeader
        title="แก้ไขงาน"
        back={{ to: `/tasks/${id}`, label: data?.title ?? 'งาน', state: openedFrom }}
      />
      {error && (
        <div className={cn(task && 'mb-6')}>
          <FormLoadError
            name={EDIT_FORM}
            error={error}
            onRetry={() => void (task ? reload() : refetch())}
          />
        </div>
      )}
      {reloads > 0 && (
        <Notice
          key={`loaded-${reloads}`}
          ref={focusOnMount}
          tone="success"
          title="โหลดข้อมูลล่าสุดแล้ว"
        />
      )}
      {task ? (
        <TaskFormWithLists key={reloads} name={EDIT_FORM} task={task} onReload={reload} />
      ) : (
        !error && <ListSkeleton label={`กำลังเปิด${EDIT_FORM}`} />
      )}
    </>
  );
}

/** Someone may come here by an address, or from a page that was open for a while. */
function CannotEdit({ task: { id, title, status } }: { task: TaskDetails }) {
  return (
    <>
      <PageHeader
        title="แก้ไขงานนี้ไม่ได้"
        lead={
          status === 'cancelled'
            ? `งาน ${title} ถูกยกเลิกแล้ว ต้องกู้งานกลับก่อนจึงแก้ไขได้`
            : `เฉพาะผู้สร้างกับผู้ดูแลตารางงานแก้ไขงาน ${title} ได้`
        }
      />
      <Button asChild>
        <Link to={`/tasks/${id}`} state={useOpenedFrom()}>
          กลับไปหน้าของงาน
        </Link>
      </Button>
    </>
  );
}

interface EditedTask {
  /** Left out for a new Task. */
  task?: TaskDetails;
  /** Opens the form again with the Task as it is now. */
  onReload?: () => Promise<void>;
}

function TaskFormWithLists({ name, ...edited }: EditedTask & { name: string }) {
  const directory = useQuery(staffDirectoryQueryOptions);
  // Suggestions only, so the form does not wait for them and goes on without them.
  const locations = useQuery(locationsQueryOptions);

  if (directory.data) {
    return <TaskForm staff={directory.data} locations={locations.data ?? []} {...edited} />;
  }
  return directory.isError ? (
    <FormLoadError name={name} error={directory.error} onRetry={() => void directory.refetch()} />
  ) : (
    <ListSkeleton label={`กำลังเปิด${name}`} />
  );
}

function FormLoadError({
  name,
  error,
  onRetry,
}: {
  name: string;
  error: Error;
  onRetry: () => void;
}) {
  return (
    <LoadError title={`เปิด${name}ไม่สำเร็จ`} retryLabel="โหลดฟอร์มอีกครั้ง" onRetry={onRetry}>
      {failureAdvice(error)}
    </LoadError>
  );
}

/** As the fields hold them: a day not chosen yet is empty, and a time is as it was typed. */
interface FormValues extends Assigned {
  title: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
}

const EMPTY: FormValues = {
  title: '',
  startDate: '',
  endDate: '',
  startTime: '',
  endTime: '',
  location: '',
  description: '',
  isAllStaff: false,
  assignees: [],
};

const valuesOf = (task: TaskDetails): FormValues => ({
  title: task.title,
  startDate: task.startDate,
  endDate: task.endDate === task.startDate ? '' : task.endDate,
  startTime: task.startTime ?? '',
  endTime: task.endTime ?? '',
  location: task.location,
  description: task.description,
  isAllStaff: task.isAllStaff,
  assignees: task.assignees,
});

/** Those that something can be wrong with, in the order they stand. */
const FIELDS = ['title', 'startDate', 'endDate', 'startTime', 'endTime', 'assignees'] as const;

type Problems = Partial<Record<(typeof FIELDS)[number], string>>;

const UNREADABLE_TIME = 'กรอกเวลาแบบ 24 ชั่วโมง เช่น 09:00';

const PROBLEM_WORDS = {
  TOO_FAR_AHEAD: `วันเริ่มอยู่ล่วงหน้าได้ไม่เกิน ${TASK_YEARS_AHEAD_MAX} ปี`,
  BEFORE_START: 'วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่ม',
  TOO_LONG: `งานหนึ่งยาวได้ไม่เกิน ${TASK_DAYS_MAX} วัน`,
  MISSING: 'กรอกเวลาเริ่ม หรือล้างเวลาสิ้นสุด',
  NOT_AFTER_START: 'เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม',
};

/** `null` when nothing was typed, and `undefined` when it is no time. */
const readTime = (typed: string) => (typed.trim() ? readClockTime(typed) : null);

const lastDayOf = ({ startDate, endDate }: FormValues) => endDate || startDate;

function problemsIn(values: FormValues, today: string, task?: TaskDetails): Problems {
  const { startDate } = values;
  const [startTime, endTime] = [readTime(values.startTime), readTime(values.endTime)];
  const problems: Problems = {};

  if (!values.title.trim()) {
    problems.title = 'กรอกชื่องาน';
  }
  if (startDate) {
    const days = problemsOfDays({ startDate, endDate: lastDayOf(values) }, today, task);
    problems.startDate = days.startDate && PROBLEM_WORDS[days.startDate];
    problems.endDate = days.endDate && PROBLEM_WORDS[days.endDate];
  } else {
    problems.startDate = 'เลือกวันเริ่ม';
  }
  if (startTime !== undefined && endTime !== undefined) {
    const hours = problemsOfHours({ startTime, endTime });
    problems.startTime = hours.startTime && PROBLEM_WORDS[hours.startTime];
    problems.endTime = hours.endTime && PROBLEM_WORDS[hours.endTime];
  } else {
    problems.startTime = startTime === undefined ? UNREADABLE_TIME : undefined;
    problems.endTime = endTime === undefined ? UNREADABLE_TIME : undefined;
  }
  return problems;
}

/** For values that have no problems. */
const toTask = (values: FormValues, status: NewTask['status']): NewTask => ({
  title: values.title.trim(),
  startDate: values.startDate,
  endDate: lastDayOf(values),
  startTime: readTime(values.startTime) ?? null,
  endTime: readTime(values.endTime) ?? null,
  location: values.location.trim(),
  description: values.description.trim(),
  status,
  isAllStaff: values.isAllStaff,
  // The list stays in the form, in case the person goes back to it.
  assigneeIds: values.isAllStaff ? [] : values.assignees.map(({ id }) => id),
});

/** What the API refuses for a reason that belongs to one field. */
const problemsFrom = (error: Error | null): Problems =>
  isAssigneeRefusal(error) ? { assignees: 'มีคนที่ไม่ปฏิบัติงานแล้ว เอาคนนั้นออกแล้วบันทึกอีกครั้ง' } : {};

interface TaskFormProps extends EditedTask {
  /** Those who work here, in the order of the Staff Directory. */
  staff: StaffDirectoryEntry[];
  locations: string[];
}

function TaskForm({ staff, locations, task: latest, onReload }: TaskFormProps) {
  const today = useThaiToday();
  const navigate = useNavigate();
  const openedFrom = useOpenedFrom();
  // What is saved names the version that the fields were filled from, whatever loads later.
  const [task] = useState(latest);
  const save = useSaveTask(task);
  const formRef = useRef<HTMLFormElement>(null);
  const suggestions = useId();
  const [values, setValues] = useState(() => (task ? valuesOf(task) : EMPTY));
  const [fieldProblems, setFieldProblems] = useState<Problems>({});

  const change = (changes: Partial<FormValues>) =>
    setValues((current) => ({ ...current, ...changes }));
  const problems = { ...fieldProblems, ...problemsFrom(save.error) };
  const isConfirmed = task?.status === 'confirmed';
  const hasProblems = FIELDS.some((field) => problems[field]);

  /** Moves focus to the first field that something is wrong with, and tells whether there is one. */
  const focusFirst = (found: Problems) => {
    const first = FIELDS.find((field) => found[field]);
    const control = first && formRef.current?.elements.namedItem(first);
    if (control instanceof HTMLElement) {
      control.focus();
    }
    return first !== undefined;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = problemsIn(values, today, task);
    setFieldProblems(found);
    if (focusFirst(found)) {
      save.reset();
      return;
    }

    const { submitter } = event.nativeEvent as SubmitEvent;
    const isDraft = submitter?.getAttribute('value') === 'draft';
    const input = toTask(values, isDraft ? 'draft' : 'confirmed');
    save.mutate(input, {
      onSuccess: (id) => {
        const did = isDraft ? 'บันทึกร่างงาน' : isConfirmed ? 'บันทึกงาน' : 'บันทึกและยืนยันงาน';
        const saved = `${did} ${input.title} แล้ว`;
        // In place of the form, or going back would open an empty one.
        void navigate(`/tasks/${id}`, { replace: true, state: { ...openedFrom, saved } });
      },
      onError: (error) => {
        focusFirst(problemsFrom(error));
      },
    });
  };

  const timeField = (name: 'startTime' | 'endTime', label: string, hint: string) => (
    <FormField label={label} hint={hint} error={problems[name]} optional>
      {(control) => (
        <Input
          {...control}
          name={name}
          value={values[name]}
          onChange={(event) => change({ [name]: event.target.value })}
          onBlur={() => change({ [name]: readTime(values[name]) ?? values[name] })}
          // Digits alone are enough, so a phone can show its number keys.
          inputMode="numeric"
          autoComplete="off"
          className="sm:max-w-40"
        />
      )}
    </FormField>
  );

  const saveButton = (status: NewTask['status'], label: string) => (
    <Button
      type="submit"
      value={status}
      variant={status === 'draft' ? 'outline' : 'default'}
      disabled={save.isPending}
    >
      {save.isPending && save.variables.status === status ? 'กำลังบันทึก…' : label}
    </Button>
  );

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className="max-w-3xl">
      {onReload && isStaleRefusal(save.error) ? (
        <StaleTaskNotice onReload={onReload}>
          ระบบยังไม่ได้บันทึก โหลดข้อมูลล่าสุดแล้วแก้ไขอีกครั้ง ค่าที่กรอกไว้ในฟอร์มนี้จะหายไป
        </StaleTaskNotice>
      ) : (
        (hasProblems || save.isError) && (
          <Notice tone="error" title="ยังบันทึกงานไม่ได้" ref={hasProblems ? undefined : focusOnMount}>
            {hasProblems ? 'แก้ช่องที่มีข้อความสีแดง แล้วบันทึกอีกครั้ง' : failureAdvice(save.error)}
          </Notice>
        )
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
              maxLength={TASK_TITLE_MAX_LENGTH}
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
              today={today}
              error={problems.startDate}
            />
            <p role="status" className="text-15 not-empty:mt-1">
              {values.startDate &&
                lastDayOf(values) < today &&
                'วันที่นี้ผ่านไปแล้ว งานจะบันทึกเป็นงานย้อนหลัง'}
            </p>
          </div>
          <DateField
            label="วันสิ้นสุด"
            name="endDate"
            value={values.endDate}
            onChange={(endDate) => change({ endDate })}
            today={today}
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
                  name="location"
                  list={suggestions}
                  value={values.location}
                  onChange={(event) => change({ location: event.target.value })}
                  maxLength={TASK_LOCATION_MAX_LENGTH}
                  autoComplete="off"
                />
                <datalist id={suggestions}>
                  {locations.map((location) => (
                    <option key={location} value={location} />
                  ))}
                </datalist>
              </>
            )}
          </FormField>
          <AssigneesField
            name="assignees"
            value={values}
            onChange={change}
            staff={staff}
            error={problems.assignees}
          />
        </section>
        <div className="border-t pt-8">
          <FormField label="รายละเอียด" optional>
            {(control) => (
              <Textarea
                {...control}
                name="description"
                rows={5}
                value={values.description}
                onChange={(event) => change({ description: event.target.value })}
                maxLength={TASK_DESCRIPTION_MAX_LENGTH}
              />
            )}
          </FormField>
        </div>
        <div className="space-y-4 border-t pt-6">
          {!isConfirmed && (
            <p className="max-w-[65ch] text-15 text-text-secondary">
              งานที่ยืนยันแล้วขึ้นตารางงานของทุกคนทันที ส่วนงานร่างเห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row">
            {saveButton('confirmed', isConfirmed ? 'บันทึกงาน' : 'บันทึกและยืนยัน')}
            {!isConfirmed && saveButton('draft', 'บันทึกเป็นร่าง')}
            <Button asChild variant="ghost">
              {task ? (
                <Link to={`/tasks/${task.id}`} state={openedFrom}>
                  ยกเลิกการแก้ไข
                </Link>
              ) : (
                <Link to={scheduleAddress(openedFrom)}>ยกเลิกการเพิ่ม</Link>
              )}
            </Button>
          </div>
        </div>
      </Card>
    </form>
  );
}
