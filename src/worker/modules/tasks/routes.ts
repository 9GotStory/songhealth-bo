import { zValidator } from '@hono/zod-validator';
import {
  ATTACHMENT_LINKS_PATH,
  ATTACHMENT_MAX_BYTES,
  newAttachmentQuerySchema,
} from '@shared/schemas/attachments';
import { idParamSchema } from '@shared/schemas/staff';
import {
  monthQuerySchema,
  newTaskSchema,
  taskDeletionQuerySchema,
  taskEditSchema,
  taskStatusChangeSchema,
} from '@shared/schemas/tasks';
import { waitUntil } from 'cloudflare:workers';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../../lib/app-env';
import { fileHeaders } from '../../lib/file-headers';
import { answerInvalid, rejectInvalid } from '../../lib/validation';
import { makeAttachmentLink, openAttachmentLink } from './attachment-links';
import { restoreFile } from './attachment-restore';
import { attachFile, openAttachment, takeOutFile } from './attachments';
import { LINK_PAGE_HEADERS, linkPage } from './link-page';
import { listLocations } from './repository';
import { changeTaskStatus, createTask, editTask, readMonth, readTask, removeTask } from './service';

const REFUSALS = {
  UNAUTHENTICATED: { status: 401, message: 'Sign-in required' },
  TASK_NOT_FOUND: { status: 404, message: 'No such task' },
  ASSIGNEE_UNAVAILABLE: { status: 409, message: 'An assignee no longer works here' },
  FORBIDDEN: { status: 403, message: 'Not allowed for this staff' },
  CHANGED_MEANWHILE: { status: 409, message: 'Someone else changed this task first' },
  TASK_CANCELLED: { status: 409, message: 'A cancelled task must be restored first' },
  STATUS_CHANGE_NOT_ALLOWED: { status: 409, message: 'The task cannot go to this status' },
  ATTACHMENT_NOT_FOUND: { status: 404, message: 'No such file in this task' },
  ATTACHMENT_NOT_IN_DRIVE: { status: 404, message: 'The file was taken out of Google Drive' },
  ATTACHMENT_IS_PICTURE: { status: 409, message: 'A picture opens in the page itself' },
  TOO_MANY_ATTACHMENTS: { status: 409, message: 'The task has as many files as it can' },
  LENGTH_REQUIRED: { status: 411, message: 'The size of the file must be declared' },
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: `A file must not exceed ${ATTACHMENT_MAX_BYTES} bytes`,
  },
  FILE_TYPE_NOT_ACCEPTED: { status: 415, message: 'The task takes no file of this type' },
  DRIVE_UNAVAILABLE: { status: 503, message: 'The files cannot be reached for now' },
} as const;

function refuse(c: Context<AppEnv>, code: keyof typeof REFUSALS) {
  const { status, message } = REFUSALS[code];
  return c.json({ error: { code, message } }, status);
}

const attachmentParamSchema = idParamSchema.extend({ attachmentId: idParamSchema.shape.id });

export const tasksRoutes = new Hono<AppEnv>()
  .get('/', zValidator('query', monthQuerySchema, rejectInvalid), async (c) =>
    c.json(await readMonth(c.env.DB, c.req.valid('query').month, c.get('staff'))),
  )
  .post('/', zValidator('json', newTaskSchema, rejectInvalid), async (c) => {
    const result = await createTask(c.env.DB, c.req.valid('json'), c.get('staff').id);
    return 'id' in result ? c.json(result, 201) : refuse(c, result.refusal);
  })
  .get('/locations', async (c) => c.json({ locations: await listLocations(c.env.DB) }))
  // Opens without a session (`PUBLIC_ROUTES` in app.ts). A person sees the answer, so it is no JSON,
  // not even for a token that no link could have: it is only hashed, and then gives the same page.
  .get('/attachment-links/:token', async (c) => {
    const result = await openAttachmentLink(c.env, c.req.param('token'));
    return 'failure' in result
      ? c.html(linkPage(result.failure), result.failure === 'ended' ? 404 : 503, LINK_PAGE_HEADERS)
      : c.body(result.content, 200, fileHeaders(result.attachment));
  })
  .get('/:id', zValidator('param', idParamSchema, rejectInvalid), async (c) => {
    const task = await readTask(c.env.DB, c.req.valid('param').id, c.get('staff'));
    return task ? c.json({ task }) : refuse(c, 'TASK_NOT_FOUND');
  })
  .put(
    '/:id',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', taskEditSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await editTask(c.env.DB, id, c.req.valid('json'), c.get('staff'));
      if ('problems' in result) {
        const problems = Object.entries(result.problems);
        return answerInvalid(
          c,
          problems.map(([path, message]) => ({ path, message })),
        );
      }
      return 'task' in result ? c.json(result) : refuse(c, result.refusal);
    },
  )
  .delete(
    '/:id',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('query', taskDeletionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await removeTask(c.env, id, c.req.valid('query'), c.get('staff'));
      return 'refusal' in result ? refuse(c, result.refusal) : c.body(null, 204);
    },
  )
  .put(
    '/:id/status',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', taskStatusChangeSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await changeTaskStatus(c.env.DB, id, c.req.valid('json'), c.get('staff'));
      return 'task' in result ? c.json(result) : refuse(c, result.refusal);
    },
  )
  .post(
    '/:id/attachments',
    // The body is the file itself. Its size must come first, so that a larger one is refused before any
    // of it is read.
    async (c, next) => {
      const size = c.req.header('content-length');
      if (size === undefined || !/^\d+$/.test(size) || c.req.header('transfer-encoding')) {
        return refuse(c, 'LENGTH_REQUIRED');
      }
      return next();
    },
    bodyLimit({
      maxSize: ATTACHMENT_MAX_BYTES,
      onError: (c) => refuse(c as Context<AppEnv>, 'PAYLOAD_TOO_LARGE'),
    }),
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('query', newAttachmentQuerySchema, rejectInvalid),
    async (c) => {
      const { body } = c.req.raw;
      const file = {
        fileName: c.req.valid('query').fileName,
        sizeBytes: Number(c.req.header('content-length')),
        // Without a body, an empty file.
        content: body ?? new Blob().stream(),
      };
      const attaching = attachFile(c.env, c.req.valid('param').id, file, c.get('staff'));
      // Someone who closes the page halfway ends the request, but not the cleaning up after it.
      waitUntil(attaching.catch(() => undefined));
      const result = await attaching;
      return 'attachment' in result ? c.json(result, 201) : refuse(c, result.refusal);
    },
  )
  .get(
    '/:id/attachments/:attachmentId',
    zValidator('param', attachmentParamSchema, rejectInvalid),
    async (c) => {
      const { id, attachmentId } = c.req.valid('param');
      const result = await openAttachment(c.env, id, attachmentId, c.get('staff'));
      if ('refusal' in result) {
        return refuse(c, result.refusal);
      }
      return c.body(result.content, 200, fileHeaders(result.attachment));
    },
  )
  .post(
    '/:id/attachments/:attachmentId/links',
    zValidator('param', attachmentParamSchema, rejectInvalid),
    async (c) => {
      const { id, attachmentId } = c.req.valid('param');
      const asker = { staff: c.get('staff'), sessionHash: c.get('sessionHash') };
      const result = await makeAttachmentLink(c.env, id, attachmentId, asker);
      return 'refusal' in result
        ? refuse(c, result.refusal)
        : c.json({ path: ATTACHMENT_LINKS_PATH + result.token }, 201);
    },
  )
  .post(
    '/:id/attachments/:attachmentId/restore',
    zValidator('param', attachmentParamSchema, rejectInvalid),
    async (c) => {
      const { id, attachmentId } = c.req.valid('param');
      const restoring = restoreFile(c.env, id, attachmentId, c.get('staff'));
      // Someone who closes the page halfway must not leave the file between the trash and the Task.
      waitUntil(restoring.catch(() => undefined));
      const result = await restoring;
      return 'refusal' in result ? refuse(c, result.refusal) : c.json(result);
    },
  )
  .delete(
    '/:id/attachments/:attachmentId',
    zValidator('param', attachmentParamSchema, rejectInvalid),
    async (c) => {
      const { id, attachmentId } = c.req.valid('param');
      const result = await takeOutFile(c.env, id, attachmentId, c.get('staff'));
      return 'refusal' in result ? refuse(c, result.refusal) : c.body(null, 204);
    },
  );
