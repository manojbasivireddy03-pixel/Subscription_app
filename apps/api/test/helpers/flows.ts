import {
  API_PREFIX,
  type CreateTicketBody,
  DeviceHealth,
  type Photo,
  type PhotoSlot,
  type Plan,
  requiredPhotoSlots,
  routes,
  type SimulatorPatch,
  type StepKey,
  type TicketDetail,
  type WorkflowKey,
} from '@fsm/contract';
import { expect } from 'vitest';
import { type ApiFailure, bearer, type TestApp } from './app';
import { type Person, ticketBody, type World } from './world';

/** Anyone with a session: a seeded `Person`, or a user who signed in during the test. */
export type SignedIn = Pick<Person, 'token' | 'name'>;

/** Where a simulated device in Chennai reports its GPS fix. */
export const CHENNAI = { lat: 13.0827, lng: 80.2707 };
/** About 7 km from the city centre: well outside the 500 m tolerance. */
export const FAR_FROM_CHENNAI = { lat: 13.02, lng: 80.22 };

/** The smallest thing the API accepts as a JPEG: the right magic bytes. */
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

export function raise(
  t: TestApp,
  w: World,
  overrides: Partial<CreateTicketBody> = {},
): Promise<TicketDetail> {
  return t.ok(routes.tickets.create, w.admin.token, { body: ticketBody(overrides) });
}

/** Accept the technician's pending offer for a ticket, found the way the app finds it. */
export async function accept(t: TestApp, tech: SignedIn, ticketId: number): Promise<TicketDetail> {
  const { items } = await t.ok(routes.me.offers, tech.token);
  const offer = items.find((item) => item.ticketId === ticketId);
  expect(offer, `no pending offer of ticket ${ticketId} for ${tech.name}`).toBeDefined();
  return t.ok(routes.offers.accept, tech.token, { params: { id: offer!.id } });
}

export async function raiseAndAccept(
  t: TestApp,
  w: World,
  tech: SignedIn,
  overrides: Partial<CreateTicketBody> = {},
): Promise<TicketDetail> {
  const ticket = await raise(t, w, overrides);
  return accept(t, tech, ticket.id);
}

export function step(
  t: TestApp,
  tech: SignedIn,
  ticketId: number,
  workflow: WorkflowKey,
  stepKey: StepKey,
  body: unknown = {},
): Promise<TicketDetail> {
  return t.ok(routes.tickets.completeStep, tech.token, {
    params: { id: ticketId, workflow, step: stepKey },
    body,
  });
}

export function stepFails(
  t: TestApp,
  tech: SignedIn,
  ticketId: number,
  workflow: WorkflowKey,
  stepKey: StepKey,
  body: unknown = {},
): Promise<ApiFailure> {
  return t.fail(routes.tickets.completeStep, tech.token, {
    params: { id: ticketId, workflow, step: stepKey },
    body,
  });
}

/**
 * Put the simulated device in a state, the way the bench would: straight on the gateway,
 * with no HTTP and nobody's token, so a flow works whatever `SIMULATOR_CONTROLS` says.
 * Who may reach the simulator over HTTP is covered by simulator.test.ts.
 */
export async function sim(
  t: TestApp,
  identifier: string,
  patch: SimulatorPatch,
): Promise<DeviceHealth> {
  const health = await t.ctx.simulator?.patch(identifier, patch);
  expect(health, `${identifier} is not a simulated device`).toBeTruthy();
  return DeviceHealth.parse(health);
}

export function relay(
  t: TestApp,
  tech: SignedIn,
  ticketId: number,
  command: 'IMMOBILISE' | 'MOBILISE',
) {
  return t.ok(routes.tickets.relayCommand, tech.token, {
    params: { id: ticketId },
    body: { command },
  });
}

export function findStep(ticket: TicketDetail, workflow: WorkflowKey, key: StepKey) {
  const found = ticket.workflows.find((w) => w.key === workflow)?.steps.find((s) => s.key === key);
  expect(found, `ticket has no ${workflow}/${key} step`).toBeDefined();
  return found!;
}

export function stepStatuses(ticket: TicketDetail, workflow: WorkflowKey): string[] {
  return (ticket.workflows.find((w) => w.key === workflow)?.steps ?? []).map((s) => s.status);
}

export interface UploadOptions {
  workflow: string;
  slot: string;
  /** Omit for a tiny JPEG; null sends the form without a file part. */
  file?: Buffer | null;
  filename?: string;
  /** Content-Type the client claims for the file part. */
  mime?: string;
}

/**
 * POST the multipart form exactly as the contract's client builds it: the `workflow` and
 * `slot` fields first, then the `file` part.
 */
export async function uploadRaw(
  t: TestApp,
  token: string | null,
  ticketId: number,
  options: UploadOptions,
): Promise<{ status: number; body: unknown }> {
  const form = new FormData();
  form.append('workflow', options.workflow);
  form.append('slot', options.slot);
  if (options.file !== null) {
    const bytes = new Uint8Array(options.file ?? JPEG);
    const blob = new Blob([bytes], { type: options.mime ?? 'image/jpeg' });
    form.append('file', blob, options.filename ?? 'photo.jpg');
  }
  const encoded = new Response(form);
  const response = await t.app.inject({
    method: 'POST',
    url: `${API_PREFIX}/tickets/${ticketId}/photos`,
    headers: { ...bearer(token), 'content-type': encoded.headers.get('content-type') ?? '' },
    payload: Buffer.from(await encoded.arrayBuffer()),
  });
  return { status: response.statusCode, body: response.json() as unknown };
}

export async function upload(
  t: TestApp,
  tech: SignedIn,
  ticketId: number,
  workflow: WorkflowKey,
  slot: PhotoSlot,
  file: Buffer = JPEG,
): Promise<Photo> {
  const { status, body } = await uploadRaw(t, tech.token, ticketId, { workflow, slot, file });
  expect(status, JSON.stringify(body)).toBe(200);
  return body as Photo;
}

export async function uploadAllPhotos(
  t: TestApp,
  tech: SignedIn,
  ticketId: number,
  workflow: WorkflowKey,
  plan: Plan,
): Promise<void> {
  for (const slot of requiredPhotoSlots(workflow, plan)) {
    await upload(t, tech, ticketId, workflow, slot);
  }
}

/**
 * Drive the tracker checks that GPS, SERVICE and (minus location and relay) DASHCAM
 * workflows share, from connectivity up to but not including photos.
 */
export async function passTrackerChecks(
  t: TestApp,
  tech: SignedIn,
  ticket: TicketDetail,
  workflow: WorkflowKey,
  imei: string,
): Promise<void> {
  await step(t, tech, ticket.id, workflow, 'CONNECTIVITY');
  await sim(t, imei, { ignition: false });
  await step(t, tech, ticket.id, workflow, 'POWER_1');
  await sim(t, imei, { ignition: true });
  await step(t, tech, ticket.id, workflow, 'POWER_2');
  if (ticket.plan === 'DASHCAM') return;
  await step(t, tech, ticket.id, workflow, 'LOCATION', { phone: CHENNAI });
  if (!ticket.relayInstallation) return;
  await relayTest(t, tech, ticket.id, imei);
  await step(t, tech, ticket.id, workflow, 'RELAY', { engineCutConfirmed: true });
}

/** The relay test as done at the vehicle: key off, immobilise, restore. */
export async function relayTest(t: TestApp, tech: SignedIn, ticketId: number, imei: string) {
  await sim(t, imei, { ignition: false });
  await relay(t, tech, ticketId, 'IMMOBILISE');
  return relay(t, tech, ticketId, 'MOBILISE');
}

/** A whole GPS installation workflow, from vehicle type to photos. */
export async function completeGpsWorkflow(
  t: TestApp,
  tech: SignedIn,
  ticket: TicketDetail,
  imei: string,
): Promise<TicketDetail> {
  await step(t, tech, ticket.id, 'GPS', 'VEHICLE_TYPE', {
    vehicleType: 'TRUCK',
    batteryVoltage: '24V',
  });
  await step(t, tech, ticket.id, 'GPS', 'IMEI', { imei });
  await passTrackerChecks(t, tech, ticket, 'GPS', imei);
  await uploadAllPhotos(t, tech, ticket.id, 'GPS', ticket.plan);
  return step(t, tech, ticket.id, 'GPS', 'PHOTOS');
}

export function submit(t: TestApp, tech: SignedIn, ticketId: number): Promise<TicketDetail> {
  return t.ok(routes.tickets.submit, tech.token, { params: { id: ticketId } });
}

export function approve(t: TestApp, w: World, ticketId: number): Promise<TicketDetail> {
  return t.ok(routes.tickets.review, w.admin.token, {
    params: { id: ticketId },
    body: { decision: 'APPROVE' },
  });
}
