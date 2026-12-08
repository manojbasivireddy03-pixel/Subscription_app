import { and, eq, gt, isNull, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { otpChallenges } from '../../db/schema';

/**
 * The rules for login codes, per phone number:
 *
 *  - a code lives five minutes and takes at most five guesses;
 *  - five wrong guesses within fifteen minutes, across however many codes, lock the number
 *    for fifteen minutes: no verifying and no new code until then;
 *  - a new code can be asked for every thirty seconds, five times in fifteen minutes;
 *  - a successful login forgets all of it.
 */
export const OTP_RULES = {
  codeTtlMs: 5 * 60_000,
  maxAttemptsPerCode: 5,
  maxFailedAttempts: 5,
  failedWindowMs: 15 * 60_000,
  lockoutMs: 15 * 60_000,
  resendCooldownMs: 30_000,
  maxRequests: 5,
  requestWindowMs: 15 * 60_000,
} as const;

export type IssueRefusal = {
  reason: 'LOCKED' | 'TOO_MANY_REQUESTS' | 'COOLDOWN';
  /** When asking again will work. */
  retryAt: Date;
};

export type Attempt =
  /** The attempt is counted; compare the code against this hash. */
  | { outcome: 'COMPARE'; codeHash: string }
  | { outcome: 'LOCKED'; until: Date }
  /** No live code: none was sent, it expired, or its guesses are used up. */
  | { outcome: 'NO_CODE' };

/** Where the code and the counters of one phone number are kept. Every method is atomic. */
export interface OtpLedger {
  /** Store a new code, unless the number is locked, cooling down or over its request cap. */
  issue(phone: string, codeHash: string, now: Date): Promise<IssueRefusal | null>;
  /** Count one guess as wrong before anything is compared, and hand back what to compare with. */
  consumeAttempt(phone: string, now: Date): Promise<Attempt>;
  /** The guess was right: forget the number. False when another request redeemed the code first. */
  redeem(phone: string, codeHash: string): Promise<boolean>;
}

const after = (instant: Date, ms: number): Date => new Date(instant.getTime() + ms);
const before = (instant: Date, ms: number): Date => new Date(instant.getTime() - ms);

/** A timestamp inside a hand-written SQL expression, where no column gives the value its type. */
const timestamp = (instant: Date): SQL => sql`${instant.toISOString()}::timestamptz`;

/** What one phone number's row holds. The memory ledger keeps the same fields as the table. */
interface PhoneState {
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  failedAttempts: number;
  failedWindowStartedAt: Date | null;
  lockedUntil: Date | null;
  lastSentAt: Date | null;
  requestCount: number;
  requestWindowStartedAt: Date | null;
}

/** Why a request for a new code is refused right now, most serious reason first. */
function refusalFor(state: PhoneState, now: Date): IssueRefusal | null {
  if (state.lockedUntil && state.lockedUntil > now) {
    return { reason: 'LOCKED', retryAt: state.lockedUntil };
  }
  const windowEnds = state.requestWindowStartedAt
    ? after(state.requestWindowStartedAt, OTP_RULES.requestWindowMs)
    : null;
  if (windowEnds && windowEnds > now && state.requestCount >= OTP_RULES.maxRequests) {
    return { reason: 'TOO_MANY_REQUESTS', retryAt: windowEnds };
  }
  const cooledDown = state.lastSentAt ? after(state.lastSentAt, OTP_RULES.resendCooldownMs) : null;
  if (cooledDown && cooledDown > now) return { reason: 'COOLDOWN', retryAt: cooledDown };
  return null;
}

/** Registered technicians: the `otp_challenges` table, one conditional statement per step. */
export class DatabaseOtpLedger implements OtpLedger {
  constructor(private readonly db: Db) {}

  async issue(phone: string, codeHash: string, now: Date): Promise<IssueRefusal | null> {
    const t = otpChallenges;
    const windowFloor = timestamp(before(now, OTP_RULES.requestWindowMs));
    const windowIsOver = sql`(${t.requestWindowStartedAt} IS NULL OR ${t.requestWindowStartedAt} <= ${windowFloor})`;
    const issued = await this.db
      .insert(t)
      .values({
        phone,
        codeHash,
        expiresAt: after(now, OTP_RULES.codeTtlMs),
        attempts: 0,
        lastSentAt: now,
        requestCount: 1,
        requestWindowStartedAt: now,
      })
      .onConflictDoUpdate({
        target: t.phone,
        // The failed-attempt counters are left alone: asking again buys no extra guesses.
        set: {
          codeHash,
          expiresAt: after(now, OTP_RULES.codeTtlMs),
          attempts: 0,
          lastSentAt: now,
          requestCount: sql`CASE WHEN ${windowIsOver} THEN 1 ELSE ${t.requestCount} + 1 END`,
          requestWindowStartedAt: sql`CASE WHEN ${windowIsOver} THEN ${timestamp(now)} ELSE ${t.requestWindowStartedAt} END`,
        },
        setWhere: and(
          or(isNull(t.lockedUntil), lte(t.lockedUntil, now)),
          or(isNull(t.lastSentAt), lte(t.lastSentAt, before(now, OTP_RULES.resendCooldownMs))),
          or(windowIsOver, lt(t.requestCount, OTP_RULES.maxRequests)),
        ),
      })
      .returning({ phone: t.phone });
    if (issued.length > 0) return null;

    const state = await this.read(phone);
    // Refused a moment ago, free now: the wait is as good as over.
    return (state && refusalFor(state, now)) ?? { reason: 'COOLDOWN', retryAt: after(now, 1000) };
  }

  async consumeAttempt(phone: string, now: Date): Promise<Attempt> {
    const t = otpChallenges;
    const windowFloor = timestamp(before(now, OTP_RULES.failedWindowMs));
    const windowIsOver = sql`(${t.failedWindowStartedAt} IS NULL OR ${t.failedWindowStartedAt} <= ${windowFloor})`;
    const failedAfterThis = sql`CASE WHEN ${windowIsOver} THEN 1 ELSE ${t.failedAttempts} + 1 END`;
    // One statement, so guesses sent together cannot all be compared against the same count.
    const [consumed] = await this.db
      .update(t)
      .set({
        attempts: sql`${t.attempts} + 1`,
        failedAttempts: failedAfterThis,
        failedWindowStartedAt: sql`CASE WHEN ${windowIsOver} THEN ${timestamp(now)} ELSE ${t.failedWindowStartedAt} END`,
        lockedUntil: sql`CASE WHEN ${failedAfterThis} >= ${OTP_RULES.maxFailedAttempts} THEN ${timestamp(after(now, OTP_RULES.lockoutMs))} ELSE ${t.lockedUntil} END`,
      })
      .where(
        and(
          eq(t.phone, phone),
          lt(t.attempts, OTP_RULES.maxAttemptsPerCode),
          gt(t.expiresAt, now),
          or(isNull(t.lockedUntil), lte(t.lockedUntil, now)),
        ),
      )
      .returning({ codeHash: t.codeHash });
    if (consumed) return { outcome: 'COMPARE', codeHash: consumed.codeHash };

    const state = await this.read(phone);
    if (state?.lockedUntil && state.lockedUntil > now) {
      return { outcome: 'LOCKED', until: state.lockedUntil };
    }
    return { outcome: 'NO_CODE' };
  }

  async redeem(phone: string, codeHash: string): Promise<boolean> {
    const redeemed = await this.db
      .delete(otpChallenges)
      .where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.codeHash, codeHash)))
      .returning({ phone: otpChallenges.phone });
    return redeemed.length > 0;
  }

  private async read(phone: string): Promise<PhoneState | null> {
    const [row] = await this.db
      .select()
      .from(otpChallenges)
      .where(eq(otpChallenges.phone, phone))
      .limit(1);
    return row ?? null;
  }
}

const DEFAULT_MEMORY_CAPACITY = 10_000;

/**
 * Numbers that are not technicians get the same answers as numbers that are, including the
 * waits and the lockout, or the difference would tell a caller which numbers are registered.
 * Their bookkeeping lives here, in memory and bounded, so nothing about them is ever stored.
 * No code kept here can be redeemed.
 */
export class MemoryOtpLedger implements OtpLedger {
  private readonly phones = new Map<string, PhoneState>();

  constructor(private readonly capacity: number = DEFAULT_MEMORY_CAPACITY) {}

  async issue(phone: string, codeHash: string, now: Date): Promise<IssueRefusal | null> {
    const state = this.phones.get(phone);
    const refusal = state ? refusalFor(state, now) : null;
    if (refusal) return refusal;

    const windowIsOver =
      !state?.requestWindowStartedAt ||
      state.requestWindowStartedAt <= before(now, OTP_RULES.requestWindowMs);
    this.remember(phone, {
      failedAttempts: state?.failedAttempts ?? 0,
      failedWindowStartedAt: state?.failedWindowStartedAt ?? null,
      lockedUntil: state?.lockedUntil ?? null,
      codeHash,
      expiresAt: after(now, OTP_RULES.codeTtlMs),
      attempts: 0,
      lastSentAt: now,
      requestCount: windowIsOver ? 1 : (state?.requestCount ?? 0) + 1,
      requestWindowStartedAt: windowIsOver ? now : (state?.requestWindowStartedAt ?? now),
    });
    return null;
  }

  async consumeAttempt(phone: string, now: Date): Promise<Attempt> {
    const state = this.phones.get(phone);
    if (!state) return { outcome: 'NO_CODE' };
    if (state.lockedUntil && state.lockedUntil > now) {
      return { outcome: 'LOCKED', until: state.lockedUntil };
    }
    if (state.attempts >= OTP_RULES.maxAttemptsPerCode || state.expiresAt <= now) {
      return { outcome: 'NO_CODE' };
    }

    const windowIsOver =
      !state.failedWindowStartedAt ||
      state.failedWindowStartedAt <= before(now, OTP_RULES.failedWindowMs);
    const failedAttempts = windowIsOver ? 1 : state.failedAttempts + 1;
    this.remember(phone, {
      ...state,
      attempts: state.attempts + 1,
      failedAttempts,
      failedWindowStartedAt: windowIsOver ? now : state.failedWindowStartedAt,
      lockedUntil:
        failedAttempts >= OTP_RULES.maxFailedAttempts
          ? after(now, OTP_RULES.lockoutMs)
          : state.lockedUntil,
    });
    return { outcome: 'COMPARE', codeHash: state.codeHash };
  }

  async redeem(): Promise<boolean> {
    return false;
  }

  get size(): number {
    return this.phones.size;
  }

  /** Newest last; when full, the number heard from longest ago is forgotten. */
  private remember(phone: string, state: PhoneState): void {
    this.phones.delete(phone);
    this.phones.set(phone, state);
    while (this.phones.size > this.capacity) {
      const oldest = this.phones.keys().next().value;
      if (oldest === undefined) break;
      this.phones.delete(oldest);
    }
  }
}
