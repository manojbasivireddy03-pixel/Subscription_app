import { SEEDED, STAFF, TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

test('both decisions stay on screen at tablet size (1024 x 768)', async ({ openConsole }) => {
  const reviewer = await openConsole('admin');
  const page = reviewer.page;
  await page.setViewportSize({ width: 1024, height: 768 });
  await reviewer.openReview(SEEDED.inReview.id);

  // The decision panel is pinned beside the evidence. It must fit the visible height (and
  // scroll inside itself), or "Send back for rework" sits below the fold out of reach.
  const panel = page.getByTestId('decision-panel').locator('xpath=..');
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(768);

  await expect(page.getByTestId('review-approve')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('review-reject').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('review-reject')).toBeInViewport({ ratio: 1 });

  // The evidence scrolls on its own; the panel stays put.
  await page.getByTestId('evidence-photos').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('review-reject')).toBeInViewport({ ratio: 1 });
});

/**
 * A submission is sent back from a chosen step with a note. The technician sees the note
 * without reloading, redoes that step and everything after it, and resubmits.
 */
test('reject with a note, rework from the chosen step, approve', async ({
  openPhone,
  openConsole,
}) => {
  test.setTimeout(180_000);
  const { id } = SEEDED.inReview;
  const note = 'Ignition wire is on the wrong terminal. Redo power check 2 and retake the plate.';

  const karthik = await openPhone('karthik');
  const reviewer = await openConsole('admin');
  const page = karthik.page;

  await test.step('the technician is looking at the read-only ticket', async () => {
    await karthik.openTicket(id);
    await expect(page.getByTestId('review-notice')).toBeVisible();
    await expect(karthik.stepRow('GPS', 'POWER_2')).toHaveAttribute('data-status', 'COMPLETED');
  });

  await test.step('the reviewer needs a note, then sends it back to power check 2', async () => {
    await reviewer.openReview(id);
    await reviewer.page.getByTestId('review-reject').click();
    await expect(reviewer.page.getByTestId('error-note')).toHaveText(
      'Tell the technician what to fix',
    );
    await reviewer.rejectReview(id, note, { workflow: 'GPS', step: 'POWER_2' });
    await expect(reviewer.toast('success').last()).toHaveText(
      `Ticket ${id} sent back to ${TECHNICIANS.karthik.name} for rework.`,
    );
  });

  await test.step('the technician sees the rework banner and note without a reload', async () => {
    const banner = page.getByTestId('rework-banner');
    await expect(banner).toContainText('Rework needed');
    await expect(page.getByTestId('rework-note')).toHaveText(note);
    await expect(banner).toContainText(STAFF.admin.name);

    await expect(karthik.stepRow('GPS', 'POWER_1')).toHaveAttribute('data-status', 'COMPLETED');
    await expect(karthik.stepRow('GPS', 'POWER_2')).toHaveAttribute('data-status', 'AVAILABLE');
    await expect(karthik.stepRow('GPS', 'POWER_2')).toContainText('Redo');
    for (const step of ['LOCATION', 'RELAY', 'PHOTOS'] as const) {
      await expect(karthik.stepRow('GPS', step)).toHaveAttribute('data-status', 'LOCKED');
    }
    await expect(page.getByTestId('ticket-continue')).toHaveText('Continue: Power check 2');
  });

  await test.step('the list shows the ticket as rework', async () => {
    await page.getByTestId('header-back').click();
    await expect(karthik.ticketCard(id)).toHaveAttribute('data-status', 'REWORK');
    await expect(karthik.ticketCard(id)).toContainText('Rework needed');
    await karthik.openTicket(id);
  });

  await test.step('redo from power check 2 through the relay', async () => {
    await karthik.continueTicket();
    await karthik.runCheck('POWER_2', 'fail');
    await expect(karthik.failures.getByRole('listitem')).toHaveText([
      'Ignition is OFF. Turn the key on and reload.',
    ]);
    await karthik.simulate({ switches: { ignition: true } });
    await karthik.runCheck('POWER_2', 'pass');
    await karthik.runCheck('LOCATION', 'pass');
    await karthik.completeRelayCheck();
  });

  await test.step('earlier photos are kept; one is retaken and the job resubmitted', async () => {
    await karthik.expectStep('PHOTOS');
    await expect(page.getByTestId('photos-progress')).toHaveText('6 of 6 photos added');
    await karthik.uploadPhoto('VEHICLE_NUMBER_PLATE');
    await karthik.primary.click();
    await expect(page.getByTestId('success-screen')).toBeVisible();
    await page.getByTestId('success-done').click();
    await expect(karthik.ticketCard(id)).toHaveAttribute('data-status', 'IN_REVIEW');
  });

  await test.step('the reviewer sees the earlier decision and approves', async () => {
    await reviewer.openReview(id);
    await expect(reviewer.page.getByTestId('review-evidence')).toContainText('Previous decision');
    await expect(reviewer.page.getByTestId('review-evidence')).toContainText(note);
    await reviewer.approveReview(id);
  });

  await test.step('the ticket moves to the closed tab on the phone', async () => {
    await expect(karthik.ticketCard(id)).toBeHidden();
    await page.getByTestId('tab-closed').click();
    await expect(karthik.ticketCard(id)).toHaveAttribute('data-status', 'CLOSED');
  });
});
