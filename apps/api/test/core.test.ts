import { randomUUID } from 'node:crypto';
import { type AppConfig as ClientConfig, routes } from '@fsm/contract';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { audienceIncludes, BufferedEventBus, InProcessEventBus } from '../src/core/bus';
import { ManualClock } from '../src/core/clock';
import { databaseFailure, registerErrorHandler } from '../src/core/error-handler';
import { zodFieldErrors } from '../src/core/errors';
import { registerRoute } from '../src/core/route';
import { businessDate, startOfBusinessMonth, startOfBusinessWeek } from '../src/core/time';
import { tickets } from '../src/db/schema';
import { sniffImageType } from '../src/storage/image-type';
import { UrlSigner } from '../src/storage/signing';
import { createTestApp, type TestApp } from './helpers/app';

describe('registerRoute', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  /** A bare app with one contract route whose handler does whatever the test says. */
  async function appWith(handler: () => Promise<unknown>, production = false) {
    const logged: string[] = [];
    const app = Fastify({
      logger: { level: 'error', stream: { write: (line: string) => void logged.push(line) } },
    });
    const config = { ...t.config, isProduction: production };
    app.decorate('ctx', { ...t.ctx, config });
    registerErrorHandler(app);
    registerRoute(app, routes.config.get, async () => (await handler()) as ClientConfig);
    await app.ready();
    const get = () => app.inject({ method: 'GET', url: '/api/v1/config' });
    return { app, get, logged };
  }
  const appReturning = (result: unknown, production = false) =>
    appWith(async () => result, production);
  const VALID = { simulator: true, simulatorControls: 'all', otpDevMode: false, version: '1.2.3' };

  it('fails loudly outside production when a handler drifts from the response schema', async () => {
    const { app, get } = await appReturning({ ...VALID, simulator: 'yes' });
    const response = await get();
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'INTERNAL' } });
    expect(response.json().error.message).toMatch(/GET \/config breaks the contract: simulator/);
    await app.close();
  });

  it('strips fields the contract does not know, in production as anywhere else', async () => {
    for (const production of [false, true]) {
      const { app, get } = await appReturning(
        { ...VALID, internalOnly: 'must not leak' },
        production,
      );
      const response = await get();
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(VALID);
      expect(response.body).not.toContain('must not leak');
      await app.close();
    }
  });

  it('refuses in production, too, to send a result that breaks the contract', async () => {
    const { app, get, logged } = await appReturning({ ...VALID, simulator: 'yes' }, true);
    const response = await get();
    expect(response.statusCode).toBe(500);
    // What went wrong is for the log, not for the client.
    expect(response.json()).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' },
    });
    expect(logged.join('')).toContain('GET /config breaks the contract: simulator');
    await app.close();
  });

  describe('a failed query', () => {
    const OWNER = {
      foName: 'Confidential Carriers',
      foPhone: '9876501234',
      streetAddress: '42 Private Lane, Mylapore',
    };
    /** A real database error: the ticket points at a user who does not exist. */
    const failingInsert = async () => {
      await t.ctx.db.insert(tickets).values({
        type: 'INSTALLATION',
        plan: 'AIS',
        status: 'OPEN',
        vehicleNumber: 'TN01ZZ0001',
        ...OWNER,
        croId: randomUUID(),
        appointmentFrom: '2026-06-18',
        appointmentTo: '2026-06-19',
        dueDate: '2026-06-19',
        city: 'Chennai',
        state: 'Tamil Nadu',
        createdAt: t.clock.now(),
        updatedAt: t.clock.now(),
      });
      return {};
    };

    it('is logged by its SQLSTATE and driver message, never with the values that were bound', async () => {
      for (const production of [false, true]) {
        const { app, get, logged } = await appWith(failingInsert, production);
        const response = await get();
        expect(response.statusCode).toBe(500);

        const log = logged.join('');
        expect(log).toContain('"code":"23503"');
        expect(log).toMatch(/violates foreign key constraint/);
        // The statement, with placeholders, says where to look.
        expect(log).toMatch(/insert into \\"tickets\\"/);
        for (const secret of Object.values(OWNER)) expect(log).not.toContain(secret);
        expect(log).not.toContain('params');
        await app.close();
      }
    });

    it('never reaches the client, in any environment', async () => {
      for (const production of [false, true]) {
        const { app, get } = await appWith(failingInsert, production);
        const response = await get();
        expect(response.json()).toEqual({
          error: {
            code: 'INTERNAL',
            message: 'Something went wrong on our side. Please try again.',
          },
        });
        await app.close();
      }
    });

    it('is told apart from other failures, which keep their own message outside production', async () => {
      const boom = async () => Promise.reject(new Error('the handler fell over'));
      const dev = await appWith(boom);
      expect((await dev.get()).json().error.message).toBe('the handler fell over');
      await dev.app.close();

      const wrapped = Object.assign(new Error('Failed query: select 1\nparams: secret'), {
        query: 'select 1',
        params: ['secret'],
        cause: Object.assign(new Error('connection refused'), { code: '08006' }),
      });
      expect(databaseFailure(wrapped)).toEqual({
        code: '08006',
        message: 'connection refused',
        query: 'select 1',
      });
      expect(databaseFailure(new Error('plain'))).toBeNull();
      // Node's own five-letter error codes are not SQLSTATEs.
      expect(
        databaseFailure(Object.assign(new Error('broken pipe'), { code: 'EPIPE' })),
      ).toBeNull();
    });
  });
});

describe('core helpers', () => {
  it('groups zod issues by dotted field path', () => {
    const schema = z.object({ devices: z.array(z.object({ identifier: z.string().min(3) })) });
    const result = schema.safeParse({ devices: [{ identifier: 'ok!' }, { identifier: 'x' }] });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(Object.keys(zodFieldErrors(result.error).fieldErrors)).toEqual(['devices.1.identifier']);
    const root = z.object({}).safeParse(null);
    expect(root.success ? [] : zodFieldErrors(root.error).formErrors).toHaveLength(1);
  });

  it('delivers bus events by user id or role, and buffered events only on flush', () => {
    const technician = { userId: 'u1', role: 'TECHNICIAN' as const };
    expect(audienceIncludes({ userIds: ['u1'] }, technician)).toBe(true);
    expect(audienceIncludes({ roles: ['ADMIN'] }, technician)).toBe(false);
    expect(audienceIncludes({ roles: ['ADMIN'], userIds: ['u1'] }, technician)).toBe(true);

    const bus = new InProcessEventBus();
    const seen: string[] = [];
    const stop = bus.subscribe(technician, (event) => seen.push(event.type));
    const buffered = new BufferedEventBus(bus);
    buffered.publish({ userIds: ['u1'] }, { type: 'inventory.changed' });
    expect(seen).toEqual([]);
    buffered.flush();
    buffered.flush();
    expect(seen).toEqual(['inventory.changed']);
    stop();
    bus.publish({ userIds: ['u1'] }, { type: 'ping' });
    expect(seen).toHaveLength(1);
  });

  it('starts weeks on Monday and months on the 1st, in Indian time', () => {
    // Sunday 23:00 UTC is already Monday 04:30 in India.
    const sundayNightUtc = new Date('2026-06-14T23:00:00.000Z');
    expect(startOfBusinessWeek(sundayNightUtc).toISOString()).toBe('2026-06-14T18:30:00.000Z');
    expect(businessDate(sundayNightUtc)).toBe('2026-06-15');
    expect(businessDate(sundayNightUtc, -1)).toBe('2026-06-14');

    const lastDayUtc = new Date('2026-06-30T20:00:00.000Z');
    expect(startOfBusinessMonth(lastDayUtc).toISOString()).toBe('2026-06-30T18:30:00.000Z');
    const midMonth = new Date('2026-06-17T06:30:00.000Z');
    expect(startOfBusinessMonth(midMonth).toISOString()).toBe('2026-05-31T18:30:00.000Z');
    expect(startOfBusinessWeek(midMonth).toISOString()).toBe('2026-06-14T18:30:00.000Z');
  });

  it('signs photo URLs that stay stable within a half-hour window and last 30 to 60 minutes', () => {
    const clock = new ManualClock(new Date('2026-06-17T06:05:00.000Z'));
    const signer = new UrlSigner('a-secret-for-tests', clock);
    const first = signer.signedPath('photo-1');
    clock.advanceMinutes(20);
    expect(signer.signedPath('photo-1')).toBe(first);
    clock.advanceMinutes(10);
    expect(signer.signedPath('photo-1')).not.toBe(first);

    const query = new URL(first, 'http://api.test').searchParams;
    const exp = Number(query.get('exp'));
    const sig = query.get('sig') ?? '';
    expect(new Date(exp * 1000).toISOString()).toBe('2026-06-17T07:00:00.000Z');
    expect(signer.verify('photo-1', exp, sig)).toBe(true);
    expect(signer.verify('photo-2', exp, sig)).toBe(false);
    expect(new UrlSigner('another-secret', clock).verify('photo-1', exp, sig)).toBe(false);
    clock.advanceMinutes(30);
    expect(signer.verify('photo-1', exp, sig)).toBe(false);
  });

  it('recognises JPEG, PNG and WebP by their first bytes', () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
    expect(sniffImageType(webp)).toEqual({ mime: 'image/webp', extension: 'webp' });
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))?.mime).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from('RIFF....WAVEfmt '))).toBeNull();
    expect(sniffImageType(Buffer.from('GIF89a'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });
});
