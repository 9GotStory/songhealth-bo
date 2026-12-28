import { useId, type ReactNode } from 'react';

interface FieldControl {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

interface FormFieldProps {
  label: string;
  /** Help that stands under the label before anything goes wrong. */
  hint?: string;
  error?: string;
  /** Marks the field as one that may stay empty. Every other field is required. */
  optional?: boolean;
  /** Renders the control with the props that tie it to its label, hint and error. */
  children: (control: FieldControl) => ReactNode;
}

export function FormField({ label, hint, error, optional, children }: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ');

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="font-medium text-brand-dark">
        {label}
        {optional && <OptionalMark />}
      </label>
      {hint && (
        <p id={hintId} className="text-14 text-text-secondary-on-soft">
          {hint}
        </p>
      )}
      <div className="mt-1.5">
        {children({
          id,
          'aria-describedby': describedBy || undefined,
          'aria-invalid': error ? true : undefined,
        })}
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

export function OptionalMark() {
  return <span className="font-normal text-text-secondary-on-soft"> (ไม่บังคับ)</span>;
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-1 text-15 font-medium text-status-error">
      {children}
    </p>
  );
}
