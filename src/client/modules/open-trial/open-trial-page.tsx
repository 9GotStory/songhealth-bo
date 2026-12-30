import type { TrialFile } from '@shared/schemas/open-trial';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { CardSection } from '@/components/card-section';
import { Fact, FactList } from '@/components/fact-list';
import { NotFoundPage } from '@/components/not-found-page';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { failureAdvice, hasErrorCode } from '@/lib/api';
import { FILE_KIND_LABELS } from '@/lib/file-kind';
import { isInLineApp } from '@/lib/line';
import {
  privateAddressOf,
  publicAddressOf,
  trialFilesQueryOptions,
  useLineWindow,
} from './queries';
import { useTrialLog, wordsOfError } from './trial-log';

export const OPEN_TRIAL_PATH = '/open-trial';

const TITLE = 'ลองเปิดไฟล์ในแอป LINE';

/** As long as asking Google Drive about a file takes. */
const DRIVE_WAIT_MS = 2_000;

/**
 * Tries on a real phone which way of opening a file works in the LINE app. Staging only, and #88 takes it
 * out (docs/discovery/decisions.md, 158).
 */
export function OpenTrialPage() {
  const files = useQuery(trialFilesQueryOptions);

  if (files.data) {
    return <Trial files={files.data} />;
  }
  if (hasErrorCode(files.error, 'NOT_FOUND')) {
    return <NotFoundPage />;
  }
  return (
    <>
      <PageHeader title={TITLE} />
      {files.isError ? (
        <LoadError
          title="โหลดไฟล์ทดลองไม่สำเร็จ"
          retryLabel="โหลดไฟล์ทดลองอีกครั้ง"
          onRetry={() => void files.refetch()}
        >
          {failureAdvice(files.error)}
        </LoadError>
      ) : (
        <ListSkeleton label="กำลังโหลดไฟล์ทดลอง" />
      )}
    </>
  );
}

/** What the browser says of itself, without the model of the phone. */
function describeDevice() {
  const agent = navigator.userAgent;
  const line = /\bLine\/([\d.]+)/.exec(agent)?.[1];
  const iPhone = /\bOS ([\d_]+) like Mac/.exec(agent)?.[1]?.replaceAll('_', '.');
  const android = /\bAndroid [\d.]+/.exec(agent)?.[0];
  return {
    line: !line ? 'ไม่ใช่' : isInLineApp() ? `ใช่ รุ่น ${line}` : `ใช่ รุ่น ${line} แต่ไม่ได้เปิดผ่านลิงก์ LIFF`,
    system: iPhone ? `iOS ${iPhone}` : (android ?? 'ไม่ใช่มือถือ'),
  };
}

function Trial({ files }: { files: TrialFile[] }) {
  const { lines, add } = useTrialLog();
  const lineWindow = useLineWindow();
  const [device] = useState(describeDevice);

  const startFailure = lineWindow.error ?? lineWindow.data?.failure;
  const liffState = lineWindow.isPending
    ? 'กำลังเริ่ม…'
    : startFailure
      ? `เริ่มไม่ได้ ${wordsOfError(startFailure)}`
      : 'เริ่มแล้ว';

  const openOutside = (file: TrialFile) => {
    const name = FILE_KIND_LABELS[file.kind];
    try {
      lineWindow.data?.openOutside(publicAddressOf(file));
      add(`สั่งเปิด ${name} แล้ว`);
    } catch (error) {
      add(`เปิด ${name} ไม่ได้ ${wordsOfError(error)}`);
    }
  };

  const outsideButtons = (way: string, open: (file: TrialFile) => void) =>
    files.map((file) => (
      <Button
        key={file.kind}
        variant="secondary"
        className="max-w-full wrap-anywhere"
        disabled={!lineWindow.data}
        aria-label={`เปิด ${FILE_KIND_LABELS[file.kind]} ${way}`}
        onClick={() => {
          add(`แตะ ${FILE_KIND_LABELS[file.kind]} ${way}`);
          open(file);
        }}
      >
        เปิด {FILE_KIND_LABELS[file.kind]}
      </Button>
    ));

  return (
    <>
      <PageHeader
        title={TITLE}
        lead="หน้าชั่วคราวสำหรับลองบนเครื่องจริง แตะทีละไฟล์ให้ครบทั้งสามวิธี แล้วคัดลอกผลลองด้านล่างส่งกลับ ไฟล์ทั้งหมดเป็นไฟล์สมมติ"
      />
      <CardSection title="เครื่องที่ใช้ลอง">
        <FactList>
          <Fact term="เปิดในแอป LINE">{device.line}</Fact>
          <Fact term="ระบบของเครื่อง">{device.system}</Fact>
          <Fact term="LIFF">
            <span role="status">{liffState}</span>
          </Fact>
        </FactList>
      </CardSection>
      <Way title="1. ลิงก์ธรรมดา" about="ไปที่ไฟล์ตรงๆ ในหน้าต่างเดิม">
        {files.map((file) => (
          <Button key={file.kind} variant="secondary" className="max-w-full wrap-anywhere" asChild>
            <a
              href={privateAddressOf(file)}
              aria-label={`เปิด ${FILE_KIND_LABELS[file.kind]} ลิงก์ธรรมดา`}
              onClick={() => add(`แตะ ${FILE_KIND_LABELS[file.kind]} ลิงก์ธรรมดา`)}
            >
              เปิด {FILE_KIND_LABELS[file.kind]}
            </a>
          </Button>
        ))}
      </Way>
      <Way title="2. เบราว์เซอร์ของเครื่องทันที" about="ออกจาก LINE ไปเปิดในเบราว์เซอร์ของเครื่องทันทีที่แตะ">
        {outsideButtons('เบราว์เซอร์ของเครื่องทันที', openOutside)}
      </Way>
      <Way
        title="3. เบราว์เซอร์ของเครื่องหลังรอ 2 วินาที"
        about="แตะแล้วรอ 2 วินาที เหมือนตอนที่ระบบตรวจไฟล์กับ Google Drive ก่อนเปิด"
      >
        {outsideButtons('เบราว์เซอร์ของเครื่องหลังรอ 2 วินาที', (file) => {
          window.setTimeout(() => openOutside(file), DRIVE_WAIT_MS);
        })}
      </Way>
      <Report
        text={[
          `แอป LINE: ${device.line}`,
          `ระบบของเครื่อง: ${device.system}`,
          `LIFF: ${liffState}`,
          ...lines,
        ].join('\n')}
      />
    </>
  );
}

function Way({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <CardSection title={title}>
      <p className="max-w-[65ch]">{about}</p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </CardSection>
  );
}

function Report({ text }: { text: string }) {
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [outcome, setOutcome] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setOutcome('คัดลอกผลลองแล้ว');
    } catch {
      boxRef.current?.focus();
      boxRef.current?.select();
      setOutcome('เบราว์เซอร์นี้ไม่ให้คัดลอกด้วยปุ่ม เลือกข้อความไว้ให้แล้ว แตะค้างที่ข้อความแล้วคัดลอก');
    }
  };

  return (
    <CardSection title="ผลลอง">
      <p className="max-w-[65ch]">หน้านี้รู้ไม่ได้ว่าไฟล์เปิดขึ้นจริงหรือไม่ จดสิ่งที่เห็นบนจอส่งมาพร้อมข้อความนี้ด้วย</p>
      <Textarea ref={boxRef} readOnly rows={10} aria-label="ผลลอง" value={text} />
      <Button onClick={() => void copy()}>คัดลอกผลลอง</Button>
      <p role="status">{outcome}</p>
    </CardSection>
  );
}
