import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import type { Task } from '@shared/schemas/tasks';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FieldError, OptionalMark } from '@/components/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { STATUS_LABELS } from '../staff';

/** Everyone, or people in the order that the Task shows them. */
export type Assigned = Pick<Task, 'isAllStaff' | 'assignees'>;

type Person = Assigned['assignees'][number];

interface AssigneesFieldProps {
  /** The field's name in its form, where focus goes when something is wrong with it. */
  name: string;
  value: Assigned;
  onChange: (value: Assigned) => void;
  /** Those who work here, in the order of the Staff Directory. */
  staff: StaffDirectoryEntry[];
  error?: string;
}

/** Everyone, or a list of Staff in an order of its own. */
export function AssigneesField({
  name,
  value: { isAllStaff, assignees },
  onChange,
  staff,
  error,
}: AssigneesFieldProps) {
  const [announcement, setAnnouncement] = useState('');
  const fieldRef = useRef<HTMLFieldSetElement>(null);
  const errorId = useId();

  const setAssignees = (next: Person[]) => onChange({ isAllStaff, assignees: next });

  return (
    <fieldset
      ref={fieldRef}
      name={name}
      tabIndex={-1}
      aria-describedby={error && errorId}
      className="min-w-0"
    >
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
              checked={isAllStaff === everyone}
              onChange={() => onChange({ isAllStaff: everyone, assignees })}
              className="size-5 shrink-0 cursor-pointer accent-brand-dark"
            />
            {label}
          </label>
        ))}
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
      {!isAllStaff && (
        <>
          {assignees.length > 0 && (
            <div className="my-3 rounded-18 bg-surface-soft px-4 py-2">
              <p className="text-14 text-text-secondary-on-soft">เลือกแล้ว แสดงในงานตามลำดับนี้</p>
              <ol aria-label="ผู้รับผิดชอบที่เลือก" className="divide-y">
                {assignees.map((person, index) => (
                  <ChosenRow
                    key={person.id}
                    name={person.name}
                    hasLeft={!staff.some(({ id }) => id === person.id)}
                    index={index}
                    count={assignees.length}
                    onMove={(to) => {
                      setAssignees(assignees.toSpliced(index, 1).toSpliced(to, 0, person));
                      setAnnouncement(`${person.name} อยู่ลำดับที่ ${to + 1} จาก ${assignees.length}`);
                    }}
                    onRemove={() => {
                      setAssignees(assignees.toSpliced(index, 1));
                      setAnnouncement(`เอา ${person.name} ออกแล้ว`);
                      // The row takes its button with it.
                      fieldRef.current?.focus();
                    }}
                  />
                ))}
              </ol>
            </div>
          )}
          <p role="status" className="sr-only">
            {announcement}
          </p>
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {staff.map(({ id, name: staffName, department }) => (
              <li key={id}>
                <label className="flex min-h-12 cursor-pointer items-start gap-3 py-2">
                  <input
                    type="checkbox"
                    checked={assignees.some((person) => person.id === id)}
                    onChange={(event) =>
                      setAssignees(
                        event.target.checked
                          ? [...assignees, { id, name: staffName }]
                          : assignees.filter((person) => person.id !== id),
                      )
                    }
                    className="mt-1 size-5 shrink-0 cursor-pointer accent-brand-dark"
                  />
                  <span className="min-w-0 wrap-anywhere">
                    {staffName}{' '}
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
  name: string;
  /** No longer works here, so can be taken out and not chosen again. */
  hasLeft: boolean;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}

function ChosenRow({ name, hasLeft, index, count, onMove, onRemove }: ChosenRowProps) {
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);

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
        {hasLeft && <Badge variant="closed">{STATUS_LABELS.inactive}</Badge>}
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
