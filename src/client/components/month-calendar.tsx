import { useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { addDays, datesOf, monthOf, weekdayOf } from '@/lib/calendar-date';
import { formatThaiDay, formatThaiMonth, THAI_WEEKDAYS } from '@/lib/thai-date';
import { cn } from '@/lib/utils';

interface MonthCalendarProps {
  /** The month shown, as `2026-12`. */
  month: string;
  today: string;
  selected?: string;
  onSelect: (date: string) => void;
  /** What a day holds, in words, such as `มี 2 งาน`. Such a day has a dot under its number. */
  noteOf?: (date: string) => string | undefined;
  /** The day that Tab reaches: the selected one, or today, or the first of the month. */
  dayRef?: Ref<HTMLButtonElement>;
}

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** One month to choose a day from. Tab reaches one day, and the arrow keys the others. */
export function MonthCalendar({
  month,
  today,
  selected,
  onSelect,
  noteOf,
  dayRef,
}: MonthCalendarProps) {
  const [reached, setReached] = useState<string>();
  const gridRef = useRef<HTMLTableElement>(null);

  const dates = datesOf(month);
  const tabStop =
    [reached, selected, today].find((date) => date && monthOf(date) === month) ?? dates[0];
  const cells = [...Array<undefined>(weekdayOf(`${month}-01`)).fill(undefined), ...dates];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => cells[week * 7 + weekday]),
  );

  const moveFocus = (event: KeyboardEvent, from: string) => {
    const step = STEPS[event.key];
    const to =
      event.key === 'Home'
        ? dates[0]
        : event.key === 'End'
          ? dates.at(-1)
          : step && addDays(from, step);
    if (!to) {
      return;
    }
    // Or the page would scroll as well.
    event.preventDefault();
    if (monthOf(to) === month) {
      setReached(to);
      gridRef.current?.querySelector<HTMLElement>(`[data-date="${to}"]`)?.focus();
    }
  };

  return (
    <table
      ref={gridRef}
      role="grid"
      aria-label={formatThaiMonth(month)}
      className="w-full table-fixed text-center"
    >
      <thead>
        <tr>
          {THAI_WEEKDAYS.map(({ name, short }) => (
            <th
              key={name}
              scope="col"
              abbr={name}
              className="py-1 text-13 font-medium text-text-secondary"
            >
              {short}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, index) => (
          <tr key={index}>
            {week.map((date, weekday) => {
              if (!date) {
                return <td key={weekday} />;
              }
              const note = noteOf?.(date);
              const isSelected = date === selected;
              const isToday = date === today;
              return (
                <td key={weekday} role="gridcell" aria-selected={isSelected} className="p-0">
                  <button
                    ref={date === tabStop ? dayRef : undefined}
                    type="button"
                    data-date={date}
                    tabIndex={date === tabStop ? 0 : -1}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={[formatThaiDay(date), note].filter(Boolean).join(' ')}
                    className={cn(
                      'relative flex min-h-11 w-full cursor-pointer items-center justify-center rounded-14 border-2 border-transparent text-15 text-text-primary -outline-offset-1 hover:bg-surface-soft motion-safe:transition-colors',
                      isToday && 'border-brand-primary font-semibold',
                      isSelected &&
                        'bg-brand-dark font-semibold text-surface-base hover:bg-brand-primary forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]',
                    )}
                    onFocus={() => setReached(date)}
                    onKeyDown={(event) => moveFocus(event, date)}
                    onClick={() => onSelect(date)}
                  >
                    {Number(date.slice(8))}
                    {note && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1 size-1.5 rounded-pill bg-current"
                      />
                    )}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
