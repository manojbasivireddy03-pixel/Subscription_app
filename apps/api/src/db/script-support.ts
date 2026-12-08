import type { AppConfig } from '../config';
import { InProcessEventBus } from '../core/bus';
import { systemClock } from '../core/clock';
import type { Ctx } from '../core/context';
import { SimulatorGateway } from '../gateway/simulator';
import { MemoryOtpLedger } from '../modules/auth/otp-ledger';
import { LocalDiskStorage } from '../storage/local-disk';
import { UrlSigner } from '../storage/signing';
import type { Db } from './client';
import { DEMO_PASSWORD, seedDemoData } from './demo';

/** A service context for command-line scripts, which have no Fastify app around them. */
export function scriptContext(db: Db, config: AppConfig): Ctx {
  const simulator = new SimulatorGateway(db, systemClock);
  return {
    db,
    config,
    clock: systemClock,
    bus: new InProcessEventBus(),
    gateway: simulator,
    simulator,
    storage: new LocalDiskStorage(config.storageDir),
    signer: new UrlSigner(config.fileSigningSecret, systemClock),
    otpSender: { send: async () => undefined },
    mailer: { delivers: false, send: async () => undefined },
    unregisteredOtp: new MemoryOtpLedger(),
    log: { info: console.log, warn: console.warn, error: console.error },
  };
}

/** The demo accounts have a public password: they do not belong next to real data. */
export function assertDemoDataAllowed(
  config: Pick<AppConfig, 'isProduction' | 'allowInsecureDemo'>,
  action: string,
): void {
  if (!config.isProduction || config.allowInsecureDemo) return;
  throw new Error(
    `Refusing to ${action} when NODE_ENV=production. Set ALLOW_INSECURE_DEMO=true only for a throwaway demo.`,
  );
}

export async function seedAndReport(ctx: Ctx): Promise<void> {
  const summary = await seedDemoData(ctx);
  console.log(
    `Seeded ${summary.users} users, ${summary.devices} devices and ${summary.tickets} tickets.`,
  );
  console.log(`Staff: sales@example.com, admin@example.com (password ${DEMO_PASSWORD}).`);
  console.log('Technicians: 9000000001 to 9000000004 (OTP is returned by the API in dev mode).');
}
