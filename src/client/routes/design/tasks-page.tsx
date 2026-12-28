import { MapPin, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ChoiceChips } from '@/components/choice-chips';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { SCHEDULE, type SampleEntry } from './sample-data';

const VIEWS = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'task', label: 'งาน' },
  { value: 'leave', label: 'วันลา' },
  { value: 'mine', label: 'งานของฉัน' },
] as const;

type View = (typeof VIEWS)[number]['value'];

export function TasksPage() {
  const [view, setView] = useState<View>('all');
  const days = SCHEDULE.map((day) => ({
    ...day,
    entries: day.entries.filter(
      (entry) => view === 'all' || (view === 'mine' ? entry.mine : entry.kind === view),
    ),
  })).filter((day) => day.entries.length > 0);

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
      <ChoiceChips label="แสดง" name="view" value={view} choices={VIEWS} onChange={setView} />
      {days.length === 0 && (
        <div className="mt-6">
          <EmptyState title="ไม่มีรายการในช่วงนี้">เลือกแสดงทั้งหมดเพื่อดูรายการอื่น</EmptyState>
        </div>
      )}
      {days.map((day) => (
        <section key={day.date} className="mt-6">
          <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-row-title">
            {day.relative}
            <span className="font-sans text-15 font-normal text-text-secondary">{day.date}</span>
          </h2>
          <Card>
            <ul className="divide-y px-5 py-1 sm:px-7">
              {day.entries.map((entry) => (
                <Entry key={entry.id} entry={entry} />
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </>
  );
}

function Entry({ entry }: { entry: SampleEntry }) {
  return (
    <li className="flex gap-4 py-4">
      <p className="w-16 shrink-0 text-15 font-medium text-brand-dark">
        {entry.time?.from ?? 'ทั้งวัน'}
        {entry.time?.to && (
          <span className="block text-14 font-normal text-text-secondary">ถึง {entry.time.to}</span>
        )}
      </p>
      <div className="min-w-0 flex-1 text-15 wrap-anywhere">
        <h3 className={cn('text-row-title', entry.cancelled && 'line-through')}>{entry.title}</h3>
        {entry.place && (
          <p className="mt-1 flex gap-2">
            <MapPin aria-hidden="true" className="mt-1 size-4 shrink-0 text-brand-primary" />
            {entry.place}
          </p>
        )}
        {entry.people && (
          <p className="mt-1 flex gap-2 text-text-secondary">
            {entry.kind === 'task' && (
              <UsersRound aria-hidden="true" className="mt-1 size-4 shrink-0 text-brand-primary" />
            )}
            {entry.people}
          </p>
        )}
        {entry.leaveConflict && (
          <Badge variant="attention" className="mt-2">
            งานชนวันลา
          </Badge>
        )}
        {entry.cancelled && (
          <Badge variant="closed" className="mt-2">
            ยกเลิก
          </Badge>
        )}
        {entry.kind === 'leave' && <Badge className="mt-2">ลา</Badge>}
      </div>
    </li>
  );
}
