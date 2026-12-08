import { API_PREFIX, IdParam, Photo, RAW_PATHS, routes } from '@fsm/contract';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authenticate, authorise } from '../../core/auth';
import { fieldError } from '../../core/errors';
import { registerRoute, serialise } from '../../core/route';
import { requirePermission } from '../../core/role-permissions';
import { deletePhoto, openPhotoFile, type PhotoUpload, uploadPhoto } from './service';

const FileParams = z.object({ photoId: z.string() });
const FileQuery = z.object({ exp: z.coerce.number().int(), sig: z.string().min(1) });

/** Read the multipart form: text fields `workflow` and `slot`, and one file part named `file`. */
async function readPhotoForm(request: FastifyRequest): Promise<PhotoUpload> {
  if (!request.isMultipart()) {
    throw fieldError('file', 'Send the photo as multipart/form-data');
  }
  const upload: PhotoUpload = { workflow: undefined, slot: undefined, file: null };
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (part.fieldname === 'file' && !upload.file) upload.file = await part.toBuffer();
      // Any other file part must still be consumed or the request never finishes.
      else part.file.resume();
    } else if (part.fieldname === 'workflow') upload.workflow = part.value;
    else if (part.fieldname === 'slot') upload.slot = part.value;
  }
  return upload;
}

/** The two photo endpoints that are not plain JSON, plus the photo delete route. */
export function registerPhotoRoutes(app: FastifyInstance): void {
  const ctx = app.ctx;

  app.post(`${API_PREFIX}/tickets/:id/photos`, async (request) => {
    const actor = await authenticate(ctx.db, request);
    authorise(['TECHNICIAN'], actor);
    await requirePermission(ctx.db, actor.role, 'field.jobs');
    const { id } = IdParam.parse(request.params);
    const photo = await uploadPhoto(ctx, actor, id, await readPhotoForm(request));
    // Like every contract route: only what the schema names leaves the server.
    return serialise('POST /tickets/:id/photos', Photo, photo);
  });

  // No bearer token here: the signed query string is the credential, so <img> tags work.
  app.get(`${API_PREFIX}${RAW_PATHS.file}`, async (request, reply) => {
    const { photoId } = FileParams.parse(request.params);
    const { exp, sig } = FileQuery.parse(request.query);
    const file = await openPhotoFile(ctx, photoId, exp, sig);
    return (
      reply
        .header('Content-Type', file.mime)
        .header('Content-Length', file.sizeBytes)
        .header('Cache-Control', 'private, max-age=1800')
        // An upload is somebody else's bytes: shown as an image, never run as a document.
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Content-Disposition', 'inline')
        .send(file.stream)
    );
  });

  registerRoute(app, routes.tickets.deletePhoto, ({ params, actor }, ctx) =>
    deletePhoto(ctx, actor, params.id, params.photoId),
  );
}
