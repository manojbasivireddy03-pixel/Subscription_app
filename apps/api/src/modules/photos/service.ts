import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  type Photo,
  PhotoSlot,
  requiredPhotoSlots,
  RULES,
  WORKFLOW_LABEL,
  WorkflowKey,
} from '@fsm/contract';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { AppError, fieldError, forbidden, invalidState, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { type TicketPhotoRow, ticketPhotos, type TicketRow } from '../../db/schema';
import { sniffImageType } from '../../storage/image-type';
import {
  assertAssignee,
  assertEditable,
  lockTicket,
  requireEditableTicketOf,
} from '../tickets/access';
import { loadSteps } from '../tickets/detail';
import { toWorkflows } from '../tickets/mapper';
import { toPhoto } from './mapper';

const PhotoFields = z.object({ workflow: WorkflowKey, slot: PhotoSlot });

export interface PhotoUpload {
  workflow: unknown;
  slot: unknown;
  /** Null when the form carried no `file` part. */
  file: Buffer | null;
}

/** The slot must belong to a workflow of this ticket that the technician has reached. */
async function assertSlotOpen(
  ctx: Ctx,
  ticket: TicketRow,
  fields: z.infer<typeof PhotoFields>,
): Promise<void> {
  const workflows = toWorkflows(await loadSteps(ctx.db, ticket.id));
  const workflow = workflows.find((w) => w.key === fields.workflow);
  if (!workflow) throw fieldError('workflow', 'This ticket has no such workflow');
  if (workflow.status === 'LOCKED') {
    throw new AppError(
      'STEP_LOCKED',
      `Finish the earlier steps before adding ${WORKFLOW_LABEL[workflow.key]} photos.`,
    );
  }
  if (!requiredPhotoSlots(fields.workflow, ticket.plan).includes(fields.slot)) {
    throw fieldError('slot', 'This photo is not needed for this workflow');
  }
}

function checkedImage(file: Buffer | null) {
  if (!file || file.length === 0) throw fieldError('file', 'Attach a photo');
  if (file.length > RULES.maxPhotoBytes) {
    throw new AppError('FILE_TOO_LARGE', 'That photo is too large. Photos can be up to 8 MB.');
  }
  const type = sniffImageType(file);
  if (!type) throw new AppError('UNSUPPORTED_FILE', 'Photos must be JPEG, PNG or WebP images.');
  return { bytes: file, type };
}

/** Upload one photo into a slot. A photo already in the slot is replaced. */
export async function uploadPhoto(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  upload: PhotoUpload,
): Promise<Photo> {
  const fields = PhotoFields.parse({ workflow: upload.workflow, slot: upload.slot });
  const ticket = await requireEditableTicketOf(ctx.db, actor, ticketId);
  await assertSlotOpen(ctx, ticket, fields);
  const image = checkedImage(upload.file);

  const storageKey = `tickets/${ticketId}/${randomUUID()}.${image.type.extension}`;
  await ctx.storage.put(storageKey, image.bytes);

  const { row, replacedKey } = await recordPhoto(ctx, {
    ticketId,
    ...fields,
    storageKey,
    mime: image.type.mime,
    sizeBytes: image.bytes.length,
    uploadedBy: actor.id,
  }).catch(async (error: unknown) => {
    // No row points at the file that was just written: do not leave it behind.
    await ctx.storage.delete(storageKey);
    throw error;
  });

  if (replacedKey) await ctx.storage.delete(replacedKey);
  return toPhoto(row, ctx.signer);
}

/** Put the photo's row in its slot, taking the place of whatever was there. */
async function recordPhoto(
  ctx: Ctx,
  photo: Omit<typeof ticketPhotos.$inferInsert, 'createdAt'>,
): Promise<{ row: TicketPhotoRow; replacedKey: string | undefined }> {
  return inTransaction(ctx, async (tx) => {
    const [replaced] = await tx.db
      .delete(ticketPhotos)
      .where(
        and(
          eq(ticketPhotos.ticketId, photo.ticketId),
          eq(ticketPhotos.workflow, photo.workflow),
          eq(ticketPhotos.slot, photo.slot),
        ),
      )
      .returning({ storageKey: ticketPhotos.storageKey });
    const [inserted] = await tx.db
      .insert(ticketPhotos)
      .values({ ...photo, createdAt: tx.clock.now() })
      .returning();
    if (!inserted) throw new Error('Photo insert returned no row');
    return { row: inserted, replacedKey: replaced?.storageKey };
  });
}

/** Remove a photo. Once its photos step is completed a photo can be replaced but not removed. */
export async function deletePhoto(
  ctx: Ctx,
  actor: Actor,
  ticketId: number,
  photoId: string,
): Promise<{ ok: true }> {
  const storageKey = await inTransaction(ctx, async (tx) => {
    // The same lock completing a step takes: "is the photos step done?" is answered once
    // that step has either committed or not started, never while it is counting photos.
    const ticket = await lockTicket(tx.db, ticketId);
    assertAssignee(actor, ticket);
    assertEditable(ticket);
    const [photo] = isUuid(photoId)
      ? await tx.db
          .select()
          .from(ticketPhotos)
          .where(and(eq(ticketPhotos.id, photoId), eq(ticketPhotos.ticketId, ticketId)))
          .limit(1)
      : [];
    if (!photo) throw notFound('This photo does not exist');

    const steps = await loadSteps(tx.db, ticketId);
    const photosStep = steps.find((s) => s.workflow === photo.workflow && s.stepKey === 'PHOTOS');
    if (photosStep?.status === 'COMPLETED') {
      throw invalidState(
        'The photos step is already completed. Upload a new photo to replace this one.',
      );
    }

    await tx.db.delete(ticketPhotos).where(eq(ticketPhotos.id, photo.id));
    return photo.storageKey;
  });
  await ctx.storage.delete(storageKey);
  return { ok: true };
}

export interface PhotoFile {
  mime: string;
  sizeBytes: number;
  stream: Readable;
}

/** Resolve a signed photo link to its bytes. The signature is the only credential. */
export async function openPhotoFile(
  ctx: Ctx,
  photoId: string,
  exp: number,
  sig: string,
): Promise<PhotoFile> {
  if (!ctx.signer.verify(photoId, exp, sig)) {
    throw forbidden('This photo link is invalid or has expired. Reload the ticket.');
  }
  const [photo] = isUuid(photoId)
    ? await ctx.db.select().from(ticketPhotos).where(eq(ticketPhotos.id, photoId)).limit(1)
    : [];
  const stream = photo ? await ctx.storage.read(photo.storageKey) : null;
  if (!photo || !stream) throw notFound('This photo no longer exists');
  return { mime: photo.mime, sizeBytes: photo.sizeBytes, stream };
}
