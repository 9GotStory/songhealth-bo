import type { TrialFileKind } from '@shared/schemas/open-trial';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CardSection } from '@/components/card-section';
import { Fact, FactList } from '@/components/fact-list';
import { FormField } from '@/components/form-field';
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
  trialKindsQueryOptions,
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
  const kinds = useQuery(trialKindsQueryOptions);

  if (kinds.data) {
    return <Trial kinds={kinds.data} />;
  }
  if (hasErrorCode(kinds.error, 'NOT_FOUND')) {
    return <NotFoundPage />;
  }
  return (
    <>
      <PageHeader title={TITLE} />
      {kinds.isError ? (
        <LoadError
          title="โหลดไฟล์ทดลองไม่สำเร็จ"
          retryLabel="โหลดไฟล์ทดลองอีกครั้ง"
          onRetry={() => void kinds.refetch()}
        >
          {failureAdvice(kinds.error)}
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

/** What the buttons, the headings and the report call each way of opening a file. */
const WAYS = {
  link: 'ลิงก์ธรรมดา',
  atOnce: 'เบราว์เซอร์ของเครื่องทันที',
  afterWait: 'เบราว์เซอร์ของเครื่องหลังรอ 2 วินาที',
};

const buttonProps = (kind: TrialFileKind, way: string) => ({
  variant: 'secondary' as const,
  className: 'max-w-full wrap-anywhere',
  'aria-label': `เปิด ${FILE_KIND_LABELS[kind]} ${way}`,
});

function Trial({ kinds }: { kinds: TrialFileKind[] }) {
  const { lines, add, tap } = useTrialLog();
  const lineWindow = useLineWindow();
  const [device] = useState(describeDevice);

  const { isPending } = lineWindow;
  const startFailure = lineWindow.error ?? lineWindow.data?.failure;
  // A line of its own each time, because the page may load again between two taps.
  useEffect(() => {
    if (!isPending) {
      add(startFailure ? `LIFF เริ่มไม่ได้ ${wordsOfError(startFailure)}` : 'LIFF เริ่มแล้ว');
    }
  }, [add, isPending, startFailure]);

  const openOutside = (kind: TrialFileKind, way: string) => {
    const what = `${FILE_KIND_LABELS[kind]} ${way}`;
    try {
      lineWindow.data?.openOutside(publicAddressOf(kind));
      add(`สั่งเปิด ${what} แล้ว`);
    } catch (error) {
      add(`เปิด ${what} ไม่ได้ ${wordsOfError(error)}`);
    }
  };

  const outsideButtons = (way: string, open: (kind: TrialFileKind) => void) =>
    kinds.map((kind) => (
      <Button
        key={kind}
        {...buttonProps(kind, way)}
        disabled={!lineWindow.data}
        onClick={() => {
          tap(`${FILE_KIND_LABELS[kind]} ${way}`);
          open(kind);
        }}
      >
        เปิด {FILE_KIND_LABELS[kind]}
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
            {startFailure ? (
              <span role="alert">เริ่มไม่ได้ สาเหตุอยู่ในผลลอง</span>
            ) : (
              <span role="status">{isPending ? 'กำลังเริ่ม…' : 'เริ่มแล้ว'}</span>
            )}
          </Fact>
        </FactList>
      </CardSection>
      <Way title={`1. ${WAYS.link}`} about="ไปที่ไฟล์ตรงๆ ในหน้าต่างเดิม">
        {kinds.map((kind) => (
          <Button key={kind} {...buttonProps(kind, WAYS.link)} asChild>
            <a
              href={privateAddressOf(kind)}
              onClick={() => tap(`${FILE_KIND_LABELS[kind]} ${WAYS.link}`)}
            >
              เปิด {FILE_KIND_LABELS[kind]}
            </a>
          </Button>
        ))}
      </Way>
      <Way title={`2. ${WAYS.atOnce}`} about="ออกจาก LINE ไปเปิดในเบราว์เซอร์ของเครื่องทันทีที่แตะ">
        {outsideButtons(WAYS.atOnce, (kind) => openOutside(kind, WAYS.atOnce))}
      </Way>
      <Way
        title={`3. ${WAYS.afterWait}`}
        about="แตะแล้วรอ 2 วินาที เหมือนตอนที่ระบบตรวจไฟล์กับ Google Drive ก่อนเปิด"
      >
        {outsideButtons(WAYS.afterWait, (kind) => {
          window.setTimeout(() => openOutside(kind, WAYS.afterWait), DRIVE_WAIT_MS);
        })}
      </Way>
      <Report
        text={[`แอป LINE: ${device.line}`, `ระบบของเครื่อง: ${device.system}`, ...lines].join('\n')}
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
  const [copying, setCopying] = useState<'done' | 'refused'>();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopying('done');
    } catch {
      boxRef.current?.focus();
      boxRef.current?.select();
      setCopying('refused');
    }
  };

  return (
    <CardSection title="ส่งผลกลับ">
      <FormField label="ผลลอง" hint="หน้านี้รู้ไม่ได้ว่าไฟล์เปิดขึ้นจริงหรือไม่ จดสิ่งที่เห็นบนจอส่งมาพร้อมข้อความนี้ด้วย">
        {(control) => <Textarea {...control} ref={boxRef} readOnly rows={10} value={text} />}
      </FormField>
      <Button onClick={() => void copy()}>คัดลอกผลลอง</Button>
      <p role="status">{copying === 'done' && 'คัดลอกผลลองแล้ว'}</p>
      {copying === 'refused' && (
        <p role="alert">เบราว์เซอร์นี้ไม่ให้คัดลอกด้วยปุ่ม เลือกข้อความไว้ให้แล้ว แตะค้างที่ข้อความแล้วคัดลอก</p>
      )}
    </CardSection>
  );
}
