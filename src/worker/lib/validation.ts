import type { Context } from 'hono';
import type { z } from 'zod';

type ValidationResult = { success: true } | { success: false; error: z.core.$ZodError };

/** Pass as the third argument of `zValidator` to answer invalid input with the standard error envelope. */
export function rejectInvalid(result: ValidationResult, c: Context) {
  if (result.success) {
    return undefined;
  }

  return answerInvalid(
    c,
    result.error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
  );
}

/** The same answer, for what only a look at the stored item can find wrong. */
export const answerInvalid = (c: Context, details: { path: string; message: string }[]) =>
  c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request payload', details } }, 400);
