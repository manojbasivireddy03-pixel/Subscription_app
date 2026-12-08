import { TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

/** Dispatch rules that are easy to get wrong: who is offered a job, and what closes an offer. */
test.describe('dispatch edge cases', () => {
  test('offline gets no offer; online brings it; decline, re-broadcast, manual assign', async ({
    openPhone,
    openConsole,
  }) => {
    const job = {
      vehicleNumber: 'TN10EE5001',
      foName: 'Adyar Fresh Produce',
      foPhone: '9840015001',
      streetAddress: '7 Canal Bank Road, Adyar',
    };
    const imran = await openPhone('imran');
    const karthik = await openPhone('karthik');
    const sales = await openConsole('sales');
    const availability = imran.page.getByTestId('availability-toggle');

    await test.step('the offline technician is told they will get no offers', async () => {
      await imran.openTab('account');
      await expect(availability).toHaveAttribute('aria-checked', 'false');
      await expect(availability).toContainText('You will not receive new job offers');
    });

    const ticketId =
      await test.step('a Chennai ticket is offered only to those online', async () => {
        const id = await sales.raiseTicket({
          plan: 'NON_AIS',
          ...job,
          city: 'Chennai',
          state: 'Tamil Nadu',
        });
        await expect(sales.page.getByTestId('offers-summary')).toHaveText(
          'Offered to 2 technicians, 2 still to reply',
        );
        await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveCount(0);
        await expect(karthik.offerSheet(id)).toBeVisible();
        return id;
      });

    await test.step('nothing reaches the offline phone, even after a fresh load', async () => {
      const offers = imran.page.waitForResponse((r) => r.url().endsWith('/api/v1/me/offers'));
      await imran.page.goto('/tickets');
      await offers;
      await expect(imran.page.getByTestId('ticket-count')).toHaveText(/^\d+ results?$/);
      await expect(imran.page.getByTestId('offer-sheet')).toHaveCount(0);
      await expect(imran.page.getByTestId('available-jobs')).toHaveCount(0);
    });

    await test.step('going online brings the offer, and the console sees it', async () => {
      await imran.openTab('account');
      await availability.click();
      await expect(availability).toHaveAttribute('aria-checked', 'true');
      await expect(availability).toContainText('New job offers in your city reach this phone');
      // Every unclaimed Chennai job they missed arrives; answer the others to reach ours.
      await imran.bringOfferToFront(ticketId);
      await expect(imran.offerSheet(ticketId).getByTestId('offer-vehicle')).toHaveText(
        job.vehicleNumber,
      );
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveAttribute(
        'data-status',
        'PENDING',
      );
    });

    await test.step('declining removes the offer for that technician only', async () => {
      await imran.declineOffer(ticketId);
      await imran.openTab('tickets');
      await expect(imran.availableJob(ticketId)).toHaveCount(0);
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveAttribute(
        'data-status',
        'DECLINED',
      );
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'OPEN');
      await expect(karthik.offerSheet(ticketId)).toBeVisible();
    });

    await test.step('re-broadcast offers it again to whoever declined', async () => {
      await sales.page.getByTestId('dispatch-rebroadcast').click();
      await expect(sales.toast('success').last()).toHaveText('Job offered again to 1 technician.');
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveAttribute(
        'data-status',
        'PENDING',
      );
      await expect(imran.offerSheet(ticketId)).toBeVisible();
      await expect(sales.page.getByTestId('timeline')).toContainText(
        'Offered again to 1 technician',
      );
    });

    await test.step('manual assign gives the job to the named technician', async () => {
      const page = sales.page;
      await page.getByTestId('dispatch-assign').click();
      const select = page.getByTestId('assign-technician');
      const option = select.locator('option', { hasText: TECHNICIANS.imran.name });
      await select.selectOption((await option.getAttribute('value')) ?? '');
      await page.getByTestId('assign-confirm').click();
      await expect(sales.toast('success').last()).toHaveText(
        `Ticket ${ticketId} assigned to ${TECHNICIANS.imran.name}.`,
      );
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'ASSIGNED');
      await expect(page.getByTestId('dispatch-panel')).toHaveCount(0);
    });

    await test.step('everyone else is told it went to another technician', async () => {
      await expect(karthik.toast('info')).toHaveText('This job was assigned to another technician');
      await expect(karthik.offerSheet(ticketId)).toBeHidden();
      await expect(karthik.availableJob(ticketId)).toHaveCount(0);
    });

    await test.step('the assignee is told the job is theirs and finds it in the list', async () => {
      await expect(imran.toast('success')).toHaveText(
        `This job was assigned to you. ${job.vehicleNumber} is in your open tickets`,
      );
      await expect(imran.page.getByTestId('toaster')).not.toContainText('another technician');
      await expect(imran.offerSheet(ticketId)).toBeHidden();
      await expect(imran.ticketCard(ticketId)).toHaveAttribute('data-status', 'ASSIGNED');
      await imran.openTicket(ticketId);
      await expect(imran.page.getByTestId('ticket-summary')).toContainText(job.foName);
      await expect(imran.page.getByTestId('ticket-summary')).toContainText(job.streetAddress);
    });
  });

  test('cancelling an unclaimed ticket withdraws its offers', async ({
    openPhone,
    openConsole,
  }) => {
    const karthik = await openPhone('karthik');
    const sales = await openConsole('sales');

    const ticketId = await sales.raiseTicket({
      plan: 'AIS_4G',
      vehicleNumber: 'TN10EE5002',
      foName: 'Porur Bricks and Sand',
      foPhone: '9840015002',
      city: 'chennai',
      state: 'Tamil Nadu',
    });
    // The city is matched without regard to case.
    await expect(karthik.offerSheet(ticketId)).toBeVisible();

    await sales.page.getByTestId('dispatch-cancel').click();
    await sales.page.getByTestId('cancel-confirm').click();
    await expect(sales.page.getByTestId('error-reason')).toBeVisible();
    await sales.page.getByTestId('cancel-reason').fill('Customer postponed the installation');
    await sales.page.getByTestId('cancel-confirm').click();
    await expect(sales.toast('success').last()).toHaveText(`Ticket ${ticketId} cancelled.`);
    await expect(sales.drawerHeader).toHaveAttribute('data-status', 'CANCELLED');
    await expect(sales.page.getByTestId('timeline')).toContainText(
      'Customer postponed the installation',
    );

    await expect(karthik.toast('info')).toHaveText('This job was cancelled');
    await expect(karthik.offerSheet(ticketId)).toBeHidden();
    await expect(karthik.availableJob(ticketId)).toHaveCount(0);
  });
});
