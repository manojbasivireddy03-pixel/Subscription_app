import { SEEDED } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * The seeded stale service ticket: its tracker is offline. The repair check shows that
 * live, the technician records the fault, and the same checks as an installation follow.
 */
test('service ticket: repair check with live device data, through to submit', async ({
  openPhone,
  openConsole,
}) => {
  test.setTimeout(180_000);
  const { id, vehicle, tracker } = SEEDED.staleService;
  const grouped = tracker.replace(/(\d{5})(?=\d)/g, '$1 ');
  const arun = await openPhone('arun');
  const page = arun.page;

  await test.step('the stale ticket carries a pending banner and the reported issue', async () => {
    await expect(page.getByTestId(`ticket-pending-${id}`)).toHaveText(
      /^Service pending since \d+ days$/,
    );
    await arun.openTicket(id);
    await expect(page.getByTestId('ticket-summary')).toContainText('Device already on the vehicle');
    await expect(page.getByTestId('ticket-summary')).toContainText(grouped);
    await expect(page.getByTestId('ticket-continue')).toHaveText('Start service');
  });

  await test.step('repair check shows the device as it is right now: offline', async () => {
    await arun.continueTicket();
    await arun.expectStep('REPAIR_CHECK');
    await expect(page.getByTestId('header-title')).toHaveText(`${vehicle} Service`);
    await expect(page.getByTestId('repair-reported-issue')).toContainText(
      'Vehicle stopped showing on the map',
    );
    const readings = page.getByTestId('device-readings');
    await expect(readings).toContainText('GPS data');
    await expect(arun.reading('status')).toHaveText('Inactive');
    await expect(arun.reading('status')).toHaveAttribute('data-verdict', 'bad');
    await expect(arun.reading('power')).toHaveText('Plugged in');
    await expect(arun.reading('imei')).toHaveText(grouped);
    await expect(arun.reading('location')).toHaveText('Chennai, Tamil Nadu');
    await expect(page.getByTestId('reading-updated')).toHaveText(/^\d+ days ago$/);
  });

  await test.step('live data follows the device when it comes back', async () => {
    await arun.simulate({ switches: { online: true } });
    await expect(arun.reading('status')).toHaveText('Active');
    await expect(page.getByTestId('reading-updated')).toHaveText('0 minutes ago');
    // Back offline: the fault is still there for the connectivity check to catch.
    await arun.simulate({ switches: { online: false } });
    await expect(arun.reading('status')).toHaveText('Inactive');
  });

  await test.step('record the fault and what was done', async () => {
    await expect(arun.primary).toBeDisabled();
    await expect(page.getByTestId('step-blocked-reason')).toHaveText(
      'Pick the fault and at least one action taken',
    );
    await page.getByTestId('repair-issue').selectOption({ label: 'Power supply problem' });
    await arun.tick('repair-action-FUSE_REPLACED');
    await arun.tick('repair-action-REWIRED');
    await page.getByTestId('repair-notes').fill('Blown fuse on the supply line, replaced.');
    await arun.primary.click();
  });

  await test.step('the IMEI step offers the device already on the vehicle', async () => {
    await arun.expectStep('IMEI');
    await expect(page.getByTestId('step-hint')).toHaveText(
      'Confirm the IMEI of the device on this vehicle.',
    );
    await page.getByTestId('imei-use-existing').click();
    await expect(page.getByTestId('imei-input')).toHaveValue(tracker);
    await arun.primary.click();
  });

  await test.step('connectivity fails while the device is offline, then passes', async () => {
    await arun.runCheck('CONNECTIVITY', 'fail');
    await expect(arun.failures.getByRole('listitem')).toHaveText([
      'Device is offline. Check the power connection and network signal, then reload.',
    ]);
    await arun.simulate({ switches: { online: true } });
    await expect(arun.reading('status')).toHaveText('Active');
    await arun.runCheck('CONNECTIVITY', 'pass');
  });

  await test.step('power, location and photos as on an installation', async () => {
    await arun.runCheck('POWER_1', 'pass');
    await arun.expectStep('POWER_2');
    await arun.simulate({ switches: { ignition: true } });
    await arun.runCheck('POWER_2', 'pass');
    await arun.runCheck('LOCATION', 'pass');
    expect(await arun.uploadAllPhotos()).toBe(5);
    await arun.primary.click();
    await expect(page.getByTestId('success-screen')).toBeVisible();
    await page.getByTestId('success-done').click();
    await expect(arun.ticketCard(id)).toHaveAttribute('data-status', 'IN_REVIEW');
    await expect(page.getByTestId(`ticket-pending-${id}`)).toHaveCount(0);
  });

  await test.step('the reviewer reads the repair in plain words', async () => {
    const reviewer = await openConsole('admin');
    await reviewer.openReview(id);
    const evidence = reviewer.page.getByTestId('evidence-SERVICE');
    await expect(evidence).toContainText('Power supply problem');
    await expect(evidence).toContainText('Replaced fuse');
    await expect(evidence).toContainText('Rewired / fixed connections');
    await expect(evidence).toContainText('Blown fuse on the supply line, replaced.');
    await expect(reviewer.stepRow('SERVICE', 'RELAY')).toHaveAttribute('data-status', 'SKIPPED');
  });
});
