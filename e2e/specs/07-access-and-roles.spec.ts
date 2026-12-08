import { SEEDED } from '../support/env';
import { expect, test } from '../support/fixtures';

test.describe('access and roles', () => {
  test("a technician cannot open another technician's ticket", async ({ openPhone }) => {
    const karthik = await openPhone('karthik');
    const page = karthik.page;
    // Arun's ticket.
    const { id, vehicle } = SEEDED.untouchedInstall;

    await expect(karthik.ticketCard(id)).toHaveCount(0);
    await page.goto(`/tickets/${id}`);
    await expect(page.getByTestId('not-found')).toContainText(
      'This ticket is not assigned to you, so its details are hidden.',
    );
    await expect(page.getByTestId('ticket-summary')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(vehicle);

    await page.goto(`/tickets/${id}/GPS/VEHICLE_TYPE`);
    await expect(page.getByTestId('not-found')).toContainText(
      'We could not open this ticket. It may not be assigned to you.',
    );
    await expect(page.getByTestId('step-primary')).toHaveCount(0);
  });

  test('sales cannot see the review queue', async ({ openConsole }) => {
    const sales = await openConsole('sales');
    const page = sales.page;
    await expect(sales.nav('tickets')).toBeVisible();
    await expect(sales.nav('reviews')).toHaveCount(0);

    for (const path of ['/reviews', `/reviews/${SEEDED.inReviewService.id}`]) {
      await sales.goto(path);
      await expect(page.getByTestId('empty-state')).toContainText(
        'The review queue is not part of your role',
      );
      await expect(page.getByTestId('empty-state')).toContainText('You are signed in as Sales.');
      await expect(page.getByTestId('review-queue-table')).toHaveCount(0);
      await expect(page.getByTestId('decision-panel')).toHaveCount(0);
    }

    // Sales can read a ticket under review, but gets no way into the decision.
    await sales.openTicket(SEEDED.inReviewService.id);
    await expect(sales.drawerHeader).toHaveAttribute('data-status', 'IN_REVIEW');
    await expect(page.getByTestId('ticket-open-review')).toHaveCount(0);
  });

  test('signed-out deep links return after login', async ({ openPhone, openConsole }) => {
    const { id, vehicle } = SEEDED.untouchedInstall;
    const arun = await openPhone('arun', { signedOut: true });
    await arun.page.goto(`/tickets/${id}`);
    await arun.signIn('9000000001');
    await arun.expectTicketOpen(id);
    await expect(arun.page).toHaveURL(new RegExp(`/tickets/${id}$`));
    await expect(arun.page.getByTestId('ticket-vehicle')).toHaveText(vehicle);

    const reviewer = await openConsole('admin', { signedOut: true });
    await reviewer.goto(`/reviews/${SEEDED.inReviewService.id}`);
    await reviewer.signIn('admin');
    await expect(reviewer.page).toHaveURL(
      new RegExp(`/console/reviews/${SEEDED.inReviewService.id}$`),
    );
    await expect(reviewer.page.getByTestId('review-page')).toContainText(
      SEEDED.inReviewService.vehicle,
    );
    await expect(reviewer.page.getByTestId('decision-panel')).toBeVisible();
  });

  test('each app turns away the other kind of user', async ({ openPhone, openConsole }) => {
    // A technician's phone number in the console login.
    const staff = await openConsole('sales', { signedOut: true });
    await staff.goto('/');
    await staff.page.getByTestId('login-email').fill('9000000001');
    await staff.page.getByTestId('login-password').fill('whatever');
    await staff.page.getByTestId('login-submit').click();
    await expect(staff.page.getByTestId('login-technician-notice')).toContainText(
      'Technicians sign in to the technician app',
    );

    // A number that is not a registered technician, in the technician app: the app gives the
    // same answer it gives everyone, so it cannot be used to find out who is registered...
    const phone = await openPhone('arun', { signedOut: true });
    const page = phone.page;
    await page.goto('/');
    await page.getByTestId('login-phone').fill('9123456789');
    await page.getByTestId('login-send-otp').click();
    await expect(page.getByTestId('login-code-hint')).toContainText(
      'If this number is registered you will receive a code',
    );
    await expect(page.getByTestId('login-sent-to')).toHaveText('+91 91234 56789');
    await expect(page.getByTestId('login-page')).not.toContainText(/not registered as/i);
    // ...but no code exists for it. This development server says so; a real one says nothing.
    await expect(page.getByTestId('login-dev-code')).toHaveCount(0);
    await expect(page.getByTestId('login-dev-no-code')).toContainText('No code was issued');

    await page.getByTestId('login-otp').fill('123456');
    await expect(page.getByTestId('login-page')).toContainText(
      'That code is not correct or has expired. Check it, or request a new one.',
    );
    await expect(page.getByTestId('login-page')).toBeVisible();

    // Asking again straight away is refused in plain words, with the wait.
    await expect(page.getByTestId('login-resend')).toBeDisabled();
    await page.getByTestId('login-change-number').click();
    await page.getByTestId('login-phone').fill('9123456789');
    await page.getByTestId('login-send-otp').click();
    await expect(page.getByTestId('login-page')).toContainText(
      /A code was sent a moment ago\. You can ask for another in \d+ seconds?\./,
    );
  });
});
