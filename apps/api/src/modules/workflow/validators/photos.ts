import {
  PHOTO_SLOT_LABEL,
  type PhotoSlot,
  requiredPhotoSlots,
  type WorkflowKey,
} from '@fsm/contract';
import { and, eq } from 'drizzle-orm';
import type { Ctx } from '../../../core/context';
import { photosMissing } from '../../../core/errors';
import { ticketPhotos, type TicketRow } from '../../../db/schema';
import type { StepValidator } from './types';

/** Every required slot of the workflow has a photo right now, or PHOTOS_MISSING names the gaps. */
async function requirePhotos(
  ctx: Ctx,
  ticket: Pick<TicketRow, 'id' | 'plan'>,
  workflow: WorkflowKey,
): Promise<PhotoSlot[]> {
  const uploaded = await ctx.db
    .select({ slot: ticketPhotos.slot })
    .from(ticketPhotos)
    .where(and(eq(ticketPhotos.ticketId, ticket.id), eq(ticketPhotos.workflow, workflow)));
  const have = new Set(uploaded.map((photo) => photo.slot));

  const required = requiredPhotoSlots(workflow, ticket.plan);
  const missing = required.filter((slot) => !have.has(slot));
  if (missing.length > 0) {
    throw photosMissing(
      missing,
      missing.map((slot) => PHOTO_SLOT_LABEL[slot]),
    );
  }
  return required;
}

export const validatePhotos: StepValidator<'PHOTOS'> = async ({ ctx, ticket, workflow }) => {
  const required = await requirePhotos(ctx, ticket, workflow);
  return {
    data: { slots: required },
    // A photo can be deleted between the check above and the commit. Deleting takes the
    // ticket lock this transaction already holds, so what is counted here is what is kept.
    commit: async (tx) => {
      await requirePhotos(tx, ticket, workflow);
    },
  };
};
