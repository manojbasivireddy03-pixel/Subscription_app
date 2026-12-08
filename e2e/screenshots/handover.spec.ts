import path from 'node:path';
import type { Page } from '@playwright/test';
import { businessDate } from '../support/console';
import { DEVICES, SEEDED, TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

const OUT = path.resolve(__dirname, '..', '..', 'docs', 'screenshots');

/** Resolves once the page has stopped scrolling (a failed check scrolls its message into view). */
async function scrollSettled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let still = 0;
        const tick = () => {
          still = window.scrollY === last ? still + 1 : 0;
          last = window.scrollY;
          if (still >= 10) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/** A screenshot of what is on screen now, without a toast hanging over the header. */
async function shot(page: Page, name: string): Promise<void> {
  const dismiss = page.getByRole('button', { name: 'Dismiss' });
  while ((await dismiss.count()) > 0) {
    await dismiss.first().click();
  }
  // Park the pointer in a corner so nothing is drawn in its hover state.
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await scrollSettled(page);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: 'disabled' });
}

const toTop = (page: Page) => page.evaluate(() => window.scrollTo(0, 0));

/**
 * The handover set: both apps on the seeded demo data, in the order of the product's story.
 * The console is captured first, while the data is exactly as seeded; the phone then works
 * the seeded AIS + relay job (1000016) and the seeded fuel-sensor job (1000008).
 */
test('handover screenshots', async ({ openPhone, openConsole }) => {
  test.setTimeout(300_000);

  await test.step('console', async () => {
    const admin = await openConsole('admin');
    const page = admin.page;

    await expect(page.getByTestId('stat-tiles')).toContainText('Devices in stock');
    await expect(page.getByText('Waiting for review')).toBeVisible();
    await shot(page, '14-console-dashboard');

    await admin.openTicket(1000016);
    await expect(admin.offerRow(TECHNICIANS.karthik.name)).toBeVisible();
    await shot(page, '15-console-ticket-drawer-dispatch');
    await admin.closeDrawer();

    await page.getByTestId('raise-ticket').click();
    await page.getByTestId('field-plan').selectOption('AIS_4G');
    await page.getByTestId('field-vehicleNumber').fill('TN09BX4521');
    await page.getByTestId('field-foName').fill('Marina Cold Chain');
    await page.getByTestId('field-foPhone').fill('9840011001');
    await page.getByTestId('field-appointmentFrom').fill(businessDate(1));
    await page.getByTestId('field-appointmentTo').fill(businessDate(2));
    await page.getByTestId('field-city').fill('Chennai');
    await page.getByTestId('field-state').fill('Tamil Nadu');
    await page.getByTestId('field-city').blur();
    await page.getByRole('heading', { name: 'Raise ticket' }).scrollIntoViewIfNeeded();
    await shot(page, '16-console-raise-ticket');
    await page.getByRole('link', { name: 'Discard' }).click();

    await admin.openReview(SEEDED.inReview.id);
    await expect(page.getByTestId('device-health')).toContainText('Device status');
    await shot(page, '17-console-review');

    await admin.nav('inventory').click();
    await expect(page.getByTestId('pagination-summary')).toBeVisible();
    await shot(page, '18-console-inventory');

    await admin.nav('simulator').click();
    await page.getByTestId(`tracker-${SEEDED.fuelInstall.tracker}`).click();
    await expect(page.getByTestId('simulator-controls')).toBeVisible();
    await expect(page.getByTestId('sim-health')).toContainText('Device status');
    await shot(page, '19-console-simulator');
  });

  const arun = await openPhone('arun', { signedOut: true });
  const page = arun.page;

  await test.step('phone: sign in, tickets, offer', async () => {
    await page.goto('/');
    await page.getByTestId('login-phone').fill(TECHNICIANS.arun.phone);
    await page.getByTestId('login-send-otp').click();
    await expect(page.getByTestId('login-dev-code')).toHaveText(/^\d{6}$/);
    await shot(page, '01-technician-login-otp');
    await page.getByTestId('login-dev-fill').click();

    await expect(arun.availableJob(1000016)).toBeVisible();
    await expect(page.getByTestId(`ticket-pending-${SEEDED.staleService.id}`)).toBeVisible();
    await shot(page, '02-technician-tickets');

    await arun.availableJob(1000016).click();
    await expect(arun.offerSheet(1000016)).toBeVisible();
    await shot(page, '03-technician-job-offer');

    await arun.acceptOffer(1000016);
    await expect(page.getByTestId('ticket-summary')).toContainText('Anna Nagar Milk Dairy');
    await shot(page, '04-technician-ticket-detail');
  });

  await test.step('phone: IMEI and power checks', async () => {
    await arun.continueTicket();
    await arun.completeVehicleType('TRUCK', '24V');
    await arun.expectStep('IMEI');
    await page.getByTestId(`imei-pick-${DEVICES.arunAis}`).click();
    await expect(page.getByTestId('imei-input')).toHaveValue(DEVICES.arunAis);
    await toTop(page);
    await shot(page, '05-technician-step-imei');
    await arun.primary.click();

    await arun.runCheck('CONNECTIVITY', 'pass');
    await arun.expectStep('POWER_1');
    await arun.simulate({ switches: { ignition: true } });
    await arun.runCheck('POWER_1', 'fail');
    await expect(arun.failures).toBeInViewport();
    await shot(page, '06-technician-power-check-failed');

    await arun.simulate({ switches: { ignition: false } });
    await arun.runCheck('POWER_1', 'pass');
    await arun.expectStep('POWER_2');
    await arun.simulate({ switches: { ignition: true } });
    await expect(arun.reading('ignition')).toHaveText('On');
    await toTop(page);
    await shot(page, '07-technician-power-check-passing');
    await arun.runCheck('POWER_2', 'pass');
  });

  await test.step('phone: relay, photos, success', async () => {
    await arun.runCheck('LOCATION', 'pass');
    await arun.expectStep('RELAY');
    // The relay is only cut with the key off.
    await arun.simulate({ switches: { ignition: false } });
    await arun.primary.click();
    await expect(page.getByTestId('relay-state')).toHaveAttribute('data-relay', 'IMMOBILISED');
    await arun.tick('relay-engine-cut-confirm');
    await toTop(page);
    await shot(page, '08-technician-relay-check');
    await arun.primary.click();
    await expect(page.getByTestId('relay-stage-3')).toHaveAttribute('data-state', 'current');
    await arun.primary.click();

    await arun.expectStep('PHOTOS');
    for (const slot of ['DEVICE_IMEI', 'POWER_IGNITION', 'EARTHING']) await arun.uploadPhoto(slot);
    await page.getByTestId('photo-toggle-EARTHING').click();
    await expect(page.getByTestId('photo-preview-EARTHING')).toBeVisible();
    await toTop(page);
    await shot(page, '09-technician-photos');
    await arun.uploadAllPhotos();
    await arun.primary.click();
    await expect(page.getByTestId('success-screen')).toBeVisible();
    await shot(page, '11-technician-success');
    await page.getByTestId('success-done').click();
  });

  await test.step('phone: fuel calibration on the seeded fuel-sensor job', async () => {
    await arun.openTicket(SEEDED.fuelInstall.id);
    await arun.continueTicket();
    await arun.runCheck('CONNECTIVITY', 'pass');
    // Ignition was left as the seed set it; make each power check's condition true first.
    await arun.expectStep('POWER_1');
    await arun.runCheck('POWER_1', 'pass');
    await arun.expectStep('POWER_2');
    await arun.simulate({ switches: { ignition: true } });
    await arun.runCheck('POWER_2', 'pass');
    await arun.runCheck('LOCATION', 'pass');
    await arun.uploadAllPhotos();
    await arun.primary.click();
    await expect(page.getByTestId('workflow-captured')).toBeVisible();
    await arun.primary.click();

    await arun.expectStep('FUEL_BASIC');
    await page.getByTestId(`fuel-serial-pick-${DEVICES.arunFuelSensor}`).click();
    await page.getByTestId('fuel-capacity').fill('300');
    await page.getByTestId('fuel-shape-RECTANGULAR').click();
    await page.getByTestId('fuel-height').fill('600');
    await arun.primary.click();
    await arun.expectStep('FUEL_PAIRING');
    await page.getByTestId('pair-device').click();
    await expect(page.getByTestId('fuel-sensor-reading')).toHaveText('1200');
    await arun.primary.click();

    await arun.expectStep('FUEL_CALIBRATION');
    const rows = page.getByTestId('calibration-row');
    for (const [litres, raw] of [
      [0, 410],
      [100, 1560],
      [200, 2730],
    ] as const) {
      await arun.simulate({ fuelRaw: raw });
      await expect(page.getByTestId('calibration-live-raw')).toHaveText(String(raw));
      const before = await rows.count();
      await page.getByTestId('calibration-litres').fill(String(litres));
      await page.getByTestId('calibration-capture').click();
      await expect(rows).toHaveCount(before + 1);
    }
    await arun.simulate({ fuelRaw: 3120 });
    await expect(page.getByTestId('calibration-live-raw')).toHaveText('3120');
    await page.getByTestId('calibration-litres').fill('240');
    // Far enough down to show the captured points next to the live reading.
    await page.getByTestId('calibration-live').evaluate((card) => card.scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -138));
    await shot(page, '10-technician-fuel-calibration');
  });

  await test.step('phone: inventory and account', async () => {
    await page.goto('/inventory');
    await expect(page.getByTestId('inventory-list')).toBeVisible();
    await shot(page, '12-technician-inventory');

    await arun.openTab('account');
    await expect(page.getByTestId('stat-open')).toHaveText(/^\d+$/);
    await shot(page, '13-technician-account');
  });
});
