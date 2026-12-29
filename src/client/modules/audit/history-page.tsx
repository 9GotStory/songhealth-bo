import { changedTypeSchema, changeQuerySchema, type Change } from '@shared/schemas/audit';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ClipboardDrawing } from '@/components/illustrations';
import { ListFilters } from '@/components/list-filters';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { useAddressFilters } from '@/lib/use-address-filters';
import { categoriesQueryOptions, staffListQueryOptions } from '../staff';
import { ChangeRow } from './change-row';
import { ACTOR_LABELS, lacksName, nameOf, TYPE_LABELS, type Names } from './describe-change';
import { changesQueryOptions, type ChangeFilters } from './queries';

export function HistoryPage() {
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const { params, filter, clear } = useAddressFilters();
  const filters = readFilters(params);
  const isFiltered = filters.type !== undefined || filters.actor !== undefined;

  const history = useInfiniteQuery(changesQueryOptions(filters));
  const staff = useQuery(staffListQueryOptions);
  const departments = useQuery(categoriesQueryOptions('departments'));
  const employmentTypes = useQuery(categoriesQueryOptions('employment-types'));

  const changes = history.data?.pages.flatMap((page) => page.changes);
  const nextBefore = history.data?.pages.at(-1)?.nextBefore ?? null;
  const names: Names | undefined = staff.data &&
    departments.data &&
    employmentTypes.data && {
      staff: byId(staff.data),
      departments: byId(departments.data),
      employmentTypes: byId(employmentTypes.data),
    };
  // Another admin may have added what a change tells of after the names were loaded.
  const isNameMissing = names !== undefined && changes?.some((change) => lacksName(change, names));
  const refreshNames = useEffectEvent(() => {
    for (const query of [staff, departments, employmentTypes]) {
      void query.refetch();
    }
  });
  useEffect(() => {
    if (isNameMissing) {
      refreshNames();
    }
  }, [isNameMissing, history.dataUpdatedAt]);

  const failed = [history, staff, departments, employmentTypes].filter(
    (query) => query.isError && !query.data,
  );

  return (
    <>
      <PageHeader title="ประวัติการแก้ไข" lead="ดูได้อย่างเดียว ไม่มีใครแก้หรือลบได้" />
      {names && (isFiltered || changes?.length !== 0) && (
        <ListFilters
          ref={filterButtonRef}
          count={
            changes &&
            (nextBefore === null
              ? `พบ ${changes.length} รายการ`
              : `แสดง ${changes.length} รายการล่าสุด`)
          }
          filters={[
            {
              label: 'ประเภทรายการ',
              value: filters.type ?? '',
              choices: [
                { value: '', label: 'ทุกประเภท' },
                ...changedTypeSchema.options.map((type) => ({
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
      {failed.length > 0 ? (
        <LoadError
          title="โหลดประวัติการแก้ไขไม่สำเร็จ"
          retryLabel="โหลดประวัติอีกครั้ง"
          onRetry={() => failed.forEach((query) => void query.refetch())}
        >
          {failureAdvice(failed[0]?.error)}
        </LoadError>
      ) : !names || !changes ? (
        <ListSkeleton label="กำลังโหลดประวัติการแก้ไข" />
      ) : changes.length > 0 ? (
        <ChangeList
          // Another set of filters is another list, which nobody has gone on in yet.
          key={params.toString()}
          changes={changes}
          names={names}
          nextBefore={nextBefore}
          onMore={() => void history.fetchNextPage()}
          isLoadingMore={history.isFetchingNextPage}
          error={history.isFetchNextPageError ? history.error : null}
        />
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

/** What makes no sense in the address filters nothing. */
function readFilters(params: URLSearchParams): ChangeFilters {
  const { type, actor } = changeQuerySchema.shape;
  return {
    type: type.catch(undefined).parse(params.get('type') ?? undefined),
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

const byId = (entries: { id: number; name: string }[]) =>
  new Map(entries.map(({ id, name }) => [id, name]));

interface ChangeListProps {
  changes: Change[];
  names: Names;
  /** The id that the next page starts below. `null` when everything is here. */
  nextBefore: number | null;
  onMore: () => void;
  isLoadingMore: boolean;
  /** Why the next page did not load. */
  error: Error | null;
}

function ChangeList({ changes, names, nextBefore, onMore, isLoadingMore, error }: ChangeListProps) {
  const [newRowsBelow, setNewRowsBelow] = useState<number | null>(null);
  // The button moves away or goes, so focus moves to where the list goes on.
  const firstNew =
    newRowsBelow === null ? undefined : changes.find(({ id }) => id < newRowsBelow)?.id;

  return (
    <>
      <Card>
        <ol className="divide-y px-2 py-1 sm:px-3">
          {changes.map((change) => (
            <ChangeRow
              key={change.id}
              change={change}
              names={names}
              ref={change.id === firstNew ? focusOnMount : undefined}
            />
          ))}
        </ol>
      </Card>
      {nextBefore !== null && (
        <div className="mt-6">
          {error && !isLoadingMore && (
            <Notice tone="error" title="ยังโหลดรายการเพิ่มไม่ได้">
              {failureAdvice(error)}
            </Notice>
          )}
          <div className="text-center">
            <Button
              variant="outline"
              disabled={isLoadingMore}
              onClick={() => {
                setNewRowsBelow(nextBefore);
                onMore();
              }}
            >
              {isLoadingMore ? 'กำลังโหลด…' : 'ดูเพิ่ม'}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
