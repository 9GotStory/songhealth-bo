import { CalendarDays } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';
import { FormField } from '@/components/form-field';
import { MonthCalendar } from '@/components/month-calendar';
import { MonthPicker } from '@/components/month-picker';
import { Sheet } from '@/components/sheet';
import { Button } from '@/components/ui/button';
import { controlClass } from '@/components/ui/input';
import { monthOf } from '@/lib/calendar-date';
import { closeAfterChoice } from '@/lib/close-after-choice';
import { formatThaiDay } from '@/lib/thai-date';
import { useOpenSheet } from '@/lib/use-open-layer';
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
  /** Holds back the sheet, while what is in the form is being saved. */
  disabled?: boolean;
  /** Marks the field as one that may stay empty, and lets the date be taken out again. */
  optional?: boolean;
}

/**
 * A date chosen from the system's own calendar, so every device shows the Buddhist Era. The browser's
 * date field would follow the device instead. The calendar opens in a sheet over the page.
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
  disabled,
  optional,
}: DateFieldProps) {
  const sheet = useOpenSheet();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const shown = value ? formatThaiDay(value) : 'ยังไม่เลือก';

  return (
    <div>
      <FormField label={label} hint={hint} error={error} optional={optional}>
        {({ id, 'aria-describedby': describedBy }) => (
          <button
            ref={buttonRef}
            id={id}
            type="button"
            name={name}
            disabled={disabled}
            // The label alone would hide the date from a screen reader.
            aria-label={`${label} ${shown}`}
            aria-describedby={describedBy}
            aria-haspopup="dialog"
            className={cn(
              controlClass,
              'flex cursor-pointer items-center justify-between disabled:cursor-not-allowed gap-2 px-[min(1rem,5vw)] py-2 text-left',
              !value && 'text-text-secondary',
              error && 'border-status-error',
            )}
            onClick={sheet.open}
          >
            <span className="min-w-0 wrap-anywhere">{shown}</span>
            <CalendarDays aria-hidden="true" className="size-5 shrink-0 text-brand-dark" />
          </button>
        )}
      </FormField>
      {optional && value && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 -ml-[min(1rem,5vw)]"
          onClick={() => {
            onChange('');
            // This button is about to go.
            buttonRef.current?.focus();
          }}
        >
          ล้าง{label}
        </Button>
      )}
      {sheet.isOpen && (
        <DateSheet
          title={`เลือก${label}`}
          value={value}
          opensAt={value || near || today}
          today={today}
          openerRef={buttonRef}
          onChoose={onChange}
          onClose={sheet.close}
        />
      )}
    </div>
  );
}

interface DateSheetProps {
  title: string;
  value: string;
  opensAt: string;
  today: string;
  openerRef: RefObject<HTMLButtonElement | null>;
  onChoose: (date: string) => void;
  onClose: () => void;
}

function DateSheet({ title, value, opensAt, today, openerRef, onChoose, onClose }: DateSheetProps) {
  const [month, setMonth] = useState(monthOf(opensAt));
  const sheetRef = useRef<HTMLDialogElement>(null);
  const dayRef = useRef<HTMLButtonElement>(null);

  return (
    <Sheet
      ref={sheetRef}
      title={title}
      openerRef={openerRef}
      onOpen={() => dayRef.current?.focus()}
      onClose={onClose}
    >
      <MonthPicker month={month} onChange={setMonth} />
      <MonthCalendar
        month={month}
        today={today}
        selected={value}
        dayRef={dayRef}
        onSelect={(date) => {
          onChoose(date);
          closeAfterChoice(sheetRef);
        }}
      />
    </Sheet>
  );
}
