import { SEEDED } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * The seeded service job where the technician replaced the tracker. Approving it must put
 * the new tracker on the vehicle and write the old one off as faulty.
 */
test('approving a replacement installs the new tracker and marks the old one faulty', async ({
  openConsole,
}) => {
  const { id, vehicle, removedTracker, fittedTracker } = SEEDED.inReviewService;
  const reviewer = await openConsole('admin');
  const page = reviewer.page;

  await reviewer.searchInventory(removedTracker);
  await expect(reviewer.deviceRow(removedTracker)).toHaveAttribute('data-status', 'INSTALLED');

  await reviewer.openReview(id);
  const evidence = page.getByTestId('evidence-SERVICE');
  await expect(evidence).toContainText('Replaced device');
  await expect(evidence).toContainText(fittedTracker);
  await reviewer.approveReview(id);

  await reviewer.searchInventory(removedTracker);
  await expect(reviewer.deviceRow(removedTracker)).toHaveAttribute('data-status', 'FAULTY');
  await expect(reviewer.deviceRow(removedTracker)).toContainText('Faulty');

  await page.getByTestId('inventory-search').fill(fittedTracker);
  await expect(reviewer.deviceRow(fittedTracker)).toHaveAttribute('data-status', 'INSTALLED');
  await expect(reviewer.deviceRow(fittedTracker)).toContainText(vehicle);
});
