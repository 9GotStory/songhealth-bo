import { CalendarDays } from 'lucide-react';
import { useId, useRef, useState, type RefObject } from 'react';
import { MonthCalendar } from '@/components/month-calendar';
import { MonthPicker } from '@/components/month-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { monthOf } from '@/lib/calendar-date';
import { cn } from '@/lib/utils';

interface ScheduleNavigatorProps {
  month: string;
  /** The only day shown, when one was chosen. */
  day?: string;
  today: string;
  onMonth: (month: string) => void;
  onDay: (date: string) => void;
  noteOf: (date: string) => string | undefined;
  /** The list of months, where focus goes when a button that led elsewhere has gone. */
  monthRef: RefObject<HTMLSelectElement | null>;
}

/** Moves the Schedule to another month or day. The calendar is folded until the screen has room beside the list. */
export function ScheduleNavigator({
  month,
  day,
  today,
  onMonth,
  onDay,
  noteOf,
  monthRef,
}: ScheduleNavigatorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const calendarId = useId();
  const isAway = month !== monthOf(today) || (day !== undefined && day !== today);

  const close = () => {
    // On a wide screen the button is hidden, so focus stays on the day.
    buttonRef.current?.focus();
    setIsOpen(false);
  };

  return (
    <div
      className="flex flex-col gap-2 xl:col-start-2 xl:row-start-1"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isOpen) {
          // Or the filters would fold as well.
          event.stopPropagation();
          close();
        }
      }}
    >
      <MonthPicker ref={monthRef} month={month} onChange={onMonth} />
      {/* Under the calendar on a wide screen, or its button would push away the day just pressed. */}
      <div className="flex flex-wrap gap-2 xl:order-last">
        <Button
          ref={buttonRef}
          variant="ghost"
          size="sm"
          aria-expanded={isOpen}
          aria-controls={calendarId}
          className={cn('xl:hidden', isOpen && 'bg-surface-soft')}
          onClick={(event) => {
            setIsOpen(!isOpen);
            // Safari leaves focus where it was when a button is pressed.
            event.currentTarget.focus();
          }}
        >
          <CalendarDays aria-hidden="true" />
          เลือกวันจากปฏิทิน
        </Button>
        {isAway && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onMonth(monthOf(today));
              // This button is about to go.
              monthRef.current?.focus();
            }}
          >
            กลับไปวันนี้
          </Button>
        )}
      </div>
      <Card id={calendarId} className={cn('py-1 sm:p-4 xl:p-2', !isOpen && 'max-xl:hidden')}>
        <MonthCalendar
          month={month}
          today={today}
          selected={day}
          noteOf={noteOf}
          onSelect={(date) => {
            onDay(date);
            close();
          }}
        />
        <p className="px-3 pt-1 pb-2 text-14 text-text-secondary">จุดใต้วันที่คือวันที่มีงาน กรอบคือวันนี้</p>
      </Card>
    </div>
  );
}
