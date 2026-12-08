import type {
  DeviceStatus,
  OfferStatus,
  PaymentMode,
  PaymentStatus,
  Role,
  StepStatus,
  SubscriptionStatus,
  TicketStatus,
} from '@fsm/contract';
import type { Tone } from '@fsm/contract';

/*
 * Labels the contract does not export (it has labels for plans, device types, steps,
 * photo slots and the combined ticket status line, but not for these bare enums).
 * Kept in one file so they can move into the contract in one go.
 */

export const TICKET_STATUS_NAME: Record<TicketStatus, string> = {
  PENDING_DISPATCH: 'Needs a technician',
  OPEN: 'Waiting for acceptance',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  IN_REVIEW: 'In review',
  REWORK: 'Rework',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

export const ROLE_LABEL: Record<Role, string> = {
  TECHNICIAN: 'Technician',
  SALES: 'Sales',
  ADMIN: 'Admin',
};

export const DEVICE_STATUS_LABEL: Record<DeviceStatus, { label: string; tone: Tone }> = {
  IN_STOCK: { label: 'In stock', tone: 'neutral' },
  WITH_TECHNICIAN: { label: 'With technician', tone: 'progress' },
  INSTALLED: { label: 'Installed', tone: 'success' },
  LOST: { label: 'Lost', tone: 'danger' },
  FAULTY: { label: 'Faulty', tone: 'warning' },
};

export const OFFER_STATUS_LABEL: Record<OfferStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for reply', tone: 'warning' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  DECLINED: { label: 'Rejected', tone: 'danger' },
  EXPIRED: { label: 'No reply / closed', tone: 'neutral' },
};

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  LOCKED: 'Locked',
  AVAILABLE: 'Up next',
  COMPLETED: 'Done',
  SKIPPED: 'Not required',
};

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, { label: string; tone: Tone }> =
  {
    PENDING_INSTALL: { label: 'Waiting for installation', tone: 'warning' },
    ACTIVE: { label: 'Active', tone: 'success' },
    EXPIRED: { label: 'Expired', tone: 'danger' },
    CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  };

export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CHEQUE: 'Cheque',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Payment pending', tone: 'warning' },
  PAID: { label: 'Paid', tone: 'success' },
};
