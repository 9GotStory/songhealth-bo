import type { ScheduledTask } from '@shared/schemas/tasks';
import { Cake, ChevronRight, MapPin, Paperclip, UsersRound, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { addDays, daysBetween } from '@/lib/calendar-date';
import { formatThaiDate, formatThaiDay, formatThaiShortRange } from '@/lib/thai-date';
import { cn } from '@/lib/utils';
import { lengthInDays, type ScheduleDay } from './schedule';
import { useOpenedFrom } from './schedule-address';
import { TaskStatusBadge } from './task-status-badge';

/** What every day is shown by. */
export interface DayContext {
  today: string;
  /** Whether a search or a filter may have left something out. */
  isNarrowed: boolean;
  /** The Staff who is looking, to mark their own name. */
  viewerId: number;
}

interface DayProps extends DayContext {
  day: ScheduleDay;
}

/** One day of the Schedule with everything on it. */
export function Day({ day: { date, tasks, birthdays }, today, isNarrowed, viewerId }: DayProps) {
  const headingId = useId();
  const relative = date === today ? 'วันนี้' : date === addDays(today, 1) ? 'พรุ่งนี้' : undefined;

  return (
    <section aria-labelledby={headingId} className="mt-6 first-of-type:mt-4">
      <h2 id={headingId} className="mb-2 text-row-title">
        {relative && `${relative} `}
        <span className={cn(relative && 'font-sans text-15 font-normal text-text-secondary')}>
          {formatThaiDay(date)}
        </span>
      </h2>
      <Card>
        {tasks.length === 0 && (date === today || birthdays.length === 0) && (
          <p className="px-5 py-4 text-text-secondary">
            {date === today ? 'วันนี้ไม่มีงาน' : `ไม่มีงานในวันที่ ${formatThaiDate(date)}`}
            {isNarrowed && 'ที่ตรงกับตัวกรอง'}
          </p>
        )}
        {tasks.length + birthdays.length > 0 && (
          <ul
            className={cn(
              'divide-y px-[min(0.5rem,2vw)] py-1',
              tasks.length === 0 && date === today && 'border-t',
            )}
          >
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} date={date} viewerId={viewerId} />
            ))}
            {birthdays.map(({ id, name }) => (
              <BirthdayRow key={id} name={name} />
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

interface TaskRowProps extends Pick<DayContext, 'viewerId'> {
  task: ScheduledTask;
  /** The day it stands under, which is one of several for a longer Task. */
  date: string;
}

function TaskRow({ task, date, viewerId }: TaskRowProps) {
  const titleId = useId();
  const openedFrom = useOpenedFrom();
  const days = lengthInDays(task);
  const people = task.isAllStaff
    ? 'ทุกคน'
    : task.assignees.map(({ id, name }) => (id === viewerId ? `${name} · ฉัน` : name)).join(', ');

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
            {task.location && <RowFact icon={MapPin}>{task.location}</RowFact>}
            {people && <RowFact icon={UsersRound}>{people}</RowFact>}
            {task.attachmentCount > 0 && (
              <RowFact icon={Paperclip}>ไฟล์แนบ {task.attachmentCount} ไฟล์</RowFact>
            )}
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

function BirthdayRow({ name }: { name: string }) {
  return (
    <li className="flex px-[min(0.75rem,3vw)] py-4">
      <div className={rowClass}>
        <p className={timeClass}>วันเกิด</p>
        <div className={cn(wordsClass, 'flex items-start gap-2')}>
          <Cake aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-primary" />
          <h3 className="min-w-0 text-row-title">{name}</h3>
        </div>
      </div>
    </li>
  );
}
