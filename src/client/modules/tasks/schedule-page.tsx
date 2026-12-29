import type { MonthSchedule } from '@shared/schemas/tasks';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { Disclosure } from '@/components/disclosure';
import { ListFilters } from '@/components/list-filters';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { SearchBox } from '@/components/search-box';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { failureAdvice } from '@/lib/api';
import { monthOf } from '@/lib/calendar-date';
import { focusInPlace } from '@/lib/focus';
import { formatThaiMonth } from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { useThaiToday } from '@/lib/use-thai-today';
import { cn } from '@/lib/utils';
import { staffDirectoryQueryOptions } from '../staff';
import { monthScheduleQueryOptions } from './queries';
import {
  countOf,
  findBirthdays,
  findTasks,
  isFree,
  scheduleOf,
  showsBirthdays,
  type ScheduleDay,
} from './schedule';
import { useOpenedFrom } from './schedule-address';
import { Day } from './schedule-day';
import { ScheduleNavigator } from './schedule-navigator';
import { useSchedulePlace } from './use-schedule-place';

interface SchedulePageProps {
  /** The Staff who is looking, to mark their own name. */
  viewerId: number;
}

export function SchedulePage({ viewerId }: SchedulePageProps) {
  const today = useThaiToday();
  const { day: chosenDay, month, filters, isNarrowed, ...place } = useSchedulePlace(today);
  const openedFrom = useOpenedFrom();
  const saved = useJustSaved();
  const monthRef = useRef<HTMLSelectElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const schedule = useQuery(monthScheduleQueryOptions(month));
  // Birthdays come from the directory, which holds only those who work here and no year.
  const directory = useQuery(staffDirectoryQueryOptions);
  const days = scheduleOf(
    month,
    findTasks(schedule.data?.tasks ?? [], filters, viewerId),
    findBirthdays(directory.data ?? [], filters),
  );
  const shown = chosenDay ? days.filter(({ date }) => date === chosenDay) : days;
  const noteOf = (date: string) => {
    const count = days.find((day) => day.date === date)?.tasks.length;
    return count ? `มี ${count} งาน` : undefined;
  };

  const shared = { today, isNarrowed, viewerId };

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
      {saved && <Notice ref={focusInPlace} tone="success" title={saved} />}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start xl:gap-x-8">
        <ScheduleNavigator
          month={month}
          day={chosenDay}
          today={today}
          onMonth={place.showMonth}
          onDay={place.showDay}
          noteOf={noteOf}
          monthRef={monthRef}
        />
        <div className="mt-4 min-w-0 xl:col-start-1 xl:row-start-1 xl:mt-0">
          <ListFilters
            count={schedule.data && `พบ ${countOf(shown)}`}
            filters={place.choices}
            search={
              <SearchBox
                ref={searchRef}
                label="ค้นหางานในเดือนนี้"
                hint="ชื่องาน สถานที่ หรือชื่อคน"
                value={filters.search}
                onChange={place.search}
              />
            }
          />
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
            <>
              {schedule.data.isCut && <CutNotice tasks={schedule.data.tasks} />}
              {directory.isError && !directory.data && showsBirthdays(filters) && (
                <Notice tone="attention" title="โหลดวันเกิดไม่สำเร็จ">
                  รายการด้านล่างมีเฉพาะงาน เปิดหน้านี้อีกครั้งเพื่อดูวันเกิด
                </Notice>
              )}
              {chosenDay && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    place.showMonth(month);
                    // This button is about to go.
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
                          place.clearFilters();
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
                shown.map((day) => <Day key={day.date} day={day} {...shared} />)
              ) : (
                <Month month={month} days={days} {...shared} />
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function CutNotice({ tasks }: Pick<MonthSchedule, 'tasks'>) {
  return (
    <Notice tone="attention" title="เดือนนี้มีงานมากจนแสดงไม่ครบ">
      แสดง {tasks.length} งานแรกของเดือน งานที่เหลือไม่อยู่ในรายการ และค้นหาหรือกรองไม่พบ
    </Notice>
  );
}

interface MonthProps extends SchedulePageProps {
  month: string;
  days: ScheduleDay[];
  today: string;
  isNarrowed: boolean;
}

function Month({ month, days, today, isNarrowed, viewerId }: MonthProps) {
  const isThisMonth = month === monthOf(today);
  const hasPassed = ({ date }: ScheduleDay) => isThisMonth && date < today;
  // Today stands on top even when nothing is on. Any other day needs a reason to be there.
  const shown = days.filter((day) => !hasPassed(day) && (!isFree(day) || day.date === today));
  const past = days.filter((day) => hasPassed(day) && !isFree(day));
  const renderDay = (day: ScheduleDay) => (
    <Day key={day.date} day={day} today={today} isNarrowed={isNarrowed} viewerId={viewerId} />
  );

  return (
    <>
      {shown.map(renderDay)}
      {shown.length === 0 && (
        <EmptyState title={`ไม่มีรายการในเดือน${formatThaiMonth(month)}`}>
          เลือกเดือนอื่น หรือกดเพิ่มงานเพื่อลงงานในเดือนนี้
        </EmptyState>
      )}
      {past.length > 0 && (
        <div className="mt-6">
          <Disclosure summary={`วันที่ผ่านมาในเดือนนี้ (${countOf(past)})`} open={isNarrowed}>
            {past.map(renderDay)}
          </Disclosure>
        </div>
      )}
    </>
  );
}
