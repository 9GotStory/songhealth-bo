import { useId, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ConfirmStep } from '@/components/confirm-step';
import { Fact, FactList } from '@/components/fact-list';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { PlainRow } from '@/components/row-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { focusOnMount } from '@/lib/focus';
import { formatThaiDate, formatThaiDay, formatThaiMoment } from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { ChangedValues } from '@/modules/audit/change-row';
import { TaskStatusBadge } from '@/modules/tasks/task-status-badge';
import { SampleAttachments } from './sample-attachments';
import {
  EVERY_FILE_STATE,
  FILES_TO_THE_LIMIT,
  lengthOf,
  ME,
  nameOf,
  staffOf,
  TASKS,
  type SampleTask,
} from './sample-tasks';

/** What the form sends along, since the samples keep nothing. */
interface TaskPageState {
  task?: SampleTask;
  /** The address of the Schedule that led here, without its question mark. */
  schedule?: string;
}

export function TaskPage() {
  const { id } = useParams();
  const location = useLocation();
  const [{ task, schedule }] = useState<TaskPageState>(
    () => (location.state as TaskPageState | null) ?? {},
  );
  const shown = task ?? TASKS.find((known) => String(known.id) === id);
  const saved = useJustSaved();
  // `?as=` shows the page as someone else sees it. In the real page the API says what one may do.
  const [params] = useSearchParams();
  const role = params.get('as');

  // Someone else's draft gets the same answer as a task that does not exist.
  if (!shown || (shown.status === 'draft' && shown.creator !== ME && role !== 'manager')) {
    return (
      <>
        <PageHeader title="ไม่พบงานนี้" lead="งานนี้อาจถูกลบแล้ว หรือที่อยู่ไม่ถูกต้อง ถ้าได้ลิงก์มา ให้ถามคนที่ส่ง" />
        <Button asChild>
          <Link to="/design/tasks">กลับไปตารางงาน</Link>
        </Button>
      </>
    );
  }
  return (
    <Task
      task={shown}
      role={role}
      saved={saved}
      back={`/design/tasks${schedule ? `?${schedule}` : ''}`}
    />
  );
}

const STATUS_NOTES = {
  draft: 'เห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน',
  confirmed: undefined,
  cancelled: 'แก้ไขและแนบไฟล์ไม่ได้จนกว่าจะกู้งานกลับ',
};

interface TaskProps {
  task: SampleTask;
  role: string | null;
  saved?: string;
  back: string;
}

function Task({ task, role, saved, back }: TaskProps) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [status, setStatus] = useState(task.status);
  const [done, setDone] = useState(saved);
  const [files, setFiles] = useState(
    params.get('files') === 'all'
      ? [...task.files, ...EVERY_FILE_STATE.files]
      : params.get('files') === 'full'
        ? [...task.files, ...FILES_TO_THE_LIMIT]
        : task.files,
  );
  const { title } = task;

  const isManager = role === 'manager';
  const isCreator = task.creator === ME;
  const mayChange = isManager || isCreator;
  const mayCancel = mayChange && status === 'confirmed';
  const mayDelete = isManager || (isCreator && status === 'draft');

  const change = (next: typeof status, message: string) => {
    setStatus(next);
    setDone(message);
  };
  const editLink = <Link to={`/design/tasks/${task.id}/edit`}>แก้ไขงาน</Link>;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={title}
        back={{ to: back, label: 'ตารางงาน' }}
        action={
          mayChange &&
          (status === 'draft' ? (
            <Button onClick={() => change('confirmed', `ยืนยันงาน ${title} แล้ว`)}>ยืนยันงาน</Button>
          ) : status === 'cancelled' ? (
            <Button onClick={() => change('confirmed', `กู้งาน ${title} กลับแล้ว`)}>กู้งานกลับ</Button>
          ) : (
            <Button asChild>{editLink}</Button>
          ))
        }
      />
      {done && <Notice key={done} ref={focusOnMount} tone="success" title={done} />}
      <Section title="ข้อมูลงาน">
        <FactList>
          <Fact term="สถานะ">
            <TaskStatusBadge status={status} />
            {STATUS_NOTES[status] && (
              <span className="mt-1 block text-15 font-normal">{STATUS_NOTES[status]}</span>
            )}
          </Fact>
          <Fact term="วันที่">{datesInWords(task)}</Fact>
          <Fact term="เวลา">{timeInWords(task)}</Fact>
          <Fact term="สถานที่">{task.place ?? <Unknown />}</Fact>
          <Fact term="ผู้รับผิดชอบ">
            {task.isForEveryone ? (
              'ทุกคน'
            ) : task.assignees.length > 0 ? (
              task.assignees.map((code) => <Assignee key={code} code={code} />)
            ) : (
              <Unknown />
            )}
          </Fact>
          <Fact term="รายละเอียด">
            {task.details ? (
              <span className="block max-w-[65ch] font-normal whitespace-pre-line">
                {task.details}
              </span>
            ) : (
              <Unknown />
            )}
          </Fact>
          <Fact term="ผู้สร้าง">{task.creator ? nameOf(task.creator) : 'นำเข้าจากระบบเดิม'}</Fact>
          <Fact term="แก้ไขล่าสุด">{formatThaiMoment(task.updatedAt)}</Fact>
        </FactList>
        <div className="flex flex-wrap gap-3 border-t pt-4">
          {mayChange && status === 'draft' && (
            <Button asChild variant="outline">
              {editLink}
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to={`/design/new-task?copy=${task.id}`}>ทำสำเนางาน</Link>
          </Button>
        </div>
      </Section>
      <SampleAttachments
        files={files}
        onFilesChange={setFiles}
        isManager={isManager}
        mayChange={mayChange}
        isCancelled={status === 'cancelled'}
      />
      {(mayCancel || mayDelete) && (
        <Section title={mayCancel ? (mayDelete ? 'ยกเลิกหรือลบงาน' : 'ยกเลิกงานนี้') : 'ลบงานนี้'}>
          <p className="max-w-[65ch] text-text-secondary">
            {mayCancel ? 'งานที่ไม่จัดแล้วให้ยกเลิก ทุกคนจะยังเห็นว่าเคยมีงานนี้' : 'ลบเมื่อไม่ใช้งานนี้แล้ว'}
            {mayCancel && mayDelete && ' ลบเฉพาะงานที่ใส่ผิด'}
          </p>
          <div className="flex flex-wrap gap-3">
            {mayCancel && (
              <ConfirmStep
                action="ยกเลิกงาน"
                question={`ยกเลิกงาน ${title} ทุกคนจะเห็นงานนี้แบบขีดฆ่าในตารางงาน และกู้กลับได้ภายหลัง`}
                cancelLabel="ไม่ยกเลิก"
                pendingLabel="กำลังยกเลิก…"
                isPending={false}
                disabled={false}
                onConfirm={() => change('cancelled', `ยกเลิกงาน ${title} แล้ว`)}
              />
            )}
            {mayDelete && (
              <ConfirmStep
                action="ลบงาน"
                question={[
                  `ลบงาน ${title} งานจะหายจากตารางงานและกู้คืนไม่ได้`,
                  ...(files.length > 0
                    ? [`ไฟล์แนบ ${files.length} ไฟล์จะย้ายไปถังขยะของ Google Drive`]
                    : []),
                ].join(' ')}
                cancelLabel="เก็บงานไว้"
                pendingLabel="กำลังลบ…"
                isPending={false}
                disabled={false}
                onConfirm={() => {
                  void navigate(back, { state: { saved: `ลบงาน ${title} แล้ว` } });
                }}
              />
            )}
          </div>
        </Section>
      )}
      {(isManager || role === 'admin') && <TaskHistory task={task} />}
    </div>
  );
}

const datesInWords = (task: SampleTask) =>
  task.startDate === task.endDate
    ? formatThaiDay(task.startDate)
    : `${formatThaiDate(task.startDate)} ถึง ${formatThaiDate(task.endDate)} (${lengthOf(task)} วัน)`;

const timeInWords = ({ startDate, endDate, startTime, endTime }: SampleTask) =>
  startTime
    ? `${startTime}${endTime ? ` ถึง ${endTime}` : ''} น.${startDate === endDate ? '' : ' ทุกวัน'}`
    : 'ทั้งวัน';

const Unknown = () => <span className="font-normal text-text-secondary">ไม่ได้ระบุ</span>;

function Assignee({ code }: { code: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {nameOf(code)}
      {staffOf(code)?.status === 'inactive' && <Badge variant="closed">ไม่ปฏิบัติงาน</Badge>}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-6">
      <Card className="space-y-4 p-5 sm:p-7">
        <h2 id={titleId} className="text-card-title">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}

const historyOf = (task: SampleTask) => [
  {
    title: 'แก้ไขงาน',
    by: 'EX004',
    at: task.updatedAt,
    values: [
      { label: 'เวลา', before: '08:30 ถึง 11:00 น.', after: timeInWords(task) },
      { label: 'สถานที่', before: 'ห้องประชุมชั้น 1', after: task.place ?? 'ไม่ได้ระบุ' },
    ],
  },
  ...task.files.slice(0, 1).map(({ name, attachedBy }) => ({
    title: `แนบไฟล์ ${name}`,
    by: attachedBy,
    at: '2026-12-11T06:02:00.000Z',
    values: [],
  })),
  ...(task.status === 'draft'
    ? []
    : [
        {
          title: 'ยืนยันงาน',
          by: task.creator ?? 'EX004',
          at: '2026-12-10T02:31:00.000Z',
          values: [{ label: 'สถานะ', before: 'ร่าง', after: 'ยืนยันแล้ว' }],
        },
      ]),
];

function TaskHistory({ task }: { task: SampleTask }) {
  return (
    <Section title="ประวัติการแก้ไข">
      <ul className="-mx-3 divide-y">
        {historyOf(task).map(({ title, by, at, values }) => (
          <PlainRow
            key={at}
            title={title}
            heading="h3"
            isTall
            details={values.length > 0 ? <ChangedValues values={values} /> : undefined}
          >
            <p className="text-15">โดย {nameOf(by)}</p>
            <p className="text-14 text-text-secondary">
              <time dateTime={at}>{formatThaiMoment(at)}</time>
            </p>
          </PlainRow>
        ))}
      </ul>
    </Section>
  );
}
