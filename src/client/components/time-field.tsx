import { Clock } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { FormField } from '@/components/form-field';
import { Sheet } from '@/components/sheet';
import { Input } from '@/components/ui/input';
import { readClockTime } from '@/lib/clock-time';
import { closeAfterChoice } from '@/lib/close-after-choice';
import { useOpenSheet } from '@/lib/use-open-layer';
import { cn } from '@/lib/utils';

/** Every half hour of a day, from `00:00` to `23:30`. */
const TIMES = Array.from(
  { length: 48 },
  (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`,
);

const START_OF_WORK = '08:00';

/** Two hours, which is a row of the list unless the letters are very large. */
const ROW = 4;

const STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -ROW,
  ArrowDown: ROW,
};

interface TimeFieldProps {
  label: string;
  name: string;
  /** As it was typed. It becomes `09:30` on leaving the field, unless it is no time. */
  value: string;
  onChange: (time: string) => void;
  /** What was typed as the time that this one comes after. The list opens there while this is empty. */
  after?: string;
  hint: string;
  error?: string;
  /** Holds back the sheet, while what is in the form is being saved. */
  disabled?: boolean;
}

/**
 * A time of day in 24 hours, typed or chosen from a list of every half hour. The browser's time field
 * would follow the device, which may have 12 hours. No field of this kind is required.
 */
export function TimeField({
  label,
  name,
  value,
  onChange,
  after,
  hint,
  error,
  disabled,
}: TimeFieldProps) {
  const sheet = useOpenSheet();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const title = `เลือก${label}`;

  return (
    <div>
      <FormField label={label} hint={hint} error={error} optional>
        {(control) => (
          <div className="relative">
            <Input
              {...control}
              name={name}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              onBlur={() => onChange(readClockTime(value) ?? value)}
              // Digits alone are enough, so a phone can show its number keys.
              inputMode="numeric"
              autoComplete="off"
              // These stop growing on a narrow screen, or large letters would hide the time.
              className="pr-[min(3.5rem,20vw)] pl-[min(1rem,5vw)] tabular-nums"
            />
            <button
              ref={buttonRef}
              type="button"
              disabled={disabled}
              aria-label={`${title}จากรายการ`}
              aria-haspopup="dialog"
              className="absolute inset-y-0 right-0 flex w-[min(3.25rem,20vw)] cursor-pointer items-center justify-center rounded-14 text-brand-dark -outline-offset-3 hover:bg-surface-soft disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-secondary motion-safe:transition-colors"
              onClick={sheet.open}
            >
              <Clock aria-hidden="true" className="size-5" />
            </button>
          </div>
        )}
      </FormField>
      {sheet.isOpen && (
        <TimeSheet
          title={title}
          value={readClockTime(value)}
          after={readClockTime(after ?? '')}
          openerRef={buttonRef}
          onChoose={onChange}
          onClose={sheet.close}
        />
      )}
    </div>
  );
}

/** The time in the list that is nearest to what the person is likely to want. */
function opensAt(value?: string, after?: string): string {
  const found = value
    ? TIMES.findLast((time) => time <= value)
    : after
      ? (TIMES.find((time) => time > after) ?? TIMES.at(-1))
      : undefined;
  return found ?? START_OF_WORK;
}

interface TimeSheetProps {
  title: string;
  value?: string;
  after?: string;
  openerRef: RefObject<HTMLButtonElement | null>;
  onChoose: (time: string) => void;
  onClose: () => void;
}

/** The list of times. Tab reaches one of them, and the arrow keys the others. */
function TimeSheet({ title, value, after, openerRef, onChoose, onClose }: TimeSheetProps) {
  const [reached, setReached] = useState(() => opensAt(value, after));
  const sheetRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const focus = (time?: string) => {
    const option = listRef.current?.querySelector<HTMLElement>(`[data-time="${time}"]`);
    option?.focus();
    return option;
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    const isEdge = event.key === 'Home' || event.key === 'End';
    if (!step && !isEdge) {
      return;
    }
    // Or the list would scroll by itself as well.
    event.preventDefault();
    focus(
      isEdge
        ? TIMES.at(event.key === 'Home' ? 0 : -1)
        : TIMES[TIMES.indexOf(reached) + (step ?? 0)],
    );
  };

  return (
    <Sheet
      ref={sheetRef}
      title={title}
      openerRef={openerRef}
      onOpen={() => {
        const option = focus(reached);
        if (option && listRef.current) {
          // At the top of the list, or what comes later would be out of sight.
          listRef.current.scrollTop = option.offsetTop;
        }
      }}
      onClose={onClose}
    >
      <div
        ref={listRef}
        role="listbox"
        aria-label={title}
        // Half a row is left in sight at the end, which tells that there is more.
        className="relative grid max-h-[min(22.5rem,55dvh)] grid-cols-2 gap-1 overflow-y-auto overscroll-contain min-[15rem]:grid-cols-4"
        onKeyDown={handleKeyDown}
      >
        {TIMES.map((time) => (
          <button
            key={time}
            type="button"
            role="option"
            aria-selected={time === value}
            data-time={time}
            tabIndex={time === reached ? 0 : -1}
            className={cn(
              'flex min-h-11 cursor-pointer items-center justify-center rounded-14 tabular-nums -outline-offset-3 hover:bg-surface-soft motion-safe:transition-colors',
              time === value &&
                'bg-brand-dark font-semibold text-surface-base hover:bg-brand-primary forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]',
            )}
            onFocus={() => setReached(time)}
            onClick={() => {
              onChoose(time);
              closeAfterChoice(sheetRef);
            }}
          >
            {time}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
