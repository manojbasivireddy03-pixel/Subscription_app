import { DEVICES, SEEDED } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * Dashcam installation in Bengaluru, picked up from "Available jobs": the offer was made
 * before the technician opened the app. The camera check fails first, then passes.
 */
test('dashcam installation with a failing then passing camera check', async ({
  openPhone,
  openConsole,
}) => {
  test.setTimeout(180_000);
  const { id, vehicle } = SEEDED.dashcamOffer;
  const naveen = await openPhone('naveen');
  const page = naveen.page;

  await test.step('an offer made earlier waits under Available jobs', async () => {
    await expect(page.getByTestId('nav-offers-badge')).toContainText('1');
    await naveen.availableJob(id).click();
    const sheet = naveen.offerSheet(id);
    await expect(sheet).toContainText('Available job');
    await expect(sheet.getByTestId('offer-vehicle')).toHaveText(vehicle);
    await expect(sheet).toContainText('Bengaluru, Karnataka');
    await naveen.acceptOffer(id);
    await expect(page.getByTestId('workflow-DASHCAM')).toContainText('0 of 7 steps done');
  });

  await test.step('vehicle type, dashcam IMEI, connectivity and power checks', async () => {
    await naveen.continueTicket();
    await naveen.completeVehicleType('BUS', '24V');
    await expect(page.getByTestId('header-title')).toHaveText(`${vehicle} Dashcam`);
    await naveen.completeImeiFromInventory(DEVICES.naveenDashcam);
    await naveen.runCheck('CONNECTIVITY', 'pass');
    await naveen.runCheck('POWER_1', 'pass');
    await naveen.expectStep('POWER_2');
    await naveen.simulate({ switches: { ignition: true } });
    await naveen.runCheck('POWER_2', 'pass');
  });

  await test.step('camera check fails on a dead cabin camera and a bad memory card', async () => {
    await naveen.expectStep('CAMERA_CHECK');
    await expect(page.getByTestId('camera-road')).toHaveAttribute('data-ok', 'true');
    await naveen.simulate({ switches: { 'camera-cabin': false, 'sd-card': false } });
    await expect(page.getByTestId('camera-cabin')).toHaveAttribute('data-ok', 'false');
    await expect(page.getByTestId('camera-cabin')).toContainText('No video');
    await expect(page.getByTestId('camera-sd')).toContainText('Fault');

    await expect(naveen.primary).toBeDisabled();
    await naveen.tick('camera-angle-confirm');
    await naveen.runCheck('CAMERA_CHECK', 'fail');
    await expect(naveen.failures.getByRole('listitem')).toHaveText([
      'Cabin camera is not streaming. Check its cable, then reload.',
      'Memory card is missing or faulty. Reseat or replace it, then reload.',
    ]);
  });

  await test.step('camera check passes once both are fixed', async () => {
    await naveen.simulate({ switches: { 'camera-cabin': true, 'sd-card': true } });
    await expect(page.getByTestId('camera-cabin')).toContainText('Streaming');
    await expect(page.getByTestId('camera-sd')).toContainText('Healthy');
    await naveen.runCheck('CAMERA_CHECK', 'pass');
    await expect(naveen.toast('success')).toHaveText('Camera check passed');
  });

  await test.step('dashcam photos, submit, and the review queue has it', async () => {
    expect(await naveen.uploadAllPhotos()).toBe(5);
    await naveen.primary.click();
    await expect(page.getByTestId('success-screen')).toBeVisible();

    const reviewer = await openConsole('admin');
    await reviewer.openReview(id);
    await expect(reviewer.page.getByTestId('evidence-DASHCAM')).toContainText(
      DEVICES.naveenDashcam,
    );
    await expect(reviewer.stepRow('DASHCAM', 'CAMERA_CHECK')).toHaveAttribute(
      'data-status',
      'COMPLETED',
    );
  });
});
