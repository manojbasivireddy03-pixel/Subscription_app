import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { photoFixture } from './photos';

/** Step keys as they appear in step URLs and test ids. */
export type StepKey =
  | 'REPAIR_CHECK'
  | 'VEHICLE_TYPE'
  | 'IMEI'
  | 'CONNECTIVITY'
  | 'POWER_1'
  | 'POWER_2'
  | 'LOCATION'
  | 'RELAY'
  | 'CAMERA_CHECK'
  | 'FUEL_BASIC'
  | 'FUEL_PAIRING'
  | 'FUEL_CALIBRATION'
  | 'FUEL_VERIFY'
  | 'PHOTOS';

export type WorkflowKey = 'GPS' | 'FUEL_SENSOR' | 'DASHCAM' | 'SERVICE';

/** Switches of the simulator sheet, by the suffix of their test id (`sim-<name>`). */
export type SimulatorSwitch =
  | 'online'
  | 'sim-verified'
  | 'power'
  | 'ignition'
  | 'gps-fix'
  | 'camera-road'
  | 'camera-cabin'
  | 'sd-card';

export interface SimulatorChange {
  switches?: Partial<Record<SimulatorSwitch, boolean>>;
  fuelRaw?: number;
}

const isRealtimeStream = (response: Response): boolean =>
  new URL(response.url()).pathname === '/api/v1/events' && response.status() === 200;

const isPhotoUpload = (response: Response): boolean =>
  response.request().method() === 'POST' &&
  /^\/api\/v1\/tickets\/\d+\/photos$/.test(new URL(response.url()).pathname);

const isSimulatorPatch = (response: Response): boolean =>
  response.request().method() === 'PATCH' &&
  new URL(response.url()).pathname.startsWith('/api/v1/simulator/devices/') &&
  response.ok();

/** The technician PWA, driven the way a technician holds it: one phone, one page. */
export class TechnicianApp {
  constructor(readonly page: Page) {}

  /* ------------------------------- session -------------------------------- */

  /**
   * Phone number, then the development OTP shown on screen. Expects the login screen to be
   * showing already, and resolves once the realtime stream is open, so an event sent
   * straight afterwards cannot be missed.
   */
  async signIn(phone: string): Promise<void> {
    const { page } = this;
    await expect(page.getByTestId('login-page')).toBeVisible();
    await page.getByTestId('login-phone').fill(phone);
    await page.getByTestId('login-send-otp').click();
    await expect(page.getByTestId('login-dev-code')).toHaveText(/^\d{6}$/);
    const stream = page.waitForResponse(isRealtimeStream);
    await page.getByTestId('login-dev-fill').click();
    await stream;
  }

  async signOut(): Promise<void> {
    const { page } = this;
    await this.openTab('account');
    await page.getByTestId('sign-out').click();
    await page.getByTestId('sign-out-confirm').click();
    await expect(page.getByTestId('login-page')).toBeVisible();
  }

  /* ------------------------------ navigation ------------------------------ */

  async openTab(tab: 'tickets' | 'inventory' | 'account'): Promise<void> {
    await this.page.getByTestId(`nav-${tab}`).click();
    await expect(this.page.getByTestId(`${tab}-page`)).toBeVisible();
  }

  ticketCard(ticketId: number): Locator {
    return this.page.getByTestId(`ticket-card-${ticketId}`);
  }

  /** Open a ticket from the list by its card, like a technician would. */
  async openTicket(ticketId: number): Promise<void> {
    await this.ticketCard(ticketId)
      .getByRole('link', { name: /^Open ticket/ })
      .click();
    await this.expectTicketOpen(ticketId);
  }

  async expectTicketOpen(ticketId: number): Promise<void> {
    await expect(this.page.getByTestId('ticket-detail')).toBeVisible();
    await expect(this.page.getByTestId('header-title')).toHaveText(`ID ${ticketId}`);
  }

  /** A step row on the ticket screen. Its `data-status` is the step's status. */
  stepRow(workflow: WorkflowKey, step: StepKey): Locator {
    return this.page.getByTestId(`step-${workflow}-${step}`);
  }

  /** The pinned "Start installation" / "Continue: ..." action on the ticket screen. */
  async continueTicket(): Promise<void> {
    await this.page.getByTestId('ticket-continue').click();
  }

  async backToTicket(): Promise<void> {
    await this.page.getByTestId('header-back').click();
    await expect(this.page.getByTestId('ticket-detail')).toBeVisible();
  }

  /* -------------------------------- offers -------------------------------- */

  /** The job-offer sheet while it shows the offer for this ticket. */
  offerSheet(ticketId: number): Locator {
    return this.page
      .getByTestId('offer-sheet')
      .filter({ has: this.page.locator(`[data-ticket-id="${ticketId}"]`) });
  }

  availableJob(ticketId: number): Locator {
    return this.page.getByTestId(`available-job-${ticketId}`);
  }

  /**
   * Several live offers queue up behind one another and each must be answered. Decline
   * whatever is in front until the offer for `ticketId` is the one on screen.
   */
  async bringOfferToFront(ticketId: number): Promise<void> {
    const { page } = this;
    const anySheet = page.getByTestId('offer-sheet');
    await expect(anySheet).toBeVisible();
    for (let guard = 0; guard < 10; guard += 1) {
      const shown = await anySheet.locator('[data-ticket-id]').getAttribute('data-ticket-id');
      if (shown === String(ticketId)) return;
      await page.getByTestId('offer-decline').click();
      await expect(anySheet.locator(`[data-ticket-id="${shown}"]`)).toHaveCount(0);
      await expect(anySheet).toBeVisible();
    }
    throw new Error(`The offer for ticket ${ticketId} never reached the front of the queue`);
  }

  async acceptOffer(ticketId: number): Promise<void> {
    await expect(this.offerSheet(ticketId)).toBeVisible();
    await this.page.getByTestId('offer-accept').click();
    await this.expectTicketOpen(ticketId);
  }

  async declineOffer(ticketId: number): Promise<void> {
    await expect(this.offerSheet(ticketId)).toBeVisible();
    await this.page.getByTestId('offer-decline').click();
    await expect(this.offerSheet(ticketId)).toBeHidden();
  }

  /* --------------------------------- steps -------------------------------- */

  stepScreen(step: StepKey): Locator {
    return this.page.getByTestId(`step-screen-${step}`);
  }

  async expectStep(step: StepKey): Promise<void> {
    await expect(this.stepScreen(step)).toBeVisible();
  }

  get primary(): Locator {
    return this.page.getByTestId('step-primary');
  }

  /** The plain-language list a failed check shows. */
  get failures(): Locator {
    return this.page.getByTestId('step-failures');
  }

  reading(name: 'status' | 'ignition' | 'power' | 'imei' | 'location'): Locator {
    return this.page.getByTestId(`reading-${name}`);
  }

  toast(tone: 'success' | 'error' | 'info'): Locator {
    return this.page.getByTestId(`toast-${tone}`);
  }

  /**
   * Tap the pinned action of a check step and wait for the server's verdict on it.
   * Returns once the app has moved on (pass) or shown the failure list (fail).
   */
  async runCheck(step: StepKey, expected: 'pass' | 'fail'): Promise<void> {
    await this.expectStep(step);
    await this.primary.click();
    if (expected === 'fail') {
      await expect(this.failures).toBeVisible();
      await expect(this.stepScreen(step)).toBeVisible();
    } else {
      await expect(this.stepScreen(step)).toBeHidden();
    }
  }

  async completeVehicleType(vehicle = 'TRUCK', voltage: '12V' | '24V' = '24V'): Promise<void> {
    await this.expectStep('VEHICLE_TYPE');
    await this.page.getByTestId(`vehicle-type-${vehicle}`).click();
    await this.page.getByTestId(`battery-voltage-${voltage}`).click();
    await this.primary.click();
    await expect(this.stepScreen('VEHICLE_TYPE')).toBeHidden();
  }

  /** Pick a device from "my inventory" on the IMEI step and confirm it. */
  async completeImeiFromInventory(imei: string): Promise<void> {
    await this.expectStep('IMEI');
    await this.page.getByTestId(`imei-pick-${imei}`).click();
    await expect(this.page.getByTestId('imei-input')).toHaveValue(imei);
    await this.primary.click();
    await expect(this.stepScreen('IMEI')).toBeHidden();
  }

  /**
   * Tick a confirmation row. The checkbox itself is visually hidden behind its drawn box,
   * so tap the row (its label) as a technician does.
   */
  async tick(testId: string): Promise<void> {
    const box = this.page.getByTestId(testId);
    await this.page.locator('label').filter({ has: box }).click();
    await expect(box).toBeChecked();
  }

  /**
   * Key off, immobilise, confirm the engine did not start, restore, complete. The test
   * always starts from stage 1: one passed on an earlier job, or before a reviewer sent
   * this one back, does not count for this ticket.
   */
  async completeRelayCheck(): Promise<void> {
    const { page } = this;
    await this.expectStep('RELAY');
    const relay = page.getByTestId('relay-state');
    await expect(relay).toHaveAttribute('data-relay', 'NORMAL');
    await expect(page.getByTestId('relay-stage-1')).toHaveAttribute('data-state', 'current');
    // The power check before this one left the key on, and the relay is only cut with it off.
    await this.simulate({ switches: { ignition: false } });
    await expect(this.primary).toHaveText('Immobilise vehicle');
    await this.primary.click();
    await expect(relay).toHaveAttribute('data-relay', 'IMMOBILISED');
    await expect(page.getByTestId('relay-stage-2')).toHaveAttribute('data-state', 'current');

    await expect(this.primary).toBeDisabled();
    await this.tick('relay-engine-cut-confirm');
    await expect(this.primary).toHaveText('Restore vehicle');
    await this.primary.click();
    await expect(relay).toHaveAttribute('data-relay', 'NORMAL');
    await expect(page.getByTestId('relay-stage-3')).toHaveAttribute('data-state', 'current');

    await expect(this.primary).toHaveText('Complete relay check');
    await this.primary.click();
    await expect(this.stepScreen('RELAY')).toBeHidden();
  }

  /** Fill every empty photo slot of the photos step with a generated JPEG. */
  async uploadAllPhotos(): Promise<number> {
    const { page } = this;
    await this.expectStep('PHOTOS');
    const slots = page.locator('[data-testid^="photo-slot-"]');
    await expect(slots.first()).toBeVisible();
    const total = await slots.count();
    for (let index = 0; index < total; index += 1) {
      const slot = slots.nth(index);
      const name = ((await slot.getAttribute('data-testid')) ?? '').replace('photo-slot-', '');
      if ((await slot.getAttribute('data-filled')) === 'true') continue;
      await this.uploadPhoto(name);
    }
    await expect(page.getByTestId('photos-progress')).toHaveText(
      `${total} of ${total} photos added`,
    );
    return total;
  }

  /** Put a generated JPEG into one photo slot (first capture or retake) and wait for the upload. */
  async uploadPhoto(slot: string): Promise<void> {
    const row = this.page.getByTestId(`photo-slot-${slot}`);
    const uploaded = this.page.waitForResponse(isPhotoUpload);
    await this.page.getByTestId(`photo-input-${slot}`).setInputFiles(await photoFixture(slot));
    expect((await uploaded).ok()).toBe(true);
    await expect(row).toHaveAttribute('data-filled', 'true');
    await expect(row).toHaveAttribute('data-phase', 'idle');
  }

  /* ------------------------------- simulator ------------------------------ */

  /**
   * Flip the simulated device through the Simulator chip on a step screen, then close the
   * sheet. Every change waits for the simulator to confirm it.
   */
  async simulate(change: SimulatorChange): Promise<void> {
    const { page } = this;
    await page.getByTestId('simulator-chip').click();
    await expect(page.getByTestId('simulator-controls')).toBeVisible();

    for (const [name, want] of Object.entries(change.switches ?? {})) {
      const toggle = page.getByTestId(`sim-${name}`);
      if ((await toggle.getAttribute('aria-checked')) !== String(want)) {
        const patched = page.waitForResponse(isSimulatorPatch);
        await toggle.click();
        await patched;
      }
      await expect(toggle).toHaveAttribute('aria-checked', String(want));
    }

    if (change.fuelRaw !== undefined) {
      const patched = page.waitForResponse(isSimulatorPatch);
      await page.getByTestId('sim-fuel-raw').fill(String(change.fuelRaw));
      await page.getByTestId('sim-fuel-raw-set').click();
      await patched;
      await expect(page.getByTestId('sim-fuel-raw')).toHaveValue(String(change.fuelRaw));
    }

    await page.getByTestId('simulator-sheet-close').click();
    await expect(page.getByTestId('simulator-sheet')).toBeHidden();
  }
}
