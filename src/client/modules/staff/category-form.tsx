import {
  CATEGORY_NAME_MAX_LENGTH,
  type Category,
  type CategoryChange,
} from '@shared/schemas/staff';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { ApiError, failureAdvice } from '@/lib/api';
import { CATEGORY_NOUNS } from './category-nouns';
import { useAddCategory, useChangeCategory, type CategoryType } from './queries';

interface CategoryFormProps {
  type: CategoryType;
  /** What is being edited, and the list it stands in. Without it the form adds a new one. */
  editing?: { category: Category; list: Category[] };
}

const TOP = 'top';
const OPEN = 'open';
const CLOSED = 'closed';

export function CategoryForm({ type, editing }: CategoryFormProps) {
  const noun = CATEGORY_NOUNS[type];
  const navigate = useNavigate();
  const add = useAddCategory(type);
  const change = useChangeCategory(type);
  const save = editing ? change : add;
  const nameRef = useRef<HTMLInputElement>(null);
  // Only what this person touched, so the rest follows the list when someone else changes it.
  const [edits, setEdits] = useState<CategoryChange>({});
  const [isNameMissing, setIsNameMissing] = useState(false);

  const isNameTaken = save.error instanceof ApiError && save.error.code === 'NAME_TAKEN';
  const nameError = isNameMissing
    ? `กรอกชื่อ${noun}`
    : isNameTaken
      ? `มี${noun}ชื่อนี้แล้ว ใช้ชื่ออื่น หรือแก้ไขรายการเดิม`
      : undefined;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const name = (edits.name ?? editing?.category.name ?? '').trim();
    setIsNameMissing(name === '');
    if (name === '') {
      save.reset();
      nameRef.current?.focus();
      return;
    }

    const answer = {
      onSuccess: (category: Category) =>
        void navigate(`/${type}`, { state: { saved: category.name } }),
      onError: (error: Error) => {
        if (error instanceof ApiError && error.code === 'NAME_TAKEN') {
          nameRef.current?.focus();
        }
      },
    };
    if (editing) {
      change.mutate(
        { id: editing.category.id, change: edits.name === undefined ? edits : { ...edits, name } },
        answer,
      );
    } else {
      add.mutate(name, answer);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="max-w-3xl">
      {(nameError ?? save.isError) && (
        <Notice tone="error" title={`ยังบันทึก${noun}ไม่ได้`} ref={nameError ? undefined : focusOnMount}>
          {nameError ? 'แก้ช่องที่มีข้อความสีแดง แล้วบันทึกอีกครั้ง' : failureAdvice(save.error)}
        </Notice>
      )}
      <Card className="space-y-6 p-5 sm:p-7">
        <FormField
          label={`ชื่อ${noun}`}
          hint={editing ? undefined : 'รายการใหม่อยู่ท้ายรายการ จัดลำดับได้หลังบันทึก'}
          error={nameError}
        >
          {(control) => (
            <Input
              {...control}
              ref={nameRef}
              name="name"
              value={edits.name ?? editing?.category.name ?? ''}
              onChange={(event) => setEdits({ ...edits, name: event.target.value })}
              required
              maxLength={CATEGORY_NAME_MAX_LENGTH}
              autoComplete="off"
            />
          )}
        </FormField>
        {editing && (
          <>
            <PlaceField
              {...editing}
              afterId={edits.afterId}
              onChange={(afterId) => setEdits({ ...edits, afterId })}
            />
            <FormField
              label="สถานะ"
              hint={`เมื่อปิดใช้ จะเลือก${noun}นี้ให้ใครเพิ่มไม่ได้ ส่วนบุคลากรที่อยู่ใน${noun}นี้แล้วยังแสดงชื่อเดิม`}
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  name="status"
                  className="sm:max-w-60"
                  value={(edits.isActive ?? editing.category.isActive) ? OPEN : CLOSED}
                  onChange={(event) =>
                    setEdits({ ...edits, isActive: event.target.value === OPEN })
                  }
                >
                  <option value={OPEN}>ใช้อยู่</option>
                  <option value={CLOSED}>ปิดใช้</option>
                </NativeSelect>
              )}
            </FormField>
          </>
        )}
        <div className="flex flex-col gap-3 border-t pt-6 sm:flex-row">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'กำลังบันทึก…' : `บันทึก${noun}`}
          </Button>
          <Button asChild variant="ghost">
            <Link to={`/${type}`}>{editing ? 'ยกเลิกการแก้ไข' : 'ยกเลิกการเพิ่ม'}</Link>
          </Button>
        </div>
      </Card>
    </form>
  );
}

const focusOnMount = (element: HTMLElement | null) => element?.focus();

interface PlaceFieldProps {
  category: Category;
  list: Category[];
  /** Where the person moved it, or `undefined` while it stays where it is. */
  afterId: number | null | undefined;
  onChange: (afterId: number | null) => void;
}

function PlaceField({ category, list, afterId, onChange }: PlaceFieldProps) {
  const others = list.filter(({ id }) => id !== category.id);
  const place = list.findIndex(({ id }) => id === category.id);
  const current = afterId === undefined ? list[place - 1]?.id : afterId;

  return (
    <FormField label="ลำดับในรายการ">
      {(control) => (
        <NativeSelect
          {...control}
          name="place"
          value={current ?? TOP}
          onChange={(event) =>
            onChange(event.target.value === TOP ? null : Number(event.target.value))
          }
        >
          <option value={TOP}>บนสุดของรายการ</option>
          {others.map(({ id, name }) => (
            <option key={id} value={id}>
              ต่อจาก {name}
            </option>
          ))}
        </NativeSelect>
      )}
    </FormField>
  );
}
