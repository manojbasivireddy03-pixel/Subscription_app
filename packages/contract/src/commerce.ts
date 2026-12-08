import { z } from 'zod';
import { PaymentMode, PaymentStatus, Plan, SubscriptionStatus, TicketStatus } from './enums';
import { DateOnly, IsoDateTime, Phone, VehicleNumber } from './validation';

/*
 * Plans the company sells, the fleet owners who buy them, the sales that record a purchase,
 * and the subscriptions a sale creates: one per vehicle for a device plan, one per sale for a
 * software plan. Money is in whole rupees.
 */

export const Rupees = z.coerce
  .number()
  .int('Enter whole rupees')
  .min(0, 'Cannot be negative')
  .max(10_000_000);

/* -------------------------------------------------------------------------- */
/* Subscription plans                                                         */
/* -------------------------------------------------------------------------- */

/**
 * SOFTWARE  a software subscription (users, E-way bill and GST quotas); starts when sold
 * DEVICE    hardware fitted on vehicles; one installation ticket per vehicle, starts when the
 *           installation is approved
 */
export const PlanKind = z.enum(['SOFTWARE', 'DEVICE']);
export type PlanKind = z.infer<typeof PlanKind>;

/** How often a software plan's E-way bill allowance starts again. */
export const RenewalPeriod = z.enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']);
export type RenewalPeriod = z.infer<typeof RenewalPeriod>;

export const RENEWAL_PERIOD_LABEL: Record<RenewalPeriod, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Every 3 months',
  HALF_YEARLY: 'Every 6 months',
  YEARLY: 'Yearly',
};

export const SubscriptionPlan = z.object({
  id: z.string(),
  name: z.string(),
  kind: PlanKind,
  /** Price of the plan; for device plans, per vehicle. */
  price: z.number().int(),
  /** Bought once, never expires. */
  lifetime: z.boolean(),
  /** How long the subscription lasts; null for lifetime plans. */
  validityDays: z.number().int().nullable(),
  /** Price of the next term; null means the same as the plan price, or a lifetime plan. */
  renewalPrice: z.number().int().nullable(),
  description: z.string().nullable(),
  /** Inactive plans stay on existing subscriptions but cannot be sold. */
  active: z.boolean(),

  /* Device plans */
  /** The hardware fitted. Decides the technician's installation steps. */
  hardware: Plan.nullable(),
  /** One-off fitting charge per vehicle. */
  installationCharge: z.number().int(),

  /* Software plans */
  maxUsers: z.number().int().nullable(),
  /** E-way bills that can be fetched per truck in each renewal period. */
  ewayFetchLimitPerTruck: z.number().int().nullable(),
  ewayRenewalPeriod: RenewalPeriod.nullable(),
  /** GST returns that can be filed in the validity. */
  gstFilingsQuota: z.number().int().nullable(),

  /** Subscriptions sold on this plan, in any status. */
  subscriptionCount: z.number().int(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type SubscriptionPlan = z.infer<typeof SubscriptionPlan>;

const Count = (what: string, min = 0) =>
  z.coerce
    .number()
    .int(`${what} must be a whole number`)
    .min(min, min > 0 ? `${what} must be at least ${min}` : `${what} cannot be negative`)
    .max(1_000_000);

const planFields = {
  name: z.string().trim().min(2, 'Enter a plan name').max(80),
  kind: PlanKind,
  price: Rupees,
  lifetime: z.boolean(),
  validityDays: Count('Validity', 1)
    .max(3650, 'Validity can be at most 10 years (3650 days)')
    .nullable(),
  renewalPrice: Rupees.nullable(),
  description: z.string().trim().max(500),
  active: z.boolean(),
  hardware: Plan.nullable(),
  installationCharge: Rupees,
  maxUsers: Count('Max users', 1).nullable(),
  ewayFetchLimitPerTruck: Count('E-way bill limit').nullable(),
  ewayRenewalPeriod: RenewalPeriod.nullable(),
  gstFilingsQuota: Count('GST filings quota').nullable(),
};

/** A plan with every field filled in, as it is stored. */
export type PlanShape = {
  kind: PlanKind;
  lifetime: boolean;
  validityDays: number | null;
  hardware: Plan | null;
  maxUsers: number | null;
};

/**
 * What a plan must have for its kind. Shared by the form, the create body and the server
 * (which checks the stored plan with a change applied).
 */
export function planProblems(plan: PlanShape): Array<{ field: string; message: string }> {
  const problems: Array<{ field: string; message: string }> = [];
  if (!plan.lifetime && plan.validityDays == null) {
    problems.push({ field: 'validityDays', message: 'Enter how many days the plan lasts' });
  }
  if (plan.kind === 'DEVICE' && !plan.hardware) {
    problems.push({ field: 'hardware', message: 'Choose the hardware this plan fits' });
  }
  if (plan.kind === 'SOFTWARE' && plan.maxUsers == null) {
    problems.push({ field: 'maxUsers', message: 'Enter how many users can sign in' });
  }
  return problems;
}

export const CreatePlanBody = z
  .object({
    ...planFields,
    lifetime: planFields.lifetime.default(false),
    validityDays: planFields.validityDays.optional(),
    /** Left out: renews at the plan price. */
    renewalPrice: planFields.renewalPrice.optional(),
    description: planFields.description.optional(),
    active: planFields.active.default(true),
    hardware: planFields.hardware.optional(),
    installationCharge: planFields.installationCharge.default(0),
    maxUsers: planFields.maxUsers.optional(),
    ewayFetchLimitPerTruck: planFields.ewayFetchLimitPerTruck.optional(),
    ewayRenewalPeriod: planFields.ewayRenewalPeriod.optional(),
    gstFilingsQuota: planFields.gstFilingsQuota.optional(),
  })
  .superRefine((plan, issue) => {
    for (const problem of planProblems({
      kind: plan.kind,
      lifetime: plan.lifetime,
      validityDays: plan.validityDays ?? null,
      hardware: plan.hardware ?? null,
      maxUsers: plan.maxUsers ?? null,
    })) {
      issue.addIssue({ code: 'custom', path: [problem.field], message: problem.message });
    }
  });
export type CreatePlanBody = z.input<typeof CreatePlanBody>;

/** Change any fields; the result must still be a complete plan of its kind. */
export const UpdatePlanBody = z.object(planFields).partial();
export type UpdatePlanBody = z.input<typeof UpdatePlanBody>;

export const PlanListQuery = z.object({
  /** Sales see only plans they can sell; the admin sees every plan. */
  activeOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type PlanListQuery = z.input<typeof PlanListQuery>;

export const PlanList = z.object({ items: z.array(SubscriptionPlan) });
export type PlanList = z.infer<typeof PlanList>;

/* -------------------------------------------------------------------------- */
/* Customers (fleet owners)                                                   */
/* -------------------------------------------------------------------------- */

export const Customer = z.object({
  id: z.string(),
  name: z.string(),
  /** Company or fleet name, when the owner buys as a business. */
  companyName: z.string().nullable(),
  phone: z.string(),
  email: z.string().nullable(),
  gstNumber: z.string().nullable(),
  city: z.string(),
  state: z.string(),
  streetAddress: z.string(),
  pincode: z.string().nullable(),
  createdAt: IsoDateTime,
});
export type Customer = z.infer<typeof Customer>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

/** Indian GSTIN: 2-digit state, PAN, entity number, Z, check character. */
const GST_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** A GSTIN or nothing; blank becomes undefined. */
const OptionalGstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === '' || GST_RE.test(v), 'Enter a valid 15-character GSTIN')
  .transform((v) => v || undefined)
  .optional();

export const CustomerInput = z.object({
  name: z.string().trim().min(2, 'Enter the owner name').max(80),
  companyName: optionalText(120),
  phone: Phone,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter a valid email')
    .transform((v) => v || undefined)
    .optional(),
  gstNumber: OptionalGstin,
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: z.string().trim().min(2, 'Enter the state').max(60),
  streetAddress: z.string().trim().max(240).default(''),
  pincode: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[1-9]\d{5}$/.test(v), 'Enter a 6-digit PIN code')
    .transform((v) => v || undefined)
    .optional(),
});
export type CustomerInput = z.input<typeof CustomerInput>;

export const CustomerListQuery = z.object({
  /** Matches name, company, phone or email. */
  q: z.string().trim().optional(),
  /** Most customers to return, by name. */
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type CustomerListQuery = z.input<typeof CustomerListQuery>;

export const CustomerList = z.object({ items: z.array(Customer) });
export type CustomerList = z.infer<typeof CustomerList>;

/* -------------------------------------------------------------------------- */
/* Subscriptions                                                              */
/* -------------------------------------------------------------------------- */

export const Subscription = z.object({
  id: z.string(),
  saleId: z.number().int(),
  customerId: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  planId: z.string(),
  planName: z.string(),
  planKind: PlanKind,
  /** Device plans only. */
  hardware: Plan.nullable(),
  /** Device plans: the vehicle it covers. Software plans cover the customer, not a vehicle. */
  vehicleNumber: z.string().nullable(),
  /** The installation ticket raised for this vehicle. */
  ticketId: z.number().int().nullable(),
  ticketStatus: TicketStatus.nullable(),
  status: SubscriptionStatus,
  /** What this vehicle was charged: plan price plus installation charge. */
  price: z.number().int(),
  /** Set when the installation is approved. */
  startsOn: DateOnly.nullable(),
  /** Last day of cover. */
  endsOn: DateOnly.nullable(),
  /** Days of cover left from today; 0 on the last day, negative once expired. */
  daysLeft: z.number().int().nullable(),
  /** Why an admin cancelled it; null otherwise. */
  cancelReason: z.string().nullable(),
  /** When it was bought: the sale's time. */
  createdAt: IsoDateTime,
});
export type Subscription = z.infer<typeof Subscription>;

export const SubscriptionListQuery = z.object({
  /** Matches vehicle number, customer name or phone. */
  q: z.string().trim().optional(),
  status: SubscriptionStatus.optional(),
  planId: z.string().optional(),
  customerId: z.string().optional(),
  kind: PlanKind.optional(),
  /** Only active subscriptions ending within this many days. */
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SubscriptionListQuery = z.input<typeof SubscriptionListQuery>;

/** Days ahead that the Subscriptions page counts as "expiring soon". */
export const EXPIRING_SOON_DAYS = 30;
/** Days ahead counted as "expiring this week". */
export const EXPIRING_THIS_WEEK_DAYS = 7;

export const SubscriptionCounts = z.object({
  pendingInstall: z.number().int(),
  active: z.number().int(),
  /** Active and ending within EXPIRING_SOON_DAYS. */
  expiringSoon: z.number().int(),
  /** Active and ending within EXPIRING_THIS_WEEK_DAYS. */
  expiringThisWeek: z.number().int(),
  expired: z.number().int(),
  cancelled: z.number().int(),
});
export type SubscriptionCounts = z.infer<typeof SubscriptionCounts>;

export const SubscriptionList = z.object({
  items: z.array(Subscription),
  total: z.number().int(),
  counts: SubscriptionCounts,
});
export type SubscriptionList = z.infer<typeof SubscriptionList>;

export const ExtendSubscriptionBody = z.object({
  /** Days of cover to add after the current end (or after today, once expired). */
  days: z.coerce
    .number()
    .int('Enter whole days')
    .min(1, 'Add at least 1 day')
    .max(3650, 'At most 3650 days (10 years) at a time'),
});
export type ExtendSubscriptionBody = z.input<typeof ExtendSubscriptionBody>;

export const CancelSubscriptionBody = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Say why it is being cancelled')
    .max(300, 'Keep it under 300 characters'),
});
export type CancelSubscriptionBody = z.input<typeof CancelSubscriptionBody>;

/* -------------------------------------------------------------------------- */
/* Sales                                                                      */
/* -------------------------------------------------------------------------- */

export const SaleVehicle = z.object({
  vehicleNumber: VehicleNumber,
  /** Fit an engine-cut relay with the tracker. */
  relayInstallation: z.boolean().default(false),
});
export type SaleVehicle = z.input<typeof SaleVehicle>;

export const SalePayment = z.object({
  mode: PaymentMode,
  status: PaymentStatus,
  /** UPI transaction id, cheque number, bank reference... */
  reference: optionalText(80),
});
export type SalePayment = z.input<typeof SalePayment>;

/** Where the vehicles are fitted, when that is not the customer's own address. */
export const InstallationSite = z.object({
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: z.string().trim().min(2, 'Enter the state').max(60),
  streetAddress: z.string().trim().max(240).default(''),
});

export const CreateSaleBody = z
  .object({
    /** An existing customer... */
    customerId: z.string().optional(),
    /** ...or a new one. Exactly one of the two. */
    customer: CustomerInput.optional(),
    planId: z.string().min(1, 'Choose a plan'),
    /** Device plans: the vehicles to fit, at least one. Software plans: leave empty. */
    vehicles: z.array(SaleVehicle).max(50, 'At most 50 vehicles in one sale').default([]),
    /** Device plans: when the technicians may come. Required for them, ignored otherwise. */
    appointmentFrom: DateOnly.optional(),
    appointmentTo: DateOnly.optional(),
    /** Left out: the installation happens at the customer's address. */
    site: InstallationSite.optional(),
    /** Software plans: the agreed price, when it differs from the plan's. */
    price: Rupees.optional(),
    /** Tax charged on top, in rupees. */
    cgst: Rupees.default(0),
    sgst: Rupees.default(0),
    /** GSTIN printed on the bill. Left out: the customer's own GSTIN, if any. */
    gstin: OptionalGstin,
    /** Software plans: first day of cover. Left out: today. */
    startsOn: DateOnly.optional(),
    payment: SalePayment,
    notes: optionalText(500),
  })
  .superRefine((v, issue) => {
    if (Boolean(v.customerId) === Boolean(v.customer)) {
      issue.addIssue({
        code: 'custom',
        path: ['customer'],
        message: 'Choose an existing customer or enter a new one',
      });
    }
    if (v.appointmentFrom && v.appointmentTo && v.appointmentTo < v.appointmentFrom) {
      issue.addIssue({
        code: 'custom',
        path: ['appointmentTo'],
        message: 'Appointment end cannot be before its start',
      });
    }
    const seen = new Set<string>();
    v.vehicles.forEach((vehicle, index) => {
      if (seen.has(vehicle.vehicleNumber)) {
        issue.addIssue({
          code: 'custom',
          path: ['vehicles', index, 'vehicleNumber'],
          message: 'This vehicle is already in the sale',
        });
      }
      seen.add(vehicle.vehicleNumber);
    });
  });
export type CreateSaleBody = z.input<typeof CreateSaleBody>;

export const SaleSummary = z.object({
  /** Public sale number. */
  id: z.number().int(),
  customerId: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  planId: z.string(),
  planName: z.string(),
  planKind: PlanKind,
  /** Device plans: vehicles sold. Software plans: 1, the customer's subscription. */
  vehicleCount: z.number().int(),
  /** Everything charged, tax included. */
  totalAmount: z.number().int(),
  cgstAmount: z.number().int(),
  sgstAmount: z.number().int(),
  gstin: z.string().nullable(),
  paymentMode: PaymentMode,
  paymentStatus: PaymentStatus,
  paymentReference: z.string().nullable(),
  soldByName: z.string().nullable(),
  createdAt: IsoDateTime,
});
export type SaleSummary = z.infer<typeof SaleSummary>;

export const Sale = SaleSummary.extend({
  customer: Customer,
  notes: z.string().nullable(),
  subscriptions: z.array(Subscription),
});
export type Sale = z.infer<typeof Sale>;

export const SaleListQuery = z.object({
  /** Matches customer name, phone, or the start of a sale number. */
  q: z.string().trim().optional(),
  paymentStatus: PaymentStatus.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SaleListQuery = z.input<typeof SaleListQuery>;

export const SaleList = z.object({
  items: z.array(SaleSummary),
  total: z.number().int(),
});
export type SaleList = z.infer<typeof SaleList>;

export const UpdatePaymentBody = z.object({
  mode: PaymentMode.optional(),
  status: PaymentStatus,
  reference: z.string().trim().max(80).optional(),
});
export type UpdatePaymentBody = z.input<typeof UpdatePaymentBody>;

/* -------------------------------------------------------------------------- */
/* Subscription users: people at a customer who sign in to its software       */
/* -------------------------------------------------------------------------- */

export const CustomerUserRole = z.enum(['ADMIN', 'MANAGER', 'EXECUTIVE', 'ACCOUNTANT']);
export type CustomerUserRole = z.infer<typeof CustomerUserRole>;

export const CUSTOMER_USER_ROLE_LABEL: Record<CustomerUserRole, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  EXECUTIVE: 'Executive',
  ACCOUNTANT: 'Accountant',
};

/** What each role may do in the customer's software, said where the role is chosen. */
export const CUSTOMER_USER_ROLE_HINT: Record<CustomerUserRole, string> = {
  ADMIN: "Full control of the customer's account, including its users and settings.",
  MANAGER: 'Runs day-to-day work and sees every report. Cannot add or remove users.',
  EXECUTIVE: 'Does the daily entries, such as trips and E-way bills.',
  ACCOUNTANT: 'Handles GST filings, invoices and payments.',
};

/**
 * Users a customer may have active at once: the sum of "max users" over its software plans
 * that are active today. Inactive users do not count.
 */
export const CustomerSeats = z.object({
  customerId: z.string(),
  allowed: z.number().int(),
  used: z.number().int(),
  /** The active software plans the seats come from, soonest ending first. */
  plans: z.array(
    z.object({
      name: z.string(),
      maxUsers: z.number().int(),
      endsOn: DateOnly.nullable(),
    }),
  ),
});
export type CustomerSeats = z.infer<typeof CustomerSeats>;

export const CustomerUser = z.object({
  id: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: CustomerUserRole,
  /** Inactive users cannot sign in and do not use a seat. */
  active: z.boolean(),
  /** The customer's seats, so a row can say "3 of 5 users". */
  seats: CustomerSeats.pick({ allowed: true, used: true }),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type CustomerUser = z.infer<typeof CustomerUser>;

const userFields = {
  fullName: z.string().trim().min(2, 'Enter the full name').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''))
    .refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit mobile number'),
  role: CustomerUserRole,
  active: z.boolean(),
};

export const CreateCustomerUserBody = z.object({
  customerId: z.string().min(1, 'Choose the customer'),
  ...userFields,
  phone: userFields.phone.optional(),
  active: userFields.active.default(true),
});
export type CreateCustomerUserBody = z.input<typeof CreateCustomerUserBody>;

/** The customer of a user never changes; add the person again under the other customer. */
export const UpdateCustomerUserBody = z.object(userFields).partial();
export type UpdateCustomerUserBody = z.input<typeof UpdateCustomerUserBody>;

export const CustomerUserListQuery = z.object({
  /** Matches name, email or customer name. */
  q: z.string().trim().optional(),
  customerId: z.string().optional(),
  role: CustomerUserRole.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type CustomerUserListQuery = z.input<typeof CustomerUserListQuery>;

export const CustomerUserList = z.object({
  items: z.array(CustomerUser),
  total: z.number().int(),
  /** Across every customer, for the counters above the table. */
  counts: z.object({ active: z.number().int(), inactive: z.number().int() }),
});
export type CustomerUserList = z.infer<typeof CustomerUserList>;
