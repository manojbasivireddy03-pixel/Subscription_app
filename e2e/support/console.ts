import { expect, type Locator, type Page } from '@playwright/test';
import { STAFF, STAFF_PASSWORD, type StaffKey } from './env';
import type { StepKey, WorkflowKey } from './technician';

export interface NewTicket {
  type?: 'INSTALLATION' | 'SERVICE';
  plan: 'AIS' | 'NON_AIS' | 'AIS_4G' | 'FUEL_SENSOR' | 'DASHCAM';
  vehicleNumber: string;
  foName: string;
  foPhone: string;
  city: string;
  state: string;
  streetAddress?: string;
  relay?: boolean;
  serviceCharge?: boolean;
  issueDescription?: string;
  existingDeviceIdentifier?: string;
  /**
   * Who does the job. Defaults to offering it to every online technician in the city; a name
   * sends it straight to that technician, who must accept it; LATER leaves it for the admin.
   */
  dispatch?: 'BROADCAST' | 'LATER' | { technician: string };
}

/** A console login, with the name and role label the sidebar shows once signed in. */
export interface StaffAccount {
  email: string;
  password: string;
  name: string;
  role: string;
}

/** "YYYY-MM-DD" in India (where the business runs), `offsetDays` from today. */
export function businessDate(offsetDays = 0): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/** The back-office console, as one member of staff uses it. */
export class ConsoleApp {
  constructor(readonly page: Page) {}

  /* ------------------------------- session -------------------------------- */

  /** Email and password. Expects the login form to be showing; resolves once live updates are on. */
  async signIn(who: StaffKey): Promise<void> {
    await this.signInAs({ ...STAFF[who], password: STAFF_PASSWORD });
  }

  /** The same, for an account a spec created itself. `role` is the label the sidebar shows. */
  async signInAs(account: StaffAccount): Promise<void> {
    const { page } = this;
    await this.submitLogin(account.email, account.password);
    await expect(page.getByTestId('current-user-name')).toHaveText(account.name);
    await expect(page.getByTestId('current-user-role')).toHaveText(account.role);
    await expect(page.getByTestId('realtime-status')).toHaveAttribute('data-state', 'live');
  }

  /** Fill and send the login form, without expecting it to succeed. */
  async submitLogin(email: string, password: string): Promise<void> {
    const { page } = this;
    await page.getByTestId('login-email').fill(email);
    await page.getByTestId('login-password').fill(password);
    await page.getByTestId('login-submit').click();
  }

  async signOut(): Promise<void> {
    await this.page.getByTestId('sign-out').click();
    await expect(this.page.getByTestId('login-submit')).toBeVisible();
  }

  async goto(path: string): Promise<void> {
    await this.page.goto(`/console${path}`);
  }

  nav(name: 'dashboard' | 'tickets' | 'reviews' | 'technicians' | 'inventory' | 'staff') {
    return this.page.getByTestId(`nav-${name}`);
  }

  toast(tone: 'success' | 'error' | 'info'): Locator {
    return this.page.getByTestId(`toast-${tone}`);
  }

  /* -------------------------------- tickets ------------------------------- */

  /** Fill and submit the raise-ticket form. Returns the new ticket's number. */
  async raiseTicket(ticket: NewTicket): Promise<number> {
    const { page } = this;
    await this.nav('tickets').click();
    await page.getByTestId('raise-ticket').click();
    await expect(page.getByTestId('raise-ticket-page')).toBeVisible();

    if (ticket.type === 'SERVICE') await page.getByTestId('field-type-SERVICE').check();
    await page.getByTestId('field-plan').selectOption(ticket.plan);
    await page.getByTestId('field-vehicleNumber').fill(ticket.vehicleNumber);
    await page.getByTestId('field-foName').fill(ticket.foName);
    await page.getByTestId('field-foPhone').fill(ticket.foPhone);
    await page.getByTestId('field-appointmentFrom').fill(businessDate(1));
    await page.getByTestId('field-appointmentTo').fill(businessDate(2));
    await page.getByTestId('field-city').fill(ticket.city);
    await page.getByTestId('field-state').fill(ticket.state);
    if (ticket.streetAddress) {
      await page.getByTestId('field-streetAddress').fill(ticket.streetAddress);
    }
    if (ticket.relay) await page.getByTestId('field-relayInstallation').check();
    if (ticket.serviceCharge) await page.getByTestId('field-serviceChargeApplicable').check();
    if (ticket.issueDescription) {
      await page.getByTestId('field-issueDescription').fill(ticket.issueDescription);
    }
    if (ticket.existingDeviceIdentifier) {
      await page
        .getByTestId('field-existingDeviceIdentifier')
        .fill(ticket.existingDeviceIdentifier);
    }
    const dispatch = ticket.dispatch ?? 'BROADCAST';
    if (typeof dispatch === 'string') {
      await page.getByTestId(`field-dispatch-${dispatch}`).check();
    } else {
      await page.getByTestId('field-dispatch-TECHNICIAN').check();
      await this.pickTechnician(dispatch.technician);
    }
    await page.getByTestId('raise-ticket-submit').click();

    // The form hands over to the new ticket's drawer at /console/tickets/<id>.
    await expect(page.getByTestId('ticket-drawer-header')).toBeVisible();
    const match = /\/tickets\/(\d+)$/.exec(new URL(page.url()).pathname);
    if (!match) throw new Error(`No ticket id in ${page.url()} after raising the ticket`);
    return Number(match[1]);
  }

  /** Choose a technician by name in the picker on the raise form or the assign dialog. */
  async pickTechnician(name: string): Promise<void> {
    const picker = this.page.getByTestId('technician-picker');
    await expect(picker).toBeVisible();
    await picker.locator('[data-testid^="pick-technician-"]', { hasText: name }).click();
  }

  ticketRow(ticketId: number): Locator {
    return this.page.getByTestId(`ticket-row-${ticketId}`);
  }

  /** Open a ticket's drawer from the tickets table. */
  async openTicket(ticketId: number): Promise<void> {
    await this.nav('tickets').click();
    await this.ticketRow(ticketId).click();
    await expect(this.drawerHeader).toContainText(`ID ${ticketId}`);
  }

  /** Header of the open ticket drawer. Its `data-status` is the ticket's status. */
  get drawerHeader(): Locator {
    return this.page.getByTestId('ticket-drawer-header');
  }

  async closeDrawer(): Promise<void> {
    await this.page.getByTestId('drawer-close').click();
    await expect(this.page.getByTestId('ticket-drawer')).toBeHidden();
  }

  /** A technician's line in the dispatch panel, by name. `data-status` is the offer's status. */
  offerRow(technicianName: string): Locator {
    return this.page.getByTestId('offers-list').locator('li').filter({ hasText: technicianName });
  }

  /** A step in the drawer or on the review page. `data-status` is the step's status. */
  stepRow(workflow: WorkflowKey, step: StepKey): Locator {
    return this.page.getByTestId(`step-${workflow}-${step}`);
  }

  /* -------------------------------- review -------------------------------- */

  /** Open a submission from the review queue. */
  async openReview(ticketId: number): Promise<void> {
    const { page } = this;
    await this.nav('reviews').click();
    await page.getByTestId(`review-row-${ticketId}`).click();
    await expect(page.getByTestId('review-page')).toContainText(`ID ${ticketId}`);
    await expect(page.getByTestId('decision-panel')).toBeVisible();
  }

  async approveReview(ticketId: number): Promise<void> {
    const { page } = this;
    await page.getByTestId('review-approve').click();
    await page.getByTestId('review-approve-confirm').click();
    await expect(this.toast('success').last()).toHaveText(
      `Ticket ${ticketId} activated and closed.`,
    );
  }

  /** Send a submission back with a note, reopening from the given step. */
  async rejectReview(
    ticketId: number,
    note: string,
    reopenFrom: { workflow: WorkflowKey; step: StepKey },
  ): Promise<void> {
    const { page } = this;
    await page.getByTestId('review-note').fill(note);
    await page
      .getByTestId('review-reopen-from')
      .selectOption(`${reopenFrom.workflow}:${reopenFrom.step}`);
    await page.getByTestId('review-reject').click();
    await expect(this.toast('success').last()).toContainText(`Ticket ${ticketId} sent back to`);
  }

  /* --------------------------- staff and passwords ------------------------- */

  /** Row of an account on the Staff page, by email. `data-role` is the account's role. */
  staffRow(email: string): Locator {
    return this.page.locator(`[data-testid^="staff-row-"][data-email="${email}"]`);
  }

  /** Open the Staff page and add an account through the dialog. Admins only. */
  async addStaff(member: StaffAccount & { roleValue: 'SALES' | 'ADMIN' }): Promise<void> {
    const { page } = this;
    await this.nav('staff').click();
    await expect(page.getByTestId('staff-page')).toBeVisible();
    await page.getByTestId('add-staff').click();
    await page.getByTestId('staff-name').fill(member.name);
    await page.getByTestId('staff-email').fill(member.email);
    await page.getByTestId('staff-role').selectOption(member.roleValue);
    await page.getByTestId('staff-password').fill(member.password);
    await page.getByTestId('staff-submit').click();
  }

  /** Fill and send the change-password dialog, opened from the account menu in the top bar. */
  async changePassword(current: string, next: string, repeat: string = next): Promise<void> {
    const { page } = this;
    if ((await page.getByTestId('password-dialog').count()) === 0) {
      await page.getByTestId('user-menu').click();
      await page.getByTestId('change-password').click();
    }
    await expect(page.getByTestId('password-dialog')).toBeVisible();
    await page.getByTestId('password-current').fill(current);
    await page.getByTestId('password-new').fill(next);
    await page.getByTestId('password-confirm').fill(repeat);
    await page.getByTestId('password-submit').click();
  }

  /* ------------------------------- inventory ------------------------------ */

  /** Row of a device on the inventory page. `data-status` is the device's status. */
  deviceRow(identifier: string): Locator {
    return this.page.getByTestId(`device-row-${identifier}`);
  }

  async searchInventory(text: string): Promise<void> {
    await this.nav('inventory').click();
    await this.page.getByTestId('inventory-search').fill(text);
  }
}
