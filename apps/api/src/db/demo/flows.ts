import { requiredPhotoSlots, type StepInput, type StepKey, type VehicleType } from '@fsm/contract';
import type { Actor } from '../../core/auth';
import type { Ctx } from '../../core/context';
import { cityCentre } from '../../gateway/cities';
import { acceptOffer, listMyOffers } from '../../modules/dispatch/service';
import { uploadPhoto } from '../../modules/photos/service';
import { requireTicket } from '../../modules/tickets/access';
import { loadSteps } from '../../modules/tickets/detail';
import { pairFuelSensor, sendRelayCommand } from '../../modules/workflow/commands';
import { trackerIdentifierOf } from '../../modules/workflow/devices';
import { completeStep, type StepTarget } from '../../modules/workflow/engine';
import type { TicketRow, TicketStepRow } from '../schema';
import { placeholderPhoto } from './placeholder-photo';

/**
 * Drives a seeded job the way a technician would, through the same service functions the
 * API routes call, so every seeded ticket has the steps, bindings, photos and timeline a
 * real one would.
 */

/** What the technician brings to the job. */
export interface Kit {
  imei?: string;
  sensorSerial?: string;
  repair?: StepInput<'REPAIR_CHECK'>;
  vehicleType?: VehicleType;
}

const TANK_CAPACITY_LITRES = 320;
const CALIBRATION_TABLE = [
  { litres: 0, raw: 310 },
  { litres: 160, raw: 2050 },
  { litres: 320, raw: 3900 },
];

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Demo data: this job needs ${what}`);
  return value;
}

export async function acceptJob(ctx: Ctx, technician: Actor, ticketId: number): Promise<void> {
  const { items } = await listMyOffers(ctx, technician);
  const offer = items.find((item) => item.ticketId === ticketId);
  await acceptOffer(ctx, technician, need(offer, `an offer for ${technician.name}`).id);
}

async function setIgnition(ctx: Ctx, ticket: TicketRow, ignition: boolean): Promise<void> {
  const tracker = await trackerIdentifierOf(ctx.db, ticket);
  if (tracker) await need(ctx.simulator ?? undefined, 'the simulator').patch(tracker, { ignition });
}

async function uploadPlaceholders(
  ctx: Ctx,
  technician: Actor,
  ticket: TicketRow,
  step: TicketStepRow,
): Promise<void> {
  const slots = requiredPhotoSlots(step.workflow, ticket.plan);
  for (const [index, slot] of slots.entries()) {
    const file = placeholderPhoto(ticket.id + index);
    await uploadPhoto(ctx, technician, ticket.id, { workflow: step.workflow, slot, file });
  }
}

/** What has to happen on the vehicle before the step's check can pass. */
async function prepare(
  ctx: Ctx,
  technician: Actor,
  ticket: TicketRow,
  step: TicketStepRow,
): Promise<void> {
  switch (step.stepKey) {
    case 'POWER_1':
      return setIgnition(ctx, ticket, false);
    case 'POWER_2':
      return setIgnition(ctx, ticket, true);
    case 'RELAY':
      // The relay is only cut with the engine off; the power check before it left the key on.
      await setIgnition(ctx, ticket, false);
      await sendRelayCommand(ctx, technician, ticket.id, 'IMMOBILISE');
      await sendRelayCommand(ctx, technician, ticket.id, 'MOBILISE');
      return;
    case 'FUEL_PAIRING':
      await pairFuelSensor(ctx, technician, ticket.id);
      return;
    case 'PHOTOS':
      return uploadPlaceholders(ctx, technician, ticket, step);
    default:
      return;
  }
}

function inputFor(step: StepKey, ticket: TicketRow, kit: Kit): unknown {
  switch (step) {
    case 'REPAIR_CHECK':
      return kit.repair ?? { issue: 'WIRING_DAMAGE', actions: ['REWIRED'] };
    case 'VEHICLE_TYPE':
      return { vehicleType: kit.vehicleType ?? 'TRUCK', batteryVoltage: '24V' };
    case 'IMEI':
      return { imei: need(kit.imei ?? ticket.existingDeviceIdentifier ?? undefined, 'an IMEI') };
    case 'LOCATION': {
      const { lat, lng } = cityCentre(ticket.city);
      return { phone: { lat, lng, accuracyMetres: 12 } };
    }
    case 'RELAY':
      return { engineCutConfirmed: true };
    case 'CAMERA_CHECK':
      return { angleConfirmed: true };
    case 'FUEL_BASIC':
      return {
        sensorSerial: need(kit.sensorSerial, 'a fuel sensor serial'),
        tankCapacityLitres: TANK_CAPACITY_LITRES,
        tankShape: 'RECTANGULAR',
        tankHeightMm: 620,
      };
    case 'FUEL_CALIBRATION':
      return { points: CALIBRATION_TABLE };
    case 'FUEL_VERIFY':
      return { confirmed: true };
    default:
      return {};
  }
}

const isTarget = (step: TicketStepRow, target: StepTarget | undefined): boolean =>
  target !== undefined && step.workflow === target.workflow && step.stepKey === target.step;

/**
 * Complete the ticket's steps in order, stopping before `stopBefore` when given.
 * A job worked to the end leaves the vehicle with the key turned off.
 */
export async function workJob(
  ctx: Ctx,
  technician: Actor,
  ticketId: number,
  kit: Kit,
  stopBefore?: StepTarget,
): Promise<void> {
  const ticket = await requireTicket(ctx.db, ticketId);
  for (;;) {
    const next = (await loadSteps(ctx.db, ticketId)).find((step) => step.status === 'AVAILABLE');
    if (!next) break;
    if (isTarget(next, stopBefore)) return;
    await prepare(ctx, technician, ticket, next);
    await completeStep(
      ctx,
      technician,
      ticketId,
      { workflow: next.workflow, step: next.stepKey },
      inputFor(next.stepKey, ticket, kit),
    );
  }
  await setIgnition(ctx, ticket, false);
}
