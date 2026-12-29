import { monthSchema, type MonthSchedule, type Task } from '@shared/schemas/tasks';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, MapPin, Plus, UsersRound, type LucideIcon } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Disclosure } from '@/components/disclosure';
import { MonthPicker } from '@/components/month-picker';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { addDays, daysBetween, monthOf } from '@/lib/calendar-date';
import { formatThaiDay, formatThaiMonth, formatThaiShortRange } from '@/lib/thai-date';
import { useAddressFilters } from '@/lib/use-address-filters';
import { useThaiToday } from '@/lib/use-thai-today';
import { cn } from '@/lib/utils';
import { monthScheduleQueryOptions } from './queries';
import { countTasks, lengthInDays, scheduleOf, type ScheduleDay } from './schedule';
import type { OpenedFrom } from './schedule-address';
import { TaskStatusBadge } from './task-status-badge';

interface SchedulePageProps {
  /** The Staff who is looking, to mark their own name. */
  viewerId: number;
}

export function SchedulePage({ viewerId }: SchedulePageProps) {
  const today = useThaiToday();
  const { params, filter } = useAddressFilters();
  const openedFrom = useThisSchedule();
  const monthRef = useRef<HTMLSelectElement>(null);

  const thisMonth = monthOf(today);
  const asked = monthSchema.safeParse(params.get('month'));
  const month = asked.success ? asked.data : thisMonth;
  const showMonth = (next: string) => filter('month', next, thisMonth);

  const schedule = useQuery(monthScheduleQueryOptions(month));

  return (
    <>
      <PageHeader
        title="ตารางงาน"
        action={
          // Phones have the same action in the bottom bar.
          <Button asChild className="max-lg:hidden">
            <Link to="/new-task" state={openedFrom}>
              <Plus aria-hidden="true" />
              เพิ่มงาน
            </Link>
          </Button>
        }
      />
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start xl:gap-x-8">
        <div className="flex flex-col gap-2 xl:col-start-2 xl:row-start-1">
          <MonthPicker ref={monthRef} month={month} onChange={showMonth} />
          {month !== thisMonth && (
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  showMonth(thisMonth);
                  // This button is about to go.
                  monthRef.current?.focus();
                }}
              >
                กลับไปวันนี้
              </Button>
            </div>
          )}
        </div>
        <div className="mt-4 min-w-0 xl:col-start-1 xl:row-start-1 xl:mt-0">
          {schedule.isError && (
            <div className={cn(schedule.data && 'mb-6')}>
              <LoadError
                title="โหลดตารางงานไม่สำเร็จ"
                retryLabel="โหลดตารางงานอีกครั้ง"
                onRetry={() => void schedule.refetch()}
              >
                {schedule.data && 'ตารางงานด้านล่างอาจไม่ใช่ข้อมูลล่าสุด '}
                {failureAdvice(schedule.error)}
              </LoadError>
            </div>
          )}
          {schedule.isPending && <ListSkeleton label="กำลังโหลดตารางงาน" />}
          {schedule.data && (
            <Month month={month} today={today} schedule={schedule.data} viewerId={viewerId} />
          )}
        </div>
      </div>
    </>
  );
}

/** For a page that opens from here, so that its way back leads to the same month. */
function useThisSchedule(): OpenedFrom {
  const { search } = useLocation();
  return { schedule: search };
}

interface MonthProps extends SchedulePageProps {
  month: string;
  today: string;
  schedule: MonthSchedule;
}

function Month({ month, today, schedule, viewerId }: MonthProps) {
  const days = scheduleOf(month, schedule.tasks);
  const isThisMonth = month === monthOf(today);
  const hasPassed = ({ date }: ScheduleDay) => isThisMonth && date < today;
  // Today stands on top even when nothing is on. Any other day needs a task to be there.
  const shown = days.filter(
    (day) => !hasPassed(day) && (day.tasks.length > 0 || day.date === today),
  );
  const past = days.filter((day) => hasPassed(day) && day.tasks.length > 0);
  const renderDay = (day: ScheduleDay) => (
    <Day key={day.date} day={day} today={today} viewerId={viewerId} />
  );

  return (
    <>
      {schedule.isCut && (
        <Notice tone="attention" title="เดือนนี้มีงานมากจนแสดงไม่ครบ">
          แสดง {schedule.tasks.length} งานแรกของเดือน งานที่เหลือไม่อยู่ในรายการ
        </Notice>
      )}
      {shown.map(renderDay)}
      {shown.length === 0 && (
        <EmptyState title={`ไม่มีรายการในเดือน${formatThaiMonth(month)}`}>
          เลือกเดือนอื่น หรือกดเพิ่มงานเพื่อลงงานในเดือนนี้
        </EmptyState>
      )}
      {past.length > 0 && (
        <div className="mt-6">
          <Disclosure summary={`วันที่ผ่านมาในเดือนนี้ (${countTasks(past)} งาน)`}>
            {past.map(renderDay)}
          </Disclosure>
        </div>
      )}
    </>
  );
}

interface DayProps extends SchedulePageProps {
  day: ScheduleDay;
  today: string;
}

function Day({ day: { date, tasks }, today, viewerId }: DayProps) {
  const headingId = useId();
  const relative = date === today ? 'วันนี้' : date === addDays(today, 1) ? 'พรุ่งนี้' : undefined;

  return (
    <section aria-labelledby={headingId} className="mt-6 first-of-type:mt-0">
      <h2 id={headingId} className="mb-2 text-row-title">
        {relative && `${relative} `}
        <span className={cn(relative && 'font-sans text-15 font-normal text-text-secondary')}>
          {formatThaiDay(date)}
        </span>
      </h2>
      <Card>
        {tasks.length === 0 ? (
          // Only today is shown without a task.
          <p className="px-5 py-4 text-text-secondary">วันนี้ไม่มีงาน</p>
        ) : (
          <ul className="divide-y px-[min(0.5rem,2vw)] py-1">
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} date={date} viewerId={viewerId} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

interface TaskRowProps extends SchedulePageProps {
  task: Task;
  /** The day it stands under, which is one of several for a longer Task. */
  date: string;
}

function TaskRow({ task, date, viewerId }: TaskRowProps) {
  const titleId = useId();
  const openedFrom = useThisSchedule();
  const days = lengthInDays(task);
  const people = task.isAllStaff
    ? 'ทุกคน'
    : task.assignees.map(({ id, name }) => (id === viewerId ? `${name} · ฉัน` : name)).join(', ');

  return (
    <li className="py-1">
      <div className="relative flex items-center gap-[min(0.75rem,2vw)] rounded-18 px-[min(0.75rem,3vw)] py-3 hover:bg-surface-soft motion-safe:transition-colors">
        {/* The words move under the time when enlarged text leaves them too little room beside it.
            The space around them stops growing on a narrow screen. */}
        <div className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1">
          <p className="w-16 shrink-0 text-15 font-medium text-brand-dark">
            {task.startTime ?? 'ทั้งวัน'}
            {task.endTime && (
              <span className="block text-14 font-normal text-text-secondary-on-soft">
                ถึง {task.endTime}
              </span>
            )}
          </p>
          <div className="min-w-0 flex-[1_1_7rem] text-15 wrap-anywhere">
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
            {task.location && <RowFact icon={MapPin}>{task.location}</RowFact>}
            {people && <RowFact icon={UsersRound}>{people}</RowFact>}
          </div>
        </div>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-brand-primary" />
        <Link
          to={`/tasks/${task.id}`}
          state={openedFrom}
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
