import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { OptionalMark } from '@/components/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DEPARTMENTS, STAFF, type SampleStaff } from './sample-data';
import { nameOf, staffOf } from './sample-tasks';

const placeOf = ({ department }: SampleStaff) =>
  DEPARTMENTS.findIndex((known) => known === department);

// In the order of the directory: by department, whoever belongs to none first, then by code.
const CHOICES = STAFF.filter(({ status }) => status === 'active').toSorted(
  (one, other) => placeOf(one) - placeOf(other) || one.code.localeCompare(other.code),
);

export interface Assigned {
  isForEveryone: boolean;
  /** Staff codes, in the order the task shows them. */
  assignees: string[];
}

interface AssigneesFieldProps {
  value: Assigned;
  onChange: (value: Assigned) => void;
}

/** Everyone, or a list of Staff in an order of its own. */
export function AssigneesField({
  value: { isForEveryone, assignees },
  onChange,
}: AssigneesFieldProps) {
  const [moved, setMoved] = useState('');
  const fieldRef = useRef<HTMLFieldSetElement>(null);

  const setAssignees = (next: string[]) => onChange({ isForEveryone, assignees: next });

  return (
    <fieldset ref={fieldRef} tabIndex={-1} className="min-w-0">
      <legend className="font-medium text-brand-dark">
        ผู้รับผิดชอบ
        <OptionalMark />
      </legend>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {[
          { label: 'เลือกจากรายชื่อ', everyone: false },
          { label: 'ทุกคน', everyone: true },
        ].map(({ label, everyone }) => (
          <label
            key={label}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 pr-2"
          >
            <input
              type="radio"
              name="assignedTo"
              checked={isForEveryone === everyone}
              onChange={() => onChange({ isForEveryone: everyone, assignees })}
              className="size-5 shrink-0 cursor-pointer accent-brand-dark"
            />
            {label}
          </label>
        ))}
      </div>
      {!isForEveryone && (
        <>
          {assignees.length > 0 && (
            <div className="my-3 rounded-18 bg-surface-soft px-4 py-2">
              <p className="text-14 text-text-secondary-on-soft">เลือกแล้ว แสดงในงานตามลำดับนี้</p>
              <ol aria-label="ผู้รับผิดชอบที่เลือก" className="divide-y">
                {assignees.map((code, index) => (
                  <ChosenRow
                    key={code}
                    code={code}
                    index={index}
                    count={assignees.length}
                    onMove={(to) => {
                      setAssignees(assignees.toSpliced(index, 1).toSpliced(to, 0, code));
                      setMoved(`${nameOf(code)} อยู่ลำดับที่ ${to + 1} จาก ${assignees.length}`);
                    }}
                    onRemove={() => {
                      setAssignees(assignees.toSpliced(index, 1));
                      setMoved(`เอา ${nameOf(code)} ออกแล้ว`);
                      // The row takes its button with it.
                      fieldRef.current?.focus();
                    }}
                  />
                ))}
              </ol>
            </div>
          )}
          <p role="status" className="sr-only">
            {moved}
          </p>
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {CHOICES.map(({ code, department }) => (
              <li key={code}>
                <label className="flex min-h-12 cursor-pointer items-start gap-3 py-2">
                  <input
                    type="checkbox"
                    checked={assignees.includes(code)}
                    onChange={(event) =>
                      setAssignees(
                        event.target.checked
                          ? [...assignees, code]
                          : assignees.filter((other) => other !== code),
                      )
                    }
                    className="mt-1 size-5 shrink-0 cursor-pointer accent-brand-dark"
                  />
                  <span className="min-w-0 wrap-anywhere">
                    {nameOf(code)}{' '}
                    <span className="block text-14 text-text-secondary">
                      {department ?? 'ไม่สังกัดกลุ่มงาน'}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}

interface ChosenRowProps {
  code: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}

function ChosenRow({ code, index, count, onMove, onRemove }: ChosenRowProps) {
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);
  const name = nameOf(code);

  // Moving a row can take focus from its button, and at either end that button can no longer be used.
  const move = (to: number, pressed: typeof upRef, other: typeof upRef) => {
    flushSync(() => onMove(to));
    (to === 0 || to === count - 1 ? other : pressed).current?.focus();
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-2 py-1">
      <div className="flex min-w-0 flex-[1_1_10rem] flex-wrap items-center gap-x-2">
        <span className="text-text-secondary-on-soft">{index + 1}.</span>
        <p className="min-w-0 font-medium wrap-anywhere">{name}</p>
        {staffOf(code)?.status === 'inactive' && <Badge variant="closed">ไม่ปฏิบัติงาน</Badge>}
      </div>
      <div className="flex">
        <Button
          ref={upRef}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`เลื่อน ${name} ขึ้น`}
          disabled={index === 0}
          onClick={() => move(index - 1, upRef, downRef)}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          ref={downRef}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`เลื่อน ${name} ลง`}
          disabled={index === count - 1}
          onClick={() => move(index + 1, downRef, upRef)}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`เอา ${name} ออก`}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
