import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '@/components/ui/button';

/** A second tap that comes sooner may belong to the one that opened the dialog. */
const DOUBLE_TAP_MS = 500;

/** Neither on the picture nor on its name, whose words can be selected, nor on the button. */
const isBeside = (target: EventTarget | null) =>
  !(target instanceof Element && target.closest('img, h2, button'));

interface PictureDialogProps {
  /** Heads the dialog, and is what a screen reader reads in place of the picture. */
  name: string;
  src: string;
  /** What opens the picture. It has the focus once the dialog is gone. */
  openerRef: RefObject<HTMLElement | null>;
  /** It closed, by the person or because of an error. Taking it off the page does not call this. */
  onClose: () => void;
  /** The picture did not open while someone waited for it. The dialog closes, as there is nothing to show. */
  onError?: () => void;
}

/** One picture over the page, whole on any screen (DESIGN.md "Modal"). It is open for as long as it is there. */
export function PictureDialog({ name, src, openerRef, onClose, onError }: PictureDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const openedAt = useRef(0);
  const pressed = useRef<EventTarget>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  // Before the browser takes the dialog away, or it would not give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    // The browser gives the focus back to what has it now. Safari does not give it to a tapped button,
    // and nothing has it after loading the page again.
    openerRef.current?.focus();
    dialog?.showModal();
    openedAt.current = performance.now();
    // A name that scrolls would take the focus first.
    closeRef.current?.focus();
    return () => dialog?.close();
  }, [openerRef]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Every way to close it ends here once, however often it is asked to close. A dialog that was
      // taken off the page, or is open again, has not been closed by anyone.
      onClose={({ currentTarget }) => {
        if (currentTarget.isConnected && !currentTarget.open) {
          onClose();
        }
      }}
      onPointerDown={({ target }) => {
        pressed.current = target;
      }}
      onClick={({ target, currentTarget }) => {
        if (
          isBeside(target) &&
          // Selecting the name may end beside it.
          isBeside(pressed.current) &&
          performance.now() - openedAt.current > DOUBLE_TAP_MS
        ) {
          currentTarget.close();
        }
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(60rem,calc(100vw-2rem))] flex-col rounded-28 border border-transparent bg-surface-base p-4 text-text-primary shadow-lift backdrop:bg-brand-dark/50 open:flex sm:p-5"
    >
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 pb-3">
        {/* A very long name in very large text scrolls, or it would leave the picture no room. */}
        <h2
          id={titleId}
          className="max-h-[30dvh] min-w-0 flex-[1_1_7rem] overflow-y-auto pt-2 text-row-title wrap-anywhere"
        >
          {name}
        </h2>
        <Button
          ref={closeRef}
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden="true" />
          ปิดรูป
        </Button>
      </div>
      <div className="flex min-h-0 flex-col items-center justify-center rounded-14 bg-surface-soft">
        <p role="status">
          {!isLoaded && <span className="flex min-h-64 items-center">กำลังเปิดไฟล์…</span>}
        </p>
        <img
          src={src}
          alt={name}
          hidden={!isLoaded}
          // The room that the name and the space around it leave. A name of several lines takes more.
          className="max-h-[calc(100dvh-8rem)] min-h-0 max-w-full object-contain"
          onLoad={() => setIsLoaded(true)}
          onError={() => {
            if (ref.current?.open) {
              ref.current.close();
              onError?.();
            }
          }}
        />
      </div>
    </dialog>
  );
}
