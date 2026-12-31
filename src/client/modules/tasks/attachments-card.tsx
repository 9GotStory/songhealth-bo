import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENTS_PER_TASK,
  kindOfMimeType,
  type Attachment,
  type FileKind,
  type RemovedAttachment,
} from '@shared/schemas/attachments';
import type { TaskDetails } from '@shared/schemas/tasks';
import { onThaiClock } from '@shared/thai-time';
import {
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Paperclip,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { ConfirmStep } from '@/components/confirm-step';
import { Disclosure } from '@/components/disclosure';
import { Notice } from '@/components/notice';
import { PictureDialog } from '@/components/picture-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ApiError, failureAdvice, hasErrorCode } from '@/lib/api';
import { FILE_KIND_LABELS, sizeInWords } from '@/lib/file-kind';
import { focusOnMount } from '@/lib/focus';
import { LineCannotOpenError } from '@/lib/line';
import { formatThaiMoment, formatThaiShortDate } from '@/lib/thai-date';
import { useOpenLayer } from '@/lib/use-open-layer';
import { ACCEPTED, isTooLarge, kindOfChosen, UnsendableFileError } from './picture-file';
import {
  addressOfAttachment,
  isMissingInDrive,
  useCheckAttachment,
  useRestoreFile,
  useSendFile,
  useTakeOutFile,
} from './queries';
import { useOpenOutside } from './use-open-outside';

const ICONS: Record<FileKind, LucideIcon> = {
  image: FileImage,
  pdf: FileText,
  word: FileType,
  excel: FileSpreadsheet,
  powerpoint: Presentation,
};

const FULL = `งานนี้มีไฟล์ครบ ${ATTACHMENTS_PER_TASK} ไฟล์แล้ว`;
const MOST_MB = ATTACHMENT_MAX_BYTES / 1024 / 1024;
const TOO_LARGE = `ไฟล์ใหญ่เกิน ${MOST_MB} MB`;

/** Refusals that sending the same file again would only repeat. */
const REFUSALS: Partial<Record<string, string>> = {
  TOO_MANY_ATTACHMENTS: FULL,
  PAYLOAD_TOO_LARGE: TOO_LARGE,
  HEIC_NOT_READABLE: 'เบราว์เซอร์นี้แปลงรูป HEIC ไม่ได้ บันทึกรูปเป็น JPEG แล้วแนบใหม่',
  PICTURE_NOT_READABLE: 'เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่รูป',
  // The name was right, or the file would not have been sent.
  FILE_TYPE_NOT_ACCEPTED: 'เนื้อไฟล์ไม่ตรงกับนามสกุลของไฟล์',
  VALIDATION_ERROR: 'ระบบไม่รับชื่อไฟล์นี้ เปลี่ยนชื่อไฟล์แล้วแนบใหม่',
};

/** Why a file was not sent this time, and what the person can do about it. */
function reasonOf(error: unknown): string {
  if (isDriveDown(error)) {
    return 'ติดต่อ Google Drive ไม่ได้';
  }
  // Loading the page again helps when a newer version of the app took the place of its scripts.
  return error instanceof UnsendableFileError
    ? 'ย่อรูปไม่สำเร็จ ลองอีกครั้ง ถ้ายังไม่ได้ ให้โหลดหน้านี้ใหม่'
    : failureAdvice(error);
}

const isDriveDown = (error: unknown) => hasErrorCode(error, 'DRIVE_UNAVAILABLE');

const UNREACHABLE = 'ระบบติดต่อ Google Drive ไม่ได้ ลองอีกครั้งภายหลัง ถ้ายังไม่ได้ให้แจ้ง admin';
const FULL_TO_RESTORE = `${FULL} เอาไฟล์อื่นออกก่อนจึงกู้คืนได้`;

/** Where restoring a file has other words than the rest of the app. */
const RESTORE_ADVICE: Partial<Record<string, string>> = {
  DRIVE_UNAVAILABLE: UNREACHABLE,
  ATTACHMENT_NOT_IN_DRIVE: 'ไฟล์ถูกลบถาวรจาก Google Drive แล้ว',
  ATTACHMENT_NOT_FOUND: 'ไม่พบไฟล์นี้ในรายการไฟล์ที่เอาออกแล้ว อาจมีคนกู้คืนไปก่อน หรือครบ 30 วันแล้ว',
  TOO_MANY_ATTACHMENTS: FULL_TO_RESTORE,
};

/** A file that was chosen here and is not in the Task yet. */
interface OutgoingFile {
  id: number;
  file: File;
  state: 'sending' | 'failed' | 'refused';
  reason?: string;
}

/** What the card has to say about the last thing that was done in it. */
interface Outcome {
  /** So that the same words are said again when the same thing happens again. */
  id: number;
  tone: 'success' | 'error';
  title: string;
  advice?: string;
  /** When nothing next to the pressed button says it. */
  takesFocus: boolean;
}

interface AttachmentsCardProps {
  task: TaskDetails;
}

/** The files of a Task, with a way to add more, take them out and bring them back (DESIGN.md "ไฟล์แนบ"). */
export function AttachmentsCard({
  task: { id: taskId, attachments, removedAttachments, actions },
}: AttachmentsCardProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const [outgoing, setOutgoing] = useState<OutgoingFile[]>([]);
  const [outcome, setOutcome] = useState<Outcome>();
  const { mutateAsync } = useSendFile(taskId);
  const removal = useTakeOutFile(taskId);
  const restoring = useRestoreFile(taskId);

  const mayAttach = actions.includes('attach');
  const taken = attachments.length + outgoing.filter(({ state }) => state === 'sending').length;

  const isBusy = removal.isPending || restoring.isPending;

  const say = (words: Omit<Outcome, 'id'>) => setOutcome({ id: (nextId.current += 1), ...words });
  const focusTitle = () => document.getElementById(titleId)?.focus();

  const send = async ({ id, file }: OutgoingFile) => {
    try {
      const { fileName } = await mutateAsync(file);
      setOutgoing((current) => current.filter((other) => other.id !== id));
      say({ tone: 'success', title: `แนบ ${fileName} แล้ว`, takesFocus: false });
    } catch (error) {
      const refusal =
        error instanceof ApiError || error instanceof UnsendableFileError
          ? REFUSALS[error.code]
          : undefined;
      setOutgoing((current) =>
        current.map((other) =>
          other.id === id
            ? {
                ...other,
                state: refusal ? 'refused' : 'failed',
                reason: refusal ?? reasonOf(error),
              }
            : other,
        ),
      );
      if (isDriveDown(error)) {
        say({ ...DRIVE_DOWN, takesFocus: false });
      }
    }
  };

  const add = (files: File[]) => {
    let room = ATTACHMENTS_PER_TASK - taken;
    const added = files.map((file): OutgoingFile => {
      const kind = kindOfChosen(file.name);
      // The size of a picture counts once it is shrunk.
      const reason = !kind
        ? 'ระบบไม่รับไฟล์ชนิดนี้'
        : kind !== 'image' && isTooLarge(file)
          ? TOO_LARGE
          : file.size === 0
            ? 'ไฟล์นี้ไม่มีเนื้อหา'
            : room < 1
              ? FULL
              : undefined;
      if (!reason) {
        room -= 1;
      }
      return { id: (nextId.current += 1), file, state: reason ? 'refused' : 'sending', reason };
    });
    setOutcome(undefined);
    setOutgoing([...outgoing, ...added]);
    added.filter(({ state }) => state === 'sending').forEach((file) => void send(file));
  };

  const sendAgain = (file: OutgoingFile) => {
    // Others may have filled the Task since.
    const isFull = taken >= ATTACHMENTS_PER_TASK;
    const tried: OutgoingFile = isFull
      ? { ...file, state: 'refused', reason: FULL }
      : { ...file, state: 'sending', reason: undefined };
    setOutcome(undefined);
    setOutgoing(outgoing.map((other) => (other.id === file.id ? tried : other)));
    if (!isFull) {
      void send(tried);
    }
    focusTitle();
  };

  const drop = ({ id }: OutgoingFile) => {
    setOutgoing(outgoing.filter((other) => other.id !== id));
    // The row takes its button with it.
    focusTitle();
  };

  const takeOut = (attachment: Attachment, canComeBack: boolean) => {
    const { fileName } = attachment;
    setOutcome(undefined);
    removal.mutate(attachment, {
      onSuccess: () =>
        say({
          tone: 'success',
          title: `เอา ${fileName} ออกแล้ว`,
          advice: canComeBack ? 'กู้คืนได้จากรายการไฟล์ที่เอาออกด้านล่าง' : undefined,
          takesFocus: true,
        }),
      onError: (error) =>
        say({
          tone: 'error',
          title: `เอา ${fileName} ออกไม่ได้`,
          advice: failureAdvice(error),
          takesFocus: true,
        }),
    });
  };

  const restore = (removed: RemovedAttachment) => {
    const { fileName } = removed;
    setOutcome(undefined);
    restoring.mutate(removed, {
      onSuccess: () => say({ tone: 'success', title: `กู้คืน ${fileName} แล้ว`, takesFocus: true }),
      onError: (error) =>
        say({
          tone: 'error',
          title: `กู้คืน ${fileName} ไม่ได้`,
          advice:
            (error instanceof ApiError ? RESTORE_ADVICE[error.code] : undefined) ??
            failureAdvice(error),
          takesFocus: true,
        }),
    });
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
              {taken} จาก {ATTACHMENTS_PER_TASK} ไฟล์
            </p>
          )}
        </div>
        {outcome && (
          <Notice
            key={outcome.id}
            ref={outcome.takesFocus ? focusOnMount : undefined}
            tone={outcome.tone}
            title={outcome.title}
          >
            {outcome.advice}
          </Notice>
        )}
        {attachments.length + outgoing.length === 0 ? (
          <p className="text-text-secondary">ยังไม่มีไฟล์แนบ</p>
        ) : (
          <ul className="divide-y border-y">
            {attachments.map((attachment) => (
              <AttachedFile
                key={attachment.id}
                taskId={taskId}
                attachment={attachment}
                onTry={() => setOutcome(undefined)}
                onFailure={(error) =>
                  say(
                    isDriveDown(error)
                      ? { ...DRIVE_DOWN, takesFocus: true }
                      : {
                          tone: 'error',
                          title: `เปิด ${attachment.fileName} ไม่ได้`,
                          advice:
                            error instanceof LineCannotOpenError
                              ? LINE_CANNOT_OPEN
                              : failureAdvice(error),
                          takesFocus: true,
                        },
                  )
                }
                isBeingTakenOut={removal.isPending && removal.variables.id === attachment.id}
                isHeldBack={isBusy}
                onTakeOut={(canComeBack) => takeOut(attachment, canComeBack)}
              />
            ))}
            {outgoing.map((file) => (
              <OutgoingRow
                key={file.id}
                outgoing={file}
                onSendAgain={mayAttach ? () => sendAgain(file) : undefined}
                onDrop={() => drop(file)}
              />
            ))}
          </ul>
        )}
        {mayAttach &&
          (taken < ATTACHMENTS_PER_TASK ? (
            <div>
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
                รูป JPEG PNG WebP หรือ HEIC ไฟล์ PDF Word Excel หรือ PowerPoint ไฟล์ละไม่เกิน {MOST_MB}
                &nbsp;MB รวมไม่เกิน {ATTACHMENTS_PER_TASK} ไฟล์ รูปใหญ่ถูกย่อให้ก่อนส่ง ไฟล์บันทึกทันทีที่ส่งเสร็จ
              </p>
            </div>
          ) : (
            <p className="max-w-[65ch]">{FULL} เอาไฟล์อื่นออกก่อนจึงแนบเพิ่มได้</p>
          ))}
        {removedAttachments.length > 0 && (
          <div className="border-t pt-2">
            <Disclosure summary={`ไฟล์ที่เอาออก (${removedAttachments.length})`}>
              {taken >= ATTACHMENTS_PER_TASK && (
                <p className="mt-1 mb-3 max-w-[65ch]">{FULL_TO_RESTORE}</p>
              )}
              <ul className="divide-y border-t">
                {removedAttachments.map((removed) => (
                  <RemovedFile
                    key={removed.id}
                    removed={removed}
                    isBeingRestored={restoring.isPending && restoring.variables.id === removed.id}
                    isHeldBack={isBusy || taken >= ATTACHMENTS_PER_TASK}
                    onRestore={() => restore(removed)}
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

const DRIVE_DOWN = {
  tone: 'error',
  title: 'แนบและเปิดไฟล์ไม่ได้ในขณะนี้',
  advice: `${UNREACHABLE} ส่วนอื่นของงานยังใช้ได้ตามปกติ`,
} as const;

const LINE_CANNOT_OPEN =
  'LINE เปิดเบราว์เซอร์ของเครื่องไม่ได้ ลองอีกครั้ง ถ้ายังไม่ได้ ให้เปิดระบบนี้ในเบราว์เซอร์ของเครื่อง';

interface FileRowProps {
  /** None for a file of a type that no Task takes. */
  kind?: FileKind;
  sizeBytes: number;
  /** More about the file, under its type and size. */
  details?: ReactNode;
  /** The name, which opens the file when it is in the Task. */
  name: ReactNode;
  state?: ReactNode;
  /** Whether `state` is something that went wrong. */
  isProblem?: boolean;
  /** The next thing to do with the file, right under what the row says. */
  nextStep?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

function FileRow({
  kind,
  sizeBytes,
  details,
  name,
  state,
  isProblem,
  nextStep,
  actions,
  children,
}: FileRowProps) {
  const Icon = kind ? ICONS[kind] : Paperclip;

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_12rem] gap-3">
          <Icon aria-hidden="true" className="mt-2.5 size-6 shrink-0 text-brand-primary" />
          <div className="min-w-0 wrap-anywhere">
            {name}
            <p className="text-14 text-text-secondary">
              {kind && `${FILE_KIND_LABELS[kind]} · `}
              {sizeInWords(sizeBytes)}
            </p>
            {details}
            <p role={isProblem ? 'alert' : 'status'} className="text-15">
              {state}
            </p>
            {nextStep}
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

interface AttachedFileProps {
  taskId: number;
  attachment: Attachment;
  /** In the LINE app, before another try at opening the file. */
  onTry: () => void;
  /** The file could not be opened. */
  onFailure: (error: unknown) => void;
  isBeingTakenOut: boolean;
  /** While any file is being taken out or restored. */
  isHeldBack: boolean;
  /** `canComeBack` is `false` for a file that is known to be gone from Google Drive. */
  onTakeOut: (canComeBack: boolean) => void;
}

function AttachedFile({
  taskId,
  attachment,
  onTry,
  onFailure,
  isBeingTakenOut,
  isHeldBack,
  onTakeOut,
}: AttachedFileProps) {
  const { fileName, mimeType, sizeBytes, isRemovable } = attachment;
  const kind = kindOfMimeType(mimeType);
  const address = addressOfAttachment(taskId, attachment);
  const picture = useOpenLayer(`picture-${attachment.id}`);
  const nameRef = useRef<HTMLButtonElement>(null);
  const check = useCheckAttachment(taskId);
  const failed = (error: unknown) => {
    if (!isMissingInDrive(error)) {
      onFailure(error);
    }
  };
  const outside = useOpenOutside(taskId, attachment, {
    isNeeded: kind !== 'image',
    nameRef,
    onTry,
    onFailure: failed,
  });
  const { error, isPending } = outside ?? check;
  // Known only once someone has tried. The row says it, so the card does not.
  const isMissing = isMissingInDrive(error);

  return (
    <FileRow
      kind={kind}
      sizeBytes={sizeBytes}
      isProblem={isMissing}
      state={
        isMissing ? (
          <>
            <Badge variant="error">ไม่พบไฟล์นี้ใน Google Drive</Badge> ไฟล์ถูกลบจาก Google Drive โดยตรง
          </>
        ) : isPending ? (
          'กำลังเปิดไฟล์…'
        ) : (
          outside?.isSent && 'เปิดไฟล์ในเบราว์เซอร์ของเครื่องแล้ว ถ้าไม่เห็นไฟล์ ให้แตะชื่อไฟล์อีกครั้ง'
        )
      }
      nextStep={
        outside?.openReady && (
          <Button
            ref={focusOnMount}
            variant="secondary"
            size="sm"
            className="mt-1"
            aria-label={`เปิดไฟล์ ${fileName}`}
            onClick={outside.openReady}
          >
            เปิดไฟล์
          </Button>
        )
      }
      actions={
        isRemovable && (
          <ConfirmStep
            action="เอาออก"
            subject={fileName}
            question={`เอา ${fileName} ออกจากงานนี้ ${
              isMissing
                ? 'รายการนี้จะหายจากงาน'
                : 'ไฟล์จะย้ายไปถังขยะของ Google Drive กู้คืนจากหน้านี้ได้ภายใน 30 วัน'
            }`}
            cancelLabel="เก็บไฟล์ไว้"
            pendingLabel="กำลังเอาออก…"
            isPending={isBeingTakenOut}
            disabled={isHeldBack}
            onConfirm={() => onTakeOut(!isMissing)}
          />
        )
      }
      name={
        isMissing ? (
          // In place of the link or button that had the focus.
          <p ref={focusOnMount} tabIndex={-1} className="flex min-h-11 items-center font-medium">
            {fileName}
          </p>
        ) : kind === 'image' ? (
          <button
            ref={nameRef}
            type="button"
            aria-haspopup="dialog"
            className={openClass}
            onClick={picture.open}
          >
            {fileName}
          </button>
        ) : outside ? (
          <button ref={nameRef} type="button" className={openClass} onClick={outside.start}>
            {fileName}
          </button>
        ) : (
          <a
            href={address}
            download={fileName}
            className={openClass}
            onClick={(event) => {
              event.preventDefault();
              if (!check.isPending) {
                check.mutate(attachment, {
                  onSuccess: () => download(address, fileName),
                  onError: failed,
                });
              }
            }}
          >
            {fileName}
          </a>
        )
      }
    >
      {picture.isOpen && (
        <PictureDialog
          name={fileName}
          src={address}
          openerRef={nameRef}
          onClose={picture.close}
          onError={() =>
            check.mutate(attachment, {
              // It opens, so the picture itself is broken or the connection was for a moment.
              onSuccess: () => onFailure(undefined),
              onError: failed,
            })
          }
        />
      )}
    </FileRow>
  );
}

/** Leaves the page where it is, which going to the address would not if the file failed after all. */
function download(address: string, fileName: string) {
  const link = document.createElement('a');
  link.href = address;
  link.download = fileName;
  link.click();
}

interface RemovedFileProps {
  removed: RemovedAttachment;
  isBeingRestored: boolean;
  /** While any file is being taken out or restored, or when the Task has no room. */
  isHeldBack: boolean;
  onRestore: () => void;
}

/** A Removed Attachment. Its name opens nothing, because the file is in the trash. */
function RemovedFile({
  removed: { fileName, mimeType, sizeBytes, removedBy, removedAt, restorableUntil },
  isBeingRestored,
  isHeldBack,
  onRestore,
}: RemovedFileProps) {
  const lastDay = onThaiClock(Date.parse(restorableUntil)).slice(0, 10);

  return (
    <FileRow
      kind={kindOfMimeType(mimeType)}
      sizeBytes={sizeBytes}
      name={<p className="flex min-h-11 items-center font-medium">{fileName}</p>}
      details={
        <>
          <p className="text-14 text-text-secondary">
            {removedBy && `${removedBy} `}เอาออกเมื่อ {formatThaiMoment(removedAt)}
          </p>
          <p className="text-15">กู้คืนได้ถึง {formatThaiShortDate(lastDay)}</p>
        </>
      }
      actions={
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${isBeingRestored ? 'กำลังกู้คืน' : 'กู้คืน'} ${fileName}`}
          disabled={isHeldBack}
          onClick={onRestore}
        >
          {isBeingRestored ? 'กำลังกู้คืน…' : 'กู้คืน'}
        </Button>
      }
    />
  );
}

interface OutgoingRowProps {
  outgoing: OutgoingFile;
  /** None when this person cannot attach to the Task any more. */
  onSendAgain?: () => void;
  onDrop: () => void;
}

function OutgoingRow({ outgoing, onSendAgain, onDrop }: OutgoingRowProps) {
  const {
    file: { name, size },
    state,
    reason,
  } = outgoing;

  return (
    <FileRow
      kind={kindOfChosen(name)}
      sizeBytes={size}
      name={<p className="flex min-h-11 items-center font-medium">{name}</p>}
      isProblem={state !== 'sending'}
      state={
        state === 'sending' ? (
          <Badge>กำลังส่ง…</Badge>
        ) : (
          <>
            <Badge variant="error">{state === 'failed' ? 'ส่งไม่สำเร็จ' : 'แนบไม่ได้'}</Badge> {reason}
          </>
        )
      }
      actions={
        state !== 'sending' && (
          <div className="flex flex-wrap gap-1">
            {state === 'failed' && onSendAgain && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`ส่งอีกครั้ง ${name}`}
                onClick={onSendAgain}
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
