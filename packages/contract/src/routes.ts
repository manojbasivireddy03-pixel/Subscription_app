import { z } from 'zod';
import {
  type PermissionScope as PermissionScopeType,
  type Role,
  StepKey,
  WorkflowKey,
} from './enums';
import {
  AppConfig,
  AssignBody,
  AvailabilityBody,
  BulkAssignBody,
  BulkAssignResult,
  DeclineOfferBody,
  NotificationList,
  NotificationListQuery,
  Notification,
  CancelBody,
  ChangePasswordBody,
  ClaimDeviceBody,
  CreateStaffBody,
  CreateTechnicianBody,
  CreateTicketBody,
  DashboardSummary,
  Device,
  DeviceHealth,
  DeviceList,
  DeviceListQuery,
  IdParam,
  LoginBody,
  MyInventory,
  MyInventoryQuery,
  MyStats,
  MyTicketsQuery,
  Offer,
  OfferRecipient,
  Ok,
  OtpRequestBody,
  OtpRequestResponse,
  OtpVerifyBody,
  RelayCommandBody,
  ReviewBody,
  Session,
  SimulatorPatch,
  StaffMember,
  UpdateStaffBody,
  RoleParam,
  RolePermissionUpdate,
  RolePermissionSet,
  RolePermissions,
  StringIdParam,
  Technician,
  TechnicianListQuery,
  UpdateTechnicianBody,
  ResetPasswordBody,
  ForgotPasswordBody,
  ForgotPasswordResponse,
  SetTechnicianPasswordBody,
  TicketDetail,
  TicketList,
  TicketListQuery,
  CurrentUser,
} from './schemas';
import {
  CreateCustomerUserBody,
  CreatePlanBody,
  CustomerSeats,
  CustomerUser,
  CustomerUserList,
  CustomerUserListQuery,
  CreateSaleBody,
  CustomerList,
  CustomerListQuery,
  PlanList,
  PlanListQuery,
  Sale,
  SaleList,
  SaleListQuery,
  SubscriptionList,
  ExtendSubscriptionBody,
  CancelSubscriptionBody,
  Subscription,
  SubscriptionListQuery,
  SubscriptionPlan,
  UpdateCustomerUserBody,
  UpdatePaymentBody,
  UpdatePlanBody,
} from './commerce';
import {
  ItemModel,
  ItemModelBody,
  ItemModelList,
  ItemModelListQuery,
  MoveStockBody,
  ReceiveStockBody,
  StockReceiptList,
  UpdateItemModelBody,
} from './stock';

/** All routes are served under this prefix. */
export const API_PREFIX = '/api/v1';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** `public` needs no token, `any` needs any signed-in user, otherwise the listed roles. */
export type RouteAuth = 'public' | 'any' | readonly Role[];

export interface RouteDef<
  TParams extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  TQuery extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  TBody extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  TResponse extends z.ZodTypeAny = z.ZodTypeAny,
> {
  method: HttpMethod;
  /** Path relative to API_PREFIX, with `:name` placeholders. */
  path: string;
  summary: string;
  auth: RouteAuth;
  /** Fine-grained capability; the route's `auth` remains an additional role ceiling. */
  permission?: PermissionScopeType;
  params?: TParams;
  query?: TQuery;
  body?: TBody;
  response: TResponse;
}

function route<
  TParams extends z.ZodTypeAny | undefined = undefined,
  TQuery extends z.ZodTypeAny | undefined = undefined,
  TBody extends z.ZodTypeAny | undefined = undefined,
  TResponse extends z.ZodTypeAny = z.ZodTypeAny,
>(def: RouteDef<TParams, TQuery, TBody, TResponse>): RouteDef<TParams, TQuery, TBody, TResponse> {
  return { ...def, permission: def.permission ?? permissionForRoute(def.method, def.path) };
}

function permissionForRoute(method: HttpMethod, path: string): PermissionScopeType | undefined {
  if (path.startsWith('/me/')) {
    if (path.startsWith('/me/inventory')) return 'field.inventory';
    if (path === '/me/stats' || path === '/me/availability') return 'field.account';
    return 'field.jobs';
  }
  if (path.startsWith('/offers/')) return 'field.jobs';
  if (path.startsWith('/tickets')) {
    if (path.endsWith('/review')) return 'tickets.review';
    if (
      path.endsWith('/rebroadcast') ||
      path.endsWith('/assign') ||
      path.endsWith('/cancel') ||
      path === '/tickets/bulk-assign'
    ) {
      return 'tickets.dispatch';
    }
    if (path.endsWith('/workflows/') || path.includes('/workflows/')) return 'field.jobs';
    if (
      path.endsWith('/relay') ||
      path.endsWith('/fuel/pair') ||
      path.includes('/photos/') ||
      path.endsWith('/submit')
    ) {
      return 'field.jobs';
    }
    if (path === '/tickets' && method === 'POST') return 'tickets.create';
    return 'tickets.view';
  }
  if (path.startsWith('/technicians')) {
    return method === 'GET' ? 'technicians.view' : 'technicians.manage';
  }
  if (path.startsWith('/staff')) return 'staff.manage';
  if (path.startsWith('/devices')) return method === 'GET' ? 'inventory.view' : 'inventory.manage';
  if (path.startsWith('/stock')) return method === 'GET' ? 'inventory.view' : 'inventory.manage';
  if (path.startsWith('/dashboard')) return 'dashboard.view';
  if (path.startsWith('/plans')) return method === 'GET' ? 'plans.view' : 'plans.manage';
  if (path.startsWith('/sales')) return method === 'GET' ? 'sales.view' : 'sales.manage';
  if (path === '/customers') return 'sales.view';
  if (path.startsWith('/customer-users') || path.endsWith('/seats')) {
    return 'customer_users.manage';
  }
  if (path.startsWith('/subscriptions')) return 'subscriptions.manage';
  if (path.startsWith('/simulator')) return 'simulator.manage';
  return undefined;
}

const TECH = ['TECHNICIAN'] as const;
const STAFF = ['SALES', 'ADMIN'] as const;
/** Raising tickets and choosing who does them is the admin's job alone. */
const DISPATCH = ['ADMIN'] as const;
/** Recording sales and their payments. */
const SALES_DESK = ['SALES', 'ADMIN'] as const;
const REVIEW = ['ADMIN'] as const;
const ADMIN = ['ADMIN'] as const;

const StepParams = z.object({
  id: z.coerce.number().int(),
  workflow: WorkflowKey,
  step: StepKey,
});

/**
 * The single source of truth for the HTTP API.
 * The server registers handlers from this table; the clients call through it.
 *
 * Three endpoints are not plain JSON and live outside the table:
 *   POST   /tickets/:id/photos   multipart form: fields `workflow`, `slot`, file `file` -> Photo
 *   GET    /files/:photoId       signed URL (query `exp`, `sig`) -> image bytes
 *   GET    /events               server-sent events stream, see events.ts
 */
export const routes = {
  config: {
    get: route({
      method: 'GET',
      path: '/config',
      summary: 'Runtime switches for clients',
      auth: 'public',
      response: AppConfig,
    }),
  },

  auth: {
    requestOtp: route({
      method: 'POST',
      path: '/auth/otp/request',
      summary: 'Send a login OTP to a technician phone. Answers the same for any number',
      auth: 'public',
      body: OtpRequestBody,
      response: OtpRequestResponse,
    }),
    verifyOtp: route({
      method: 'POST',
      path: '/auth/otp/verify',
      summary: 'Exchange phone + OTP for a session',
      auth: 'public',
      body: OtpVerifyBody,
      response: Session,
    }),
    login: route({
      method: 'POST',
      path: '/auth/login',
      summary: 'Login with email and password: staff, and technicians who have set a password',
      auth: 'public',
      body: LoginBody,
      response: Session,
    }),
    me: route({
      method: 'GET',
      path: '/auth/me',
      summary: 'Current user',
      auth: 'any',
      response: CurrentUser,
    }),
    changePassword: route({
      method: 'POST',
      path: '/auth/password',
      summary: 'Change my own password. Wrong current password answers INVALID_CREDENTIALS',
      auth: STAFF,
      body: ChangePasswordBody,
      response: Ok,
    }),
    forgotPassword: route({
      method: 'POST',
      path: '/auth/password/forgot',
      summary: 'Email a technician a link to set a new password. Answers the same for any email',
      auth: 'public',
      body: ForgotPasswordBody,
      response: ForgotPasswordResponse,
    }),
    resetPassword: route({
      method: 'POST',
      path: '/auth/password/reset',
      summary: 'Set a new password with the token from a password email',
      auth: 'public',
      body: ResetPasswordBody,
      response: Ok,
    }),
  },

  me: {
    tickets: route({
      method: 'GET',
      path: '/me/tickets',
      summary: "Technician's open or closed tickets",
      auth: TECH,
      query: MyTicketsQuery,
      response: TicketList,
    }),
    offers: route({
      method: 'GET',
      path: '/me/offers',
      summary: 'Pending job offers for this technician',
      auth: TECH,
      response: z.object({ items: z.array(Offer) }),
    }),
    stats: route({
      method: 'GET',
      path: '/me/stats',
      summary: 'Account tab counters',
      auth: TECH,
      response: MyStats,
    }),
    setAvailability: route({
      method: 'PATCH',
      path: '/me/availability',
      summary: 'Go online or offline for job offers',
      auth: TECH,
      body: AvailabilityBody,
      response: CurrentUser,
    }),
    inventory: route({
      method: 'GET',
      path: '/me/inventory',
      summary: 'Devices the technician holds, or has reported lost',
      auth: TECH,
      query: MyInventoryQuery,
      response: MyInventory,
    }),
    claimDevice: route({
      method: 'POST',
      path: '/me/inventory',
      summary: 'Add a scanned device to my inventory',
      auth: TECH,
      body: ClaimDeviceBody,
      response: Device,
    }),
    reportLost: route({
      method: 'POST',
      path: '/me/inventory/:id/report-lost',
      summary: 'Report a held device as lost',
      auth: TECH,
      params: StringIdParam,
      response: Device,
    }),
    reportFound: route({
      method: 'POST',
      path: '/me/inventory/:id/report-found',
      summary: 'Move a lost device back to my inventory',
      auth: TECH,
      params: StringIdParam,
      response: Device,
    }),
  },

  offers: {
    accept: route({
      method: 'POST',
      path: '/offers/:id/accept',
      summary: 'Accept a job. First technician wins; others get OFFER_UNAVAILABLE',
      auth: TECH,
      params: StringIdParam,
      response: TicketDetail,
    }),
    decline: route({
      method: 'POST',
      path: '/offers/:id/decline',
      summary: 'Reject a job offer, saying why. A job offered to you alone goes back to the admin',
      auth: TECH,
      params: StringIdParam,
      body: DeclineOfferBody,
      response: Ok,
    }),
  },

  tickets: {
    list: route({
      method: 'GET',
      path: '/tickets',
      summary: 'All tickets, filterable (console)',
      auth: STAFF,
      query: TicketListQuery,
      response: TicketList,
    }),
    create: route({
      method: 'POST',
      path: '/tickets',
      summary:
        'Raise a ticket, then offer it to one technician, to the whole city, or keep it for later',
      auth: DISPATCH,
      body: CreateTicketBody,
      response: TicketDetail,
    }),
    get: route({
      method: 'GET',
      path: '/tickets/:id',
      summary: 'Ticket detail. Assignee or staff only',
      auth: 'any',
      params: IdParam,
      response: TicketDetail,
    }),
    offers: route({
      method: 'GET',
      path: '/tickets/:id/offers',
      summary: 'Who the ticket was offered to and how they responded',
      auth: STAFF,
      params: IdParam,
      response: z.object({ items: z.array(OfferRecipient) }),
    }),
    rebroadcast: route({
      method: 'POST',
      path: '/tickets/:id/rebroadcast',
      summary: 'Offer a ticket that nobody holds to every online technician in its city',
      auth: DISPATCH,
      params: IdParam,
      response: z.object({ offersCreated: z.number().int() }),
    }),
    assign: route({
      method: 'POST',
      path: '/tickets/:id/assign',
      summary:
        'Offer a ticket to one technician, who must accept it. Withdraws it from anyone else, including a technician who accepted but has not started',
      auth: DISPATCH,
      params: IdParam,
      body: AssignBody,
      response: TicketDetail,
    }),
    bulkAssign: route({
      method: 'POST',
      path: '/tickets/bulk-assign',
      summary: 'Offer several tickets (e.g. every vehicle of a sale) to one technician',
      auth: DISPATCH,
      body: BulkAssignBody,
      response: BulkAssignResult,
    }),
    cancel: route({
      method: 'POST',
      path: '/tickets/:id/cancel',
      summary: 'Cancel a ticket that is not yet closed',
      auth: DISPATCH,
      params: IdParam,
      body: CancelBody,
      response: TicketDetail,
    }),
    completeStep: route({
      method: 'POST',
      path: '/tickets/:id/workflows/:workflow/steps/:step/complete',
      summary: 'Complete a workflow step. Body is STEP_INPUT[step]',
      auth: TECH,
      params: StepParams,
      body: z.unknown(),
      response: TicketDetail,
    }),
    deviceHealth: route({
      method: 'GET',
      path: '/tickets/:id/device-health',
      summary: 'Live telemetry of the tracker on this ticket ("Reload")',
      auth: 'any',
      params: IdParam,
      response: DeviceHealth,
    }),
    relayCommand: route({
      method: 'POST',
      path: '/tickets/:id/relay',
      summary: 'Send an immobilise or mobilise command through the relay',
      auth: TECH,
      params: IdParam,
      body: RelayCommandBody,
      response: DeviceHealth,
    }),
    pairFuelSensor: route({
      method: 'POST',
      path: '/tickets/:id/fuel/pair',
      summary: 'Pair the fuel sensor with the tracker',
      auth: TECH,
      params: IdParam,
      response: DeviceHealth,
    }),
    deletePhoto: route({
      method: 'DELETE',
      path: '/tickets/:id/photos/:photoId',
      summary: 'Remove an uploaded photo',
      auth: TECH,
      params: z.object({ id: z.coerce.number().int(), photoId: z.string() }),
      response: Ok,
    }),
    submit: route({
      method: 'POST',
      path: '/tickets/:id/submit',
      summary: 'Send the finished job to the IoT team for review',
      auth: TECH,
      params: IdParam,
      response: TicketDetail,
    }),
    review: route({
      method: 'POST',
      path: '/tickets/:id/review',
      summary: 'Approve (activate and close) or reject (send back for rework)',
      auth: REVIEW,
      params: IdParam,
      body: ReviewBody,
      response: TicketDetail,
    }),
  },

  technicians: {
    list: route({
      method: 'GET',
      path: '/technicians',
      summary: 'Technicians with workload counters; active ones unless includeBlocked',
      auth: STAFF,
      query: TechnicianListQuery,
      response: z.object({ items: z.array(Technician) }),
    }),
    create: route({
      method: 'POST',
      path: '/technicians',
      summary: 'Onboard a technician',
      auth: ADMIN,
      body: CreateTechnicianBody,
      response: Technician,
    }),
    update: route({
      method: 'PATCH',
      path: '/technicians/:id',
      summary: 'Change a technician’s details, or block or unblock their sign-in',
      auth: ADMIN,
      params: StringIdParam,
      body: UpdateTechnicianBody,
      response: Technician,
    }),
    setPassword: route({
      method: 'POST',
      path: '/technicians/:id/password',
      summary: 'Set a technician’s password for email sign-in',
      auth: ADMIN,
      params: StringIdParam,
      body: SetTechnicianPasswordBody,
      response: Ok,
    }),
  },

  staff: {
    list: route({
      method: 'GET',
      path: '/staff',
      summary: 'Staff and technician accounts for the admin access page',
      auth: ADMIN,
      response: z.object({ items: z.array(StaffMember) }),
    }),
    create: route({
      method: 'POST',
      path: '/staff',
      summary: 'Create a sales or admin account with an initial password',
      auth: ADMIN,
      body: CreateStaffBody,
      response: StaffMember,
    }),
    update: route({
      method: 'PATCH',
      path: '/staff/:id',
      summary: 'Edit a staff account or block or unblock sign-in',
      auth: ADMIN,
      params: StringIdParam,
      body: UpdateStaffBody,
      response: StaffMember,
    }),
    permissions: route({
      method: 'GET',
      path: '/staff/permissions',
      summary: 'Permission scopes configured for each role',
      auth: ADMIN,
      response: RolePermissions,
    }),
    updatePermissions: route({
      method: 'PATCH',
      path: '/staff/permissions/:role',
      summary: 'Update the permission scopes for one role',
      auth: ADMIN,
      params: RoleParam,
      body: RolePermissionUpdate,
      response: RolePermissionSet,
    }),
  },

  devices: {
    list: route({
      method: 'GET',
      path: '/devices',
      summary: 'Device stock',
      auth: STAFF,
      query: DeviceListQuery,
      response: DeviceList,
    }),
    assign: route({
      method: 'POST',
      path: '/devices/:id/assign',
      summary: 'Issue a device to a technician, or return it to stock with null',
      auth: ADMIN,
      params: StringIdParam,
      body: z.object({ technicianId: z.string().nullable() }),
      response: Device,
    }),
    markDefective: route({
      method: 'POST',
      path: '/devices/:id/defective',
      summary: 'Take a device out of use as defective. Return it to stock once repaired',
      auth: ADMIN,
      params: StringIdParam,
      response: Device,
    }),
  },

  stock: {
    models: route({
      method: 'GET',
      path: '/stock/models',
      summary: 'The item catalogue with unit counts per model and for the whole warehouse',
      auth: ADMIN,
      query: ItemModelListQuery,
      response: ItemModelList,
    }),
    createModel: route({
      method: 'POST',
      path: '/stock/models',
      summary: 'Add an item model to the catalogue',
      auth: ADMIN,
      body: ItemModelBody,
      response: ItemModel,
    }),
    updateModel: route({
      method: 'PATCH',
      path: '/stock/models/:id',
      summary: 'Rename an item model or change its tax defaults',
      auth: ADMIN,
      params: StringIdParam,
      body: UpdateItemModelBody,
      response: ItemModel,
    }),
    deleteModel: route({
      method: 'DELETE',
      path: '/stock/models/:id',
      summary: 'Remove an item model that never received stock',
      auth: ADMIN,
      params: StringIdParam,
      response: Ok,
    }),
    receipts: route({
      method: 'GET',
      path: '/stock/models/:id/receipts',
      summary: 'Stock receipts recorded against one item model, newest first',
      auth: ADMIN,
      params: StringIdParam,
      response: StockReceiptList,
    }),
    receive: route({
      method: 'POST',
      path: '/stock/receipts',
      summary: 'Record stock that arrived at the warehouse (an inward entry)',
      auth: ADMIN,
      body: ReceiveStockBody,
      response: z.object({ receiptId: z.number().int(), quantity: z.number().int() }),
    }),
    move: route({
      method: 'POST',
      path: '/stock/models/:id/move',
      summary: 'Counted items: issue to a technician, mark defective, or put repaired units back',
      auth: ADMIN,
      params: StringIdParam,
      body: MoveStockBody,
      response: ItemModel,
    }),
  },

  dashboard: {
    summary: route({
      method: 'GET',
      path: '/dashboard/summary',
      summary: 'Console home counters',
      auth: STAFF,
      response: DashboardSummary,
    }),
  },

  plans: {
    list: route({
      method: 'GET',
      path: '/plans',
      summary: 'Subscription plans. activeOnly=true for the plans that can be sold',
      auth: STAFF,
      query: PlanListQuery,
      response: PlanList,
    }),
    create: route({
      method: 'POST',
      path: '/plans',
      summary: 'Add a subscription plan',
      auth: ADMIN,
      body: CreatePlanBody,
      response: SubscriptionPlan,
    }),
    update: route({
      method: 'PATCH',
      path: '/plans/:id',
      summary: 'Change a plan, or deactivate it so it can no longer be sold',
      auth: ADMIN,
      params: StringIdParam,
      body: UpdatePlanBody,
      response: SubscriptionPlan,
    }),
  },

  customers: {
    list: route({
      method: 'GET',
      path: '/customers',
      summary: 'Fleet owners, for picking an existing customer on a new sale',
      auth: STAFF,
      query: CustomerListQuery,
      response: CustomerList,
    }),
  },

  sales: {
    list: route({
      method: 'GET',
      path: '/sales',
      summary: 'Sales, newest first',
      auth: SALES_DESK,
      query: SaleListQuery,
      response: SaleList,
    }),
    get: route({
      method: 'GET',
      path: '/sales/:id',
      summary: 'One sale with its customer and subscriptions',
      auth: SALES_DESK,
      params: IdParam,
      response: Sale,
    }),
    create: route({
      method: 'POST',
      path: '/sales',
      summary:
        'Record a sale: the customer, a plan and the vehicles. Raises one installation ticket and one subscription per vehicle',
      auth: SALES_DESK,
      body: CreateSaleBody,
      response: Sale,
    }),
    updatePayment: route({
      method: 'PATCH',
      path: '/sales/:id/payment',
      summary: 'Record the payment of a sale, e.g. mark it paid',
      auth: SALES_DESK,
      params: IdParam,
      body: UpdatePaymentBody,
      response: Sale,
    }),
  },

  customerUsers: {
    list: route({
      method: 'GET',
      path: '/customer-users',
      summary: 'People at each customer who sign in to its software, with seats used',
      auth: ADMIN,
      query: CustomerUserListQuery,
      response: CustomerUserList,
    }),
    create: route({
      method: 'POST',
      path: '/customer-users',
      summary: 'Add a user to a customer, within the users its active software plans allow',
      auth: ADMIN,
      body: CreateCustomerUserBody,
      response: CustomerUser,
    }),
    update: route({
      method: 'PATCH',
      path: '/customer-users/:id',
      summary: 'Change a user, or deactivate them to free their seat',
      auth: ADMIN,
      params: StringIdParam,
      body: UpdateCustomerUserBody,
      response: CustomerUser,
    }),
    seats: route({
      method: 'GET',
      path: '/customers/:id/seats',
      summary: 'Users a customer may have, and how many are in use',
      auth: ADMIN,
      params: StringIdParam,
      response: CustomerSeats,
    }),
  },

  subscriptions: {
    list: route({
      method: 'GET',
      path: '/subscriptions',
      summary: 'Every subscription with customer, vehicle, plan, dates and days left',
      auth: ADMIN,
      query: SubscriptionListQuery,
      response: SubscriptionList,
    }),
    extend: route({
      method: 'POST',
      path: '/subscriptions/:id/extend',
      summary: 'Add days of cover to an active subscription',
      auth: ADMIN,
      params: StringIdParam,
      body: ExtendSubscriptionBody,
      response: Subscription,
    }),
    makeLifetime: route({
      method: 'POST',
      path: '/subscriptions/:id/lifetime',
      summary: 'Turn an active subscription into one that never ends',
      auth: ADMIN,
      params: StringIdParam,
      response: Subscription,
    }),
    cancel: route({
      method: 'POST',
      path: '/subscriptions/:id/cancel',
      summary: 'Cancel an active subscription, with a reason',
      auth: ADMIN,
      params: StringIdParam,
      body: CancelSubscriptionBody,
      response: Subscription,
    }),
  },

  notifications: {
    list: route({
      method: 'GET',
      path: '/notifications',
      summary: 'My in-app alerts, newest first, with the unread count',
      auth: 'any',
      query: NotificationListQuery,
      response: NotificationList,
    }),
    markRead: route({
      method: 'POST',
      path: '/notifications/:id/read',
      summary: 'Mark one of my alerts as read',
      auth: 'any',
      params: StringIdParam,
      response: Notification,
    }),
    markAllRead: route({
      method: 'POST',
      path: '/notifications/read-all',
      summary: 'Mark all my alerts as read',
      auth: 'any',
      response: Ok,
    }),
  },

  simulator: {
    get: route({
      method: 'GET',
      path: '/simulator/devices/:identifier',
      summary: 'Simulated device state. Who may call it depends on AppConfig.simulatorControls',
      auth: 'any',
      params: z.object({ identifier: z.string() }),
      response: DeviceHealth,
    }),
    patch: route({
      method: 'PATCH',
      path: '/simulator/devices/:identifier',
      summary: 'Flip simulated device state (ignition, power, GPS fix, fuel level...)',
      auth: 'any',
      params: z.object({ identifier: z.string() }),
      body: SimulatorPatch,
      response: DeviceHealth,
    }),
  },
} as const;

/** Flat list of every route, for server registration, docs and tests. */
export function allRoutes(): Array<{ name: string; def: RouteDef }> {
  const out: Array<{ name: string; def: RouteDef }> = [];
  for (const [group, defs] of Object.entries(routes)) {
    for (const [name, def] of Object.entries(defs)) {
      out.push({ name: `${group}.${name}`, def: def as RouteDef });
    }
  }
  return out;
}

/** Paths of the non-JSON endpoints, relative to API_PREFIX. */
export const RAW_PATHS = {
  uploadPhoto: (ticketId: number) => `/tickets/${ticketId}/photos`,
  file: '/files/:photoId',
  events: '/events',
} as const;
