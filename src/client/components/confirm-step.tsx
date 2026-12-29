import { useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/button';
import { focusOnMount } from '@/lib/focus';

interface ConfirmStepProps {
  /** What happens, on the button that asks first and on the one that then does it. */
  action: string;
  /** Names the item and says what follows. */
  question: string;
  cancelLabel: string;
  pendingLabel: string;
  /** While this very action is under way. */
  isPending: boolean;
  /** While this action or another one that it must wait for is under way. */
  disabled: boolean;
  onConfirm: () => void;
  /**
   * The item, when the same button stands on several rows of a list. A screen reader says it after
   * the action, and the button is a light one.
   */
  subject?: string;
  /** A field to fill in before confirming. */
  children?: ReactNode;
}

/** A button for what withdraws or removes. It asks in its own place (DESIGN.md "ขั้นยืนยัน"). */
export function ConfirmStep({
  action,
  question,
  cancelLabel,
  pendingLabel,
  isPending,
  disabled,
  onConfirm,
  subject,
  children,
}: ConfirmStepProps) {
  const [isAsking, setIsAsking] = useState(false);
  const questionId = useId();
  const askRef = useRef<HTMLButtonElement>(null);

  if (!isAsking) {
    return (
      <Button
        ref={askRef}
        variant={subject ? 'ghost' : 'outline'}
        size={subject ? 'sm' : 'default'}
        aria-label={subject && `${action} ${subject}`}
        disabled={disabled}
        onClick={() => setIsAsking(true)}
      >
        {action}
      </Button>
    );
  }
  return (
    <div
      ref={focusOnMount}
      role="group"
      tabIndex={-1}
      aria-labelledby={questionId}
      className="w-full border-t pt-4"
    >
      <p id={questionId} className="max-w-[65ch] font-medium wrap-anywhere">
        {question}
      </p>
      {children && <div className="mt-4">{children}</div>}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button variant="destructive" disabled={disabled} onClick={onConfirm}>
          {isPending ? pendingLabel : action}
        </Button>
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={() => {
            // The button that asked must be back before it can take focus.
            flushSync(() => setIsAsking(false));
            askRef.current?.focus();
          }}
        >
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}
