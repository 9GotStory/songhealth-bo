import { CalendarDays } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { MonthCalendar } from '@/components/month-calendar';
import { MonthPicker } from '@/components/month-picker';
import { Button } from '@/components/ui/button';
import { controlClass } from '@/components/ui/input';
import { monthOf } from '@/lib/calendar-date';
import { formatThaiDay } from '@/lib/thai-date';
import { cn } from '@/lib/utils';

interface DateFieldProps {
  label: string;
  name: string;
  /** As `2026-12-28`, or empty while none is chosen. */
  value: string;
  onChange: (date: string) => void;
  today: string;
  /** Where the calendar opens while no date is chosen, instead of this month. */
  near?: string;
  hint?: string;
  error?: string;
  /** Marks the field as one that may stay empty, and lets the date be taken out again. */
  optional?: boolean;
}

/**
 * A date chosen from the system's own calendar, so every device shows the Buddhist Era. The browser's
 * date field would follow the device instead. The calendar opens in the page, under the button.
 */
export function DateField({
  label,
  name,
  value,
  onChange,
  today,
  near,
  hint,
  error,
  optional,
}: DateFieldProps) {
  /** The month in sight, while the calendar is open. */
  const [month, setMonth] = useState<string>();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const shown = value ? formatThaiDay(value) : 'ยังไม่เลือก';

  const choose = (date: string) => {
    onChange(date);
    setMonth(undefined);
    // What was pressed is about to go.
    buttonRef.current?.focus();
  };

  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape' && month) {
          event.stopPropagation();
          setMonth(undefined);
          buttonRef.current?.focus();
        }
      }}
    >
      <FormField label={label} hint={hint} error={error} optional={optional}>
        {({ id, 'aria-describedby': describedBy }) => (
          <>
            <button
              ref={buttonRef}
              id={id}
              type="button"
              name={name}
              // The label alone would hide the date from a screen reader.
              aria-label={`${label} ${shown}`}
              aria-describedby={describedBy}
              aria-expanded={month !== undefined}
              aria-controls={month ? panelId : undefined}
              className={cn(
                controlClass,
                'flex cursor-pointer items-center justify-between gap-2 px-[min(1rem,5vw)] py-2 text-left',
                !value && 'text-text-secondary',
                error && 'border-status-error',
              )}
              onClick={() => setMonth(month ? undefined : monthOf(value || near || today))}
            >
              <span className="min-w-0 wrap-anywhere">{shown}</span>
              <CalendarDays aria-hidden="true" className="size-5 shrink-0 text-brand-dark" />
            </button>
            {month && (
              // On a phone it reaches past the text of the form, so that a day stays wide enough to press.
              <div
                id={panelId}
                className="-mx-4.5 mt-2 rounded-18 border border-border-input py-2 sm:mx-0 sm:max-w-md sm:px-2"
              >
                <MonthPicker month={month} onChange={setMonth} />
                <MonthCalendar month={month} today={today} selected={value} onSelect={choose} />
              </div>
            )}
          </>
        )}
      </FormField>
      {optional && value && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 -ml-[min(1rem,5vw)]"
          onClick={() => choose('')}
        >
          ล้าง{label}
        </Button>
      )}
    </div>
  );
}
