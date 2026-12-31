import { useEffectEvent, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/utils';

/** A second tap that comes sooner may belong to the one that opened the modal. */
const DOUBLE_TAP_MS = 500;

interface ModalProps {
  ref: RefObject<HTMLDialogElement | null>;
  /** The id of the heading that names it. */
  titleId: string;
  /** What opened it. It has the focus once the modal is gone. */
  openerRef: RefObject<HTMLElement | null>;
  /** Moves the focus to what the person came for. */
  onOpen: () => void;
  /** It closed, by the person or by `close()` of the `ref`. Taking it off the page does not call this. */
  onClose: () => void;
  /** Whether a tap there is one beside what the modal holds, which closes it. */
  isBeside: (target: EventTarget | null) => boolean;
  /** Its place, its size and its corners. */
  className: string;
  children: ReactNode;
}

/** A `<dialog>` over the page (DESIGN.md "Modal"). It is open for as long as it is there. */
export function Modal({
  ref,
  titleId,
  openerRef,
  onOpen,
  onClose,
  isBeside,
  className,
  children,
}: ModalProps) {
  const openedAt = useRef(0);
  const pressed = useRef<EventTarget>(null);
  const opened = useEffectEvent(onOpen);

  // Before the browser takes the dialog away, or it would not give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    // The browser gives the focus back to what has it now. Safari does not give it to a tapped button,
    // and nothing has it after loading the page again.
    openerRef.current?.focus();
    dialog?.showModal();
    openedAt.current = performance.now();
    opened();
    return () => dialog?.close();
  }, [ref, openerRef]);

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
          // Selecting words may end beside them.
          isBeside(pressed.current) &&
          performance.now() - openedAt.current > DOUBLE_TAP_MS
        ) {
          currentTarget.close();
        }
      }}
      className={cn(
        'border border-transparent bg-surface-base text-text-primary shadow-lift backdrop:bg-brand-dark/50',
        className,
      )}
    >
      {children}
    </dialog>
  );
}
