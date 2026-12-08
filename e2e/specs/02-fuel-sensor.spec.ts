import { DEVICES, SEEDED } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * The seeded in-progress fuel-plan ticket: finish the GPS workflow, then run the whole
 * fuel-sensor workflow (basic details, pairing, calibration, verification, photos).
 */
test('fuel-sensor installation: GPS checks, then the sensor workflow', async ({
  openPhone,
  openConsole,
}) => {
  test.setTimeout(240_000);
  const { id, vehicle, tracker } = SEEDED.fuelInstall;
  const arun = await openPhone('arun');
  const page = arun.page;

  await test.step('the ticket shows GPS in progress and the fuel sensor locked', async () => {
    await arun.openTicket(id);
    await expect(page.getByTestId('workflow-GPS')).toContainText('2 of 8 steps done');
    await expect(page.getByTestId('workflow-FUEL_SENSOR')).toHaveAttribute('data-status', 'LOCKED');
    await expect(page.getByTestId('ticket-continue')).toHaveText('Continue: Connectivity check');
  });

  await test.step('GPS checks on the tracker bound earlier', async () => {
    await arun.continueTicket();
    await arun.expectStep('CONNECTIVITY');
    await expect(page.getByTestId('header-title')).toHaveText(`${vehicle} GPS`);
    await expect(arun.reading('imei')).toHaveText(tracker.replace(/(\d{5})(?=\d)/g, '$1 '));
    await arun.runCheck('CONNECTIVITY', 'pass');
    await arun.runCheck('POWER_1', 'pass');
    await arun.expectStep('POWER_2');
    await arun.simulate({ switches: { ignition: true } });
    await arun.runCheck('POWER_2', 'pass');
    await arun.runCheck('LOCATION', 'pass');
  });

  await test.step('no relay on this ticket: straight to the GPS photos', async () => {
    await arun.expectStep('PHOTOS');
    await expect(page.getByTestId('stepper-RELAY')).toHaveAttribute('data-state', 'skipped');
    expect(await arun.uploadAllPhotos()).toBe(6);
    await expect(arun.primary).toHaveText('Save and continue');
    await arun.primary.click();
  });

  await test.step('GPS is captured and the fuel-sensor workflow opens', async () => {
    await expect(page.getByTestId('workflow-captured-title')).toHaveText(
      'GPS installation captured',
    );
    await expect(page.getByTestId('workflow-captured')).toContainText(
      'Next: Fuel Sensor Installation, starting with basic details.',
    );
    await arun.primary.click();
    await arun.expectStep('FUEL_BASIC');
    await expect(page.getByTestId('header-title')).toHaveText(`${vehicle} Fuel Sensor`);
  });

  await test.step('basic details: an out-of-range capacity is refused, then saved', async () => {
    await page.getByTestId(`fuel-serial-pick-${DEVICES.arunFuelSensor}`).click();
    await expect(page.getByTestId('fuel-serial')).toHaveValue(DEVICES.arunFuelSensor);
    await page.getByTestId('fuel-capacity').fill('5');
    await page.getByTestId('fuel-shape-RECTANGULAR').click();
    await page.getByTestId('fuel-height').fill('600');
    await arun.primary.click();
    await expect(arun.stepScreen('FUEL_BASIC')).toContainText(
      'Enter a capacity between 20 and 1500 litres.',
    );

    await page.getByTestId('fuel-capacity').fill('300');
    await arun.primary.click();
    await expect(arun.stepScreen('FUEL_BASIC')).toBeHidden();
  });

  await test.step('pairing: no reading until the sensor is paired', async () => {
    await arun.expectStep('FUEL_PAIRING');
    await expect(page.getByTestId('fuel-sensor-reading')).toHaveText('No Data');
    await expect(arun.primary).toBeDisabled();
    await expect(page.getByTestId('step-blocked-reason')).toHaveText(
      'Pair the sensor to get a reading',
    );

    await page.getByTestId('pair-device').click();
    await expect(page.getByTestId('pairing-card')).toHaveAttribute('data-paired', 'true');
    await expect(page.getByTestId('pairing-serial')).toHaveText(DEVICES.arunFuelSensor);
    await expect(page.getByTestId('fuel-sensor-reading')).toHaveText('1200');
    await arun.primary.click();
    await expect(arun.toast('success')).toHaveText('Pairing passed');
  });

  const capture = async (litres: number) => {
    const rows = page.getByTestId('calibration-row');
    const before = await rows.count();
    await page.getByTestId('calibration-litres').fill(String(litres));
    await page.getByTestId('calibration-capture').click();
    await expect(rows).toHaveCount(before + 1);
  };

  await test.step('calibration: a table whose reading does not rise is rejected', async () => {
    await arun.expectStep('FUEL_CALIBRATION');
    await expect(page.getByTestId('calibration-live-raw')).toHaveText('1200');
    await expect(arun.primary).toBeDisabled();

    await capture(0);
    // Same sensor reading at a higher volume: the sensor is stuck, the table is useless.
    await capture(150);
    await expect(page.getByTestId('calibration-count')).toHaveText('2 points');
    await arun.primary.click();
    const problem = page.getByTestId('calibration-problem');
    await expect(problem).toContainText('Fix the calibration table');
    await expect(problem).toContainText(
      'Sensor reading must rise as fuel is added. Check the sensor and recapture.',
    );
    await arun.expectStep('FUEL_CALIBRATION');
  });

  await test.step('calibration: a volume above the tank capacity cannot be captured', async () => {
    await page.getByTestId('calibration-litres').fill('400');
    await page.getByTestId('calibration-capture').click();
    await expect(arun.stepScreen('FUEL_CALIBRATION')).toContainText(
      'Volume cannot exceed the tank capacity of 300 L.',
    );
    await expect(page.getByTestId('calibration-row')).toHaveCount(2);
  });

  await test.step('calibration: recaptured with rising readings, it is saved', async () => {
    await page.getByTestId('calibration-delete-150').click();
    await expect(page.getByTestId('calibration-row')).toHaveCount(1);
    await expect(page.getByTestId('calibration-problem')).toBeHidden();

    await arun.simulate({ fuelRaw: 2600 });
    await expect(page.getByTestId('calibration-live-raw')).toHaveText('2600');
    await capture(150);
    await arun.simulate({ fuelRaw: 4000 });
    await expect(page.getByTestId('calibration-live-raw')).toHaveText('4000');
    await capture(300);
    await expect(page.getByTestId('calibration-estimate')).toContainText('300 L');

    await arun.primary.click();
    await expect(arun.stepScreen('FUEL_CALIBRATION')).toBeHidden();
  });

  await test.step('verification: the level follows the calibration table', async () => {
    await arun.expectStep('FUEL_VERIFY');
    await expect(page.getByTestId('fuel-level-value')).toHaveText('300 / 300 L');
    // Halfway between the 0 L point (1200) and the 150 L point (2600).
    await arun.simulate({ fuelRaw: 1900 });
    await expect(page.getByTestId('fuel-level-value')).toHaveText('75 / 300 L');
    await expect(arun.primary).toBeDisabled();
    await arun.tick('fuel-verify-confirm');
    await arun.primary.click();
    await expect(arun.toast('success')).toHaveText('Verification passed');
  });

  await test.step('fuel photos, submit, success', async () => {
    expect(await arun.uploadAllPhotos()).toBe(3);
    await expect(arun.primary).toHaveText('Submit for review');
    await arun.primary.click();
    await expect(page.getByTestId('success-title')).toHaveText('Data captured successfully!');
    await page.getByTestId('success-done').click();
    await expect(arun.ticketCard(id)).toHaveAttribute('data-status', 'IN_REVIEW');
  });

  await test.step('the reviewer sees both workflows and activates both devices', async () => {
    const reviewer = await openConsole('admin');
    await reviewer.openReview(id);
    const checklist = reviewer.page.getByTestId('submission-checklist');
    await expect(checklist).toContainText('All 12 steps done, 1 not required');
    await expect(checklist).toContainText('9 of 9 required photos uploaded');
    await expect(checklist).toContainText('2 devices bound to this vehicle');
    await expect(reviewer.page.getByTestId('evidence-GPS')).toContainText(tracker);
    await expect(reviewer.page.getByTestId('evidence-FUEL_SENSOR')).toContainText(
      DEVICES.arunFuelSensor,
    );
    await reviewer.approveReview(id);

    await reviewer.searchInventory(DEVICES.arunFuelSensor);
    await expect(reviewer.deviceRow(DEVICES.arunFuelSensor)).toHaveAttribute(
      'data-status',
      'INSTALLED',
    );
    await expect(reviewer.deviceRow(DEVICES.arunFuelSensor)).toContainText(vehicle);
  });
});
