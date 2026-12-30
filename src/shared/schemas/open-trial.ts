import { z } from 'zod';

/** The kinds of file that the trial of opening files in the LINE app has. A picture opens there already. */
export const trialFileKindSchema = z.enum(['pdf', 'word', 'excel', 'powerpoint']);

export type TrialFileKind = z.infer<typeof trialFileKindSchema>;

export const trialFileParamSchema = z.object({ kind: trialFileKindSchema });

export const openTrialResponseSchema = z.object({
  files: z.array(z.object({ kind: trialFileKindSchema, fileName: z.string().min(1) })),
});

export type TrialFile = z.infer<typeof openTrialResponseSchema>['files'][number];
