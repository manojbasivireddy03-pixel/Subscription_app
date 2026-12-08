import { createHmac } from 'node:crypto';
import { routes } from '@fsm/contract';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootWarnings } from '../src/app';
import { otpChallenges, users } from '../src/db/schema';
import { MemoryOtpLedger } from '../src/modules/auth/otp-ledger';
import { createTestApp, type TestApp } from './helpers/app';
import { raise } from './helpers/flows';
import {
  addTechnician,
  addUser,
  createWorld,
  nextPhone,
  ticketBody,
  type World,
} from './helpers/world';

describe('auth', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const phoneOf = (person: World['techA']) => person.row.phone ?? '';
  const wrongCodeFor = (code: string) => (code === '000000' ? '000001' : '000000');
  const verify = (phone: string, code: string) =>
    t.fail(routes.auth.verifyOtp, null, { body: { phone, code } });

  describe('technician OTP login', () => {
    it('signs a technician in with the code from the dev-mode response', async () => {
      const phone = phoneOf(w.techA);
      const challenge = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      expect(challenge.devCode).toMatch(/^\d{6}$/);
      expect(new Date(challenge.expiresAt).getTime()).toBeGreaterThan(t.clock.now().getTime());

      const session = await t.ok(routes.auth.verifyOtp, null, {
        body: { phone, code: challenge.devCode ?? '' },
      });
      expect(session.user).toMatchObject({ id: w.techA.id, role: 'TECHNICIAN', phone });

      const me = await t.ok(routes.auth.me, session.token);
      expect(me.id).toBe(w.techA.id);
    });

    it('accepts the phone number however it is typed', async () => {
      const phone = phoneOf(w.techA);
      const spaced = `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;
      const challenge = await t.ok(routes.auth.requestOtp, null, { body: { phone: spaced } });
      const session = await t.ok(routes.auth.verifyOtp, null, {
        body: { phone: `0${phone}`, code: challenge.devCode ?? '' },
      });
      expect(session.user.id).toBe(w.techA.id);
    });

    it('rejects a wrong code and still accepts the right one afterwards', async () => {
      const phone = phoneOf(w.techB);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });

      const failure = await verify(phone, wrongCodeFor(devCode));
      expect(failure).toMatchObject({ status: 400, code: 'INVALID_OTP' });

      const session = await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
      expect(session.user.id).toBe(w.techB.id);
    });

    it('lets a code be used only once', async () => {
      const phone = phoneOf(w.techB);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
      const again = await verify(phone, devCode);
      expect(again.code).toBe('INVALID_OTP');
    });

    it('locks the number for fifteen minutes after five wrong attempts', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect((await verify(phone, wrongCodeFor(devCode))).message).not.toMatch(/too many/i);
      }
      const locked = await verify(phone, devCode);
      expect(locked.code).toBe('INVALID_OTP');
      expect(locked.message).toMatch(/too many wrong attempts.*15 minutes/i);

      // A new code is not a way round the lock.
      const noNewCode = await t.fail(routes.auth.requestOtp, null, { body: { phone } });
      expect(noNewCode).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
      expect(noNewCode.message).toMatch(/too many wrong codes.*15 minutes/i);

      t.clock.advanceMinutes(14);
      expect((await t.fail(routes.auth.requestOtp, null, { body: { phone } })).code).toBe(
        'RATE_LIMITED',
      );
      t.clock.advanceMinutes(2);
      const fresh = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      const session = await t.ok(routes.auth.verifyOtp, null, {
        body: { phone, code: fresh.devCode ?? '' },
      });
      expect(session.user.id).toBe(tech.id);
    });

    it('counts wrong attempts across codes: asking again buys no extra guesses', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const first = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await verify(phone, wrongCodeFor(first.devCode ?? ''));
      }
      t.clock.advance(31_000);
      const second = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      const code = second.devCode ?? '';
      // Two more wrong guesses make five in all. The sixth guess is the right code, too late.
      await verify(phone, wrongCodeFor(code));
      await verify(phone, wrongCodeFor(code));
      expect((await verify(phone, code)).message).toMatch(/too many wrong attempts/i);
    });

    it('forgets the wrong attempts after a successful login', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      for (let round = 0; round < 3; round += 1) {
        const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
        for (let attempt = 0; attempt < 4; attempt += 1) {
          await verify(phone, wrongCodeFor(devCode));
        }
        // The fifth guess is right: twelve wrong guesses in all never add up to a lock.
        await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
      }
    });

    it('stops counting wrong attempts made more than fifteen minutes ago', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const first = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await verify(phone, wrongCodeFor(first.devCode ?? ''));
      }
      t.clock.advanceMinutes(16);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      await verify(phone, wrongCodeFor(devCode));
      await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
    });

    it('expires the code after five minutes', async () => {
      const phone = phoneOf(w.techA);
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      t.clock.advanceMinutes(6);
      const expired = await verify(phone, devCode);
      expect(expired.code).toBe('INVALID_OTP');
    });

    it('makes a technician wait thirty seconds between codes', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const first = await t.ok(routes.auth.requestOtp, null, { body: { phone } });

      const tooSoon = await t.fail(routes.auth.requestOtp, null, { body: { phone } });
      expect(tooSoon).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
      expect(tooSoon.message).toBe(
        'A code was sent a moment ago. You can ask for another in 30 seconds.',
      );
      t.clock.advance(29_000);
      expect((await t.fail(routes.auth.requestOtp, null, { body: { phone } })).message).toMatch(
        /in 1 second\./,
      );
      // The refused requests did not replace the code that was sent.
      const session = await t.ok(routes.auth.verifyOtp, null, {
        body: { phone, code: first.devCode ?? '' },
      });
      expect(session.user.id).toBe(tech.id);
    });

    it('lets the wait run out, then sends a new code that replaces the old one', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const first = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      t.clock.advance(30_000);
      const second = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      expect(new Date(second.expiresAt).getTime()).toBe(t.clock.now().getTime() + 5 * 60_000);
      // One time in a million the two codes are the same; otherwise the old one is dead.
      if (first.devCode !== second.devCode) {
        expect((await verify(phone, first.devCode ?? '')).code).toBe('INVALID_OTP');
      }
      await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: second.devCode ?? '' } });
    });

    it('sends one phone at most five codes in fifteen minutes', async () => {
      const tech = await addTechnician(t);
      const phone = phoneOf(tech);
      const startedAt = t.clock.now().getTime();
      for (let request = 0; request < 5; request += 1) {
        await t.ok(routes.auth.requestOtp, null, { body: { phone } });
        t.clock.advanceMinutes(1);
      }
      const capped = await t.fail(routes.auth.requestOtp, null, { body: { phone } });
      expect(capped).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
      expect(capped.message).toBe(
        'Too many codes were requested for this number. Try again in 10 minutes.',
      );

      t.clock.set(new Date(startedAt + 15 * 60_000));
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      // Signing in clears the count: the next login does not inherit this one's requests.
      await t.ok(routes.auth.verifyOtp, null, { body: { phone, code: devCode } });
      await t.ok(routes.auth.requestOtp, null, { body: { phone } });
    });

    it('answers a number that is not registered exactly like one that is', async () => {
      const sent: string[] = [];
      const outsider = await createTestApp({
        env: { OTP_DEV_MODE: 'false' },
        deps: { otpSender: { send: async (_phone, code) => void sent.push(code) } },
      });
      try {
        const registered = phoneOf(await addTechnician(outsider));
        const unknown = nextPhone();
        const request = (phone: string) =>
          outsider.send(routes.auth.requestOtp, null, { body: { phone } });
        const guess = (phone: string) =>
          outsider.send(routes.auth.verifyOtp, null, {
            body: { phone, code: wrongCodeFor(sent.at(-1) ?? '') },
          });
        /** The same call for both numbers must be indistinguishable: status, code and words. */
        const both = async (
          call: (phone: string) => Promise<{ status: number; body: unknown }>,
        ) => {
          const [known, stranger] = [await call(registered), await call(unknown)];
          expect(stranger).toEqual(known);
          return stranger;
        };

        // A first request: 200 with the same expiry, and never a code.
        const first = await both(request);
        expect(first).toEqual({
          status: 200,
          body: { expiresAt: new Date(outsider.clock.now().getTime() + 5 * 60_000).toISOString() },
        });
        // Asked again at once: the same wait.
        expect((await both(request)).status).toBe(429);
        // Wrong guesses, then the lock, then no new code while locked.
        for (let attempt = 0; attempt < 5; attempt += 1)
          expect((await both(guess)).status).toBe(400);
        expect(JSON.stringify((await both(guess)).body)).toMatch(/too many wrong attempts/i);
        outsider.clock.advance(31_000);
        expect(JSON.stringify((await both(request)).body)).toMatch(/too many wrong codes/i);
        // After the lock: a code again, and the request cap in step.
        outsider.clock.advanceMinutes(16);
        for (let asked = 0; asked < 5; asked += 1) {
          expect((await both(request)).status).toBe(200);
          outsider.clock.advance(31_000);
        }
        expect(JSON.stringify((await both(request)).body)).toMatch(
          /too many codes were requested/i,
        );

        // Only the registered number was ever sent a code or written to the database.
        expect(sent).toHaveLength(6);
        const stored = await outsider.ctx.db
          .select({ phone: otpChallenges.phone })
          .from(otpChallenges);
        expect(stored).toEqual([{ phone: registered }]);
      } finally {
        await outsider.close();
      }
    });

    it('never hands a code to a number that is not registered, even in dev mode', async () => {
      const phone = nextPhone();
      const challenge = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      expect(challenge).toEqual({ expiresAt: expect.any(String) });
      expect((await verify(phone, '123456')).code).toBe('INVALID_OTP');
      expect(
        await t.ctx.db.select().from(otpChallenges).where(eq(otpChallenges.phone, phone)),
      ).toEqual([]);
    });

    it('validates the phone number', async () => {
      const failure = await t.fail(routes.auth.requestOtp, null, { body: { phone: '12345' } });
      expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
      expect(failure.details.fieldErrors).toHaveProperty('phone');
    });

    it('keeps the code out of the response when OTP dev mode is off', async () => {
      const sent: Array<{ phone: string; code: string }> = [];
      const prod = await createTestApp({
        env: { OTP_DEV_MODE: 'false' },
        deps: { otpSender: { send: async (phone, code) => void sent.push({ phone, code }) } },
      });
      try {
        const tech = await addTechnician(prod);
        const phone = tech.row.phone ?? '';
        const challenge = await prod.ok(routes.auth.requestOtp, null, { body: { phone } });
        expect(challenge.devCode).toBeUndefined();
        expect(sent).toHaveLength(1);

        const session = await prod.ok(routes.auth.verifyOtp, null, {
          body: { phone, code: sent[0]?.code ?? '' },
        });
        expect(session.user.id).toBe(tech.id);
        expect((await prod.ok(routes.config.get, null)).otpDevMode).toBe(false);
      } finally {
        await prod.close();
      }
    });
  });

  it('fails honestly when OTP dev mode is off and no SMS provider is plugged in', async () => {
    const bare = await createTestApp({ env: { OTP_DEV_MODE: 'false' } });
    try {
      const tech = await addTechnician(bare);
      const failure = await bare.fail(routes.auth.requestOtp, null, {
        body: { phone: tech.row.phone ?? '' },
      });
      expect(failure).toMatchObject({ status: 500, code: 'INTERNAL' });
      expect(failure.message).toMatch(/could not send the login code/);
      // The same for a number that is not registered, and nothing is kept for either.
      expect(
        await bare.fail(routes.auth.requestOtp, null, { body: { phone: nextPhone() } }),
      ).toEqual(failure);
      expect(await bare.ctx.db.select().from(otpChallenges)).toEqual([]);

      // The operator is told at boot, not by the first technician who cannot sign in.
      expect(bootWarnings(bare.ctx)).toEqual([
        expect.stringMatching(/no SMS sender is plugged in/),
      ]);
      expect(bootWarnings(t.ctx)).toEqual([]);
    } finally {
      await bare.close();
    }
  });

  describe('guessing the code', () => {
    it('counts guesses sent together one by one: five are compared, the rest are refused', async () => {
      const tech = await addTechnician(t);
      const phone = tech.row.phone ?? '';
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      const wrong = Array.from({ length: 41 }, (_, i) => String(100_000 + i))
        .filter((code) => code !== devCode)
        .slice(0, 40);

      // Forty wrong guesses at once. Read-compare-then-count would let every one of them be
      // compared against the code; counting first lets five through and locks the number.
      const answers = await Promise.all(wrong.map((code) => verify(phone, code)));
      expect(answers.every((answer) => answer.code === 'INVALID_OTP')).toBe(true);
      expect(
        answers.filter((answer) => /not correct or has expired/.test(answer.message)),
      ).toHaveLength(5);
      expect(
        answers.filter((answer) => /too many wrong attempts/i.test(answer.message)),
      ).toHaveLength(35);

      const [row] = await t.ctx.db
        .select()
        .from(otpChallenges)
        .where(eq(otpChallenges.phone, phone));
      expect(row).toMatchObject({ attempts: 5, failedAttempts: 5 });
      expect(row?.lockedUntil?.getTime()).toBe(t.clock.now().getTime() + 15 * 60_000);
      // The right code, sent after (or among) those forty, opens nothing.
      expect((await verify(phone, devCode)).message).toMatch(/too many wrong attempts/i);
    });

    it('signs in only one of several requests that send the right code together', async () => {
      const tech = await addTechnician(t);
      const phone = tech.row.phone ?? '';
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      const answers = await Promise.all(
        [1, 2, 3].map(() =>
          t.send(routes.auth.verifyOtp, null, { body: { phone, code: devCode } }),
        ),
      );
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400, 400]);
    });

    it('keeps the bookkeeping for unregistered numbers in memory, and bounded', async () => {
      const ledger = new MemoryOtpLedger(3);
      const now = t.clock.now();
      for (const phone of ['9000000011', '9000000012', '9000000013', '9000000014']) {
        expect(await ledger.issue(phone, 'hash', now)).toBeNull();
      }
      expect(ledger.size).toBe(3);
      // The oldest number was forgotten; the newest still has to wait.
      expect(await ledger.issue('9000000011', 'hash', now)).toBeNull();
      expect(await ledger.issue('9000000014', 'hash', now)).toMatchObject({ reason: 'COOLDOWN' });
      expect(await ledger.redeem()).toBe(false);
    });

    it('hashes the stored code with a key of its own, not the JWT secret', async () => {
      const tech = await addTechnician(t);
      const phone = tech.row.phone ?? '';
      const { devCode = '' } = await t.ok(routes.auth.requestOtp, null, { body: { phone } });
      const [row] = await t.ctx.db
        .select()
        .from(otpChallenges)
        .where(eq(otpChallenges.phone, phone));
      const hashWith = (key: string) =>
        createHmac('sha256', key).update(`otp:${phone}:${devCode}`).digest('hex');
      expect(row?.codeHash).toBe(hashWith(t.config.otpHashKey));
      expect(row?.codeHash).not.toBe(hashWith(t.config.jwtSecret));
      expect(t.config.otpHashKey).not.toBe(t.config.jwtSecret);
    });
  });

  describe('staff login', () => {
    beforeAll(async () => {
      await addUser(t, {
        role: 'SALES',
        name: 'Password User',
        email: 'login@test.example',
        passwordHash: await bcrypt.hash('correct horse', 4),
      });
    });

    it('signs staff in with email and password', async () => {
      const session = await t.ok(routes.auth.login, null, {
        body: { email: 'Login@Test.Example', password: 'correct horse' },
      });
      expect(session.user).toMatchObject({ role: 'SALES', email: 'login@test.example' });
      expect((await t.ok(routes.auth.me, session.token)).name).toBe('Password User');
    });

    it('rejects a wrong password and an unknown email the same way', async () => {
      const wrongPassword = await t.fail(routes.auth.login, null, {
        body: { email: 'login@test.example', password: 'nope' },
      });
      const unknownEmail = await t.fail(routes.auth.login, null, {
        body: { email: 'nobody@test.example', password: 'correct horse' },
      });
      expect(wrongPassword).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      expect(unknownEmail).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      expect(unknownEmail.message).toBe(wrongPassword.message);
    });
  });

  describe('changing a password', () => {
    const body = { currentPassword: 'the first password', newPassword: 'a second password' };
    let session: { token: string };

    beforeAll(async () => {
      await addUser(t, {
        role: 'SALES',
        name: 'Password Changer',
        email: 'changer@test.example',
        passwordHash: await bcrypt.hash(body.currentPassword, 4),
      });
      session = await t.ok(routes.auth.login, null, {
        body: { email: 'changer@test.example', password: body.currentPassword },
      });
    });

    it('refuses a wrong current password and a new one that is too short', async () => {
      const wrong = await t.fail(routes.auth.changePassword, session.token, {
        body: { ...body, currentPassword: 'not the password' },
      });
      expect(wrong).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      expect(wrong.message).toBe('Your current password is not correct');

      const short = await t.fail(routes.auth.changePassword, session.token, {
        body: { ...body, newPassword: 'too short' },
      });
      expect(short).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
      expect(short.details.fieldErrors).toHaveProperty('newPassword');
      // Nothing changed: the first password still signs in.
      await t.ok(routes.auth.login, null, {
        body: { email: 'changer@test.example', password: body.currentPassword },
      });
    });

    it('replaces the password: the new one signs in and the old one does not', async () => {
      expect(await t.ok(routes.auth.changePassword, session.token, { body })).toEqual({ ok: true });
      const old = await t.fail(routes.auth.login, null, {
        body: { email: 'changer@test.example', password: body.currentPassword },
      });
      expect(old.code).toBe('INVALID_CREDENTIALS');
      await t.ok(routes.auth.login, null, {
        body: { email: 'changer@test.example', password: body.newPassword },
      });
      const [row] = await t.ctx.db
        .select()
        .from(users)
        .where(eq(users.email, 'changer@test.example'));
      expect(row?.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    });

    it('is for signed-in staff: no token is 401 and a technician is 403', async () => {
      expect((await t.fail(routes.auth.changePassword, null, { body })).status).toBe(401);
      expect((await t.fail(routes.auth.changePassword, w.techA.token, { body })).code).toBe(
        'FORBIDDEN',
      );
    });
  });

  describe('guards', () => {
    it('accepts only tokens signed with HS256', async () => {
      const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const forge = (alg: 'HS256' | 'HS512' | 'none') => {
        const now = Math.floor(Date.now() / 1000);
        const unsigned = `${part({ alg, typ: 'JWT' })}.${part({ sub: w.admin.id, role: 'ADMIN', iat: now, exp: now + 600 })}`;
        if (alg === 'none') return `${unsigned}.`;
        const digest = alg === 'HS256' ? 'sha256' : 'sha512';
        return `${unsigned}.${createHmac(digest, t.config.jwtSecret).update(unsigned).digest('base64url')}`;
      };
      // Built the same way and signed with the real secret: only the algorithm differs.
      expect((await t.ok(routes.auth.me, forge('HS256'))).id).toBe(w.admin.id);
      expect((await t.fail(routes.auth.me, forge('HS512'))).code).toBe('UNAUTHENTICATED');
      expect((await t.fail(routes.auth.me, forge('none'))).code).toBe('UNAUTHENTICATED');
    });

    it('answers 401 without a token, with a bad token, and for a deactivated user', async () => {
      expect(await t.fail(routes.auth.me, null)).toMatchObject({
        status: 401,
        code: 'UNAUTHENTICATED',
      });
      expect((await t.fail(routes.auth.me, 'not-a-token')).code).toBe('UNAUTHENTICATED');

      const leaver = await addUser(t, {
        role: 'SALES',
        name: 'Former Colleague',
        email: 'left@test.example',
        active: false,
      });
      expect((await t.fail(routes.auth.me, leaver.token)).code).toBe('UNAUTHENTICATED');
    });

    it('does not let a technician create tickets', async () => {
      const failure = await t.fail(routes.tickets.create, w.techA.token, { body: ticketBody() });
      expect(failure).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    });

    it('does not let sales review a ticket', async () => {
      const ticket = await raise(t, w);
      const failure = await t.fail(routes.tickets.review, w.sales.token, {
        params: { id: ticket.id },
        body: { decision: 'APPROVE' },
      });
      expect(failure).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    });

    it('keeps console routes away from technicians and admin routes away from other staff', async () => {
      expect((await t.fail(routes.tickets.list, w.techA.token)).code).toBe('FORBIDDEN');
      expect((await t.fail(routes.dashboard.summary, w.techA.token)).code).toBe('FORBIDDEN');
      expect((await t.fail(routes.me.tickets, w.sales.token)).code).toBe('FORBIDDEN');
      const create = await t.fail(routes.technicians.create, w.sales.token, {
        body: {
          name: 'New Person',
          phone: '9822222222',
          email: 'new.person@example.com',
          city: 'Chennai',
        },
      });
      expect(create.code).toBe('FORBIDDEN');
    });
  });

  describe('rate limiting', () => {
    it('limits the auth routes when enabled and answers in the usual error shape', async () => {
      // The limit is always off under NODE_ENV=test, so this app runs as development.
      const strict = await createTestApp({
        env: { NODE_ENV: 'development', AUTH_RATE_LIMIT_MAX: '2', LOG_LEVEL: 'silent' },
      });
      try {
        const body = { email: 'nobody@test.example', password: 'x' };
        expect((await strict.fail(routes.auth.login, null, { body })).status).toBe(401);
        expect((await strict.fail(routes.auth.login, null, { body })).status).toBe(401);
        const blocked = await strict.fail(routes.auth.login, null, { body });
        expect(blocked).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
        // Other routes are not limited.
        expect((await strict.ok(routes.config.get, null)).simulator).toBe(true);
      } finally {
        await strict.close();
      }
    });

    /** Three failed logins that each claim, in X-Forwarded-For, to come from somewhere new. */
    async function loginsClaimingNewAddresses(env: Record<string, string>, lastHop?: string) {
      const app = await createTestApp({
        env: { NODE_ENV: 'development', AUTH_RATE_LIMIT_MAX: '2', LOG_LEVEL: 'silent', ...env },
      });
      try {
        const statuses: number[] = [];
        for (const claimed of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
          const response = await app.app.inject({
            method: 'POST',
            url: '/api/v1/auth/login',
            headers: { 'x-forwarded-for': lastHop ? `${claimed}, ${lastHop}` : claimed },
            payload: { email: 'nobody@test.example', password: 'x' },
          });
          statuses.push(response.statusCode);
        }
        return statuses;
      } finally {
        await app.close();
      }
    }

    it('cannot be dodged by inventing X-Forwarded-For addresses', async () => {
      // Not behind a proxy: the header is ignored and the caller's own address is counted.
      expect(await loginsClaimingNewAddresses({})).toEqual([401, 401, 429]);
      // One proxy in front (inject connects from 127.0.0.1): only the address the proxy
      // itself appended counts, whatever the client put before it.
      const viaProxy = '203.0.113.9';
      expect(await loginsClaimingNewAddresses({ TRUST_PROXY: '1' }, viaProxy)).toEqual([
        401, 401, 429,
      ]);
      expect(await loginsClaimingNewAddresses({ TRUST_PROXY: '127.0.0.1' }, viaProxy)).toEqual([
        401, 401, 429,
      ]);
      // A proxy list that does not include the caller: its header is not believed at all.
      expect(await loginsClaimingNewAddresses({ TRUST_PROXY: '10.0.0.0/8' })).toEqual([
        401, 401, 429,
      ]);
      // And with a trusted proxy, different real clients are still counted separately.
      expect(await loginsClaimingNewAddresses({ TRUST_PROXY: '127.0.0.1/32' })).toEqual([
        401, 401, 401,
      ]);
    });
  });
});
