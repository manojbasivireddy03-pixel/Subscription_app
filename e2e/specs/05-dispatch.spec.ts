import { TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

/** Dispatch rules that are easy to get wrong: who is offered a job, and what closes an offer. */
test.describe('dispatch edge cases', () => {
  test('offline gets no offer; online brings it; reject, re-broadcast, admin assigns', async ({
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
    const sales = await openConsole('admin');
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
          dispatch: 'BROADCAST',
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

    await test.step('rejecting needs a reason and removes the offer for that technician only', async () => {
      await expect(imran.offerSheet(ticketId)).toBeVisible();
      await imran.page.getByTestId('offer-decline').click();
      await imran.page.getByTestId('offer-reject-confirm').click();
      await expect(imran.page.getByTestId('reject-error')).toHaveText('Choose a reason');
      await imran.page.getByTestId('reject-reason-0').click();
      await imran.page.getByTestId('offer-reject-confirm').click();
      await expect(imran.offerSheet(ticketId)).toBeHidden();
      await imran.openTab('tickets');
      await expect(imran.availableJob(ticketId)).toHaveCount(0);
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveAttribute(
        'data-status',
        'DECLINED',
      );
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toContainText(
        'Busy with another job on these dates',
      );
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'OPEN');
      await expect(karthik.offerSheet(ticketId)).toBeVisible();
    });

    await test.step('re-broadcast offers it again to whoever declined', async () => {
      await sales.page.getByTestId('dispatch-rebroadcast').click();
      await expect(sales.toast('success').last()).toHaveText(
        'Job offered to 1 technician in Chennai.',
      );
      await expect(sales.offerRow(TECHNICIANS.imran.name)).toHaveAttribute(
        'data-status',
        'PENDING',
      );
      await expect(imran.offerSheet(ticketId)).toBeVisible();
      await expect(sales.page.getByTestId('timeline')).toContainText(
        'Offered again to 1 technician',
      );
    });

    await test.step('the admin sends the job straight to one technician', async () => {
      const page = sales.page;
      await page.getByTestId('dispatch-assign').click();
      await sales.pickTechnician(TECHNICIANS.imran.name);
      await page.getByTestId('assign-confirm').click();
      await expect(sales.toast('success').last()).toHaveText(
        `Job offered to ${TECHNICIANS.imran.name}. You will be told when they accept or reject it.`,
      );
      // Nobody owns it until the technician accepts.
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'OPEN');
      await expect(page.getByTestId('dispatch-direct')).toBeVisible();
    });

    await test.step('everyone else is told it went to another technician', async () => {
      await expect(karthik.toast('info')).toHaveText('This job was assigned to another technician');
      await expect(karthik.offerSheet(ticketId)).toBeHidden();
      await expect(karthik.availableJob(ticketId)).toHaveCount(0);
    });

    await test.step('the chosen technician accepts and the admin is told', async () => {
      await expect(imran.offerSheet(ticketId).getByTestId('offer-direct')).toBeVisible();
      await imran.acceptOffer(ticketId);
      await expect(imran.page.getByTestId('ticket-summary')).toContainText(job.foName);
      await expect(imran.page.getByTestId('ticket-summary')).toContainText(job.streetAddress);
      await expect(sales.drawerHeader).toHaveAttribute('data-status', 'ASSIGNED');
      await expect(sales.page.getByTestId('nav-unread-count')).toBeVisible();
    });
  });

  test('cancelling an unclaimed ticket withdraws its offers', async ({
    openPhone,
    openConsole,
  }) => {
    const karthik = await openPhone('karthik');
    const sales = await openConsole('admin');

    const ticketId = await sales.raiseTicket({
      plan: 'AIS_4G',
      vehicleNumber: 'TN10EE5002',
      foName: 'Porur Bricks and Sand',
      foPhone: '9840015002',
      city: 'chennai',
      state: 'Tamil Nadu',
      dispatch: 'BROADCAST',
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
