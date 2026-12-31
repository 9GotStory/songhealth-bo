import {
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Paperclip,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router';
import { ConfirmStep } from '@/components/confirm-step';
import { Disclosure } from '@/components/disclosure';
import { Notice } from '@/components/notice';
import { PictureDialog } from '@/components/picture-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { onThaiClock } from '@shared/thai-time';
import { focusOnMount } from '@/lib/focus';
import { formatThaiMoment, formatThaiShortDate } from '@/lib/thai-date';
import {
  EVERY_FILE_STATE,
  ME,
  REMOVED_FILES,
  staffOf,
  type FileKind,
  type RemovedSample,
  type SampleFile,
  type SendingSample,
} from './sample-tasks';

const MOST_FILES = 10;
const MOST_BYTES = 10 * 1024 * 1024;

const KINDS: Record<FileKind, { label: string; icon: LucideIcon; endings: string[] }> = {
  image: { label: 'รูป', icon: FileImage, endings: ['jpg', 'jpeg', 'png', 'webp', 'heic'] },
  pdf: { label: 'PDF', icon: FileText, endings: ['pdf'] },
  word: { label: 'Word', icon: FileType, endings: ['doc', 'docx'] },
  excel: { label: 'Excel', icon: FileSpreadsheet, endings: ['xls', 'xlsx'] },
  powerpoint: { label: 'PowerPoint', icon: Presentation, endings: ['ppt', 'pptx'] },
};

const FULL = `งานนี้มีไฟล์ครบ ${MOST_FILES} ไฟล์แล้ว`;

const ACCEPTED = Object.values(KINDS)
  .flatMap(({ endings }) => endings)
  .map((ending) => `.${ending}`)
  .join(',');

function kindOf(name: string): FileKind | undefined {
  const ending = name.split('.').at(-1)?.toLowerCase() ?? '';
  return (Object.keys(KINDS) as FileKind[]).find((kind) => KINDS[kind].endings.includes(ending));
}

// Counted as the limit is, and as Windows does, or a file could seem to pass the limit and still be taken.
const sizeOf = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

// Drawings that stand in for photos, so that the samples ask no server for one.
const drawing = (width: number, height: number, shapes: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`,
  )}`;

const SEATING_PLAN = drawing(
  1920,
  1200,
  '<rect width="1920" height="1200" fill="#fbfaf5"/><rect x="60" y="60" width="1800" height="1080" fill="none" stroke="#123c33" stroke-width="10"/><rect x="660" y="120" width="600" height="110" rx="20" fill="#123c33"/><g fill="#9ccdb9"><rect x="360" y="380" width="1200" height="130" rx="24"/><rect x="360" y="630" width="1200" height="130" rx="24"/><rect x="360" y="880" width="1200" height="130" rx="24"/></g><path d="M1700 1140v-160" stroke="#fbfaf5" stroke-width="14"/>',
);

const VILLAGE_MAP = drawing(
  1440,
  1920,
  '<rect width="1440" height="1920" fill="#f3efe0"/><path d="M-20 1500C300 1400 420 1640 760 1540S1200 1300 1460 1380V1940H-20z" fill="#dbe7f7"/><g fill="none" stroke="#fff" stroke-width="70"><path d="M720-20V1480"/><path d="M-20 560H1460"/><path d="M720 1060H1460"/></g><g fill="#9ccdb9"><rect x="120" y="120" width="440" height="300" rx="30"/><rect x="900" y="700" width="400" height="230" rx="30"/></g><g fill="#0b6b57"><rect x="180" y="720" width="150" height="120"/><rect x="420" y="760" width="150" height="120"/><rect x="230" y="1000" width="150" height="120"/><rect x="880" y="160" width="150" height="120"/><rect x="1120" y="260" width="150" height="120"/><rect x="920" y="1190" width="150" height="120"/></g><circle cx="720" cy="560" r="60" fill="#b42318"/>',
);

// How long the samples pretend that sending takes.
const SENDING_MS = 1500;
const CHECKING_MS = 800;
const RESTORING_MS = 1500;

const DAYS_TO_RESTORE = 30;
// The samples stand still on this day.
const REMOVED_JUST_NOW = '2026-12-16T03:00:00.000Z';

/** The samples that open with files already taken out. */
const REMOVED_VARIANTS = ['removed', 'full', 'gone', 'unreachable'];

/** Where the samples of the LINE app are opened. In `broken`, LINE cannot open the phone's browser. */
const LINE_VARIANTS = ['android', 'iphone', 'broken'] as const;
type LineVariant = (typeof LINE_VARIANTS)[number];

interface SampleAttachmentsProps {
  files: SampleFile[];
  onFilesChange: Dispatch<SetStateAction<SampleFile[]>>;
  isManager: boolean;
  /** Whoever is looking created the task or is a Schedule Manager. */
  mayChange: boolean;
  isCancelled: boolean;
}

export function SampleAttachments({
  files,
  onFilesChange,
  isManager,
  mayChange,
  isCancelled,
}: SampleAttachmentsProps) {
  const [params] = useSearchParams();
  const variant = params.get('files');
  const isDown = variant === 'down';
  const inLine = LINE_VARIANTS.find((known) => known === variant);
  const [unopened, setUnopened] = useState<string>();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // Clear of every id in the samples.
  const nextId = useRef(100);
  const [sending, setSending] = useState(variant === 'all' ? EVERY_FILE_STATE.sending : []);
  const [done, setDone] = useState<Outcome>();
  const [removed, setRemoved] = useState<RemovedSample[]>(
    REMOVED_VARIANTS.includes(variant ?? '') ? REMOVED_FILES : [],
  );
  const [restoringId, setRestoringId] = useState<number>();

  const taken = files.length + sending.filter(({ state }) => state === 'sending').length;
  const mayAttach = mayChange && !isCancelled;
  const restorable = mayAttach
    ? removed.filter(({ attachedBy }) => isManager || attachedBy === ME)
    : [];
  /** How often a file was tried in vain. The sample opens after the first time. */
  const [tries, setTries] = useState(0);

  // Several files may be on their way at once, so each one works from the list as it then stands.
  const send = (file: SendingSample) =>
    setTimeout(() => {
      const { id, name, kind, bytes } = file;
      if (isDown) {
        setSending((current) =>
          current.map((other) =>
            other.id === id
              ? { ...other, state: 'failed', reason: 'ติดต่อ Google Drive ไม่ได้' }
              : other,
          ),
        );
        return;
      }
      setSending((current) => current.filter((other) => other.id !== id));
      if (kind) {
        onFilesChange((current) => [...current, { id, name, kind, bytes, attachedBy: ME }]);
      }
      setDone({ message: `แนบ ${name} แล้ว`, takesFocus: false });
    }, SENDING_MS);

  const add = (picked: File[]) => {
    let room = MOST_FILES - taken;
    const added = picked.map(({ name, size }): SendingSample => {
      const kind = kindOf(name);
      const reason = !kind
        ? 'ระบบไม่รับไฟล์ชนิดนี้'
        : size > MOST_BYTES
          ? 'ไฟล์ใหญ่เกิน 10 MB'
          : room < 1
            ? FULL
            : undefined;
      if (!reason) {
        room -= 1;
      }
      nextId.current += 1;
      return {
        id: nextId.current,
        name,
        kind,
        bytes: size,
        state: reason ? 'refused' : 'sending',
        reason,
      };
    });
    setSending([...sending, ...added]);
    added.filter(({ state }) => state === 'sending').forEach(send);
  };

  const retry = (file: SendingSample) => {
    // Others may have filled the task since.
    const isFull = taken >= MOST_FILES;
    setSending(
      sending.map((other): SendingSample =>
        other !== file
          ? other
          : isFull
            ? { ...file, state: 'refused', reason: FULL }
            : { ...file, state: 'sending', reason: undefined },
      ),
    );
    if (!isFull) {
      send(file);
    }
    document.getElementById(titleId)?.focus();
  };

  const drop = (id: number) => {
    setSending(sending.filter((file) => file.id !== id));
    // The row takes its button with it.
    document.getElementById(titleId)?.focus();
  };

  const takeOut = (file: SampleFile) => {
    onFilesChange((current) => current.filter((other) => other !== file));
    if (!file.isMissing) {
      setRemoved((current) => [
        { ...file, removedBy: ME, removedAt: REMOVED_JUST_NOW },
        ...current,
      ]);
    }
    setDone({
      message: `เอา ${file.name} ออกแล้ว`,
      advice: file.isMissing ? undefined : 'กู้คืนได้จากรายการไฟล์ที่เอาออกด้านล่าง',
      takesFocus: true,
    });
  };

  const restore = (file: RemovedSample) => {
    setDone(undefined);
    setRestoringId(file.id);
    setTimeout(() => {
      setRestoringId(undefined);
      if (isDown || variant === 'unreachable') {
        setDone({
          isError: true,
          message: `กู้คืน ${file.name} ไม่ได้`,
          advice: 'ระบบติดต่อ Google Drive ไม่ได้ ลองอีกครั้งภายหลัง ถ้ายังไม่ได้ให้แจ้ง admin',
          takesFocus: true,
        });
        return;
      }
      setRemoved((current) => current.filter((other) => other.id !== file.id));
      if (variant === 'gone') {
        setDone({
          isError: true,
          message: `กู้คืน ${file.name} ไม่ได้`,
          advice: 'ไฟล์ถูกลบถาวรจาก Google Drive แล้ว',
          takesFocus: true,
        });
        return;
      }
      onFilesChange((current) => [...current, file].toSorted((one, other) => one.id - other.id));
      setDone({ message: `กู้คืน ${file.name} แล้ว`, takesFocus: true });
    }, RESTORING_MS);
  };

  return (
    <section aria-labelledby={titleId} className="mt-6">
      <Card className="space-y-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 id={titleId} tabIndex={-1} className="text-card-title">
            ไฟล์แนบ
          </h2>
          {taken > 0 && (
            <p className="text-15 text-text-secondary">
              {taken} จาก {MOST_FILES} ไฟล์
            </p>
          )}
        </div>
        {isDown && (
          <Notice
            key={tries}
            ref={tries > 0 ? focusOnMount : undefined}
            tone="error"
            title="แนบและเปิดไฟล์ไม่ได้ในขณะนี้"
          >
            ระบบติดต่อ Google Drive ไม่ได้ ลองอีกครั้งภายหลัง ถ้ายังไม่ได้ให้แจ้ง admin ส่วนอื่นของงานยังใช้ได้ตามปกติ
          </Notice>
        )}
        {unopened && (
          <Notice ref={focusOnMount} tone="error" title={`เปิด ${unopened} ไม่ได้`}>
            LINE เปิดเบราว์เซอร์ของเครื่องไม่ได้ ลองอีกครั้ง ถ้ายังไม่ได้ ให้เปิดระบบนี้ในเบราว์เซอร์ของเครื่อง
          </Notice>
        )}
        {done && (
          <Notice
            key={done.message}
            ref={done.takesFocus ? focusOnMount : undefined}
            tone={done.isError ? 'error' : 'success'}
            title={done.message}
          >
            {done.advice}
          </Notice>
        )}
        {files.length + sending.length === 0 ? (
          <p className="text-text-secondary">ยังไม่มีไฟล์แนบ</p>
        ) : (
          <ul className="divide-y border-y">
            {files.map((file) => (
              <AttachedFile
                key={file.id}
                file={file}
                onUnreachable={isDown ? () => setTries(tries + 1) : undefined}
                inLine={inLine}
                onUnopened={() => setUnopened(file.name)}
                mayRemove={mayAttach && (isManager || file.attachedBy === ME)}
                isHeldBack={restoringId !== undefined}
                onRemove={() => takeOut(file)}
              />
            ))}
            {sending.map((file) => (
              <SendingFile
                key={file.id}
                file={file}
                onRetry={mayAttach ? () => retry(file) : undefined}
                onDrop={() => drop(file.id)}
              />
            ))}
          </ul>
        )}
        {mayAttach && (
          <div>
            {taken < MOST_FILES ? (
              <>
                {/* The button stands in for the browser's own, which has English words on it. */}
                <Button variant="outline" onClick={() => inputRef.current?.click()}>
                  <Paperclip aria-hidden="true" />
                  แนบไฟล์
                </Button>
                <input
                  ref={inputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED}
                  aria-label="เลือกไฟล์ที่จะแนบ"
                  tabIndex={-1}
                  className="hidden"
                  onChange={(event) => {
                    add([...(event.target.files ?? [])]);
                    // Or choosing the same file again would change nothing.
                    event.target.value = '';
                  }}
                />
                <p className="mt-2 max-w-[65ch] text-14 text-text-secondary">
                  รูป PDF Word Excel หรือ PowerPoint ไฟล์ละไม่เกิน 10&nbsp;MB รวมไม่เกิน {MOST_FILES} ไฟล์
                  ไฟล์บันทึกทันทีที่ส่งเสร็จ
                </p>
              </>
            ) : (
              <p className="max-w-[65ch]">{FULL} เอาไฟล์อื่นออกก่อนจึงแนบเพิ่มได้</p>
            )}
          </div>
        )}
        {restorable.length > 0 && (
          <div className="border-t pt-2">
            <Disclosure summary={`ไฟล์ที่เอาออก (${restorable.length})`}>
              {taken >= MOST_FILES && (
                <p className="mt-1 mb-3 max-w-[65ch]">{FULL} เอาไฟล์อื่นออกก่อนจึงกู้คืนได้</p>
              )}
              <ul className="divide-y border-t">
                {restorable.map((file) => (
                  <RemovedFile
                    key={file.id}
                    file={file}
                    isBeingRestored={restoringId === file.id}
                    isHeldBack={restoringId !== undefined || taken >= MOST_FILES}
                    onRestore={() => restore(file)}
                  />
                ))}
              </ul>
            </Disclosure>
          </div>
        )}
      </Card>
    </section>
  );
}

/** What the card has to say about the last thing that was done in it. */
interface Outcome {
  message: string;
  advice?: string;
  isError?: boolean;
  takesFocus: boolean;
}

const lastDayToRestore = (removedAt: string) =>
  onThaiClock(Date.parse(removedAt) + DAYS_TO_RESTORE * 24 * 60 * 60 * 1000).slice(0, 10);

function RemovedFile({
  file: { name, kind, bytes, removedBy, removedAt },
  isBeingRestored,
  isHeldBack,
  onRestore,
}: {
  file: RemovedSample;
  isBeingRestored: boolean;
  /** While a file is being restored, or when the task has no room. */
  isHeldBack: boolean;
  onRestore: () => void;
}) {
  return (
    <FileRow
      kind={kind}
      name={<p className="flex min-h-11 items-center font-medium">{name}</p>}
      about={`${KINDS[kind].label} · ${sizeOf(bytes)}`}
      state={
        <>
          <p className="text-14 text-text-secondary">
            {removedBy && `${staffOf(removedBy)?.name} `}เอาออกเมื่อ {formatThaiMoment(removedAt)}
          </p>
          <p className="text-15">กู้คืนได้ถึง {formatThaiShortDate(lastDayToRestore(removedAt))}</p>
        </>
      }
      actions={
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${isBeingRestored ? 'กำลังกู้คืน' : 'กู้คืน'} ${name}`}
          disabled={isHeldBack}
          onClick={onRestore}
        >
          {isBeingRestored ? 'กำลังกู้คืน…' : 'กู้คืน'}
        </Button>
      }
    />
  );
}

interface FileRowProps {
  kind?: FileKind;
  /** The name, which opens the file when that is possible. */
  name: ReactNode;
  about: string;
  state?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

function FileRow({ kind, name, about, state, actions, children }: FileRowProps) {
  const Icon = kind ? KINDS[kind].icon : Paperclip;

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_12rem] gap-3">
          <Icon aria-hidden="true" className="mt-2.5 size-6 shrink-0 text-brand-primary" />
          <div className="min-w-0 wrap-anywhere">
            {name}
            <p className="text-14 text-text-secondary">{about}</p>
            {state}
          </div>
        </div>
        {actions}
      </div>
      {children}
    </li>
  );
}

const openClass =
  'inline-flex min-h-11 cursor-pointer items-center text-left font-medium text-brand-dark underline decoration-brand-dark/30 decoration-2 underline-offset-4 hover:decoration-brand-dark';

function AttachedFile({
  file: { name, kind, bytes, isPortrait, isMissing },
  onUnreachable,
  inLine,
  onUnopened,
  mayRemove,
  isHeldBack,
  onRemove,
}: {
  file: SampleFile;
  /** Stands in for opening the file while Google Drive cannot be reached. */
  onUnreachable?: () => void;
  inLine?: LineVariant;
  onUnopened: () => void;
  mayRemove: boolean;
  /** While a file is being restored. */
  isHeldBack: boolean;
  onRemove: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<'checking' | 'ready' | 'sent'>();
  const pictureNameRef = useRef<HTMLButtonElement>(null);

  return (
    <FileRow
      kind={kind}
      about={`${KINDS[kind].label} · ${sizeOf(bytes)}`}
      name={
        isMissing ? (
          <p className="flex min-h-11 items-center font-medium">{name}</p>
        ) : onUnreachable ? (
          <button type="button" className={openClass} onClick={onUnreachable}>
            {name}
          </button>
        ) : kind === 'image' ? (
          <button
            ref={pictureNameRef}
            type="button"
            aria-haspopup="dialog"
            className={openClass}
            onClick={() => setIsOpen(true)}
          >
            {name}
          </button>
        ) : inLine ? (
          <button
            type="button"
            className={openClass}
            onClick={() => {
              setStep('checking');
              setTimeout(() => {
                setStep(({ android: 'sent', iphone: 'ready', broken: undefined } as const)[inLine]);
                if (inLine === 'broken') {
                  onUnopened();
                }
              }, CHECKING_MS);
            }}
          >
            {name}
          </button>
        ) : (
          <a
            href={`data:text/plain;charset=utf-8,${encodeURIComponent('ไฟล์สมมติของหน้าตัวอย่าง')}`}
            download={`${name}.txt`}
            className={openClass}
          >
            {name}
          </a>
        )
      }
      state={
        isMissing ? (
          <>
            <Badge variant="error" className="mt-1">
              ไม่พบไฟล์นี้ใน Google Drive
            </Badge>
            <p className="mt-1 text-15">ไฟล์ถูกลบจาก Google Drive โดยตรง</p>
          </>
        ) : (
          inLine && (
            <>
              <p role="status" className="text-15">
                {step === 'checking' && 'กำลังเปิดไฟล์…'}
                {step === 'sent' && 'เปิดไฟล์ในเบราว์เซอร์ของเครื่องแล้ว ถ้าไม่เห็นไฟล์ ให้แตะชื่อไฟล์อีกครั้ง'}
              </p>
              {step === 'ready' && (
                <Button
                  ref={focusOnMount}
                  variant="secondary"
                  size="sm"
                  className="mt-1"
                  aria-label={`เปิดไฟล์ ${name}`}
                  onClick={() => setStep('sent')}
                >
                  เปิดไฟล์
                </Button>
              )}
            </>
          )
        )
      }
      actions={
        mayRemove && (
          <ConfirmStep
            action="เอาออก"
            subject={name}
            question={`เอา ${name} ออกจากงานนี้ ${
              isMissing
                ? 'รายการนี้จะหายจากงาน'
                : 'ไฟล์จะย้ายไปถังขยะของ Google Drive กู้คืนจากหน้านี้ได้ภายใน 30 วัน'
            }`}
            cancelLabel="เก็บไฟล์ไว้"
            pendingLabel="กำลังเอาออก…"
            isPending={false}
            disabled={isHeldBack}
            onConfirm={onRemove}
          />
        )
      }
    >
      {isOpen && (
        <PictureDialog
          name={name}
          src={isPortrait ? VILLAGE_MAP : SEATING_PLAN}
          openerRef={pictureNameRef}
          onClose={() => setIsOpen(false)}
        />
      )}
    </FileRow>
  );
}

function SendingFile({
  file: { name, kind, bytes, state, reason },
  onRetry,
  onDrop,
}: {
  file: SendingSample;
  /** None when the task takes no more files. */
  onRetry?: () => void;
  onDrop: () => void;
}) {
  return (
    <FileRow
      kind={kind}
      name={<p className="flex min-h-11 items-center font-medium">{name}</p>}
      about={[kind && KINDS[kind].label, sizeOf(bytes)].filter(Boolean).join(' · ')}
      state={
        <p role="status" className="mt-1 text-15">
          {state === 'sending' ? (
            <Badge>กำลังส่ง…</Badge>
          ) : (
            <>
              <Badge variant="error">{state === 'failed' ? 'ส่งไม่สำเร็จ' : 'แนบไม่ได้'}</Badge> {reason}
            </>
          )}
        </p>
      }
      actions={
        state !== 'sending' && (
          <div className="flex flex-wrap gap-1">
            {state === 'failed' && onRetry && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`ส่งอีกครั้ง ${name}`}
                onClick={onRetry}
              >
                ส่งอีกครั้ง
              </Button>
            )}
            <Button variant="ghost" size="sm" aria-label={`ปิดรายการ ${name}`} onClick={onDrop}>
              ปิดรายการ
            </Button>
          </div>
        )
      }
    />
  );
}
