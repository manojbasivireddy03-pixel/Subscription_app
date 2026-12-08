import { completeImei, DEVICES, TECHNICIANS } from '../support/env';
import { expect, test } from '../support/fixtures';

const count = (label: string | null): number => Number(/\((\d+)\)/.exec(label ?? '')?.[1] ?? NaN);

test.describe('inventory', () => {
  test('an admin receives counted SIM stock with a clear purchase total', async ({
    openConsole,
  }) => {
    const modelName = `E2E data SIM ${Date.now()}`;
    const admin = await openConsole('admin');
    const page = admin.page;

    await admin.nav('inventory').click();
    await page.getByTestId('receive-stock').click();
    await page.getByRole('button', { name: 'SIM card', exact: true }).click();
    await page.getByRole('button', { name: 'Add new', exact: true }).click();
    await page.getByLabel('Item name').fill(modelName);
    await page.getByTestId('model-save').click();
    await expect(admin.toast('success').last()).toHaveText(
      `${modelName} added to the item catalogue.`,
    );

    await page.getByTestId('receive-quantity').fill('10');
    await page.getByLabel('Supplier').fill('E2E supplier');
    await page.getByTestId('purchase-price').fill('199');
    await page.getByLabel('Selling price per unit (₹)').fill('299');
    await expect(page.getByTestId('receive-stock-dialog')).toContainText('₹2,348');
    await page.getByTestId('receive-save').click();
    await expect(admin.toast('success').last()).toContainText('10 units received into stock');

    await page.getByTestId('inventory-tab-catalog').click();
    await page.getByTestId('inventory-search').fill(modelName);
    await expect(page.getByTestId('item-models-table')).toContainText(modelName);
    await expect(page.getByTestId('item-models-table')).toContainText('Quantity');
  });

  test('a technician claims a warehouse device, reports it lost, marks it found', async ({
    openPhone,
  }) => {
    const karthik = await openPhone('karthik');
    const page = karthik.page;
    const heldTab = page.getByTestId('inventory-tab-held');
    const lostTab = page.getByTestId('inventory-tab-lost');
    const row = page.getByTestId(`device-row-${DEVICES.warehouseAis}`);
    const input = page.getByTestId('add-device-input');

    await karthik.openTab('inventory');
    await expect(heldTab).toHaveText(/^My inventory \(\d+\)$/);
    await expect(lostTab).toHaveText('Lost (0)');
    const heldBefore = count(await heldTab.textContent());
    await expect(row).toHaveCount(0);

    await test.step('an unknown or unavailable device is refused in plain words', async () => {
      await page.getByTestId('inventory-add').click();
      await input.fill('ZZ-000999');
      await page.getByTestId('add-device-submit').click();
      await expect(page.getByTestId('add-device-sheet')).toContainText(
        'We could not find this device in stock. Check the number against the label.',
      );
      // Held by another technician.
      await input.fill(DEVICES.arunNonAis);
      await page.getByTestId('add-device-submit').click();
      await expect(page.getByTestId('add-device-sheet')).toContainText(
        'This device cannot be added. It is held by another technician',
      );
    });

    await test.step('a warehouse device moves into my inventory', async () => {
      await input.fill(DEVICES.warehouseAis);
      await page.getByTestId('add-device-submit').click();
      await expect(karthik.toast('success')).toHaveText('AIS device added to your inventory');
      await expect(page.getByTestId('add-device-sheet')).toBeHidden();
      await expect(row).toBeVisible();
      await expect(heldTab).toHaveText(`My inventory (${heldBefore + 1})`);
    });

    await test.step('reported lost, it moves to the Lost tab', async () => {
      await row.click();
      await page.getByTestId('device-report-lost').click();
      await expect(karthik.toast('success')).toHaveText('Device reported as lost');
      await expect(row).toHaveCount(0);
      await expect(heldTab).toHaveText(`My inventory (${heldBefore})`);
      await expect(lostTab).toHaveText('Lost (1)');
      await lostTab.click();
      await expect(row).toBeVisible();
    });

    await test.step('marked found, it is back in my inventory', async () => {
      await row.click();
      await page.getByTestId('device-mark-found').click();
      await expect(karthik.toast('success')).toHaveText('Device moved back to your inventory');
      await expect(page.getByTestId('inventory-empty')).toHaveText('No GPS in this group');
      await expect(lostTab).toHaveText('Lost (0)');
      await heldTab.click();
      await expect(row).toBeVisible();
      await expect(heldTab).toHaveText(`My inventory (${heldBefore + 1})`);
    });
  });

  test('an admin receives a device and issues it; the technician sees it arrive', async ({
    openPhone,
    openConsole,
  }) => {
    const imei = completeImei(String(Date.now()).slice(-14).padStart(14, '0'));
    const modelName = `E2E AIS 4G tracker ${Date.now()}`;
    const karthik = await openPhone('karthik');
    const admin = await openConsole('admin');
    const page = admin.page;
    const phoneRow = karthik.page.getByTestId(`device-row-${imei}`);

    await karthik.openTab('inventory');
    await expect(karthik.page.getByTestId('inventory-list')).toBeVisible();
    await expect(phoneRow).toHaveCount(0);

    await test.step('the admin adds a tracker to warehouse stock', async () => {
      await admin.nav('inventory').click();
      await test.step('inventory data scrolls without moving the sidebar', async () => {
        const dataPane = page
          .getByTestId('inventory-page')
          .locator('div[class~="overflow-y-auto"]')
          .first();
        await dataPane.evaluate((element) => {
          (element as HTMLElement).scrollTop = 500;
        });
        await expect
          .poll(() => dataPane.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect
          .poll(() =>
            page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
          )
          .toBeLessThanOrEqual(0);
        expect(
          await page.locator('aside').evaluate((element) => element.getBoundingClientRect().top),
        ).toBe(0);
        await dataPane.evaluate((element) => {
          (element as HTMLElement).scrollTop = 0;
        });
      });
      await page.getByTestId('receive-stock').click();
      await page.getByRole('button', { name: 'Add new' }).click();
      await page.getByLabel('Item name').fill(modelName);
      await page.getByTestId('item-model-dialog').getByLabel('Device type').selectOption('AIS_4G');
      await page.getByTestId('model-save').click();
      await expect(admin.toast('success').last()).toHaveText(
        `${modelName} added to the item catalogue.`,
      );
      await page.getByTestId('receive-identifier-0').fill('12345');
      await page.getByTestId('receive-save').click();
      await expect(page.getByTestId('receive-stock-dialog')).toContainText(
        'Enter a valid IMEI or serial number',
      );
      await page.getByTestId('receive-identifier-0').fill(imei);
      await page.getByLabel('SIM number, device 1').fill('5755300009001');
      await page.getByTestId('receive-save').click();
      await expect(admin.toast('success').last()).toContainText(
        '1 unit received into stock (receipt #',
      );

      await page.getByTestId('inventory-tab-devices').click();
      await page.getByTestId('inventory-search').fill(imei);
      await expect(admin.deviceRow(imei)).toHaveAttribute('data-status', 'IN_STOCK');
      await expect(admin.deviceRow(imei)).toContainText('AIS-4G');
    });

    await test.step('issued to a technician, it shows up on their phone without a reload', async () => {
      await page.getByTestId(`device-issue-${imei}`).click();
      const select = page.getByTestId('issue-technician');
      const option = select.locator('option', { hasText: TECHNICIANS.karthik.name });
      await select.selectOption((await option.getAttribute('value')) ?? '');
      await page.getByTestId('issue-confirm').click();
      await expect(admin.toast('success').last()).toHaveText(
        `${imei} issued to ${TECHNICIANS.karthik.name}.`,
      );
      await expect(admin.deviceRow(imei)).toHaveAttribute('data-status', 'WITH_TECHNICIAN');
      await expect(admin.deviceRow(imei)).toContainText(TECHNICIANS.karthik.name);

      await expect(phoneRow).toBeVisible();
      await expect(phoneRow).toContainText('AIS-4G');
      await expect(phoneRow).toContainText('5755300009001');
    });

    await test.step('returned to stock, it leaves their phone again', async () => {
      await page.getByTestId(`device-return-${imei}`).click();
      await page.getByTestId('return-confirm').click();
      await expect(admin.toast('success').last()).toHaveText(`${imei} returned to stock.`);
      await expect(admin.deviceRow(imei)).toHaveAttribute('data-status', 'IN_STOCK');
      await expect(phoneRow).toHaveCount(0);
    });
  });
});
