import { X } from 'lucide-react';
import { useId, type ReactNode, type RefObject } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';

interface SheetProps {
  /** Its `close()` is for once something was chosen. */
  ref: RefObject<HTMLDialogElement | null>;
  title: string;
  /** What opened it. It has the focus once the sheet is gone. */
  openerRef: RefObject<HTMLElement | null>;
  /** Moves the focus to what the person came for. */
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** Choices for one field: up from the foot of a phone, and in the middle of a wider screen. */
export function Sheet({ ref, title, openerRef, onOpen, onClose, children }: SheetProps) {
  const titleId = useId();

  return (
    <Modal
      ref={ref}
      titleId={titleId}
      openerRef={openerRef}
      onOpen={onOpen}
      onClose={onClose}
      // All of the sheet belongs to what is in it, so only the page around it is left.
      isBeside={(target) => target === ref.current}
      className="mx-auto mt-auto mb-0 max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-28 border border-transparent bg-surface-base p-0 text-text-primary shadow-lift backdrop:bg-brand-dark/50 sm:my-auto sm:rounded-28"
    >
      <div className="px-[min(1rem,5vw)] pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-3 pl-1">
          <h2 id={titleId} className="text-card-title">
            {title}
          </h2>
          <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.close()}>
            <X aria-hidden="true" />
            ปิด
          </Button>
        </div>
        {children}
      </div>
    </Modal>
  );
}
