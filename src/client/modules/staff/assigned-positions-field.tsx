import { STAFF_TEXT_MAX_LENGTH } from '@shared/schemas/staff';
import { Plus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { FormField, OptionalMark } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { assignedInputName, type AssignedRows } from './assigned-positions';

interface AssignedPositionsFieldProps {
  value: AssignedRows;
  onChange: (value: AssignedRows) => void;
  /** The id of the `datalist` that suggests positions. */
  suggestions: string;
  errorOf: (inputName: string) => string | undefined;
}

export function AssignedPositionsField({
  value: { rows, mainKey },
  onChange,
  suggestions,
  errorOf,
}: AssignedPositionsFieldProps) {
  const addRef = useRef<HTMLButtonElement>(null);
  const addedKey = useRef<number>(null);

  return (
    <fieldset className="min-w-0">
      <legend className="font-medium text-brand-dark">
        ตำแหน่งที่ได้รับมอบหมาย
        <OptionalMark />
      </legend>
      {rows.length > 1 && (
        <p className="text-14 text-text-secondary">
          จุดที่แสดงได้ตำแหน่งเดียว เช่น รายชื่อบุคลากร จะแสดงตำแหน่งหลัก
        </p>
      )}
      <ul className="divide-y">
        {rows.map(({ key, title }, index) => (
          <li key={key} className="py-3 first:pt-2">
            <FormField label={`ตำแหน่งที่ ${index + 1}`} error={errorOf(assignedInputName(key))}>
              {(control) => (
                <Input
                  {...control}
                  ref={(element) => {
                    if (element && addedKey.current === key) {
                      addedKey.current = null;
                      element.focus();
                    }
                  }}
                  name={assignedInputName(key)}
                  list={suggestions}
                  value={title}
                  onChange={(event) =>
                    onChange({
                      rows: rows.with(index, { key, title: event.target.value }),
                      mainKey,
                    })
                  }
                  maxLength={STAFF_TEXT_MAX_LENGTH}
                  autoComplete="off"
                />
              )}
            </FormField>
            <div className="mt-1 flex flex-wrap items-center gap-x-4">
              {rows.length > 1 && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 pr-2">
                  <input
                    type="radio"
                    name="mainPosition"
                    checked={key === mainKey}
                    onChange={() => onChange({ rows, mainKey: key })}
                    className="size-5 cursor-pointer accent-brand-dark"
                  />
                  <span>
                    ตำแหน่งหลัก <span className="sr-only">คือตำแหน่งที่ {index + 1}</span>
                  </span>
                </label>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-mr-[min(1rem,5vw)] ml-auto"
                onClick={() => {
                  const left = rows.toSpliced(index, 1);
                  onChange({
                    rows: left,
                    mainKey: key === mainKey ? (left[0]?.key ?? 0) : mainKey,
                  });
                  addRef.current?.focus();
                }}
              >
                <Trash2 aria-hidden="true" />
                ลบตำแหน่งที่ {index + 1}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button
        ref={addRef}
        type="button"
        variant="secondary"
        size="sm"
        className="mt-2"
        onClick={() => {
          const key = Math.max(-1, ...rows.map((row) => row.key)) + 1;
          addedKey.current = key;
          onChange({
            rows: [...rows, { key, title: '' }],
            mainKey: rows.length === 0 ? key : mainKey,
          });
        }}
      >
        <Plus aria-hidden="true" />
        เพิ่มตำแหน่งที่ได้รับมอบหมาย
      </Button>
    </fieldset>
  );
}
