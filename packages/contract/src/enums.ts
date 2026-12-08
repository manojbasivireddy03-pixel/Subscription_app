import { z } from 'zod';

/**
 * Domain vocabulary. Every enum is a zod schema plus an inferred union type,
 * so the API, the technician app and the console agree on the same literals.
 */

/** Who is using the system. Technicians use the PWA; everyone else uses the console. */
export const Role = z.enum(['TECHNICIAN', 'SALES', 'ADMIN']);
export type Role = z.infer<typeof Role>;
export const STAFF_ROLES = ['SALES', 'ADMIN'] as const satisfies readonly Role[];
/** The roles that sign in to the console with email and password. */
export const StaffRole = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof StaffRole>;

/** Capabilities an administrator can enable or disable for an entire role. */
export const PermissionScope = z.enum([
  'dashboard.view',
  'tickets.view',
  'tickets.create',
  'tickets.dispatch',
  'tickets.review',
  'technicians.view',
  'technicians.manage',
  'inventory.view',
  'inventory.manage',
  'staff.manage',
  'sales.view',
  'sales.manage',
  'plans.view',
  'plans.manage',
  'subscriptions.manage',
  'customer_users.manage',
  'simulator.manage',
  'field.jobs',
  'field.inventory',
  'field.account',
]);
export type PermissionScope = z.infer<typeof PermissionScope>;

/** Scopes each role may be configured to use; route role checks remain a security ceiling. */
export const ROLE_PERMISSION_SCOPES: Record<Role, readonly PermissionScope[]> = {
  ADMIN: [
    'dashboard.view',
    'tickets.view',
    'tickets.create',
    'tickets.dispatch',
    'tickets.review',
    'technicians.view',
    'technicians.manage',
    'inventory.view',
    'inventory.manage',
    'staff.manage',
    'sales.view',
    'sales.manage',
    'plans.view',
    'plans.manage',
    'subscriptions.manage',
    'customer_users.manage',
    'simulator.manage',
  ],
  // Sales record sales only: raising tickets and choosing technicians is the admin's job.
  SALES: [
    'dashboard.view',
    'tickets.view',
    'technicians.view',
    'inventory.view',
    'sales.view',
    'sales.manage',
    'plans.view',
    'simulator.manage',
  ],
  TECHNICIAN: [
    'tickets.view',
    'field.jobs',
    'field.inventory',
    'field.account',
    'simulator.manage',
  ],
};

/** Safe initial grants retain the current role-based access until an admin changes them. */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly PermissionScope[]> = {
  ADMIN: ROLE_PERMISSION_SCOPES.ADMIN,
  SALES: ROLE_PERMISSION_SCOPES.SALES,
  TECHNICIAN: ROLE_PERMISSION_SCOPES.TECHNICIAN,
};

/** Capabilities that need their corresponding read or parent capability to stay useful. */
export const PERMISSION_REQUIREMENTS: Partial<Record<PermissionScope, readonly PermissionScope[]>> =
  {
    'tickets.create': ['tickets.view'],
    'tickets.dispatch': ['tickets.view'],
    'technicians.manage': ['technicians.view'],
    'inventory.manage': ['inventory.view'],
    'sales.manage': ['sales.view'],
    'plans.manage': ['plans.view'],
    'field.jobs': ['tickets.view'],
  };

/** What kind of job a ticket is. */
export const TicketType = z.enum(['INSTALLATION', 'SERVICE']);
export type TicketType = z.infer<typeof TicketType>;

/**
 * Ticket lifecycle.
 *
 * PENDING_DISPATCH  raised (by a sale, or by an admin who chose "assign later"), waiting for an
 *                   admin to choose a technician; offered to nobody
 * OPEN         on offer: to one technician the admin chose, or to every online technician in the
 *              city. Nobody owns it yet
 * ASSIGNED     a technician accepted the job, no step started
 * IN_PROGRESS  at least one workflow step is complete
 * IN_REVIEW    technician submitted; IoT team is reviewing before activation
 * REWORK       IoT team rejected the submission; technician must redo steps
 * CLOSED       IoT team approved and the device is activated
 * CANCELLED    withdrawn by sales/admin
 */
export const TicketStatus = z.enum([
  'PENDING_DISPATCH',
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'IN_REVIEW',
  'REWORK',
  'CLOSED',
  'CANCELLED',
]);
export type TicketStatus = z.infer<typeof TicketStatus>;

/** Statuses shown under the technician's "Open tickets" tab. */
export const TECHNICIAN_OPEN_STATUSES = [
  'ASSIGNED',
  'IN_PROGRESS',
  'REWORK',
  'IN_REVIEW',
] as const satisfies readonly TicketStatus[];
/** Statuses shown under the technician's "Closed tickets" tab. */
export const TECHNICIAN_CLOSED_STATUSES = [
  'CLOSED',
  'CANCELLED',
] as const satisfies readonly TicketStatus[];
/** Statuses in which the assignee may still edit steps. */
export const EDITABLE_STATUSES = [
  'ASSIGNED',
  'IN_PROGRESS',
  'REWORK',
] as const satisfies readonly TicketStatus[];

/**
 * The plan the fleet owner bought ("Device Type" on the ticket).
 * It decides which workflows the technician must run and which hardware is acceptable.
 */
export const Plan = z.enum(['AIS', 'NON_AIS', 'AIS_4G', 'FUEL_SENSOR', 'DASHCAM']);
export type Plan = z.infer<typeof Plan>;

/** Physical hardware kinds tracked in inventory. */
export const DeviceType = z.enum(['AIS', 'NON_AIS', 'AIS_4G', 'FUEL_SENSOR', 'DASHCAM', 'RELAY']);
export type DeviceType = z.infer<typeof DeviceType>;

/**
 * IN_STOCK         in the warehouse, nobody holds it
 * WITH_TECHNICIAN  in a technician's van ("My inventory")
 * INSTALLED        fitted on a vehicle
 * LOST             reported lost by the holder
 * FAULTY           pulled from a vehicle during a service job
 */
export const DeviceStatus = z.enum(['IN_STOCK', 'WITH_TECHNICIAN', 'INSTALLED', 'LOST', 'FAULTY']);
export type DeviceStatus = z.infer<typeof DeviceStatus>;

/** A workflow is an ordered list of steps for one piece of hardware on a ticket. */
export const WorkflowKey = z.enum(['GPS', 'FUEL_SENSOR', 'DASHCAM', 'SERVICE']);
export type WorkflowKey = z.infer<typeof WorkflowKey>;

export const StepKey = z.enum([
  'REPAIR_CHECK',
  'VEHICLE_TYPE',
  'IMEI',
  'CONNECTIVITY',
  'POWER_1',
  'POWER_2',
  'LOCATION',
  'RELAY',
  'CAMERA_CHECK',
  'FUEL_BASIC',
  'FUEL_PAIRING',
  'FUEL_CALIBRATION',
  'FUEL_VERIFY',
  'PHOTOS',
]);
export type StepKey = z.infer<typeof StepKey>;

/**
 * LOCKED     an earlier step is not finished yet
 * AVAILABLE  the next step to do ("Start")
 * COMPLETED  done, data captured
 * SKIPPED    not applicable on this ticket (e.g. relay check when no relay is on the plan)
 */
export const StepStatus = z.enum(['LOCKED', 'AVAILABLE', 'COMPLETED', 'SKIPPED']);
export type StepStatus = z.infer<typeof StepStatus>;

export const WorkflowStatus = z.enum(['LOCKED', 'AVAILABLE', 'COMPLETED']);
export type WorkflowStatus = z.infer<typeof WorkflowStatus>;

export const OfferStatus = z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED']);
export type OfferStatus = z.infer<typeof OfferStatus>;

/**
 * How an OPEN ticket is on offer.
 *
 * DIRECT     an admin offered it to one named technician, who accepts or rejects it
 * BROADCAST  offered to every online technician in the city; the first to accept gets it
 */
export const DispatchMode = z.enum(['DIRECT', 'BROADCAST']);
export type DispatchMode = z.infer<typeof DispatchMode>;

export const PhotoSlot = z.enum([
  'DEVICE_IMEI',
  'POWER_IGNITION',
  'EARTHING',
  'DEVICE_PLACEMENT',
  'REFLECTOR',
  'VEHICLE_NUMBER_PLATE',
  'DASHCAM_MOUNT',
  'DASHCAM_VIEW',
  'FUEL_SENSOR_PLACEMENT',
  'FUEL_TANK',
  'FUEL_WIRING',
]);
export type PhotoSlot = z.infer<typeof PhotoSlot>;

export const VehicleType = z.enum([
  'TRUCK',
  'TRAILER',
  'TIPPER',
  'TANKER',
  'BUS',
  'LCV',
  'CAR',
  'OTHER',
]);
export type VehicleType = z.infer<typeof VehicleType>;

export const BatteryVoltage = z.enum(['12V', '24V']);
export type BatteryVoltage = z.infer<typeof BatteryVoltage>;

export const TankShape = z.enum(['RECTANGULAR', 'CYLINDRICAL', 'D_SHAPE']);
export type TankShape = z.infer<typeof TankShape>;

export const RepairIssue = z.enum([
  'NO_DATA',
  'POWER_ISSUE',
  'WIRING_DAMAGE',
  'SIM_NETWORK',
  'GPS_ANTENNA',
  'DEVICE_DAMAGED',
  'FUEL_SENSOR_ERROR',
  'CAMERA_FAULT',
  'TAMPERED',
  'OTHER',
]);
export type RepairIssue = z.infer<typeof RepairIssue>;

export const RepairAction = z.enum([
  'REWIRED',
  'FUSE_REPLACED',
  'SIM_REPLACED',
  'DEVICE_REPLACED',
  'FUEL_SENSOR_CLEANED',
  'FUEL_RECALIBRATED',
  'FUEL_SENSOR_REPLACED',
  'CAMERA_REALIGNED',
  'NO_FAULT_FOUND',
]);
export type RepairAction = z.infer<typeof RepairAction>;

export const RelayCommand = z.enum(['IMMOBILISE', 'MOBILISE']);
export type RelayCommand = z.infer<typeof RelayCommand>;

export const ReviewDecision = z.enum(['APPROVE', 'REJECT']);
export type ReviewDecision = z.infer<typeof ReviewDecision>;

export const TicketEventType = z.enum([
  'CREATED',
  'BROADCAST',
  'ACCEPTED',
  'ASSIGNED_MANUALLY',
  /** An admin offered the job to one technician. */
  'OFFERED',
  /** A technician rejected the job, with their reason. */
  'DECLINED',
  /** A technician did not answer an offer made to them alone in time. */
  'OFFER_EXPIRED',
  /** An admin took the job back from a technician to give it to someone else. */
  'WITHDRAWN',
  'STEP_COMPLETED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);
export type TicketEventType = z.infer<typeof TicketEventType>;

/**
 * What an in-app alert is about. Each one is stored per recipient so it survives being offline.
 *
 * To admins:
 *   SALE_CREATED        a sale raised installation tickets that need a technician
 *   OFFER_ACCEPTED      the technician an admin chose accepted the job
 *   OFFER_DECLINED      that technician rejected it (the reason is in the body)
 *   OFFER_EXPIRED       that technician did not answer in time
 *   JOB_SUBMITTED       a technician submitted a job for review
 * To technicians:
 *   JOB_OFFERED         an admin offered them a job
 *   JOB_WITHDRAWN       an admin gave a job they were offered or held to someone else
 *   JOB_CANCELLED       a job they were offered or held was cancelled
 *   JOB_REWORK          their submission was sent back
 *   JOB_APPROVED        their submission was approved
 * To the salesperson who made the sale:
 *   INSTALLATION_DONE   a vehicle from their sale was installed and its plan is active
 */
export const NotificationKind = z.enum([
  'SALE_CREATED',
  'OFFER_ACCEPTED',
  'OFFER_DECLINED',
  'OFFER_EXPIRED',
  'JOB_SUBMITTED',
  'JOB_OFFERED',
  'JOB_WITHDRAWN',
  'JOB_CANCELLED',
  'JOB_REWORK',
  'JOB_APPROVED',
  'INSTALLATION_DONE',
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

/**
 * A fleet owner's paid plan on one vehicle.
 *
 * PENDING_INSTALL  sold; the installation ticket is not approved yet
 * ACTIVE           installation approved; runs until its end date
 * EXPIRED          was active and its end date has passed (worked out when read, never stored)
 * CANCELLED        the installation ticket was cancelled before approval
 */
export const SubscriptionStatus = z.enum(['PENDING_INSTALL', 'ACTIVE', 'EXPIRED', 'CANCELLED']);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;

/** How the fleet owner pays for a sale. No gateway: staff record what happened. */
export const PaymentMode = z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']);
export type PaymentMode = z.infer<typeof PaymentMode>;

export const PaymentStatus = z.enum(['PENDING', 'PAID']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;
