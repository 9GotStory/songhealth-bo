import {
  Cake,
  CalendarDays,
  ChevronRight,
  MapPin,
  Paperclip,
  Plus,
  Search,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Disclosure } from '@/components/disclosure';
import { ListFilters } from '@/components/list-filters';
import { MonthCalendar } from '@/components/month-calendar';
import { MonthPicker } from '@/components/month-picker';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { addDays, daysBetween, monthOf } from '@/lib/calendar-date';
import { focusOnMount } from '@/lib/focus';
import {
  formatThaiDate,
  formatThaiDay,
  formatThaiMonth,
  formatThaiShortRange,
} from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { cn } from '@/lib/utils';
import type { SampleStaff } from './sample-data';
import {
  lengthOf,
  nameOf,
  scheduleOf,
  TASKS,
  TODAY,
  type SampleTask,
  type ScheduleDay,
} from './sample-tasks';
import { TaskStatusBadge } from './task-status-badge';

const VIEWS = [
  { value: '', label: 'ทุกรายการ' },
  { value: 'tasks', label: 'เฉพาะงาน' },
  { value: 'mine', label: 'งานของฉัน' },
  { value: 'created', label: 'งานที่ฉันสร้าง' },
];

const STATUSES = [
  { value: '', label: 'ทุกสถานะ' },
  { value: 'draft', label: 'ร่าง' },
  { value: 'confirmed', label: 'ยืนยันแล้ว' },
  { value: 'cancelled', label: 'ยกเลิก' },
];

export function TasksPage() {
  const [params, setParams] = useSearchParams();
  const saved = useJustSaved();
  const state = params.get('state');

  return (
    <>
      <PageHeader
        title="ตารางงาน"
        action={
          // Phones have the same action in the bottom bar.
          <Button asChild className="max-lg:hidden">
            <Link to="/design/new-task">
              <Plus aria-hidden="true" />
              เพิ่มงาน
            </Link>
          </Button>
        }
      />
      {saved && <Notice ref={focusOnMount} tone="success" title={saved} />}
      {state === 'loading' ? (
        <ListSkeleton label="กำลังโหลดตารางงาน" />
      ) : state === 'error' ? (
        <LoadError
          title="โหลดตารางงานไม่สำเร็จ"
          retryLabel="โหลดตารางงานอีกครั้ง"
          onRetry={() => setParams({})}
        >
          เชื่อมต่อระบบไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง
        </LoadError>
      ) : (
        <Schedule
          tasks={state === 'quiet' ? TASKS.filter((task) => !isOn(task, TODAY)) : TASKS}
          isCut={state === 'cut'}
        />
      )}
    </>
  );
}

const isOn = (task: SampleTask, date: string) => task.startDate <= date && date <= task.endDate;

function Schedule({ tasks, isCut }: { tasks: SampleTask[]; isCut: boolean }) {
  const [params, setParams] = useSearchParams();
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const monthRef = useRef<HTMLSelectElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const calendarButtonRef = useRef<HTMLButtonElement>(null);

  const chosenDay = params.get('day') ?? undefined;
  const month = params.get('month') ?? monthOf(chosenDay ?? TODAY);
  const filters = {
    search: params.get('q') ?? '',
    view: params.get('show') ?? '',
    status: params.get('status') ?? '',
  };
  const isNarrowed = Object.values(filters).some(Boolean);

  // One call for everything that changes together: a second call would not see the first.
  const change = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        for (const [name, value] of Object.entries(changes)) {
          if (value) {
            current.set(name, value);
          } else {
            current.delete(name);
          }
        }
        return current;
      },
      { replace: true },
    );
  const showMonth = (next: string) =>
    change({ month: next === monthOf(TODAY) ? '' : next, day: '' });

  const days = scheduleOf(month, filters, tasks);
  const shown = chosenDay ? days.filter(({ date }) => date === chosenDay) : days;
  const isAway = month !== monthOf(TODAY) || (chosenDay !== undefined && chosenDay !== TODAY);

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start xl:gap-x-8">
      <div className="flex flex-col gap-2 xl:col-start-2 xl:row-start-1">
        <MonthPicker ref={monthRef} month={month} onChange={showMonth} />
        {/* Under the calendar on a wide screen, or its button would push away the day just pressed. */}
        <div className="flex flex-wrap gap-2 xl:order-last">
          <Button
            ref={calendarButtonRef}
            variant="ghost"
            size="sm"
            aria-expanded={isCalendarOpen}
            aria-controls="schedule-calendar"
            className={cn('xl:hidden', isCalendarOpen && 'bg-surface-soft')}
            onClick={() => setIsCalendarOpen(!isCalendarOpen)}
          >
            <CalendarDays aria-hidden="true" />
            เลือกวันจากปฏิทิน
          </Button>
          {isAway && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                change({ month: '', day: '' });
                // This button is about to go.
                monthRef.current?.focus();
              }}
            >
              กลับไปวันนี้
            </Button>
          )}
        </div>
        <Card
          id="schedule-calendar"
          className={cn('py-1 sm:p-4 xl:p-2', !isCalendarOpen && 'max-xl:hidden')}
        >
          <MonthCalendar
            month={month}
            today={TODAY}
            selected={chosenDay}
            noteOf={(date) => {
              const count = days.find((day) => day.date === date)?.tasks.length;
              return count ? `มี ${count} งาน` : undefined;
            }}
            onSelect={(date) => {
              change({ day: date });
              // Folds only where the calendar pushes the list down, and there the button takes focus.
              // On a wide screen the button is hidden, so focus stays on the day.
              calendarButtonRef.current?.focus();
              setIsCalendarOpen(false);
            }}
          />
          <p className="px-3 pt-1 pb-2 text-14 text-text-secondary">จุดใต้วันที่คือวันที่มีงาน กรอบคือวันนี้</p>
        </Card>
      </div>
      <div className="mt-4 min-w-0 xl:col-start-1 xl:row-start-1 xl:mt-0">
        <ListFilters
          count={countOf(shown)}
          filters={[
            {
              label: 'แสดง',
              value: filters.view,
              choices: VIEWS,
              onChange: (show) => change({ show }),
            },
            {
              label: 'สถานะ',
              value: filters.status,
              choices: STATUSES,
              onChange: (status) => change({ status }),
            },
          ]}
          search={
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-dark"
              />
              <Input
                ref={searchRef}
                type="search"
                aria-label="ค้นหางานในเดือนนี้"
                placeholder="ชื่องาน สถานที่ หรือชื่อคน"
                className="pl-11"
                value={filters.search}
                onChange={(event) => change({ q: event.target.value })}
              />
            </div>
          }
        />
        {isCut && (
          <Notice tone="attention" title="เดือนนี้มีงานมากจนแสดงไม่ครบ">
            แสดง 500 งานแรกของเดือน งานที่เหลือไม่อยู่ในรายการและค้นหาไม่พบ แจ้ง admin ถ้าต้องการดูงานที่เหลือ
          </Notice>
        )}
        {chosenDay && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              change({ day: '', month: month === monthOf(TODAY) ? '' : month });
              monthRef.current?.focus();
            }}
          >
            ดูทั้งเดือน
          </Button>
        )}
        {isNarrowed && shown.every(isFree) ? (
          <div className="mt-4">
            <EmptyState
              title="ไม่พบงานที่ตรงกับตัวกรอง"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    change({ q: '', show: '', status: '' });
                    searchRef.current?.focus();
                  }}
                >
                  ล้างตัวกรอง
                </Button>
              }
            >
              ลองพิมพ์คำค้นให้สั้นลง เลือกตัวกรองอื่น หรือดูเดือนอื่น
            </EmptyState>
          </div>
        ) : chosenDay ? (
          shown.map((day) => <Day key={day.date} day={day} isNarrowed={isNarrowed} />)
        ) : (
          <Month month={month} days={days} isNarrowed={isNarrowed} />
        )}
      </div>
    </div>
  );
}

const isFree = ({ tasks, birthdays }: ScheduleDay) => tasks.length + birthdays.length === 0;

/** A task of several days counts once. */
const tasksIn = (days: ScheduleDay[]) => new Set(days.flatMap(({ tasks }) => tasks)).size;

function countOf(days: ScheduleDay[]) {
  const birthdays = days.flatMap((day) => day.birthdays).length;
  return `พบ ${tasksIn(days)} งาน${birthdays > 0 ? ` และวันเกิด ${birthdays} คน` : ''}`;
}

function Month({
  month,
  days,
  isNarrowed,
}: {
  month: string;
  days: ScheduleDay[];
  isNarrowed: boolean;
}) {
  const isThisMonth = month === monthOf(TODAY);
  // Today stands on top even when nothing is on. Any other day needs a reason to be there.
  const ahead = days.filter(
    (day) => (!isThisMonth || day.date >= TODAY) && (!isFree(day) || day.date === TODAY),
  );
  const past = days.filter((day) => isThisMonth && day.date < TODAY && !isFree(day));

  if (ahead.length === 0) {
    return (
      <EmptyState title={`ไม่มีรายการในเดือน${formatThaiMonth(month)}`}>
        เลือกเดือนอื่น หรือกดเพิ่มงานเพื่อลงงานในเดือนนี้
      </EmptyState>
    );
  }
  return (
    <>
      {ahead.map((day) => (
        <Day key={day.date} day={day} isNarrowed={isNarrowed} />
      ))}
      {past.length > 0 && (
        <div className="mt-6">
          <Disclosure summary={`วันที่ผ่านมาในเดือนนี้ (${tasksIn(past)} งาน)`} open={isNarrowed}>
            {past.map((day) => (
              <Day key={day.date} day={day} isNarrowed={isNarrowed} />
            ))}
          </Disclosure>
        </div>
      )}
    </>
  );
}

function Day({
  day: { date, tasks, birthdays },
  isNarrowed,
}: {
  day: ScheduleDay;
  isNarrowed: boolean;
}) {
  const headingId = useId();
  const relative = date === TODAY ? 'วันนี้' : date === addDays(TODAY, 1) ? 'พรุ่งนี้' : undefined;

  return (
    <section aria-labelledby={headingId} className="mt-6 first-of-type:mt-4">
      <h2 id={headingId} className="mb-2 text-row-title">
        {relative && `${relative} `}
        <span className={cn(relative && 'font-sans text-15 font-normal text-text-secondary')}>
          {formatThaiDay(date)}
        </span>
      </h2>
      <Card>
        {tasks.length === 0 && (date === TODAY || birthdays.length === 0) && (
          <p className="px-5 py-4 text-text-secondary">
            {date === TODAY ? 'วันนี้ไม่มีงาน' : `ไม่มีงานในวันที่ ${formatThaiDate(date)}`}
            {isNarrowed && 'ที่ตรงกับตัวกรอง'}
          </p>
        )}
        {tasks.length + birthdays.length > 0 && (
          <ul
            className={cn(
              'divide-y px-[min(0.5rem,2vw)] py-1',
              tasks.length === 0 && date === TODAY && 'border-t',
            )}
          >
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} date={date} />
            ))}
            {birthdays.map((person) => (
              <BirthdayRow key={person.code} person={person} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

// The words move under the time when enlarged text leaves them too little room beside it.
// The space around them stops growing on a narrow screen.
const rowClass = 'flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1';
const timeClass = 'w-16 shrink-0 text-15 font-medium text-brand-dark';
const wordsClass = 'min-w-0 flex-[1_1_7rem] text-15 wrap-anywhere';

function TaskRow({ task, date }: { task: SampleTask; date: string }) {
  const titleId = useId();
  const [params] = useSearchParams();
  const days = lengthOf(task);
  const people = task.isForEveryone ? 'ทุกคน' : task.assignees.map(nameOf).join(', ');

  return (
    <li className="py-1">
      <div className="relative flex items-center gap-[min(0.75rem,2vw)] rounded-18 px-[min(0.75rem,3vw)] py-3 hover:bg-surface-soft motion-safe:transition-colors">
        <div className={rowClass}>
          <p className={timeClass}>
            {task.startTime ?? 'ทั้งวัน'}
            {task.endTime && (
              <span className="block text-14 font-normal text-text-secondary-on-soft">
                ถึง {task.endTime}
              </span>
            )}
          </p>
          <div className={wordsClass}>
            <h3
              id={titleId}
              className={cn('text-row-title', task.status === 'cancelled' && 'line-through')}
            >
              {task.title}
            </h3>
            {(task.status !== 'confirmed' || days > 1) && (
              <p className="my-1 flex flex-wrap gap-2">
                {task.status !== 'confirmed' && <TaskStatusBadge status={task.status} />}
                {days > 1 && (
                  <Badge>
                    วันที่ {daysBetween(task.startDate, date) + 1} จาก {days} (
                    {formatThaiShortRange(task.startDate, task.endDate)})
                  </Badge>
                )}
              </p>
            )}
            {task.place && <RowFact icon={MapPin}>{task.place}</RowFact>}
            {people && <RowFact icon={UsersRound}>{people}</RowFact>}
            {task.files.length > 0 && (
              <RowFact icon={Paperclip}>ไฟล์แนบ {task.files.length} ไฟล์</RowFact>
            )}
          </div>
        </div>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-brand-primary" />
        <Link
          to={`/design/tasks/${task.id}`}
          // The way back leads to the same month, day and filters.
          state={{ schedule: params.toString() }}
          aria-labelledby={titleId}
          className="absolute inset-0 rounded-18"
        />
      </div>
    </li>
  );
}

function RowFact({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="mt-0.5 flex gap-2">
      <Icon aria-hidden="true" className="mt-1 size-4 shrink-0 text-brand-primary" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function BirthdayRow({ person }: { person: SampleStaff }) {
  return (
    <li className="flex px-[min(0.75rem,3vw)] py-4">
      <div className={rowClass}>
        <p className={timeClass}>วันเกิด</p>
        <div className={cn(wordsClass, 'flex items-start gap-2')}>
          <Cake aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-primary" />
          <h3 className="min-w-0 text-row-title">{person.name}</h3>
        </div>
      </div>
    </li>
  );
}
