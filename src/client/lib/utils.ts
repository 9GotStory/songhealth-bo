import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge knows only Tailwind's own names. Without these it reads `text-copy` as a colour and
// drops it beside a text colour. Keep them in step with the tokens in src/client/index.css.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['headline', 'page-title', 'card-title', 'row-title', 'copy', '15', '14', '13', 'tab'],
      radius: ['14', '18', '24', '28', 'pill'],
      shadow: ['header', 'soft', 'lift'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
