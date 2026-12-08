import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { ChangePasswordBody, CurrentUser, User } from '@fsm/contract';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import type { Ctx } from '../../core/context';
import { AppError } from '../../core/errors';
import { getRolePermissions } from '../../core/role-permissions';
import type { Db } from '../../db/client';
import { type UserRow, users } from '../../db/schema';
import { DatabaseOtpLedger, type IssueRefusal, OTP_RULES, type OtpLedger } from './otp-ledger';
import { UnconfiguredOtpSender } from './otp-sender';

const PASSWORD_HASH_ROUNDS = 10;
/** Compared against when no account matches, so a wrong email costs as long as a wrong password. */
const UNUSED_HASH = '$2b$10$/LyDkvW3gJPa8phP/LhWD.lYWNSyHcfKZUxPeFAPzDmTEk.YkK2vC';

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    role: row.role,
    name: row.name,
    phone: row.phone,
    email: row.email,
    city: row.city,
    isOnline: row.isOnline,
  };
}

export async function toCurrentUser(db: Db, row: UserRow): Promise<CurrentUser> {
  return { ...toUser(row), permissions: await getRolePermissions(db, row.role) };
}

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

const invalidOtp = (message: string) => new AppError('INVALID_OTP', message);

/** One answer for a wrong, expired, used or never-sent code: which of them it was is not said. */
const WRONG_OR_EXPIRED = 'That code is not correct or has expired. Check it, or request a new one.';

/** "in 30 seconds", "in 12 minutes": how long until `until`, rounded up. */
function waitFor(until: Date, now: Date): string {
  const seconds = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
  if (seconds < 60) return `in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function refusedRequest(refusal: IssueRefusal, now: Date): AppError {
  const wait = waitFor(refusal.retryAt, now);
  const message = {
    LOCKED: `Too many wrong codes were entered for this number. Try again ${wait}.`,
    TOO_MANY_REQUESTS: `Too many codes were requested for this number. Try again ${wait}.`,
    COOLDOWN: `A code was sent a moment ago. You can ask for another ${wait}.`,
  }[refusal.reason];
  return new AppError('RATE_LIMITED', message);
}

/** The code is stored only as an HMAC, keyed by a key derived for this purpose and bound to the phone. */
function hashOtp(ctx: Ctx, phone: string, code: string): string {
  return createHmac('sha256', ctx.config.otpHashKey).update(`otp:${phone}:${code}`).digest('hex');
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function findActiveTechnician(db: Db, phone: string): Promise<UserRow | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.phone, phone), eq(users.role, 'TECHNICIAN'), eq(users.active, true)))
    .limit(1);
  return user ?? null;
}

/**
 * A technician's code and counters are rows in the database. Any other number is handled by
 * the same rules from memory, so it waits and locks exactly like a registered one.
 */
function ledgerFor(ctx: Ctx, technician: UserRow | null): OtpLedger {
  return technician ? new DatabaseOtpLedger(ctx.db) : ctx.unregisteredOtp;
}

/** With dev mode off and no SMS provider, no code can reach anyone: say so, to every caller alike. */
async function assertCodesCanBeSent(ctx: Ctx, phone: string): Promise<void> {
  if (ctx.config.otpDevMode || !(ctx.otpSender instanceof UnconfiguredOtpSender)) return;
  await ctx.otpSender.send(phone);
}

/**
 * Start a technician login. The answer does not depend on whether the number is registered:
 * the same `expiresAt`, the same waits, and no code stored or sent for a number that is not.
 * In OTP dev mode a registered technician also gets the code back in the response.
 */
export async function requestOtp(
  ctx: Ctx,
  phone: string,
): Promise<{ expiresAt: string; devCode?: string }> {
  await assertCodesCanBeSent(ctx, phone);
  const technician = await findActiveTechnician(ctx.db, phone);
  const now = ctx.clock.now();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

  const refusal = await ledgerFor(ctx, technician).issue(phone, hashOtp(ctx, phone, code), now);
  if (refusal) throw refusedRequest(refusal, now);

  const expiresAt = new Date(now.getTime() + OTP_RULES.codeTtlMs).toISOString();
  if (!technician) return { expiresAt };
  if (ctx.config.otpDevMode) return { expiresAt, devCode: code };
  await ctx.otpSender.send(phone, code);
  return { expiresAt };
}

/**
 * Exchange phone + code for the technician. Every guess is counted before it is compared,
 * a code works once, and five wrong guesses lock the number for fifteen minutes.
 */
export async function verifyOtp(ctx: Ctx, phone: string, code: string): Promise<UserRow> {
  const technician = await findActiveTechnician(ctx.db, phone);
  const ledger = ledgerFor(ctx, technician);
  const now = ctx.clock.now();

  const attempt = await ledger.consumeAttempt(phone, now);
  if (attempt.outcome === 'LOCKED') {
    throw invalidOtp(
      `Too many wrong attempts. This number is locked: try again ${waitFor(attempt.until, now)}.`,
    );
  }
  if (attempt.outcome === 'NO_CODE' || !sameHash(attempt.codeHash, hashOtp(ctx, phone, code))) {
    throw invalidOtp(WRONG_OR_EXPIRED);
  }
  // Two requests with the right code: only the one that removes it signs in.
  if (!technician || !(await ledger.redeem(phone, attempt.codeHash))) {
    throw invalidOtp(WRONG_OR_EXPIRED);
  }
  return technician;
}

const wrongCredentials = (message: string) => new AppError('INVALID_CREDENTIALS', message);

/** Email and password login: staff, and technicians once they have set a password. */
export async function loginWithPassword(
  ctx: Ctx,
  email: string,
  password: string,
): Promise<UserRow> {
  const [user] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.email, email.trim().toLowerCase()), eq(users.active, true)))
    .limit(1);
  const matches = await bcrypt.compare(password, user?.passwordHash ?? UNUSED_HASH);
  if (!user || !matches) throw wrongCredentials('Email or password is not correct');
  return user;
}

/** A member of staff replaces their own password, proving they know the current one. */
export async function changePassword(
  ctx: Ctx,
  actor: Actor,
  body: z.output<typeof ChangePasswordBody>,
): Promise<{ ok: true }> {
  const [user] = await ctx.db.select().from(users).where(eq(users.id, actor.id)).limit(1);
  const matches = await bcrypt.compare(body.currentPassword, user?.passwordHash ?? UNUSED_HASH);
  if (!user || !matches) throw wrongCredentials('Your current password is not correct');

  await ctx.db
    .update(users)
    .set({ passwordHash: await hashPassword(body.newPassword) })
    .where(eq(users.id, user.id));
  return { ok: true };
}
