import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('keeps a type size of the design system beside a text colour', () => {
    expect(cn('text-copy', 'text-surface-base')).toBe('text-copy text-surface-base');
  });

  it('lets a later type size, radius or shadow of the design system win', () => {
    expect(cn('text-copy', 'text-14')).toBe('text-14');
    expect(cn('rounded-24', 'rounded-pill')).toBe('rounded-pill');
    expect(cn('shadow-soft', 'shadow-lift')).toBe('shadow-lift');
  });
});
