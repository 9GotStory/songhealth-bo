import { ATTACHMENT_LINK_MS, type Attachment } from '@shared/schemas/attachments';
import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { isInLineApp, opensOnlyDuringTap, type LineWindow } from '@/lib/line';
import { useLineWindow, useLinkForOutside } from './queries';

interface ReadyLink {
  path: string;
  line: LineWindow;
  /** In milliseconds since 1970. */
  endsAt: number;
}

interface Options {
  /** The LINE app shows this kind of file nowhere. */
  isNeeded: boolean;
  /** The name of the file, which starts all of this. */
  nameRef: RefObject<HTMLButtonElement | null>;
  onTry: () => void;
  onFailure: (error: unknown) => void;
}

/**
 * Opens a file in the phone's own browser through an Attachment Link, because the LINE app drops every
 * download (DESIGN.md "ไฟล์แนบ"). `undefined` in any other browser, and for a picture.
 */
export function useOpenOutside(
  taskId: number,
  attachment: Attachment,
  { isNeeded, nameRef, onTry, onFailure }: Options,
) {
  const isUsed = isNeeded && isInLineApp();
  const link = useLinkForOutside(taskId, useLineWindow(isUsed));
  const [ready, setReady] = useState<ReadyLink>();
  const [isSent, setIsSent] = useState(false);

  const dropButton = () => {
    flushSync(() => setReady(undefined));
    // Only when the button took the focus with it. Someone may be busy elsewhere by now.
    if (document.activeElement === document.body) {
      nameRef.current?.focus({ preventScroll: true });
    }
  };
  const dropOldLink = useEffectEvent(dropButton);
  useEffect(() => {
    if (ready) {
      const timer = setTimeout(() => dropOldLink(), ready.endsAt - Date.now());
      return () => clearTimeout(timer);
    }
  }, [ready]);

  const send = ({ path, line }: Omit<ReadyLink, 'endsAt'>) => {
    const failed = (error: unknown) => {
      setIsSent(false);
      onFailure(error);
    };
    try {
      line.openOutside(path, failed);
      setIsSent(true);
    } catch (error) {
      failed(error);
    }
  };

  const start = () => {
    if (link.isPending) {
      return;
    }
    const startedAt = Date.now();
    onTry();
    setReady(undefined);
    setIsSent(false);
    link.mutate(attachment, {
      onSuccess: (made) => {
        if (opensOnlyDuringTap()) {
          setReady({ ...made, endsAt: startedAt + ATTACHMENT_LINK_MS });
        } else {
          send(made);
        }
      },
      onError: onFailure,
    });
  };

  return isUsed
    ? {
        start,
        isPending: link.isPending,
        error: link.error,
        isSent,
        /** There while a tap on a button can open the file. */
        openReady:
          ready &&
          (() => {
            if (Date.now() >= ready.endsAt) {
              // The phone slept, and held back the timer that takes the button away.
              start();
              return;
            }
            // An iPhone allows this only as the first thing that the tap does.
            send(ready);
            dropButton();
          }),
      }
    : undefined;
}
