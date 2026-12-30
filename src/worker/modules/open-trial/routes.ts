import { zValidator } from '@hono/zod-validator';
import {
  trialFileKindSchema,
  trialFileParamSchema,
  type TrialFileKind,
} from '@shared/schemas/open-trial';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { fileHeaders } from '../../lib/file-headers';
import { rejectInvalid } from '../../lib/validation';
import { fileNameOf, sampleFile } from './sample-files';

/** The trial exists on Staging and on a developer's machine. Everywhere else its routes do not. */
const beforeProduction = createMiddleware<AppEnv>(async (c, next) =>
  c.env.APP_ENV === 'staging' || c.env.APP_ENV === 'local' ? next() : c.notFound(),
);

function answerWith(c: Context<AppEnv>, kind: TrialFileKind) {
  const { content, ...file } = sampleFile(kind);
  // A stream, as an Attachment comes from Google Drive.
  return c.body(new Blob([content]).stream(), 200, fileHeaders(file));
}

/**
 * For the page that tries which way of opening a file works in the LINE app. #88 takes this Module out
 * (docs/discovery/decisions.md, 158).
 */
export const openTrialRoutes = new Hono<AppEnv>()
  .use(beforeProduction)
  .get('/', (c) =>
    c.json({
      files: trialFileKindSchema.options.map((kind) => ({ kind, fileName: fileNameOf(kind) })),
    }),
  )
  .get('/files/:kind', zValidator('param', trialFileParamSchema, rejectInvalid), (c) =>
    answerWith(c, c.req.valid('param').kind),
  )
  // Opens without a session (`PUBLIC_ROUTES` in app.ts), so it must never answer with a real file.
  .get('/public-files/:kind', zValidator('param', trialFileParamSchema, rejectInvalid), (c) =>
    answerWith(c, c.req.valid('param').kind),
  );
