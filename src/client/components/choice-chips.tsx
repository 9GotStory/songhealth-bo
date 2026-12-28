interface ChoiceChipsProps<Value extends string> {
  /** Names the group for a screen reader. */
  label: string;
  name: string;
  value: Value;
  choices: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}

/** A filter of a few choices, all in sight. Each chip is a real radio button. */
export function ChoiceChips<Value extends string>({
  label,
  name,
  value,
  choices,
  onChange,
}: ChoiceChipsProps<Value>) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <label
            key={choice.value}
            className="relative inline-flex min-h-11 cursor-pointer items-center rounded-pill border border-border-input bg-surface-base px-4 py-1.5 text-15 font-medium text-text-primary hover:border-brand-primary has-checked:border-brand-dark has-checked:bg-brand-dark has-checked:text-surface-base has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-primary motion-safe:transition-colors forced-colors:has-checked:bg-[Highlight] forced-colors:has-checked:text-[HighlightText]"
          >
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={choice.value === value}
              onChange={() => onChange(choice.value)}
              className="absolute inset-0 size-full cursor-pointer appearance-none rounded-pill focus-visible:outline-none"
            />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
