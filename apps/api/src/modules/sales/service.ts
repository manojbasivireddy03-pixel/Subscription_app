import {
  formatDateRange,
  type CreateSaleBody,
  type Customer,
  type CustomerList,
  type CustomerListQuery,
  PLAN_LABEL,
  resolveWorkflows,
  type Sale,
  type SaleList,
  type SaleListQuery,
  type SaleSummary,
  type UpdatePaymentBody,
  workflowStepKeys,
} from '@fsm/contract';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../core/auth';
import { type Ctx, inTransaction } from '../../core/context';
import { fieldError, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { likePattern, pageOffset } from '../../core/sql';
import { businessDate } from '../../core/time';
import type { Db } from '../../db/client';
import {
  type CustomerRow,
  customers,
  type SaleRow,
  sales,
  type SubscriptionPlanRow,
  subscriptionPlans,
  subscriptions,
  users,
} from '../../db/schema';
import { notifyAdmins } from '../notifications/service';
import { requirePlan } from '../plans/service';
import { addDays, termEnd } from '../subscriptions/dates';
import { subscriptionsOfSale } from '../subscriptions/service';
import { raiseTicketInTx } from '../tickets/service';

type NewSale = z.output<typeof CreateSaleBody>;
type ListQuery = z.output<typeof SaleListQuery>;

/* --------------------------------- customers -------------------------------- */

export function toCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    companyName: row.companyName,
    phone: row.phone,
    email: row.email,
    gstNumber: row.gstNumber,
    city: row.city,
    state: row.state,
    streetAddress: row.streetAddress,
    pincode: row.pincode,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Customers matching the search, by name, up to `limit`. */
export async function listCustomers(
  ctx: Ctx,
  query: z.output<typeof CustomerListQuery>,
): Promise<CustomerList> {
  const q = query.q;
  const rows = await ctx.db
    .select()
    .from(customers)
    .where(
      q
        ? or(
            ilike(customers.name, likePattern(q)),
            ilike(customers.companyName, likePattern(q)),
            ilike(customers.email, likePattern(q)),
            like(customers.phone, likePattern(q.replace(/\D/g, '') || q)),
          )
        : undefined,
    )
    .orderBy(asc(customers.name), asc(customers.phone))
    .limit(query.limit);
  return { items: rows.map(toCustomer) };
}

async function resolveCustomer(tx: Ctx, actor: Actor, body: NewSale): Promise<CustomerRow> {
  if (body.customerId) {
    const [existing] = isUuid(body.customerId)
      ? await tx.db.select().from(customers).where(eq(customers.id, body.customerId))
      : [];
    if (!existing) throw fieldError('customerId', 'No such customer');
    return existing;
  }
  const input = body.customer;
  if (!input) throw fieldError('customer', 'Choose an existing customer or enter a new one');
  const [created] = await tx.db
    .insert(customers)
    .values({
      name: input.name,
      companyName: input.companyName ?? null,
      phone: input.phone,
      email: input.email ?? null,
      gstNumber: input.gstNumber ?? null,
      city: input.city,
      state: input.state,
      streetAddress: input.streetAddress,
      pincode: input.pincode ?? null,
      createdBy: actor.id,
      createdAt: tx.clock.now(),
    })
    .onConflictDoNothing({ target: customers.phone })
    .returning();
  if (!created) {
    throw fieldError(
      'customer.phone',
      'A customer with this phone number already exists. Choose them under "Existing customer".',
    );
  }
  return created;
}

/* ----------------------------------- sales ---------------------------------- */

/** Whether the plan's installation has a relay check; if not, a relay request means nothing. */
function planHasRelayStep(hardware: NonNullable<SubscriptionPlanRow['hardware']>): boolean {
  return resolveWorkflows('INSTALLATION', hardware).some((workflow) =>
    workflowStepKeys(workflow, hardware).includes('RELAY'),
  );
}

/**
 * A vehicle can carry one subscription per kind of hardware at a time: refuse a sale for a
 * vehicle whose same-hardware subscription is still waiting for installation or still running.
 */
async function assertVehiclesFree(tx: Ctx, plan: DevicePlan, body: NewSale): Promise<void> {
  const numbers = body.vehicles.map((v) => v.vehicleNumber);
  const today = businessDate(tx.clock.now());
  const live = await tx.db
    .select({ vehicleNumber: subscriptions.vehicleNumber, status: subscriptions.status })
    .from(subscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .where(
      and(
        inArray(subscriptions.vehicleNumber, numbers),
        eq(subscriptionPlans.hardware, plan.hardware),
        or(
          eq(subscriptions.status, 'PENDING_INSTALL'),
          and(
            eq(subscriptions.status, 'ACTIVE'),
            or(isNull(subscriptions.endsOn), gte(subscriptions.endsOn, today)),
          ),
        ),
      ),
    );
  const first = live[0];
  if (!first) return;
  const index = numbers.indexOf(first.vehicleNumber ?? '');
  throw fieldError(
    `vehicles.${index}.vehicleNumber`,
    first.status === 'ACTIVE'
      ? `${first.vehicleNumber} already has an active subscription for ${PLAN_LABEL[plan.hardware]}`
      : `${first.vehicleNumber} already has a subscription for ${PLAN_LABEL[plan.hardware]} waiting for installation`,
  );
}

function saleSummaryColumns() {
  return {
    sale: sales,
    customer: customers,
    planName: subscriptionPlans.name,
    planKind: subscriptionPlans.kind,
    soldByName: users.name,
    vehicleCount:
      sql<number>`(select count(*) from ${subscriptions} where ${subscriptions.saleId} = ${sales.id})`.mapWith(
        Number,
      ),
  };
}

function joinedSales(db: Db) {
  return db
    .select(saleSummaryColumns())
    .from(sales)
    .innerJoin(customers, eq(customers.id, sales.customerId))
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, sales.planId))
    .leftJoin(users, eq(users.id, sales.soldBy));
}

type JoinedSale = {
  sale: SaleRow;
  customer: CustomerRow;
  planName: string;
  planKind: SaleSummary['planKind'];
  soldByName: string | null;
  vehicleCount: number;
};

function toSaleSummary(row: JoinedSale): SaleSummary {
  return {
    id: row.sale.id,
    customerId: row.customer.id,
    customerName: row.customer.companyName
      ? `${row.customer.name} (${row.customer.companyName})`
      : row.customer.name,
    customerPhone: row.customer.phone,
    planId: row.sale.planId,
    planName: row.planName,
    planKind: row.planKind,
    vehicleCount: row.vehicleCount,
    totalAmount: row.sale.totalAmount,
    cgstAmount: row.sale.cgstAmount,
    sgstAmount: row.sale.sgstAmount,
    gstin: row.sale.gstin,
    paymentMode: row.sale.paymentMode,
    paymentStatus: row.sale.paymentStatus,
    paymentReference: row.sale.paymentReference,
    soldByName: row.soldByName,
    createdAt: row.sale.createdAt.toISOString(),
  };
}

export async function getSale(ctx: Ctx, saleId: number): Promise<Sale> {
  const [row] = await joinedSales(ctx.db).where(eq(sales.id, saleId));
  if (!row) throw notFound('No such sale');
  return {
    ...toSaleSummary(row),
    customer: toCustomer(row.customer),
    notes: row.sale.notes,
    subscriptions: await subscriptionsOfSale(ctx.db, saleId, ctx.clock.now()),
  };
}

function searchFilter(q: string): SQL | undefined {
  const matches: Array<SQL | undefined> = [
    ilike(customers.name, likePattern(q)),
    ilike(customers.companyName, likePattern(q)),
    like(customers.phone, likePattern(q)),
  ];
  if (/^\d{1,9}$/.test(q)) matches.push(sql`${sales.id}::text like ${`${q}%`}`);
  return or(...matches);
}

export async function listSales(ctx: Ctx, query: ListQuery): Promise<SaleList> {
  const where = and(
    query.q ? searchFilter(query.q) : undefined,
    query.paymentStatus ? eq(sales.paymentStatus, query.paymentStatus) : undefined,
  );
  const [totals] = await ctx.db
    .select({ total: count() })
    .from(sales)
    .innerJoin(customers, eq(customers.id, sales.customerId))
    .where(where);
  const rows = await joinedSales(ctx.db)
    .where(where)
    .orderBy(desc(sales.createdAt), desc(sales.id))
    .limit(query.pageSize)
    .offset(pageOffset(query));
  return { items: rows.map(toSaleSummary), total: totals?.total ?? 0 };
}

/**
 * Record a sale in one go: the customer (new or existing), the sale with its payment, and per
 * vehicle an installation ticket, offered to technicians straight away, plus a subscription
 * that starts when that installation is approved.
 */
type DevicePlan = SubscriptionPlanRow & { hardware: NonNullable<SubscriptionPlanRow['hardware']> };

/** What a device sale needs that the body schema cannot know about without the plan. */
function assertDeviceSale(body: NewSale): asserts body is NewSale & {
  appointmentFrom: string;
  appointmentTo: string;
} {
  if (body.vehicles.length === 0) throw fieldError('vehicles', 'Add at least one vehicle');
  if (!body.appointmentFrom)
    throw fieldError('appointmentFrom', 'Choose the first day technicians may come');
  if (!body.appointmentTo)
    throw fieldError('appointmentTo', 'Choose the last day technicians may come');
}

/** One installation ticket and one subscription, waiting for installation, per vehicle. */
async function sellDevicePlan(
  tx: Ctx,
  actor: Actor,
  plan: DevicePlan,
  body: NewSale & { appointmentFrom: string; appointmentTo: string },
  customer: CustomerRow,
  saleId: number,
): Promise<void> {
  const now = tx.clock.now();
  const site = body.site ?? customer;
  const relayPossible = planHasRelayStep(plan.hardware);
  for (const vehicle of body.vehicles) {
    const ticket = await raiseTicketInTx(
      tx,
      actor,
      {
        type: 'INSTALLATION',
        plan: plan.hardware,
        vehicleNumber: vehicle.vehicleNumber,
        foName: customer.name,
        foPhone: customer.phone,
        appointmentFrom: body.appointmentFrom,
        appointmentTo: body.appointmentTo,
        dueDate: body.appointmentTo,
        city: site.city,
        state: site.state,
        streetAddress: site.streetAddress,
        relayInstallation: relayPossible && vehicle.relayInstallation,
        serviceChargeApplicable: false,
        // An admin chooses the technician; nobody is offered the job until then.
        dispatch: { mode: 'LATER' },
      },
      `Installation ticket raised for ${vehicle.vehicleNumber} from sale ${saleId} (${plan.name})`,
    );
    await tx.db.insert(subscriptions).values({
      saleId,
      customerId: customer.id,
      planId: plan.id,
      vehicleNumber: vehicle.vehicleNumber,
      ticketId: ticket.id,
      status: 'PENDING_INSTALL',
      price: plan.price + plan.installationCharge,
      createdAt: now,
      updatedAt: now,
    });
  }
}

/** How far from today a software plan's start date may be set, either way. */
const START_WINDOW_DAYS = 365;

/** The first day of a software plan: the chosen one, or today. */
function softwareStart(body: NewSale, today: string): string {
  if (!body.startsOn) return today;
  if (
    body.startsOn < addDays(today, -START_WINDOW_DAYS) ||
    body.startsOn > addDays(today, START_WINDOW_DAYS)
  ) {
    throw fieldError('startsOn', 'Choose a start date within a year of today');
  }
  return body.startsOn;
}

/** Software needs no visit: one subscription for the customer, from the chosen day. */
async function sellSoftwarePlan(
  tx: Ctx,
  plan: SubscriptionPlanRow,
  customer: CustomerRow,
  saleId: number,
  price: number,
  startsOn: string,
): Promise<void> {
  const now = tx.clock.now();
  await tx.db.insert(subscriptions).values({
    saleId,
    customerId: customer.id,
    planId: plan.id,
    vehicleNumber: null,
    ticketId: null,
    status: 'ACTIVE',
    price,
    startsOn,
    endsOn: termEnd(startsOn, plan.validityDays),
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Record a sale in one go: the customer (new or existing), the sale with its payment, and the
 * subscriptions. A device plan raises an installation ticket per vehicle, offered to
 * technicians straight away; each subscription starts when its installation is approved.
 * A software plan starts at once.
 */
export async function createSale(ctx: Ctx, actor: Actor, body: NewSale): Promise<Sale> {
  const saleId = await inTransaction(ctx, async (tx) => {
    const plan = await requirePlan(tx.db, body.planId).catch(() => {
      throw fieldError('planId', 'No such plan');
    });
    if (!plan.active) throw fieldError('planId', 'This plan is no longer sold');
    const hardware = plan.kind === 'DEVICE' ? plan.hardware : null;
    if (hardware) {
      if (body.price !== undefined)
        throw fieldError('price', 'Device plans are sold at the plan price');
      if (body.startsOn)
        throw fieldError('startsOn', 'Device plans start when the installation is approved');
      assertDeviceSale(body);
      await assertVehiclesFree(tx, { ...plan, hardware }, body);
    }
    const customer = await resolveCustomer(tx, actor, body);

    const now = tx.clock.now();
    const startsOn = hardware ? null : softwareStart(body, businessDate(now));
    const price = hardware ? plan.price : (body.price ?? plan.price);
    const subtotal = hardware
      ? (plan.price + plan.installationCharge) * body.vehicles.length
      : price;
    const total = subtotal + body.cgst + body.sgst;
    const [sale] = await tx.db
      .insert(sales)
      .values({
        customerId: customer.id,
        planId: plan.id,
        soldBy: actor.id,
        totalAmount: total,
        cgstAmount: body.cgst,
        sgstAmount: body.sgst,
        gstin: body.gstin ?? customer.gstNumber ?? null,
        paymentMode: body.payment.mode,
        paymentStatus: body.payment.status,
        paymentReference: body.payment.reference ?? null,
        paidAt: body.payment.status === 'PAID' ? now : null,
        notes: body.notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!sale) throw new Error('Sale insert returned no row');

    if (hardware && body.appointmentFrom && body.appointmentTo) {
      await sellDevicePlan(
        tx,
        actor,
        { ...plan, hardware },
        { ...body, appointmentFrom: body.appointmentFrom, appointmentTo: body.appointmentTo },
        customer,
        sale.id,
      );
      const vehicles = body.vehicles.length;
      const site = body.site ?? customer;
      await notifyAdmins(tx, {
        kind: 'SALE_CREATED',
        title: `New sale ${sale.id}: ${vehicles} ${vehicles === 1 ? 'vehicle' : 'vehicles'} to install`,
        body: `${actor.name} sold ${plan.name} to ${customer.companyName || customer.name} in ${site.city}, ${formatDateRange(body.appointmentFrom, body.appointmentTo)}. Choose a technician.`,
        saleId: sale.id,
      });
    } else {
      await sellSoftwarePlan(tx, plan, customer, sale.id, price, startsOn ?? businessDate(now));
    }
    return sale.id;
  });
  return getSale(ctx, saleId);
}

/** Record how a sale was paid; marking it paid stamps the time. */
export async function updatePayment(
  ctx: Ctx,
  saleId: number,
  body: z.output<typeof UpdatePaymentBody>,
): Promise<Sale> {
  const [before] = await ctx.db.select().from(sales).where(eq(sales.id, saleId));
  if (!before) throw notFound('No such sale');
  const now = ctx.clock.now();
  await ctx.db
    .update(sales)
    .set({
      paymentStatus: body.status,
      ...(body.mode ? { paymentMode: body.mode } : {}),
      ...(body.reference !== undefined ? { paymentReference: body.reference || null } : {}),
      paidAt: body.status === 'PAID' ? (before.paidAt ?? now) : null,
      updatedAt: now,
    })
    .where(eq(sales.id, saleId));
  return getSale(ctx, saleId);
}
