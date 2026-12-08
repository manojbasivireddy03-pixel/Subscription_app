import { z } from 'zod';
import {
  DeviceStatus,
  DeviceType,
  DispatchMode,
  NotificationKind,
  OfferStatus,
  PhotoSlot,
  Plan,
  PermissionScope,
  RelayCommand,
  ReviewDecision,
  Role,
  StaffRole,
  StepKey,
  StepStatus,
  TicketEventType,
  TicketStatus,
  TicketType,
  WorkflowKey,
  WorkflowStatus,
} from './enums';
import { DateOnly, DeviceIdentifier, IsoDateTime, Phone, VehicleNumber } from './validation';

/* -------------------------------------------------------------------------- */
/* Users and auth                                                             */
/* -------------------------------------------------------------------------- */

export const User = z.object({
  id: z.string(),
  role: Role,
  name: z.string(),
  /** Technicians log in by phone. */
  phone: z.string().nullable(),
  /** Staff log in by email. */
  email: z.string().nullable(),
  city: z.string().nullable(),
  /** Technicians only: whether they are available for new job offers. */
  isOnline: z.boolean(),
});
export type User = z.infer<typeof User>;

export const CurrentUser = User.extend({ permissions: z.array(PermissionScope) });
export type CurrentUser = z.infer<typeof CurrentUser>;

export const Session = z.object({ token: z.string(), user: CurrentUser });
export type Session = z.infer<typeof Session>;

export const OtpRequestBody = z.object({ phone: Phone });
/**
 * The answer is the same whether or not the phone belongs to a technician, so the route
 * cannot be used to find out which numbers are registered.
 */
export const OtpRequestResponse = z.object({
  expiresAt: IsoDateTime,
  /**
   * Only with OTP_DEV_MODE=true, and only for a registered technician. Never in production.
   */
  devCode: z.string().optional(),
});
export const OtpVerifyBody = z.object({ phone: Phone, code: z.string().regex(/^\d{6}$/) });
export const LoginBody = z.object({ email: z.string().email(), password: z.string().min(1) });

/** A password a member of staff chooses: long enough to resist guessing, short enough for bcrypt. */
export const NewPassword = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(72, 'Use 72 characters or fewer');

export const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: NewPassword,
});
export type ChangePasswordBody = z.input<typeof ChangePasswordBody>;

/** Hours a "set your password" link from an email keeps working. */
export const PASSWORD_LINK_HOURS = 24;

/** Set a new password with the token from a "set your password" email. */
export const ResetPasswordBody = z.object({
  token: z.string().trim().min(20, 'This link is not complete').max(200),
  password: NewPassword,
});
export type ResetPasswordBody = z.input<typeof ResetPasswordBody>;

/** A technician who forgot their password asks for a reset email. */
export const ForgotPasswordBody = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
});
export type ForgotPasswordBody = z.input<typeof ForgotPasswordBody>;

/** The same answer whether or not the email belongs to anyone. */
export const ForgotPasswordResponse = z.object({
  /** Development only, when no mail server is set up: the link the email would carry. */
  devLink: z.string().optional(),
});
export type ForgotPasswordResponse = z.infer<typeof ForgotPasswordResponse>;

/** The admin sets a technician's password directly. */
export const SetTechnicianPasswordBody = z.object({ password: NewPassword });
export type SetTechnicianPasswordBody = z.input<typeof SetTechnicianPasswordBody>;

/* -------------------------------------------------------------------------- */
/* Staff accounts                                                             */
/* -------------------------------------------------------------------------- */

/** A staff or technician account, as the admin's unified Staff page lists it. */
export const StaffMember = z.object({
  id: z.string(),
  role: Role,
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  active: z.boolean(),
  isOnline: z.boolean(),
  createdAt: IsoDateTime,
});
export type StaffMember = z.infer<typeof StaffMember>;

export const CreateStaffBody = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  role: StaffRole,
  /** Initial password. The new member of staff changes it after their first sign-in. */
  password: NewPassword,
});
export type CreateStaffBody = z.input<typeof CreateStaffBody>;

export const UpdateStaffBody = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    role: StaffRole.optional(),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Choose at least one change');
export type UpdateStaffBody = z.input<typeof UpdateStaffBody>;

export const RoleParam = z.object({ role: Role });
export const RolePermissionSet = z.object({
  role: Role,
  permissions: z.array(PermissionScope),
});
export const RolePermissionUpdate = z.object({
  permissions: z.array(PermissionScope).refine((items) => new Set(items).size === items.length, {
    message: 'A permission can only be selected once',
  }),
});
export const RolePermissions = z.object({ items: z.array(RolePermissionSet) });
export type RolePermissionSet = z.infer<typeof RolePermissionSet>;

/* -------------------------------------------------------------------------- */
/* Tickets                                                                    */
/* -------------------------------------------------------------------------- */

/** Card on a ticket list. */
export const TicketSummary = z.object({
  /** Public 7-digit ticket number. */
  id: z.number().int(),
  type: TicketType,
  plan: Plan,
  status: TicketStatus,
  vehicleNumber: z.string(),
  city: z.string(),
  state: z.string(),
  dueDate: DateOnly,
  /** Fleet owner's phone. Null for anyone who is neither the assignee nor staff. */
  foPhone: z.string().nullable(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  createdAt: IsoDateTime,
  assignedAt: IsoDateTime.nullable(),
  closedAt: IsoDateTime.nullable(),
});
export type TicketSummary = z.infer<typeof TicketSummary>;

export const TicketStep = z.object({
  key: StepKey,
  position: z.number().int(),
  status: StepStatus,
  /** What was captured when the step was completed. Shape depends on the step. */
  data: z.record(z.unknown()).nullable(),
  completedAt: IsoDateTime.nullable(),
});
export type TicketStep = z.infer<typeof TicketStep>;

export const TicketWorkflow = z.object({
  key: WorkflowKey,
  position: z.number().int(),
  status: WorkflowStatus,
  steps: z.array(TicketStep),
});
export type TicketWorkflow = z.infer<typeof TicketWorkflow>;

export const Photo = z.object({
  id: z.string(),
  workflow: WorkflowKey,
  slot: PhotoSlot,
  /** Time-limited signed URL, usable directly in an <img>. */
  url: z.string(),
  sizeBytes: z.number().int(),
  createdAt: IsoDateTime,
});
export type Photo = z.infer<typeof Photo>;

export const TicketEvent = z.object({
  id: z.string(),
  type: TicketEventType,
  actorName: z.string().nullable(),
  message: z.string(),
  createdAt: IsoDateTime,
});
export type TicketEvent = z.infer<typeof TicketEvent>;

export const TicketReview = z.object({
  decision: ReviewDecision,
  note: z.string().nullable(),
  reviewerName: z.string().nullable(),
  reviewedAt: IsoDateTime,
});
export type TicketReview = z.infer<typeof TicketReview>;

/** Hardware bound to the ticket by the IMEI / fuel "Basic details" steps. */
export const BoundDevice = z.object({
  workflow: WorkflowKey,
  identifier: z.string(),
  type: DeviceType,
});
export type BoundDevice = z.infer<typeof BoundDevice>;

export const TicketDetail = TicketSummary.extend({
  /** How an OPEN ticket is on offer; null while it is waiting for an admin or once taken. */
  dispatchMode: DispatchMode.nullable(),
  /** The sale that raised this ticket, if a sale did. */
  saleId: z.number().int().nullable(),
  foName: z.string(),
  appointmentFrom: DateOnly,
  appointmentTo: DateOnly,
  streetAddress: z.string(),
  croName: z.string().nullable(),
  croContact: z.string().nullable(),
  relayInstallation: z.boolean(),
  serviceChargeApplicable: z.boolean(),
  /** Service tickets: what the customer reported. */
  issueDescription: z.string().nullable(),
  /** Service tickets: identifier of the tracker already on the vehicle. */
  existingDeviceIdentifier: z.string().nullable(),
  workflows: z.array(TicketWorkflow),
  photos: z.array(Photo),
  devices: z.array(BoundDevice),
  /** Latest IoT review, if any. On REWORK tickets this carries the rejection note. */
  review: TicketReview.nullable(),
  events: z.array(TicketEvent),
});
export type TicketDetail = z.infer<typeof TicketDetail>;

/**
 * How a ticket is handed out.
 *
 * TECHNICIAN  offer it to one technician, who accepts or rejects it
 * BROADCAST   offer it to every online technician in its city; the first to accept gets it
 * LATER       keep it waiting for an admin (PENDING_DISPATCH)
 */
export const TicketDispatch = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('TECHNICIAN'), technicianId: z.string() }),
  z.object({ mode: z.literal('BROADCAST') }),
  z.object({ mode: z.literal('LATER') }),
]);
export type TicketDispatch = z.infer<typeof TicketDispatch>;

export const CreateTicketBody = z
  .object({
    type: TicketType,
    plan: Plan,
    vehicleNumber: VehicleNumber,
    foName: z.string().trim().min(2).max(80),
    foPhone: Phone,
    appointmentFrom: DateOnly,
    appointmentTo: DateOnly,
    dueDate: DateOnly.optional(),
    city: z.string().trim().min(2).max(60),
    state: z.string().trim().min(2).max(60),
    streetAddress: z.string().trim().max(240).default(''),
    relayInstallation: z.boolean().default(false),
    serviceChargeApplicable: z.boolean().default(false),
    issueDescription: z.string().trim().max(500).optional(),
    existingDeviceIdentifier: DeviceIdentifier.optional(),
    /** What happens once the ticket is raised. Defaults to offering it to the whole city. */
    dispatch: TicketDispatch.default({ mode: 'BROADCAST' }),
  })
  .refine((v) => v.appointmentTo >= v.appointmentFrom, {
    message: 'Appointment end cannot be before its start',
    path: ['appointmentTo'],
  });
export type CreateTicketBody = z.input<typeof CreateTicketBody>;

export const SortOrder = z.enum(['asc', 'desc']);

export const MyTicketsQuery = z.object({
  bucket: z.enum(['open', 'closed']).default('open'),
  /** Free-text match on the vehicle number. */
  q: z.string().trim().optional(),
  type: TicketType.optional(),
  plan: Plan.optional(),
  sort: SortOrder.default('asc'),
});
export type MyTicketsQuery = z.input<typeof MyTicketsQuery>;

export const TicketListQuery = z.object({
  q: z.string().trim().optional(),
  status: TicketStatus.optional(),
  type: TicketType.optional(),
  plan: Plan.optional(),
  city: z.string().trim().optional(),
  assigneeId: z.string().optional(),
  /** Only the tickets a sale raised. */
  saleId: z.coerce.number().int().optional(),
  sort: SortOrder.default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type TicketListQuery = z.input<typeof TicketListQuery>;

export const TicketList = z.object({
  items: z.array(TicketSummary),
  total: z.number().int(),
});
export type TicketList = z.infer<typeof TicketList>;

/** Offer a ticket to one technician. They still have to accept it. */
export const AssignBody = z.object({ technicianId: z.string() });
/** Several tickets (usually every vehicle of one sale) offered to the same technician. */
export const BulkAssignBody = z.object({
  ticketIds: z.array(z.number().int()).min(1).max(100),
  technicianId: z.string(),
});
export type BulkAssignBody = z.input<typeof BulkAssignBody>;
export const BulkAssignResult = z.object({
  offered: z.array(z.number().int()),
  /** Tickets that could not be offered (already taken, cancelled...), with why. */
  skipped: z.array(z.object({ ticketId: z.number().int(), reason: z.string() })),
});
export type BulkAssignResult = z.infer<typeof BulkAssignResult>;
/** Rejecting a job needs a reason, so the admin knows what to do next. */
export const DeclineOfferBody = z.object({
  reason: z.string().trim().min(3, 'Tell the admin why').max(240),
});
export type DeclineOfferBody = z.input<typeof DeclineOfferBody>;
export const CancelBody = z.object({ reason: z.string().trim().min(3).max(240) });

export const ReviewBody = z
  .object({
    decision: ReviewDecision,
    note: z.string().trim().max(500).optional(),
    /** REJECT only: the first step the technician must redo. Defaults to the final photos step. */
    reopenFrom: z.object({ workflow: WorkflowKey, step: StepKey }).optional(),
  })
  .refine((v) => v.decision === 'APPROVE' || (v.note?.length ?? 0) >= 3, {
    message: 'Tell the technician what to fix',
    path: ['note'],
  });
export type ReviewBody = z.input<typeof ReviewBody>;

/* -------------------------------------------------------------------------- */
/* Job offers                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * What a technician sees before accepting a job. Deliberately excludes the fleet
 * owner's name, phone and street address; those appear only after acceptance.
 */
export const Offer = z.object({
  id: z.string(),
  ticketId: z.number().int(),
  status: OfferStatus,
  type: TicketType,
  plan: Plan,
  relayInstallation: z.boolean(),
  serviceChargeApplicable: z.boolean(),
  vehicleNumber: z.string(),
  city: z.string(),
  state: z.string(),
  appointmentFrom: DateOnly,
  appointmentTo: DateOnly,
  dueDate: DateOnly,
  /** True when an admin chose this technician; false when the whole city was offered it. */
  direct: z.boolean(),
  /** Who offered it, for direct offers. */
  offeredByName: z.string().nullable(),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
});
export type Offer = z.infer<typeof Offer>;

/** Console view of who a ticket was offered to. */
export const OfferRecipient = z.object({
  offerId: z.string(),
  technicianId: z.string(),
  technicianName: z.string(),
  status: OfferStatus,
  direct: z.boolean(),
  /** What the technician gave as their reason for rejecting it. */
  declineReason: z.string().nullable(),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  respondedAt: IsoDateTime.nullable(),
});
export type OfferRecipient = z.infer<typeof OfferRecipient>;

/* -------------------------------------------------------------------------- */
/* Device telemetry                                                           */
/* -------------------------------------------------------------------------- */

/** Live snapshot from a tracker, as read through the device gateway. */
export const DeviceHealth = z.object({
  identifier: z.string(),
  deviceType: DeviceType,
  /** "Device status": Active when the device has sent a fresh packet. */
  online: z.boolean(),
  ignition: z.boolean(),
  /** "Device power status": Plugged In when main power is connected. */
  powerConnected: z.boolean(),
  simNumber: z.string().nullable(),
  simVerified: z.boolean(),
  location: z.object({ lat: z.number(), lng: z.number(), label: z.string().nullable() }).nullable(),
  lastPacketAt: IsoDateTime.nullable(),
  relay: z
    .object({
      state: z.enum(['NORMAL', 'IMMOBILISED']),
      /** True once the device has acknowledged both an immobilise and a mobilise command. */
      testPassed: z.boolean(),
      lastCommand: RelayCommand.nullable(),
      lastCommandAt: IsoDateTime.nullable(),
    })
    .nullable(),
  fuel: z
    .object({
      paired: z.boolean(),
      sensorSerial: z.string().nullable(),
      raw: z.number().nullable(),
      /** Null until the sensor is calibrated. */
      litres: z.number().nullable(),
      capacityLitres: z.number().nullable(),
      updatedAt: IsoDateTime.nullable(),
    })
    .nullable(),
  camera: z.object({ roadOk: z.boolean(), cabinOk: z.boolean(), sdCardOk: z.boolean() }).nullable(),
});
export type DeviceHealth = z.infer<typeof DeviceHealth>;

export const RelayCommandBody = z.object({ command: RelayCommand });

/** Simulator knobs, for demos and tests. Any omitted field is left unchanged. */
export const SimulatorPatch = z
  .object({
    online: z.boolean(),
    ignition: z.boolean(),
    powerConnected: z.boolean(),
    simVerified: z.boolean(),
    hasGpsFix: z.boolean(),
    lat: z.number(),
    lng: z.number(),
    locationLabel: z.string(),
    /** Raw fuel sensor value. Litres are derived from the calibration table. */
    fuelRaw: z.number().min(0),
    cameraRoadOk: z.boolean(),
    cameraCabinOk: z.boolean(),
    sdCardOk: z.boolean(),
  })
  .partial();
export type SimulatorPatch = z.infer<typeof SimulatorPatch>;

/* -------------------------------------------------------------------------- */
/* Inventory                                                                  */
/* -------------------------------------------------------------------------- */

export const Device = z.object({
  id: z.string(),
  /** IMEI for trackers and dashcams, serial number for fuel sensors and relays. */
  identifier: z.string(),
  type: DeviceType,
  status: DeviceStatus,
  /** The catalogue entry it was received against. */
  modelId: z.string().nullable(),
  modelName: z.string().nullable(),
  /** Stock receipt number it arrived on. */
  receiptId: z.number().int().nullable(),
  /** It was defective once, was repaired and went back into stock. */
  refurbished: z.boolean(),
  simNumber: z.string().nullable(),
  holderId: z.string().nullable(),
  holderName: z.string().nullable(),
  /** Set once installed. */
  vehicleNumber: z.string().nullable(),
  ticketId: z.number().int().nullable(),
  updatedAt: IsoDateTime,
});
export type Device = z.infer<typeof Device>;

export const MyInventoryQuery = z.object({
  bucket: z.enum(['held', 'lost']).default('held'),
  type: DeviceType.optional(),
});
export const MyInventory = z.object({
  items: z.array(Device),
  /** Tab counters: "My inventory (n)" and "Lost (n)". */
  totals: z.object({ held: z.number().int(), lost: z.number().int() }),
  /** Per-type counts within the requested bucket, for the filter chips. */
  byType: z.record(DeviceType, z.number().int()),
});
export type MyInventory = z.infer<typeof MyInventory>;

export const ClaimDeviceBody = z.object({ identifier: DeviceIdentifier });

export const DeviceListQuery = z.object({
  q: z.string().trim().optional(),
  type: DeviceType.optional(),
  status: DeviceStatus.optional(),
  holderId: z.string().optional(),
  modelId: z.string().optional(),
  /** Only devices that were repaired and put back in stock. */
  refurbished: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const DeviceList = z.object({ items: z.array(Device), total: z.number().int() });
export type DeviceList = z.infer<typeof DeviceList>;

/* -------------------------------------------------------------------------- */
/* Technicians and dashboards                                                 */
/* -------------------------------------------------------------------------- */

export const Technician = User.extend({
  openTickets: z.number().int(),
  inReviewTickets: z.number().int(),
  closedTickets: z.number().int(),
  devicesHeld: z.number().int(),
  /** False once an admin blocks them: they cannot sign in or be offered jobs. */
  active: z.boolean(),
});
export type Technician = z.infer<typeof Technician>;

export const TechnicianListQuery = z.object({
  /** The admin's roster also lists blocked technicians; pickers leave it out. */
  includeBlocked: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type TechnicianListQuery = z.input<typeof TechnicianListQuery>;

export const CreateTechnicianBody = z.object({
  name: z.string().trim().min(2).max(80),
  phone: Phone,
  /** For signing in with a password, and where password links are emailed. */
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  city: z.string().trim().min(2).max(60),
  /** Optional: lets them sign in with email at once. Left out: phone code only, for now. */
  password: NewPassword.optional(),
});
export type CreateTechnicianBody = z.input<typeof CreateTechnicianBody>;

export const UpdateTechnicianBody = CreateTechnicianBody.omit({ password: true }).partial().extend({
  /** False blocks sign-in and job offers at once; true lets them back in. */
  active: z.boolean().optional(),
});
export type UpdateTechnicianBody = z.input<typeof UpdateTechnicianBody>;

export const AvailabilityBody = z.object({ isOnline: z.boolean() });

/** Account tab numbers. */
export const MyStats = z.object({
  open: z.number().int(),
  inReview: z.number().int(),
  rework: z.number().int(),
  closedThisMonth: z.number().int(),
  closedTotal: z.number().int(),
  pendingOffers: z.number().int(),
});
export type MyStats = z.infer<typeof MyStats>;

/** Console home page numbers. */
export const DashboardSummary = z.object({
  /** Raised but waiting for an admin to choose a technician. */
  awaitingDispatch: z.number().int(),
  unclaimed: z.number().int(),
  assigned: z.number().int(),
  inProgress: z.number().int(),
  inReview: z.number().int(),
  rework: z.number().int(),
  closedThisWeek: z.number().int(),
  techniciansOnline: z.number().int(),
  techniciansTotal: z.number().int(),
  devicesInStock: z.number().int(),
});
export type DashboardSummary = z.infer<typeof DashboardSummary>;

/* -------------------------------------------------------------------------- */
/* Notifications                                                              */
/* -------------------------------------------------------------------------- */

/** One in-app alert for one person. */
export const Notification = z.object({
  id: z.string(),
  kind: NotificationKind,
  title: z.string(),
  body: z.string(),
  ticketId: z.number().int().nullable(),
  saleId: z.number().int().nullable(),
  readAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type Notification = z.infer<typeof Notification>;

export const NotificationListQuery = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type NotificationListQuery = z.input<typeof NotificationListQuery>;

export const NotificationList = z.object({
  items: z.array(Notification),
  /** Unread notifications in total, not only those in `items`. */
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof NotificationList>;

/* -------------------------------------------------------------------------- */
/* Misc                                                                       */
/* -------------------------------------------------------------------------- */

export const Ok = z.object({ ok: z.literal(true) });
export type Ok = z.infer<typeof Ok>;

export const IdParam = z.object({ id: z.coerce.number().int() });
export const StringIdParam = z.object({ id: z.string() });

/**
 * Who may use the simulator routes (`SIMULATOR_CONTROLS`):
 *
 * all    staff may touch any device; a technician only the tracker of a ticket they are working on
 * staff  staff only
 * off    nobody: the routes answer NOT_FOUND
 */
export const SimulatorControls = z.enum(['all', 'staff', 'off']);
export type SimulatorControls = z.infer<typeof SimulatorControls>;

/** Runtime switches the clients need to know about. */
export const AppConfig = z.object({
  /** True when the device gateway is the built-in simulator. */
  simulator: z.boolean(),
  /** Whether clients may show the demo controls, and to whom. `off` without the simulator. */
  simulatorControls: SimulatorControls,
  otpDevMode: z.boolean(),
  version: z.string(),
});
export type AppConfig = z.infer<typeof AppConfig>;
