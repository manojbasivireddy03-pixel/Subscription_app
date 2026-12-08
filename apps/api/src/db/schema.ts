import {
  CustomerUserRole,
  DeviceStatus,
  DeviceType,
  DispatchMode,
  ItemKind,
  NotificationKind,
  OfferStatus,
  PaymentMode,
  PaymentStatus,
  PermissionScope,
  PhotoSlot,
  Plan,
  PlanKind,
  RenewalPeriod,
  ReviewDecision,
  Role,
  StepKey,
  StepStatus,
  StockMoveKind,
  StockOwnership,
  SubscriptionStatus,
  TaxCodeKind,
  TicketEventType,
  TicketStatus,
  TicketType,
  WorkflowKey,
} from '@fsm/contract';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Relay commands the tracker acknowledged through this ticket, as ISO timestamps. */
export interface RelayTestProgress {
  immobilisedAt: string;
  /** Null until the vehicle has been restored after that immobilise. */
  restoredAt: string | null;
}

export interface StepProgress {
  relay?: RelayTestProgress;
}

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  role: text('role', { enum: Role.options }).notNull(),
  name: text('name').notNull(),
  phone: text('phone').unique(),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  /** SHA-256 of the one live "set your password" link token, and when it stops working. */
  passwordResetHash: text('password_reset_hash'),
  passwordResetExpiresAt: timestamptz('password_reset_expires_at'),
  city: text('city'),
  isOnline: boolean('is_online').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: timestamptz('created_at').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    role: text('role', { enum: Role.options }).notNull(),
    scope: text('scope', { enum: PermissionScope.options }).notNull(),
    enabled: boolean('enabled').notNull(),
  },
  (t) => [primaryKey({ columns: [t.role, t.scope] })],
);

/**
 * One row per technician phone that has asked for a login code: the live code, and the
 * counters that throttle guessing and resending. The row is deleted by a successful login.
 */
export const otpChallenges = pgTable('otp_challenges', {
  phone: text('phone').primaryKey(),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamptz('expires_at').notNull(),
  /** Guesses made against the current code. */
  attempts: integer('attempts').notNull().default(0),
  /** Wrong guesses in the current window, across every code sent to this phone. */
  failedAttempts: integer('failed_attempts').notNull().default(0),
  failedWindowStartedAt: timestamptz('failed_window_started_at'),
  /** Set by the fifth wrong guess: no verifying and no new code until then. */
  lockedUntil: timestamptz('locked_until'),
  lastSentAt: timestamptz('last_sent_at'),
  /** Codes requested in the current window. */
  requestCount: integer('request_count').notNull().default(0),
  requestWindowStartedAt: timestamptz('request_window_started_at'),
});

export const tickets = pgTable(
  'tickets',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity({ startWith: 1_000_001 }),
    type: text('type', { enum: TicketType.options }).notNull(),
    plan: text('plan', { enum: Plan.options }).notNull(),
    status: text('status', { enum: TicketStatus.options }).notNull(),
    vehicleNumber: text('vehicle_number').notNull(),
    foName: text('fo_name').notNull(),
    foPhone: text('fo_phone').notNull(),
    croId: uuid('cro_id').references(() => users.id),
    appointmentFrom: date('appointment_from', { mode: 'string' }).notNull(),
    appointmentTo: date('appointment_to', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    streetAddress: text('street_address').notNull().default(''),
    relayInstallation: boolean('relay_installation').notNull().default(false),
    serviceChargeApplicable: boolean('service_charge_applicable').notNull().default(false),
    issueDescription: text('issue_description'),
    existingDeviceIdentifier: text('existing_device_identifier'),
    /** How an OPEN ticket is on offer. Null while it waits for an admin, and once taken. */
    dispatchMode: text('dispatch_mode', { enum: DispatchMode.options }),
    assigneeId: uuid('assignee_id').references(() => users.id),
    assignedAt: timestamptz('assigned_at'),
    startedAt: timestamptz('started_at'),
    submittedAt: timestamptz('submitted_at'),
    closedAt: timestamptz('closed_at'),
    cancelReason: text('cancel_reason'),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    index('tickets_assignee_status_idx').on(t.assigneeId, t.status),
    index('tickets_status_created_idx').on(t.status, t.createdAt),
    index('tickets_vehicle_number_idx').on(t.vehicleNumber),
  ],
);

export const ticketSteps = pgTable(
  'ticket_steps',
  {
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    workflow: text('workflow', { enum: WorkflowKey.options }).notNull(),
    stepKey: text('step_key', { enum: StepKey.options }).notNull(),
    workflowPosition: integer('workflow_position').notNull(),
    position: integer('position').notNull(),
    status: text('status', { enum: StepStatus.options }).notNull(),
    data: jsonb('data').$type<Record<string, unknown>>(),
    /**
     * What the server has seen happen on a step that is not completed yet. Kept apart from
     * `data` (the evidence of a completed step) and cleared whenever the step is reopened.
     */
    progress: jsonb('progress').$type<StepProgress>(),
    completedAt: timestamptz('completed_at'),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.workflow, t.stepKey] })],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    identifier: text('identifier').notNull().unique(),
    type: text('type', { enum: DeviceType.options }).notNull(),
    status: text('status', { enum: DeviceStatus.options }).notNull(),
    simNumber: text('sim_number'),
    modelId: uuid('model_id').references(() => itemModels.id),
    receiptId: integer('receipt_id').references(() => stockReceipts.id),
    /** Set when a defective device was repaired and returned to stock. */
    refurbishedAt: timestamptz('refurbished_at'),
    holderId: uuid('holder_id').references(() => users.id),
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    vehicleNumber: text('vehicle_number'),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    index('devices_holder_status_idx').on(t.holderId, t.status),
    index('devices_vehicle_number_idx').on(t.vehicleNumber),
    index('devices_model_status_idx').on(t.modelId, t.status),
  ],
);

/** The warehouse catalogue: one row per product the company keeps. */
export const itemModels = pgTable('item_models', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Lower-cased name, so two models cannot differ only by case. */
  nameKey: text('name_key').notNull().unique(),
  kind: text('kind', { enum: ItemKind.options }).notNull(),
  /** Devices only. */
  deviceType: text('device_type', { enum: DeviceType.options }),
  taxKind: text('tax_kind', { enum: TaxCodeKind.options }).notNull().default('HSN'),
  taxCode: text('tax_code'),
  gstRate: integer('gst_rate').notNull().default(18),
  createdAt: timestamptz('created_at').notNull(),
});

/** One delivery received at the warehouse (an inward entry). Prices are per unit, before GST. */
export const stockReceipts = pgTable(
  'stock_receipts',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    modelId: uuid('model_id')
      .notNull()
      .references(() => itemModels.id),
    quantity: integer('quantity').notNull(),
    ownership: text('ownership', { enum: StockOwnership.options }).notNull(),
    supplier: text('supplier'),
    purchasePrice: integer('purchase_price').notNull(),
    sellingPrice: integer('selling_price').notNull(),
    taxKind: text('tax_kind', { enum: TaxCodeKind.options }).notNull(),
    taxCode: text('tax_code'),
    gstRate: integer('gst_rate').notNull(),
    receivedBy: uuid('received_by').references(() => users.id),
    receivedAt: timestamptz('received_at').notNull(),
  },
  (t) => [index('stock_receipts_model_idx').on(t.modelId)],
);

/** Counted items leaving stock or coming back. Devices move through `devices.status` instead. */
export const stockMoves = pgTable(
  'stock_moves',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    modelId: uuid('model_id')
      .notNull()
      .references(() => itemModels.id),
    kind: text('kind', { enum: StockMoveKind.options }).notNull(),
    quantity: integer('quantity').notNull(),
    technicianId: uuid('technician_id').references(() => users.id),
    movedBy: uuid('moved_by').references(() => users.id),
    movedAt: timestamptz('moved_at').notNull(),
  },
  (t) => [index('stock_moves_model_idx').on(t.modelId)],
);

export const ticketDevices = pgTable(
  'ticket_devices',
  {
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    workflow: text('workflow', { enum: WorkflowKey.options }).notNull(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.workflow] }),
    index('ticket_devices_device_idx').on(t.deviceId),
  ],
);

export const ticketPhotos = pgTable(
  'ticket_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    workflow: text('workflow', { enum: WorkflowKey.options }).notNull(),
    slot: text('slot', { enum: PhotoSlot.options }).notNull(),
    storageKey: text('storage_key').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [unique('ticket_photos_slot_unique').on(t.ticketId, t.workflow, t.slot)],
);

export const ticketReviews = pgTable(
  'ticket_reviews',
  {
    // Sequential so "latest review" is well defined even when two rows share a timestamp.
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    decision: text('decision', { enum: ReviewDecision.options }).notNull(),
    note: text('note'),
    reviewerId: uuid('reviewer_id').references(() => users.id),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [index('ticket_reviews_ticket_idx').on(t.ticketId)],
);

export const ticketEvents = pgTable(
  'ticket_events',
  {
    // Sequential so the timeline keeps insertion order within one timestamp.
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    type: text('type', { enum: TicketEventType.options }).notNull(),
    actorId: uuid('actor_id').references(() => users.id),
    message: text('message').notNull(),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [index('ticket_events_ticket_idx').on(t.ticketId)],
);

export const jobOffers = pgTable(
  'job_offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => users.id),
    status: text('status', { enum: OfferStatus.options }).notNull(),
    /** An admin chose this technician, rather than the whole city being offered the job. */
    direct: boolean('direct').notNull().default(false),
    offeredBy: uuid('offered_by').references(() => users.id),
    /** Why the technician rejected it. */
    declineReason: text('decline_reason'),
    createdAt: timestamptz('created_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    respondedAt: timestamptz('responded_at'),
  },
  (t) => [
    unique('job_offers_ticket_technician_unique').on(t.ticketId, t.technicianId),
    index('job_offers_technician_status_idx').on(t.technicianId, t.status),
    index('job_offers_status_expires_idx').on(t.status, t.expiresAt),
  ],
);

/** Simulator state only. A vendor gateway would not use this table. */
export const simDevices = pgTable('sim_devices', {
  identifier: text('identifier').primaryKey(),
  state: jsonb('state').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamptz('updated_at').notNull(),
});

/**
 * What the company sells. A DEVICE plan fits hardware on vehicles and is priced per vehicle;
 * a SOFTWARE plan gives the customer users and E-way bill / GST quotas.
 */
export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  kind: text('kind', { enum: PlanKind.options }).notNull().default('DEVICE'),
  price: integer('price').notNull(),
  lifetime: boolean('lifetime').notNull().default(false),
  /** Null for lifetime plans. */
  validityDays: integer('validity_days'),
  /** Null: renews at the plan price. */
  renewalPrice: integer('renewal_price'),
  description: text('description'),
  active: boolean('active').notNull().default(true),
  /* Device plans */
  hardware: text('hardware', { enum: Plan.options }),
  installationCharge: integer('installation_charge').notNull().default(0),
  /* Software plans */
  maxUsers: integer('max_users'),
  ewayFetchLimitPerTruck: integer('eway_fetch_limit_per_truck'),
  ewayRenewalPeriod: text('eway_renewal_period', { enum: RenewalPeriod.options }),
  gstFilingsQuota: integer('gst_filings_quota'),
  createdAt: timestamptz('created_at').notNull(),
  updatedAt: timestamptz('updated_at').notNull(),
});

/** Fleet owners who bought from us. The phone number identifies them. */
export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    companyName: text('company_name'),
    phone: text('phone').notNull().unique(),
    email: text('email'),
    gstNumber: text('gst_number'),
    city: text('city').notNull(),
    state: text('state').notNull(),
    streetAddress: text('street_address').notNull().default(''),
    pincode: text('pincode'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [index('customers_name_idx').on(t.name)],
);

/** One purchase: a customer, a plan and one or more vehicles, with how it was paid. */
export const sales = pgTable(
  'sales',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity({ startWith: 50_001 }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    soldBy: uuid('sold_by').references(() => users.id),
    /** Everything charged, tax included. */
    totalAmount: integer('total_amount').notNull(),
    cgstAmount: integer('cgst_amount').notNull().default(0),
    sgstAmount: integer('sgst_amount').notNull().default(0),
    /** GSTIN on the bill. */
    gstin: text('gstin'),
    paymentMode: text('payment_mode', { enum: PaymentMode.options }).notNull(),
    paymentStatus: text('payment_status', { enum: PaymentStatus.options }).notNull(),
    paymentReference: text('payment_reference'),
    paidAt: timestamptz('paid_at'),
    notes: text('notes'),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [index('sales_customer_idx').on(t.customerId), index('sales_created_idx').on(t.createdAt)],
);

/**
 * One vehicle's plan. Starts PENDING_INSTALL; the approval of its installation ticket makes it
 * ACTIVE from that day. EXPIRED is not stored: an ACTIVE row whose end date has passed.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: integer('sale_id')
      .notNull()
      .references(() => sales.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    /** Null for software plans, which cover the customer rather than a vehicle. */
    vehicleNumber: text('vehicle_number'),
    ticketId: integer('ticket_id')
      .unique()
      .references(() => tickets.id),
    status: text('status', {
      enum: SubscriptionStatus.options.filter((s) => s !== 'EXPIRED') as [
        'PENDING_INSTALL',
        'ACTIVE',
        'CANCELLED',
      ],
    }).notNull(),
    price: integer('price').notNull(),
    startsOn: date('starts_on', { mode: 'string' }),
    endsOn: date('ends_on', { mode: 'string' }),
    /** Set when an admin cancels an active subscription. */
    cancelReason: text('cancel_reason'),
    cancelledAt: timestamptz('cancelled_at'),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    index('subscriptions_customer_idx').on(t.customerId),
    index('subscriptions_vehicle_idx').on(t.vehicleNumber),
    index('subscriptions_status_ends_idx').on(t.status, t.endsOn),
  ],
);

/** People at a customer who sign in to its software. Active ones use the plan's user seats. */
export const customerUsers = pgTable(
  'customer_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    role: text('role', { enum: CustomerUserRole.options }).notNull(),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [index('customer_users_customer_idx').on(t.customerId, t.active)],
);

/** In-app alerts, one row per recipient so each person reads their own. */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: NotificationKind.options }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    saleId: integer('sale_id').references(() => sales.id, { onDelete: 'set null' }),
    readAt: timestamptz('read_at'),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [
    index('notifications_recipient_created_idx').on(t.recipientId, t.createdAt),
    index('notifications_recipient_read_idx').on(t.recipientId, t.readAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type TicketRow = typeof tickets.$inferSelect;
export type TicketStepRow = typeof ticketSteps.$inferSelect;
export type DeviceRow = typeof devices.$inferSelect;
export type TicketPhotoRow = typeof ticketPhotos.$inferSelect;
export type JobOfferRow = typeof jobOffers.$inferSelect;
export type SubscriptionPlanRow = typeof subscriptionPlans.$inferSelect;
export type CustomerRow = typeof customers.$inferSelect;
export type SaleRow = typeof sales.$inferSelect;
export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type CustomerUserRow = typeof customerUsers.$inferSelect;

export type ItemModelRow = typeof itemModels.$inferSelect;
