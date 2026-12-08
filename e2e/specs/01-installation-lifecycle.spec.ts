import { DEVICES, TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * The whole loop the product exists for, through both real UIs and three actors at once:
 * the admin raises a job, two technicians are offered it live, one wins, installs a tracker
 * with a relay step by step against the simulated device, and the IoT team activates it.
 */
test('tracker and relay installation, from raised to closed', async ({
  openPhone,
  openConsole,
}) => {
  test.setTimeout(240_000);
  const job = {
    vehicleNumber: 'TN10EE1001',
    foName: 'Marina Cold Chain',
    foPhone: '9840011001',
    streetAddress: '14 Harbour Link Road, Royapuram',
  };

  const arun = await openPhone('arun');
  const karthik = await openPhone('karthik');
  const sales = await openConsole('admin');

  const ticketId =
    await test.step('the admin raises a Chennai ticket for the whole city', async () => {
      const id = await sales.raiseTicket({
        plan: 'AIS',
        ...job,
        city: 'Chennai',
        state: 'Tamil Nadu',
        relay: true,
        dispatch: 'BROADCAST',
      });
      await expect(sales.page.getByTestId('raise-result')).toContainText(
        'Offered to 2 technicians',
      );
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'OPEN');
      await expect(sales.offerRow(TECHNICIANS.arun.name)).toHaveAttribute('data-status', 'PENDING');
      await expect(sales.offerRow(TECHNICIANS.karthik.name)).toHaveAttribute(
        'data-status',
        'PENDING',
      );
      return id;
    });

  await test.step('both technicians get the offer sheet live, without client details', async () => {
    for (const phone of [arun, karthik]) {
      const sheet = phone.offerSheet(ticketId);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId('offer-vehicle')).toHaveText(job.vehicleNumber);
      await expect(sheet).toContainText('Installation');
      await expect(sheet).toContainText('Chennai, Tamil Nadu');
      await expect(sheet).not.toContainText(job.foName);
      await expect(sheet).not.toContainText('98400');
      await expect(sheet).not.toContainText('Harbour Link');
    }
  });

  await test.step('first accept wins and sees every client detail', async () => {
    await arun.acceptOffer(ticketId);
    const summary = arun.page.getByTestId('ticket-summary');
    await expect(summary.getByTestId('ticket-fo-phone')).toHaveText('+91 98400 11001');
    await expect(summary).toContainText(job.foName);
    await expect(summary).toContainText(job.streetAddress);
    await expect(summary.getByTestId('ticket-vehicle')).toHaveText(job.vehicleNumber);
    await expect(summary.getByTestId('call-fo')).toHaveAttribute('href', 'tel:+919840011001');
  });

  await test.step('the other technician is told the job was taken', async () => {
    await expect(karthik.toast('info')).toHaveText('This job was just taken by another technician');
    await expect(karthik.offerSheet(ticketId)).toBeHidden();
    await expect(karthik.availableJob(ticketId)).toBeHidden();
  });

  await test.step('the console sees the ticket assigned without a reload', async () => {
    await expect(sales.drawerHeader).toHaveAttribute('data-status', 'ASSIGNED');
    await expect(sales.page.getByTestId('ticket-facts')).toContainText(TECHNICIANS.arun.name);
  });

  await test.step('vehicle type and IMEI, with a wrong-plan device refused first', async () => {
    await arun.continueTicket();
    await arun.completeVehicleType('TRUCK', '24V');

    await arun.expectStep('IMEI');
    await arun.page.getByTestId('imei-input').fill(DEVICES.arunNonAis);
    await arun.primary.click();
    const problem = arun.page.getByTestId('device-problem');
    await expect(problem).toContainText('Device type does not match the plan');
    await expect(problem).toContainText('AIS');
    await arun.completeImeiFromInventory(DEVICES.arunAis);
  });

  await test.step('connectivity passes on a healthy device', async () => {
    await arun.expectStep('CONNECTIVITY');
    await expect(arun.reading('status')).toHaveText('Active');
    await arun.runCheck('CONNECTIVITY', 'pass');
    await expect(arun.toast('success')).toHaveText('Connectivity check passed');
  });

  await test.step('power check 1 fails while the ignition is on, then passes', async () => {
    await arun.expectStep('POWER_1');
    await arun.simulate({ switches: { ignition: true } });
    await expect(arun.reading('ignition')).toHaveText('On');
    await arun.runCheck('POWER_1', 'fail');
    await expect(arun.failures).toContainText('Not passed yet');
    await expect(arun.failures.getByRole('listitem')).toHaveText([
      'Ignition is still ON. Turn the key off and reload.',
    ]);

    await arun.simulate({ switches: { ignition: false } });
    await expect(arun.reading('ignition')).toHaveText('Off');
    await arun.runCheck('POWER_1', 'pass');
  });

  await test.step('power check 2 fails while the ignition is off, then passes', async () => {
    await arun.runCheck('POWER_2', 'fail');
    await expect(arun.failures.getByRole('listitem')).toHaveText([
      'Ignition is OFF. Turn the key on and reload.',
    ]);
    await arun.simulate({ switches: { ignition: true } });
    await expect(arun.reading('ignition')).toHaveText('On');
    await arun.runCheck('POWER_2', 'pass');
  });

  await test.step('location check passes next to the vehicle', async () => {
    await arun.expectStep('LOCATION');
    await expect(arun.page.getByTestId('location-distance')).toHaveAttribute('data-within', 'true');
    await arun.runCheck('LOCATION', 'pass');
  });

  await test.step('the relay is not cut while the ignition is on', async () => {
    await arun.expectStep('RELAY');
    // Power check 2 left the key on.
    await expect(arun.primary).toHaveText('Immobilise vehicle');
    await arun.primary.click();
    const refusal = arun.page.getByTestId('relay-error');
    await expect(refusal).toContainText('The relay command did not go through');
    await expect(refusal).toContainText(
      'Ignition is ON. Park the vehicle, turn the key off, then tap Immobilise vehicle again.',
    );
    await expect(arun.page.getByTestId('relay-state')).toHaveAttribute('data-relay', 'NORMAL');
    await expect(arun.page.getByTestId('relay-stage-1')).toHaveAttribute('data-state', 'current');
  });

  await test.step('relay check: key off, immobilise, confirm, restore', async () => {
    await arun.completeRelayCheck();
    await expect(arun.toast('success')).toHaveText('Relay check passed');
  });

  await test.step('photos, submit, success screen', async () => {
    await arun.expectStep('PHOTOS');
    await expect(arun.primary).toBeDisabled();
    await expect(arun.page.getByTestId('step-blocked-reason')).toHaveText('6 photos still needed');
    expect(await arun.uploadAllPhotos()).toBe(6);
    await expect(arun.primary).toHaveText('Submit for review');
    await arun.primary.click();

    await expect(arun.page.getByTestId('success-screen')).toBeVisible();
    await expect(arun.page.getByTestId('success-title')).toHaveText('Data captured successfully!');
    await expect(arun.page.getByTestId('success-text')).toHaveText(
      'IoT team will review before activating',
    );
    await arun.page.getByTestId('success-done').click();
    await expect(arun.ticketCard(ticketId)).toHaveAttribute('data-status', 'IN_REVIEW');
  });

  await test.step('the ticket is read-only while under review', async () => {
    await arun.openTicket(ticketId);
    await expect(arun.page.getByTestId('review-notice')).toBeVisible();
    await expect(arun.page.getByTestId('ticket-continue')).toHaveCount(0);
    await expect(arun.page.getByTestId('ticket-submit')).toHaveCount(0);
  });

  const reviewer = await openConsole('admin');

  await test.step('the admin sees the evidence and approves', async () => {
    await reviewer.openReview(ticketId);
    const page = reviewer.page;
    await expect(page.getByTestId('submission-checklist')).toContainText('All 8 steps done');
    await expect(page.getByTestId('submission-checklist')).toContainText(
      '6 of 6 required photos uploaded',
    );
    await expect(page.getByTestId('evidence-GPS')).toContainText(DEVICES.arunAis);
    await expect(reviewer.stepRow('GPS', 'RELAY')).toHaveAttribute('data-status', 'COMPLETED');
    await expect(page.getByTestId('photo-count-GPS')).toHaveText('6 of 6 required photos');
    await reviewer.approveReview(ticketId);
  });

  await test.step("the technician's ticket closes without a reload", async () => {
    await expect(arun.page.getByTestId('closed-notice')).toBeVisible();
    await arun.page.getByTestId('header-back').click();
    await expect(arun.ticketCard(ticketId)).toBeHidden();
    await arun.page.getByTestId('tab-closed').click();
    await expect(arun.ticketCard(ticketId)).toHaveAttribute('data-status', 'CLOSED');
  });

  await test.step('console inventory shows the device installed on that vehicle', async () => {
    await reviewer.searchInventory(DEVICES.arunAis);
    const row = reviewer.deviceRow(DEVICES.arunAis);
    await expect(row).toHaveAttribute('data-status', 'INSTALLED');
    await expect(row).toContainText('Installed');
    await expect(row).toContainText(job.vehicleNumber);
  });
});
