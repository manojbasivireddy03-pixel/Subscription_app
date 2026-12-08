import { sql } from 'drizzle-orm';
import { InProcessEventBus } from '../../core/bus';
import { ManualClock } from '../../core/clock';
import type { Ctx } from '../../core/context';
import { SimulatorGateway } from '../../gateway/simulator';
import { UrlSigner } from '../../storage/signing';
import type { Db } from '../client';
import { users } from '../schema';
import { seedDevices } from './devices';
import { seedPeople } from './people';
import { seedTickets } from './story';

export { DEMO_PASSWORD } from './people';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PASSWORD_ROUNDS = 10;

export interface SeedSummary {
  users: number;
  devices: number;
  tickets: number;
}

export async function isDatabaseEmpty(db: Db): Promise<boolean> {
  const [anyUser] = await db.select({ id: users.id }).from(users).limit(1);
  return !anyUser;
}

/** Empty every table and restart the id sequences (ticket ids go back to 1000001). */
export async function wipeDatabase(db: Db): Promise<void> {
  await db.execute(sql`
    TRUNCATE TABLE
      customer_users, subscriptions, sales, customers, subscription_plans,
      sim_devices, job_offers, ticket_events, ticket_reviews, ticket_photos,
      ticket_devices, ticket_steps, devices, stock_moves, stock_receipts, item_models,
      tickets, otp_challenges, role_permissions, users
    RESTART IDENTITY CASCADE
  `);
}

/**
 * The seed runs on its own clock, which it winds back to tell history in order, with a
 * simulator on that clock and a bus nobody listens to. Storage and config are the caller's.
 */
function seedContext(base: Ctx, clock: ManualClock): Ctx {
  const simulator = new SimulatorGateway(base.db, clock);
  return {
    ...base,
    clock,
    bus: new InProcessEventBus(),
    gateway: simulator,
    simulator,
    signer: new UrlSigner(base.config.fileSigningSecret, clock),
  };
}

/** Load the demo data described in the architecture's seed section. Expects an empty database. */
export async function seedDemoData(
  base: Ctx,
  options: { passwordRounds?: number } = {},
): Promise<SeedSummary> {
  const now = base.clock.now();
  const clock = new ManualClock(new Date(now.getTime() - 120 * DAY_MS));
  const ctx = seedContext(base, clock);

  const people = await seedPeople(ctx, options.passwordRounds ?? DEFAULT_PASSWORD_ROUNDS);
  const deviceCount = await seedDevices(ctx, people);
  const ticketCount = await seedTickets(ctx, clock, now, people);
  return { users: 3 + people.technicians.length, devices: deviceCount, tickets: ticketCount };
}

/** `SEED_ON_EMPTY`: load the demo data only when the database has no users yet. */
export async function seedIfEmpty(ctx: Ctx): Promise<SeedSummary | null> {
  if (!(await isDatabaseEmpty(ctx.db))) return null;
  return seedDemoData(ctx);
}
