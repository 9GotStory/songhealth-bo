import { CardSection } from '@/components/card-section';
import { ListSkeleton } from '@/components/states';
import { ChangeList, HistoryLoadError, LOADING_LABEL } from './change-list';
import { useHistory } from './use-history';

/** What happened to one Task, for the page of the Task. Only for someone who may read it. */
export function TaskHistory({ taskId }: { taskId: number }) {
  const { loaded, error, retry } = useHistory({ taskId }, { namesCategories: false });

  if (!loaded) {
    return (
      <div className="mt-6">
        {error ? (
          <HistoryLoadError error={error} onRetry={retry} />
        ) : (
          <ListSkeleton label={LOADING_LABEL} />
        )}
      </div>
    );
  }
  return (
    <CardSection title="ประวัติการแก้ไข">
      {loaded.changes.length > 0 ? (
        <ChangeList history={loaded} isOnItemPage />
      ) : (
        <p className="text-text-secondary">ยังไม่มีประวัติการแก้ไขของงานนี้</p>
      )}
    </CardSection>
  );
}
