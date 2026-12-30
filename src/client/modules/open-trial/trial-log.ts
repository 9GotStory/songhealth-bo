import { useCallback, useEffect, useRef, useState } from 'react';
import { LineUnavailableError, LineWouldLeaveError } from '@/lib/line';
import { attempt } from '@/lib/storage';

// Opening a file may load the page again, so what happened before stays in this tab.
const LOG_KEY = 'open-trial-log';

const LONGEST_MESSAGE = 200;

const readLog = (): string[] =>
  attempt(() => JSON.parse(sessionStorage.getItem(LOG_KEY) ?? '[]') as string[]) ?? [];

/** What went wrong, in words that can be sent to someone else. */
export function wordsOfError(error: unknown): string {
  if (error instanceof LineWouldLeaveError) {
    return 'แอป LINE ไม่ได้ส่งข้อมูลที่ LIFF ต้องใช้มา ถ้าเริ่มต่อจะถูกพาออกจากหน้านี้';
  }
  if (error instanceof LineUnavailableError && error.cause) {
    return wordsOfError(error.cause);
  }
  if (typeof error !== 'object' || error === null) {
    return withoutSecrets(String(error));
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  const known = [code, message].filter((part) => typeof part === 'string' && part !== '');
  return known.length > 0
    ? withoutSecrets(known.join(' '))
    : `ไม่มีข้อความ มีแต่ ${withoutSecrets(Object.keys(error).join(', '))}`;
}

/** A token, or an address that may hold one, is a long run without a space. */
const withoutSecrets = (words: string) =>
  words.replace(/[!-~]{32,}/g, '(ตัดออก)').slice(0, LONGEST_MESSAGE);

/** What happened on the page so far, one line each, with the time. */
export function useTrialLog() {
  const [lines, setLines] = useState(readLog);
  const latest = useRef(lines);
  const hasOpened = useRef(false);
  const lastTap = useRef('');

  const add = useCallback((words: string) => {
    const time = new Date().toLocaleTimeString('en-GB');
    latest.current = [...latest.current, `${time} ${words}`];
    // At once, because the page may be gone right after a tap.
    attempt(() => sessionStorage.setItem(LOG_KEY, JSON.stringify(latest.current)));
    setLines(latest.current);
  }, []);

  /** What goes wrong from here on belongs to this tap, as far as the page can tell. */
  const tap = useCallback(
    (words: string) => {
      lastTap.current = words;
      add(`แตะ ${words}`);
    },
    [add],
  );

  useEffect(() => {
    if (!hasOpened.current) {
      hasOpened.current = true;
      add('เปิดหน้านี้');
    }
    const onVisibility = () => add(document.hidden ? 'ออกจากหน้านี้' : 'กลับมาที่หน้านี้');
    const addError = (error: unknown) => {
      const when = lastTap.current && `หลังแตะ ${lastTap.current}`;
      add(`ข้อผิดพลาด${when} ${wordsOfError(error)}`);
    };
    const onRejection = ({ reason }: PromiseRejectionEvent) => addError(reason);
    const onError = ({ error, message }: ErrorEvent) => addError(error ?? message);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('error', onError);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('error', onError);
    };
  }, [add]);

  return { lines, add, tap };
}
