import type { TaskDetails } from '@shared/schemas/tasks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton } from '@/components/states';
import { Button } from '@/components/ui/button';
import { hasErrorCode } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { cn } from '@/lib/utils';
import { taskQueryOptions } from './queries';
import { useOpenedFrom } from './schedule-address';
import { FormLoadError, TaskFormWithLists } from './task-form-page';
import { TaskNotFound } from './task-not-found';
import { useTaskId } from './use-task-id';

/** Edits a Task, for a route at `/tasks/:id/edit`. */
export function EditTaskPage() {
  const id = useTaskId();
  return id === null ? <TaskNotFound /> : <EditTaskWithId key={id} id={id} />;
}

const EDIT_FORM = 'ฟอร์มแก้ไขงาน';

function EditTaskWithId({ id }: { id: number }) {
  const openedFrom = useOpenedFrom();
  const [reloads, setReloads] = useState(0);
  const { data, error, refetch, isFetchedAfterMount } = useQuery({
    ...taskQueryOptions(id),
    // The form keeps the version that it opened with, and only the person asks for a newer one.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // What an earlier page left behind may be old by now, and saving from it would only be refused.
  const task = isFetchedAfterMount ? data : undefined;

  if (hasErrorCode(error, 'TASK_NOT_FOUND')) {
    return <TaskNotFound />;
  }
  if (task && !task.actions.includes('edit')) {
    return <CannotEdit task={task} />;
  }

  const reload = async () => {
    const { isSuccess } = await refetch();
    if (isSuccess) {
      setReloads((count) => count + 1);
    }
  };
  return (
    <>
      <PageHeader
        title="แก้ไขงาน"
        back={{ to: `/tasks/${id}`, label: data?.title ?? 'งาน', state: openedFrom }}
      />
      {error && (
        <div className={cn(task && 'mb-6')}>
          <FormLoadError
            name={EDIT_FORM}
            error={error}
            onRetry={() => void (task ? reload() : refetch())}
          />
        </div>
      )}
      {reloads > 0 && (
        <Notice
          key={`loaded-${reloads}`}
          ref={focusOnMount}
          tone="success"
          title="โหลดข้อมูลล่าสุดแล้ว"
        />
      )}
      {task ? (
        <TaskFormWithLists key={reloads} name={EDIT_FORM} task={task} onReload={reload} />
      ) : (
        !error && <ListSkeleton label={`กำลังเปิด${EDIT_FORM}`} />
      )}
    </>
  );
}

/** Someone may come here by an address, or from a page that was open for a while. */
function CannotEdit({ task: { id, title, status } }: { task: TaskDetails }) {
  return (
    <>
      <PageHeader
        title="แก้ไขงานนี้ไม่ได้"
        lead={
          status === 'cancelled'
            ? `งาน ${title} ถูกยกเลิกแล้ว ต้องกู้งานกลับก่อนจึงแก้ไขได้`
            : `เฉพาะผู้สร้างกับผู้ดูแลตารางงานแก้ไขงาน ${title} ได้`
        }
      />
      <Button asChild>
        <Link to={`/tasks/${id}`} state={useOpenedFrom()}>
          กลับไปหน้าของงาน
        </Link>
      </Button>
    </>
  );
}
