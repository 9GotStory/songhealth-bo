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
  type ScheduleFilters,
} from './schedule';
import { useOpenedFrom } from './schedule-address';
import { Day, type DayContext } from './schedule-day';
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

  const context: DayContext = { today, isNarrowed, viewerId };
  // A birthday that is still on its way may be all there is, so it is too soon to say that nothing is.
  const awaitsBirthdays = directory.isPending && showsBirthdays(filters) && shown.every(isFree);
  const loaded = awaitsBirthdays ? undefined : schedule.data;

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
            count={loaded && `พบ ${countOf(shown)}`}
            filters={place.choices}
            search={
              <SearchBox
                ref={searchRef}
                label="ค้นหางานในเดือนนี้"
                hint="ชื่องาน สถานที่ หรือชื่อคน"
                value={filters.search}
                onChange={place.searchFor}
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
          {!loaded && !schedule.isError && <ListSkeleton label="กำลังโหลดตารางงาน" />}
          {loaded && (
            <>
              {loaded.isCut && <CutNotice tasks={loaded.tasks} />}
              {directory.isError && !directory.data && showsBirthdays(filters) && (
                <div className="mb-6">
                  <LoadError
                    title="โหลดวันเกิดไม่สำเร็จ"
                    retryLabel="โหลดวันเกิดอีกครั้ง"
                    onRetry={() => void directory.refetch()}
                  >
                    รายการด้านล่างมีเฉพาะงาน {failureAdvice(directory.error)}
                  </LoadError>
                </div>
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
                shown.map((day) => <Day key={day.date} day={day} {...context} />)
              ) : (
                <Month month={month} days={days} filters={filters} {...context} />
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

interface MonthProps extends DayContext {
  month: string;
  days: ScheduleDay[];
  filters: ScheduleFilters;
}

function Month({ month, days, filters, ...context }: MonthProps) {
  const { today, isNarrowed } = context;
  const isThisMonth = month === monthOf(today);
  const hasPassed = ({ date }: ScheduleDay) => isThisMonth && date < today;
  // Today stands on top even when nothing is on. Any other day needs a reason to be there.
  const shown = days.filter((day) => !hasPassed(day) && (!isFree(day) || day.date === today));
  const past = days.filter((day) => hasPassed(day) && !isFree(day));
  const renderDay = (day: ScheduleDay) => <Day key={day.date} day={day} {...context} />;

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
          <Disclosure
            // Whoever folded it by hand did so for the filters before, and what is found now must be seen.
            key={Object.values(filters).join('|')}
            summary={`วันที่ผ่านมาในเดือนนี้ (${countOf(past)})`}
            open={isNarrowed}
          >
            {past.map(renderDay)}
          </Disclosure>
        </div>
      )}
    </>
  );
}
