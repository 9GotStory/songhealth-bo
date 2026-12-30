import type { TaskDetails } from '@shared/schemas/tasks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { CardSection } from '@/components/card-section';
import { ConfirmStep } from '@/components/confirm-step';
import { Fact, FactList } from '@/components/fact-list';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { failureAdvice, hasErrorCode } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { IMPORTED_LABEL } from '@/lib/task-status';
import { formatThaiDate, formatThaiDay, formatThaiMoment } from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { cn } from '@/lib/utils';
import { HISTORY_KEY, TaskHistory } from '../audit';
import { STATUS_LABELS } from '../staff';
import { AttachmentsCard } from './attachments-card';
import { isStaleRefusal, taskQueryOptions, useActOnTask, type PageAction } from './queries';
import { lengthInDays } from './schedule';
import { scheduleAddress, useOpenedFrom } from './schedule-address';
import { StaleTaskNotice } from './stale-task-notice';
import { TaskNotFound } from './task-not-found';
import { TaskStatusBadge } from './task-status-badge';
import { useTaskId } from './use-task-id';

interface TaskPageProps {
  /** Whether this person may read the history of Tasks. The API refuses it to everyone else. */
  showsHistory: boolean;
}

/** One Task at an address of its own, for a route at `/tasks/:id`. */
export function TaskPage({ showsHistory }: TaskPageProps) {
  const id = useTaskId();
  return id === null ? (
    <TaskNotFound />
  ) : (
    <TaskWithId key={id} id={id} showsHistory={showsHistory} />
  );
}

const ACTIONS: Record<
  PageAction,
  { label: string; pending: string; failure: string; success: (title: string) => string }
> = {
  confirm: {
    label: 'ยืนยันงาน',
    pending: 'กำลังยืนยัน…',
    failure: 'ยังยืนยันงานไม่ได้',
    success: (title) => `ยืนยันงาน ${title} แล้ว`,
  },
  cancel: {
    label: 'ยกเลิกงาน',
    pending: 'กำลังยกเลิก…',
    failure: 'ยังยกเลิกงานไม่ได้',
    success: (title) => `ยกเลิกงาน ${title} แล้ว`,
  },
  restore: {
    label: 'กู้งานกลับ',
    pending: 'กำลังกู้งาน…',
    failure: 'ยังกู้งานกลับไม่ได้',
    success: (title) => `กู้งาน ${title} กลับแล้ว`,
  },
  delete: {
    label: 'ลบงาน',
    pending: 'กำลังลบ…',
    failure: 'ยังลบงานไม่ได้',
    success: (title) => `ลบงาน ${title} แล้ว`,
  },
};

function TaskWithId({ id, showsHistory }: TaskPageProps & { id: number }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const openedFrom = useOpenedFrom();
  const saved = useJustSaved();
  const [done, setDone] = useState(saved);
  const { data: task, error, refetch } = useQuery(taskQueryOptions(id));
  const change = useActOnTask(id);

  if (hasErrorCode(error, 'TASK_NOT_FOUND')) {
    return <TaskNotFound />;
  }

  const may = (action: TaskDetails['actions'][number]) => task?.actions.includes(action) ?? false;
  const act = (action: PageAction) => {
    if (task) {
      setDone(undefined);
      change.mutate(
        { action, updatedAt: task.updatedAt },
        {
          onSuccess: (changed) => {
            const message = ACTIONS[action].success((changed ?? task).title);
            if (changed) {
              setDone(message);
            } else {
              // In place of this page, or going back would open a Task that is gone.
              void navigate(scheduleAddress(openedFrom), {
                replace: true,
                state: { saved: message },
              });
            }
          },
        },
      );
    }
  };
  const isUnderWay = (action: PageAction) => change.isPending && change.variables.action === action;
  const reload = async () => {
    // Whoever changed the Task first is in its history too.
    void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
    const { isSuccess } = await refetch();
    if (isSuccess) {
      change.reset();
      setDone('โหลดข้อมูลล่าสุดแล้ว');
    }
  };

  const statusButton = (action: 'confirm' | 'restore') => (
    <Button disabled={change.isPending} onClick={() => act(action)}>
      {isUnderWay(action) ? ACTIONS[action].pending : ACTIONS[action].label}
    </Button>
  );
  const confirmStep = (action: 'cancel' | 'delete', question: string, cancelLabel: string) => (
    <ConfirmStep
      action={ACTIONS[action].label}
      question={question}
      cancelLabel={cancelLabel}
      pendingLabel={ACTIONS[action].pending}
      isPending={isUnderWay(action)}
      disabled={change.isPending}
      onConfirm={() => act(action)}
    />
  );
  const editLink = (variant: 'default' | 'outline') => (
    <Button asChild variant={variant}>
      <Link to={`/tasks/${id}/edit`} state={openedFrom}>
        แก้ไขงาน
      </Link>
    </Button>
  );
  const mainAction = may('confirm')
    ? statusButton('confirm')
    : may('restore')
      ? statusButton('restore')
      : may('edit') && editLink('default');

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={task?.title ?? 'งาน'}
        back={{ to: scheduleAddress(openedFrom), label: 'ตารางงาน' }}
        action={mainAction}
      />
      {done && <Notice ref={focusOnMount} tone="success" title={done} />}
      {change.isError &&
        (isStaleRefusal(change.error) ? (
          <StaleTaskNotice onReload={reload}>
            ระบบยังไม่ได้เปลี่ยนอะไร โหลดข้อมูลล่าสุดแล้วตรวจอีกครั้ง
          </StaleTaskNotice>
        ) : (
          <Notice ref={focusOnMount} tone="error" title={ACTIONS[change.variables.action].failure}>
            {failureAdvice(change.error)}
          </Notice>
        ))}
      {error && (
        <div className={cn(task && 'mb-6')}>
          <LoadError
            title="โหลดงานไม่สำเร็จ"
            retryLabel="โหลดงานอีกครั้ง"
            onRetry={() => void refetch()}
          >
            {task && 'ข้อมูลด้านล่างอาจไม่ใช่ข้อมูลล่าสุด '}
            {failureAdvice(error)}
          </LoadError>
        </div>
      )}
      {task ? (
        <>
          <TaskFacts task={task}>
            {may('confirm') && may('edit') && editLink('outline')}
            {/* Whoever sees a Task may copy it, whatever its status. */}
            <Button asChild variant="outline">
              <Link to={`/new-task?copy=${id}`} state={openedFrom}>
                ทำสำเนางาน
              </Link>
            </Button>
          </TaskFacts>
          <AttachmentsCard task={task} />
          {(may('cancel') || may('delete')) && (
            <CardSection
              title={may('cancel') ? (may('delete') ? 'ยกเลิกหรือลบงาน' : 'ยกเลิกงานนี้') : 'ลบงานนี้'}
            >
              <p className="max-w-[65ch] text-text-secondary">
                {may('cancel') ? 'งานที่ไม่จัดแล้วให้ยกเลิก ทุกคนจะยังเห็นว่าเคยมีงานนี้' : 'ลบเมื่อไม่ใช้งานนี้แล้ว'}
                {may('cancel') && may('delete') && ' ลบเฉพาะงานที่ใส่ผิด'}
              </p>
              <div className="flex flex-wrap gap-3">
                {may('cancel') &&
                  confirmStep(
                    'cancel',
                    `ยกเลิกงาน ${task.title} ทุกคนจะเห็นงานนี้แบบขีดฆ่าในตารางงาน และกู้กลับได้ภายหลัง`,
                    'ไม่ยกเลิก',
                  )}
                {may('delete') &&
                  confirmStep(
                    'delete',
                    `ลบงาน ${task.title} งานจะหายจากตารางงานและกู้คืนไม่ได้${
                      task.attachments.length > 0
                        ? ` ไฟล์แนบ ${task.attachments.length} ไฟล์จะย้ายไปถังขยะของ Google Drive`
                        : ''
                    }`,
                    'เก็บงานไว้',
                  )}
              </div>
            </CardSection>
          )}
          {showsHistory && <TaskHistory taskId={id} />}
        </>
      ) : (
        !error && <ListSkeleton label="กำลังโหลดงาน" />
      )}
    </div>
  );
}

const STATUS_NOTES = {
  draft: 'เห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน',
  confirmed: undefined,
  cancelled: 'แก้ไขและแนบไฟล์ไม่ได้จนกว่าจะกู้งานกลับ',
};

interface TaskFactsProps {
  task: TaskDetails;
  /** The less important things to do with it, at the end of the card. */
  children: ReactNode;
}

function TaskFacts({ task, children }: TaskFactsProps) {
  const note = STATUS_NOTES[task.status];

  return (
    <CardSection title="ข้อมูลงาน">
      <FactList>
        <Fact term="สถานะ">
          <>
            <TaskStatusBadge status={task.status} />
            {note && <span className="mt-1 block text-15 font-normal">{note}</span>}
          </>
        </Fact>
        <Fact term="วันที่">{datesInWords(task)}</Fact>
        <Fact term="เวลา">{timeInWords(task)}</Fact>
        <Fact term="สถานที่">{task.location || <NotGiven />}</Fact>
        <Fact term="ผู้รับผิดชอบ">
          {task.isAllStaff ? (
            'ทุกคน'
          ) : task.assignees.length > 0 ? (
            task.assignees.map((person) => <Assignee key={person.id} {...person} />)
          ) : (
            <NotGiven />
          )}
        </Fact>
        <Fact term="รายละเอียด">
          {task.description ? (
            <span className="block max-w-[65ch] font-normal whitespace-pre-line">
              {task.description}
            </span>
          ) : (
            <NotGiven />
          )}
        </Fact>
        <Fact term="ผู้สร้าง">{task.creator?.name ?? IMPORTED_LABEL}</Fact>
        <Fact term="แก้ไขล่าสุด">{formatThaiMoment(task.updatedAt)}</Fact>
      </FactList>
      <div className="flex flex-wrap gap-3 border-t pt-4">{children}</div>
    </CardSection>
  );
}

function Assignee({ name, isActive }: TaskDetails['assignees'][number]) {
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {name}
      {!isActive && (
        <>
          {' '}
          <Badge variant="closed">{STATUS_LABELS.inactive}</Badge>
        </>
      )}
    </span>
  );
}

const NotGiven = () => <span className="font-normal text-text-secondary">ไม่ได้ระบุ</span>;

const datesInWords = (task: TaskDetails) =>
  task.startDate === task.endDate
    ? formatThaiDay(task.startDate)
    : `${formatThaiDate(task.startDate)} ถึง ${formatThaiDate(task.endDate)} (${lengthInDays(task)} วัน)`;

const timeInWords = ({ startDate, endDate, startTime, endTime }: TaskDetails) =>
  startTime
    ? `${startTime}${endTime ? ` ถึง ${endTime}` : ''} น.${startDate === endDate ? '' : ' ทุกวัน'}`
    : 'ทั้งวัน';
