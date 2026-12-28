import { REVIEW_NOTE_MAX_LENGTH } from '@shared/schemas/auth';
import { FormField } from '@/components/form-field';
import { Textarea } from '@/components/ui/textarea';

interface NoteFieldProps {
  /** Who gets to read it. */
  hint: string;
  value: string;
  onChange: (note: string) => void;
  disabled: boolean;
}

/** What an admin writes about a decision. */
export function NoteField({ hint, value, onChange, disabled }: NoteFieldProps) {
  return (
    <FormField label="หมายเหตุ" hint={hint} optional>
      {(control) => (
        <Textarea
          {...control}
          name="note"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={REVIEW_NOTE_MAX_LENGTH}
          disabled={disabled}
        />
      )}
    </FormField>
  );
}
