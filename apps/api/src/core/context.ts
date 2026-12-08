import type { AppConfig } from '../config';
import type { Db } from '../db/client';
import type { DeviceGateway, SimulatorControls } from '../gateway/types';
import type { OtpLedger } from '../modules/auth/otp-ledger';
import type { UrlSigner } from '../storage/signing';
import type { FileStorage } from '../storage/types';
import { BufferedEventBus, type EventBus } from './bus';
import type { Clock } from './clock';

export interface Log {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Delivers a login code to a technician's phone. Production plugs an SMS provider in here. */
export interface OtpSender {
  send(phone: string, code: string): Promise<void>;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends email. `delivers` is false when nothing actually leaves the server (development). */
export interface Mailer {
  readonly delivers: boolean;
  send(message: MailMessage): Promise<void>;
}

/** Everything a service may touch. Tests swap any part of it. */
export interface Ctx {
  db: Db;
  config: AppConfig;
  clock: Clock;
  bus: EventBus;
  gateway: DeviceGateway;
  /** Demo controls; null unless the gateway is the simulator. */
  simulator: SimulatorControls | null;
  storage: FileStorage;
  signer: UrlSigner;
  otpSender: OtpSender;
  mailer: Mailer;
  /** Login-code bookkeeping for numbers that are not technicians. In memory; nothing is stored. */
  unregisteredOtp: OtpLedger;
  log: Log;
}

function refuseGatewayCall(): never {
  throw new Error('Device gateway called inside a database transaction. Call it before or after.');
}

/** Stand-in used inside transactions: a slow or remote gateway must never hold one open. */
const gatewayUnavailableInTransaction: DeviceGateway = {
  getHealth: refuseGatewayCall,
  sendRelayCommand: refuseGatewayCall,
  pairFuelSensor: refuseGatewayCall,
  setFuelCalibration: refuseGatewayCall,
};

/**
 * Run `work` in one database transaction. Realtime events published inside are held back
 * and sent only after the commit, so clients never refetch state that is not there yet.
 */
export async function inTransaction<T>(ctx: Ctx, work: (tx: Ctx) => Promise<T>): Promise<T> {
  const bus = new BufferedEventBus(ctx.bus);
  const result = await ctx.db.transaction((tx) =>
    work({ ...ctx, db: tx, bus, gateway: gatewayUnavailableInTransaction, simulator: null }),
  );
  bus.flush();
  return result;
}
