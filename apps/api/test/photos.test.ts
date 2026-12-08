import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { API_PREFIX, ErrorBody, type Photo, routes, RULES, type TicketDetail } from '@fsm/contract';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ticketPhotos, tickets } from '../src/db/schema';
import type { FileStorage } from '../src/storage/types';
import { bearer, createTestApp, type TestApp } from './helpers/app';
import {
  JPEG,
  PNG,
  raiseAndAccept,
  step,
  submit,
  upload,
  uploadAllPhotos,
  uploadRaw,
} from './helpers/flows';
import { addDevice, createWorld, type World } from './helpers/world';

describe('photos', () => {
  let t: TestApp;
  let w: World;
  let ticket: TicketDetail;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
    ticket = await raiseAndAccept(t, w, w.techA, { plan: 'NON_AIS' });
  });
  afterAll(() => t.close());

  const fetchFile = (url: string) => t.app.inject({ method: 'GET', url });
  const errorCode = (body: unknown) => ErrorBody.parse(body).error.code;
  const storedFiles = async () => {
    const dir = path.join(t.config.storageDir, 'tickets', String(ticket.id));
    return readdir(dir).catch(() => [] as string[]);
  };

  it('uploads a photo and serves it through its signed URL without a token', async () => {
    const photo = await upload(t, w.techA, ticket.id, 'GPS', 'DEVICE_IMEI', JPEG);
    expect(photo).toMatchObject({ workflow: 'GPS', slot: 'DEVICE_IMEI', sizeBytes: JPEG.length });
    expect(photo.url).toMatch(new RegExp(`^${API_PREFIX}/files/${photo.id}\\?exp=\\d+&sig=`));

    const file = await fetchFile(photo.url);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.rawPayload.equals(JPEG)).toBe(true);
    // Uploaded bytes are shown as an image and nothing more: no scripts, no framing, no sniffing.
    expect(file.headers).toMatchObject({
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });

    const detail = await t.ok(routes.tickets.get, w.techA.token, { params: { id: ticket.id } });
    expect(detail.photos.map((p) => p.id)).toEqual([photo.id]);
    // Same half-hour window, same URL: the browser can keep its cached copy.
    expect(detail.photos[0]?.url).toBe(photo.url);
  });

  it('rejects a tampered signature, a changed expiry and a signature for another photo', async () => {
    const first = await upload(t, w.techA, ticket.id, 'GPS', 'EARTHING');
    const second = await upload(t, w.techA, ticket.id, 'GPS', 'DEVICE_PLACEMENT');
    const url = new URL(first.url, 'http://api.test');
    const sig = url.searchParams.get('sig') ?? '';
    const exp = url.searchParams.get('exp') ?? '';
    const flipped = `${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;

    const attempts = [
      `${url.pathname}?exp=${exp}&sig=${flipped}`,
      `${url.pathname}?exp=${Number(exp) + 3600}&sig=${sig}`,
      `${API_PREFIX}/files/${second.id}?exp=${exp}&sig=${sig}`,
      `${url.pathname}?exp=${exp}&sig=`,
    ];
    for (const attempt of attempts.slice(0, 3)) {
      const response = await fetchFile(attempt);
      expect(response.statusCode, attempt).toBe(403);
      expect(errorCode(response.json())).toBe('FORBIDDEN');
    }
    expect((await fetchFile(attempts[3]!)).statusCode).toBe(400);
    expect((await fetchFile(url.pathname)).statusCode).toBe(400);
  });

  it('stops serving a link once it has expired', async () => {
    const clockApp = await createTestApp();
    try {
      const world = await createWorld(clockApp);
      const job = await raiseAndAccept(clockApp, world, world.techA, { plan: 'NON_AIS' });
      const photo = await upload(clockApp, world.techA, job.id, 'GPS', 'DEVICE_IMEI');
      expect((await clockApp.app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(200);

      clockApp.clock.advanceMinutes(61);
      const expired = await clockApp.app.inject({ method: 'GET', url: photo.url });
      expect(expired.statusCode).toBe(403);

      const fresh = await clockApp.ok(routes.tickets.get, world.techA.token, {
        params: { id: job.id },
      });
      expect(fresh.photos[0]?.url).not.toBe(photo.url);
      const again = await clockApp.app.inject({ method: 'GET', url: fresh.photos[0]!.url });
      expect(again.statusCode).toBe(200);
    } finally {
      await clockApp.close();
    }
  });

  it('replaces the photo when the slot is uploaded again', async () => {
    const before = await upload(t, w.techA, ticket.id, 'GPS', 'REFLECTOR', JPEG);
    const filesBefore = await storedFiles();
    const after = await upload(t, w.techA, ticket.id, 'GPS', 'REFLECTOR', PNG);

    expect(after.id).not.toBe(before.id);
    expect(after.sizeBytes).toBe(PNG.length);
    const detail = await t.ok(routes.tickets.get, w.techA.token, { params: { id: ticket.id } });
    expect(detail.photos.filter((p) => p.slot === 'REFLECTOR').map((p) => p.id)).toEqual([
      after.id,
    ]);

    const replaced = await fetchFile(after.url);
    expect(replaced.headers['content-type']).toBe('image/png');
    expect(replaced.rawPayload.equals(PNG)).toBe(true);
    expect((await fetchFile(before.url)).statusCode).toBe(404);
    // The replaced file is gone from disk too.
    expect(await storedFiles()).toHaveLength(filesBefore.length);
  });

  it('sends an uploaded photo back as the contract describes it and nothing else', async () => {
    const photo = await uploadRaw(t, w.techA.token, ticket.id, {
      workflow: 'GPS',
      slot: 'VEHICLE_NUMBER_PLATE',
    });
    expect(Object.keys(photo.body as object).sort()).toEqual([
      'createdAt',
      'id',
      'sizeBytes',
      'slot',
      'url',
      'workflow',
    ]);
  });

  it('leaves no file behind when the upload cannot be recorded', async () => {
    /** Keeps files in memory, and can pull the ticket out from under an upload in flight. */
    class SabotagedStorage implements FileStorage {
      readonly files = new Map<string, Buffer>();
      afterPut: (() => Promise<unknown>) | null = null;

      async put(key: string, bytes: Buffer) {
        this.files.set(key, bytes);
        const sabotage = this.afterPut;
        this.afterPut = null;
        await sabotage?.();
      }
      async read(key: string) {
        const bytes = this.files.get(key);
        return bytes ? Readable.from(bytes) : null;
      }
      async delete(key: string) {
        this.files.delete(key);
      }
    }
    const storage = new SabotagedStorage();
    const broken = await createTestApp({ deps: { storage } });
    try {
      const world = await createWorld(broken);
      const job = await raiseAndAccept(broken, world, world.techA, { plan: 'NON_AIS' });
      await upload(broken, world.techA, job.id, 'GPS', 'DEVICE_IMEI');
      expect(storage.files.size).toBe(1);

      // The file is written, then the ticket vanishes: the row that would point at it cannot be inserted.
      storage.afterPut = () => broken.ctx.db.delete(tickets).where(eq(tickets.id, job.id));
      const failed = await uploadRaw(broken, world.techA.token, job.id, {
        workflow: 'GPS',
        slot: 'EARTHING',
      });
      expect(failed.status).toBe(500);
      expect(errorCode(failed.body)).toBe('INTERNAL');
      // The first photo's file is untouched (its row went with the ticket); the failed one is gone.
      expect(storage.files.size).toBe(1);
      expect(await broken.ctx.db.select().from(ticketPhotos)).toEqual([]);
    } finally {
      await broken.close();
    }
  });

  it('decides the image type from the bytes, not from what the client claims', async () => {
    const mislabelled = await uploadRaw(t, w.techA.token, ticket.id, {
      workflow: 'GPS',
      slot: 'POWER_IGNITION',
      file: PNG,
      mime: 'application/octet-stream',
      filename: 'photo.bin',
    });
    expect(mislabelled.status).toBe(200);
    const served = await fetchFile((mislabelled.body as Photo).url);
    expect(served.headers['content-type']).toBe('image/png');

    const notAnImage = await uploadRaw(t, w.techA.token, ticket.id, {
      workflow: 'GPS',
      slot: 'POWER_IGNITION',
      file: Buffer.from('%PDF-1.7 not a photo'),
      mime: 'image/jpeg',
    });
    expect(notAnImage.status).toBe(415);
    expect(errorCode(notAnImage.body)).toBe('UNSUPPORTED_FILE');
  });

  it('rejects a file over the size limit', async () => {
    const huge = Buffer.concat([JPEG, Buffer.alloc(RULES.maxPhotoBytes)]);
    const response = await uploadRaw(t, w.techA.token, ticket.id, {
      workflow: 'GPS',
      slot: 'VEHICLE_NUMBER_PLATE',
      file: huge,
    });
    expect(response.status).toBe(413);
    expect(errorCode(response.body)).toBe('FILE_TOO_LARGE');
  });

  it('validates the form: workflow, slot and file', async () => {
    const cases = [
      { options: { workflow: 'GPS', slot: 'SELFIE' }, field: 'slot' },
      { options: { workflow: 'NOPE', slot: 'DEVICE_IMEI' }, field: 'workflow' },
      // A fuel photo is not part of a tracker-only ticket.
      { options: { workflow: 'FUEL_SENSOR', slot: 'FUEL_TANK' }, field: 'workflow' },
      { options: { workflow: 'GPS', slot: 'DASHCAM_MOUNT' }, field: 'slot' },
      { options: { workflow: 'GPS', slot: 'DEVICE_IMEI', file: null }, field: 'file' },
    ];
    for (const { options, field } of cases) {
      const response = await uploadRaw(t, w.techA.token, ticket.id, options);
      expect(response.status, JSON.stringify(options)).toBe(400);
      const error = ErrorBody.parse(response.body).error;
      expect(error.code).toBe('VALIDATION_ERROR');
      expect((error.details as { fieldErrors: object }).fieldErrors).toHaveProperty(field);
    }

    const notMultipart = await t.app.inject({
      method: 'POST',
      url: `${API_PREFIX}/tickets/${ticket.id}/photos`,
      headers: bearer(w.techA.token),
      payload: { workflow: 'GPS', slot: 'DEVICE_IMEI' },
    });
    expect(notMultipart.statusCode).toBe(400);
  });

  it('lets only the assigned technician upload', async () => {
    const options = { workflow: 'GPS', slot: 'DEVICE_IMEI' };
    expect((await uploadRaw(t, null, ticket.id, options)).status).toBe(401);
    expect((await uploadRaw(t, w.techB.token, ticket.id, options)).status).toBe(403);
    expect((await uploadRaw(t, w.sales.token, ticket.id, options)).status).toBe(403);
    expect((await uploadRaw(t, w.techA.token, 999, options)).status).toBe(404);
  });

  it('holds back photos of a workflow that is still locked', async () => {
    const fuelJob = await raiseAndAccept(t, w, w.techA, { plan: 'FUEL_SENSOR' });
    const locked = await uploadRaw(t, w.techA.token, fuelJob.id, {
      workflow: 'FUEL_SENSOR',
      slot: 'FUEL_TANK',
    });
    expect(locked.status).toBe(409);
    expect(errorCode(locked.body)).toBe('STEP_LOCKED');
    await upload(t, w.techA, fuelJob.id, 'GPS', 'DEVICE_IMEI');
  });

  it('removes a photo, but only before its photos step is completed and never after submit', async () => {
    const tracker = await addDevice(t, { type: 'AIS', holder: w.techB });
    const job = await raiseAndAccept(t, w, w.techB, { plan: 'AIS' });
    const photo = await upload(t, w.techB, job.id, 'GPS', 'DEVICE_IMEI');
    const params = { id: job.id, photoId: photo.id };

    expect((await t.fail(routes.tickets.deletePhoto, w.techA.token, { params })).code).toBe(
      'FORBIDDEN',
    );
    expect(await t.ok(routes.tickets.deletePhoto, w.techB.token, { params })).toEqual({ ok: true });
    expect((await fetchFile(photo.url)).statusCode).toBe(404);
    expect((await t.fail(routes.tickets.deletePhoto, w.techB.token, { params })).code).toBe(
      'NOT_FOUND',
    );

    // Finish the job: now photos can be replaced but not removed.
    await step(t, w.techB, job.id, 'GPS', 'VEHICLE_TYPE', {
      vehicleType: 'TRUCK',
      batteryVoltage: '24V',
    });
    await step(t, w.techB, job.id, 'GPS', 'IMEI', { imei: tracker.identifier });
    await step(t, w.techB, job.id, 'GPS', 'CONNECTIVITY');
    await step(t, w.techB, job.id, 'GPS', 'POWER_1');
    await t.ok(routes.simulator.patch, w.techB.token, {
      params: { identifier: tracker.identifier },
      body: { ignition: true },
    });
    await step(t, w.techB, job.id, 'GPS', 'POWER_2');
    await step(t, w.techB, job.id, 'GPS', 'LOCATION', {});
    await uploadAllPhotos(t, w.techB, job.id, 'GPS', 'AIS');
    const done = await step(t, w.techB, job.id, 'GPS', 'PHOTOS');

    const kept = done.photos[0]!;
    const afterStep = await t.fail(routes.tickets.deletePhoto, w.techB.token, {
      params: { id: job.id, photoId: kept.id },
    });
    expect(afterStep).toMatchObject({ status: 409, code: 'INVALID_STATE' });
    await upload(t, w.techB, job.id, 'GPS', kept.slot, PNG);

    await submit(t, w.techB, job.id);
    const afterSubmit = await uploadRaw(t, w.techB.token, job.id, {
      workflow: 'GPS',
      slot: 'DEVICE_IMEI',
    });
    expect(afterSubmit.status).toBe(409);
    expect(errorCode(afterSubmit.body)).toBe('INVALID_STATE');
  });
});
