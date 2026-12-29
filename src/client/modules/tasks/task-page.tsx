import type { TaskDetails } from '@shared/schemas/tasks';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Link, useParams } from 'react-router';
import { Fact, FactList } from '@/components/fact-list';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice, hasErrorCode } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { formatThaiDate, formatThaiDay, formatThaiMoment } from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { cn } from '@/lib/utils';
import { taskQueryOptions } from './queries';
import { lengthInDays } from './schedule';
import { scheduleAddress, useOpenedFrom } from './schedule-address';
import { TaskStatusBadge } from './task-status-badge';

/** One Task at an address of its own, for a route at `/tasks/:id`. */
export function TaskPage() {
  const { id = '' } = useParams();
  return /^[1-9]\d*$/.test(id) ? <TaskWithId key={id} id={Number(id)} /> : <TaskNotFound />;
}

function TaskWithId({ id }: { id: number }) {
  const back = scheduleAddress(useOpenedFrom());
  const saved = useJustSaved();
  const { data: task, error, refetch } = useQuery(taskQueryOptions(id));

  if (hasErrorCode(error, 'TASK_NOT_FOUND')) {
    return <TaskNotFound />;
  }
  return (
    <div className="max-w-3xl">
      <PageHeader title={task?.title ?? 'งาน'} back={{ to: back, label: 'ตารางงาน' }} />
      {saved && <Notice ref={focusOnMount} tone="success" title={saved} />}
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
      {task ? <TaskFacts task={task} /> : !error && <ListSkeleton label="กำลังโหลดงาน" />}
    </div>
  );
}

/** Someone else's draft gets the same page as a Task that does not exist. */
function TaskNotFound() {
  return (
    <>
      <PageHeader title="ไม่พบงานนี้" lead="งานนี้อาจถูกลบแล้ว หรือที่อยู่ไม่ถูกต้อง ถ้าได้ลิงก์มา ให้ถามคนที่ส่ง" />
      <Button asChild>
        <Link to={scheduleAddress(useOpenedFrom())}>กลับไปตารางงาน</Link>
      </Button>
    </>
  );
}

const STATUS_NOTES = {
  draft: 'เห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน',
  confirmed: undefined,
  cancelled: 'แก้ไขและแนบไฟล์ไม่ได้จนกว่าจะกู้งานกลับ',
};

function TaskFacts({ task }: { task: TaskDetails }) {
  const titleId = useId();
  const note = STATUS_NOTES[task.status];

  return (
    <section aria-labelledby={titleId}>
      <Card className="space-y-4 p-5 sm:p-7">
        <h2 id={titleId} className="text-card-title">
          ข้อมูลงาน
        </h2>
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
              task.assignees.map(({ name }) => name)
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
          <Fact term="ผู้สร้าง">{task.creator?.name ?? 'นำเข้าจากระบบเดิม'}</Fact>
          <Fact term="แก้ไขล่าสุด">{formatThaiMoment(task.updatedAt)}</Fact>
        </FactList>
      </Card>
    </section>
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
