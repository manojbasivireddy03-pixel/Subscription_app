import type { Photo } from '@fsm/contract';
import type { TicketPhotoRow } from '../../db/schema';
import type { UrlSigner } from '../../storage/signing';

export function toPhoto(row: TicketPhotoRow, signer: UrlSigner): Photo {
  return {
    id: row.id,
    workflow: row.workflow,
    slot: row.slot,
    url: signer.signedPath(row.id),
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
  };
}
