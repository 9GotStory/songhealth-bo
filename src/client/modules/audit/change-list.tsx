import { useState } from 'react';
import { Notice } from '@/components/notice';
import { LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { ChangeRow } from './change-row';
import type { LoadedHistory } from './use-history';

interface ChangeListProps {
  history: LoadedHistory;
  /** It stands in a card on the page of the one item that it is about. */
  isOnItemPage?: boolean;
}

export function ChangeList({ history, isOnItemPage }: ChangeListProps) {
  const { changes, names, nextBefore, loadMore, isLoadingMore, moreError } = history;
  const [newRowsBelow, setNewRowsBelow] = useState<number | null>(null);
  // The button moves away or goes, so focus moves to where the list goes on.
  const firstNew =
    newRowsBelow === null ? undefined : changes.find(({ id }) => id < newRowsBelow)?.id;

  const rows = (
    <ol className={isOnItemPage ? '-mx-3 divide-y' : 'divide-y px-2 py-1 sm:px-3'}>
      {changes.map((change) => (
        <ChangeRow
          key={change.id}
          change={change}
          names={names}
          isOnItemPage={isOnItemPage}
          ref={change.id === firstNew ? focusOnMount : undefined}
        />
      ))}
    </ol>
  );

  return (
    <>
      {isOnItemPage ? rows : <Card>{rows}</Card>}
      {nextBefore !== null && (
        <div className="mt-6">
          {moreError && !isLoadingMore && (
            <Notice tone="error" title="ยังโหลดรายการเพิ่มไม่ได้">
              {failureAdvice(moreError)}
            </Notice>
          )}
          <div className="text-center">
            <Button
              variant="outline"
              disabled={isLoadingMore}
              onClick={() => {
                setNewRowsBelow(nextBefore);
                loadMore();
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

export const HistoryLoadError = ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
  <LoadError title="โหลดประวัติการแก้ไขไม่สำเร็จ" retryLabel="โหลดประวัติอีกครั้ง" onRetry={onRetry}>
    {failureAdvice(error)}
  </LoadError>
);

export const LOADING_LABEL = 'กำลังโหลดประวัติการแก้ไข';
