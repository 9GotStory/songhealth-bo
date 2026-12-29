import { changedTypeSchema, changeQuerySchema, type ChangedType } from '@shared/schemas/audit';
import { useRef } from 'react';
import { ClipboardDrawing } from '@/components/illustrations';
import { ListFilters } from '@/components/list-filters';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ListSkeleton } from '@/components/states';
import { Button } from '@/components/ui/button';
import { useAddressFilters } from '@/lib/use-address-filters';
import { ChangeList, HistoryLoadError, LOADING_LABEL } from './change-list';
import { ACTOR_LABELS, nameOf, TYPE_LABELS, type Names } from './describe-change';
import type { ChangeFilters } from './queries';
import { useHistory } from './use-history';

interface HistoryPageProps {
  /** False for a schedule manager who is not an admin. The API gives them what happened to Tasks alone. */
  readsEverything: boolean;
}

export function HistoryPage({ readsEverything }: HistoryPageProps) {
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const { params, filter, clear } = useAddressFilters();
  const types = readsEverything ? changedTypeSchema.options : TYPES_OF_TASKS;
  const filters = readFilters(params, types);
  const isFiltered = filters.type !== undefined || filters.actor !== undefined;
  const { loaded, names, error, retry } = useHistory(filters, { namesCategories: readsEverything });

  return (
    <>
      <PageHeader title="ประวัติการแก้ไข" lead="ดูได้อย่างเดียว ไม่มีใครแก้หรือลบได้" />
      {names && (isFiltered || loaded?.changes.length !== 0) && (
        <ListFilters
          ref={filterButtonRef}
          count={
            loaded &&
            (loaded.nextBefore === null
              ? `พบ ${loaded.changes.length} รายการ`
              : `แสดง ${loaded.changes.length} รายการล่าสุด`)
          }
          filters={[
            {
              label: 'ประเภทรายการ',
              value: filters.type ?? '',
              choices: [
                { value: '', label: 'ทุกประเภท' },
                ...types.map((type) => ({
                  value: type,
                  label: TYPE_LABELS[type],
                })),
              ],
              onChange: (value) => filter('type', value),
            },
            {
              label: 'ผู้ทำ',
              value: String(filters.actor ?? ''),
              choices: actorChoices(names, filters.actor),
              onChange: (value) => filter('actor', value),
            },
          ]}
        />
      )}
      {error ? (
        <HistoryLoadError error={error} onRetry={retry} />
      ) : !loaded ? (
        <ListSkeleton label={LOADING_LABEL} />
      ) : loaded.changes.length > 0 ? (
        // Another set of filters is another list, which nobody has gone on in yet.
        <ChangeList key={params.toString()} history={loaded} />
      ) : isFiltered ? (
        <EmptyState
          title="ไม่พบประวัติที่ตรงกับตัวกรอง"
          action={
            <Button
              variant="outline"
              onClick={() => {
                clear();
                filterButtonRef.current?.focus();
              }}
            >
              ล้างตัวกรอง
            </Button>
          }
        >
          ลองเลือกประเภทรายการหรือผู้ทำคนอื่น
        </EmptyState>
      ) : (
        <EmptyState title="ยังไม่มีประวัติการแก้ไข" drawing={<ClipboardDrawing />}>
          เมื่อมีคนเพิ่มหรือแก้ไขข้อมูล รายการจะแสดงที่นี่
        </EmptyState>
      )}
    </>
  );
}

/** The kinds of item that whoever looks after the Schedule may see. */
const TYPES_OF_TASKS: ChangedType[] = ['task'];

/** What makes no sense in the address, or is not for this person, filters nothing. */
function readFilters(params: URLSearchParams, types: ChangedType[]): ChangeFilters {
  const { actor } = changeQuerySchema.shape;
  return {
    type: types.find((type) => type === params.get('type')),
    actor: actor.catch(undefined).parse(params.get('actor') ?? undefined),
  };
}

/** `asked` may be someone who is not in the list, and stays in sight all the same. */
function actorChoices(names: Names, asked: ChangeFilters['actor']) {
  const choices = [
    { value: '', label: 'ผู้ทำทุกคน' },
    { value: 'owner', label: ACTOR_LABELS.owner },
    ...[...names.staff].map(([id, name]) => ({ value: String(id), label: name })),
  ];
  if (typeof asked === 'number' && !names.staff.has(asked)) {
    choices.push({ value: String(asked), label: nameOf(names.staff, asked) });
  }
  return choices;
}
