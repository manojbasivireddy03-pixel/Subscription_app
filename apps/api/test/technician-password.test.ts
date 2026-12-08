import { routes } from '@fsm/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mailer, MailMessage } from '../src/core/context';
import { createTestApp, type TestApp } from './helpers/app';
import { addTechnician, createWorld, type World } from './helpers/world';

const HOUR_MS = 60 * 60 * 1000;

/** Keeps every email instead of sending it. */
class OutboxMailer implements Mailer {
  readonly delivers = true;
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

const tokenIn = (message: MailMessage | undefined): string => {
  const match = /reset-password\?token=([\w-]+)/.exec(message?.text ?? '');
  if (!match?.[1]) throw new Error('no link in the email');
  return match[1];
};

describe('technician passwords', () => {
  let t: TestApp;
  let w: World;
  const outbox = new OutboxMailer();

  beforeAll(async () => {
    t = await createTestApp({
      env: { TECHNICIAN_APP_URL: 'https://tech.example.com/' },
      deps: { mailer: outbox },
    });
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const withEmail = async (email: string) => {
    const tech = await addTechnician(t);
    await t.ok(routes.technicians.update, w.admin.token, {
      params: { id: tech.id },
      body: { email },
    });
    return tech;
  };

  describe('set by the admin', () => {
    it('lets the technician sign in with email and that password', async () => {
      const tech = await withEmail('set.by.admin@example.com');
      await t.ok(routes.technicians.setPassword, w.admin.token, {
        params: { id: tech.id },
        body: { password: 'chosen-by-admin-1' },
      });
      const session = await t.ok(routes.auth.login, null, {
        body: { email: 'set.by.admin@example.com', password: 'chosen-by-admin-1' },
      });
      expect(session.user).toMatchObject({ id: tech.id, role: 'TECHNICIAN' });
    });

    it('can be given when adding the technician', async () => {
      const created = await t.ok(routes.technicians.create, w.admin.token, {
        body: {
          name: 'New Joiner',
          phone: '9877700011',
          email: 'new.joiner@example.com',
          city: 'Chennai',
          password: 'first-password-1',
        },
      });
      const session = await t.ok(routes.auth.login, null, {
        body: { email: 'new.joiner@example.com', password: 'first-password-1' },
      });
      expect(session.user.id).toBe(created.id);
    });

    it('needs a long enough password, and is the admin’s alone', async () => {
      const short = await t.fail(routes.technicians.setPassword, w.admin.token, {
        params: { id: w.techA.id },
        body: { password: 'short' },
      });
      expect(short.details.fieldErrors).toHaveProperty('password');
      const forbidden = await t.fail(routes.technicians.setPassword, w.sales.token, {
        params: { id: w.techA.id },
        body: { password: 'long-enough-pass' },
      });
      expect(forbidden.code).toBe('FORBIDDEN');
      const notTechnician = await t.fail(routes.technicians.setPassword, w.admin.token, {
        params: { id: w.sales.id },
        body: { password: 'long-enough-pass' },
      });
      expect(notTechnician.code).toBe('NOT_FOUND');
    });

    it('cancels an open reset link', async () => {
      const tech = await withEmail('cancels.link@example.com');
      await t.ok(routes.auth.forgotPassword, null, { body: { email: 'cancels.link@example.com' } });
      const token = tokenIn(outbox.sent.at(-1));
      await t.ok(routes.technicians.setPassword, w.admin.token, {
        params: { id: tech.id },
        body: { password: 'chosen-by-admin-2' },
      });
      const failure = await t.fail(routes.auth.resetPassword, null, {
        body: { token, password: 'technician-choice' },
      });
      expect(failure.code).toBe('INVALID_STATE');
    });
  });

  describe('forgot password, from the technician app', () => {
    it('emails a one-time link that sets a new password', async () => {
      await withEmail('kumar@example.com');
      const answer = await t.ok(routes.auth.forgotPassword, null, {
        body: { email: ' Kumar@Example.com ' },
      });
      expect(answer).toEqual({});
      const email = outbox.sent.at(-1);
      expect(email).toMatchObject({ to: 'kumar@example.com' });
      expect(email?.text).toContain('https://tech.example.com/reset-password?token=');
      const token = tokenIn(email);

      await t.ok(routes.auth.resetPassword, null, {
        body: { token, password: 'new-password-123' },
      });
      await t.ok(routes.auth.login, null, {
        body: { email: 'kumar@example.com', password: 'new-password-123' },
      });
      const again = await t.fail(routes.auth.resetPassword, null, {
        body: { token, password: 'another-password-1' },
      });
      expect(again.code).toBe('INVALID_STATE');
    });

    it('answers the same for an unknown email, a blocked technician and staff, and sends nothing', async () => {
      const blocked = await withEmail('blocked@example.com');
      await t.ok(routes.technicians.update, w.admin.token, {
        params: { id: blocked.id },
        body: { active: false },
      });
      const before = outbox.sent.length;
      for (const email of ['nobody@example.com', 'blocked@example.com', w.admin.row.email!]) {
        expect(await t.ok(routes.auth.forgotPassword, null, { body: { email } })).toEqual({});
      }
      expect(outbox.sent.length).toBe(before);
    });

    it('expires after a day, and a new request replaces the old link', async () => {
      await withEmail('expiry@example.com');
      await t.ok(routes.auth.forgotPassword, null, { body: { email: 'expiry@example.com' } });
      const first = tokenIn(outbox.sent.at(-1));
      await t.ok(routes.auth.forgotPassword, null, { body: { email: 'expiry@example.com' } });
      const second = tokenIn(outbox.sent.at(-1));
      const replaced = await t.fail(routes.auth.resetPassword, null, {
        body: { token: first, password: 'new-password-123' },
      });
      expect(replaced.code).toBe('INVALID_STATE');
      t.clock.advance(25 * HOUR_MS);
      const expired = await t.fail(routes.auth.resetPassword, null, {
        body: { token: second, password: 'new-password-123' },
      });
      expect(expired.code).toBe('INVALID_STATE');
      t.clock.advance(-25 * HOUR_MS);
    });

    it('refuses an email already used by someone else', async () => {
      const tech = await addTechnician(t);
      const taken = await t.fail(routes.technicians.update, w.admin.token, {
        params: { id: tech.id },
        body: { email: w.admin.row.email! },
      });
      expect(taken.details.fieldErrors).toHaveProperty('email');
    });
  });
});

describe('forgot password without a mail server, in development', () => {
  it('hands the link back instead of sending it', async () => {
    const t = await createTestApp({ env: { NODE_ENV: 'development', LOG_LEVEL: 'silent' } });
    const w = await createWorld(t);
    const tech = await addTechnician(t);
    await t.ok(routes.technicians.update, w.admin.token, {
      params: { id: tech.id },
      body: { email: 'dev@example.com' },
    });
    const answer = await t.ok(routes.auth.forgotPassword, null, {
      body: { email: 'dev@example.com' },
    });
    expect(answer.devLink).toMatch(/^http:\/\/localhost:5173\/reset-password\?token=/);
    await t.close();
  });
});
