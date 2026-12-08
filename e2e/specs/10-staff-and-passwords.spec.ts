import { STAFF } from '../support/env';
import { expect, test } from '../support/fixtures';

const NEW_HIRE = {
  name: 'Divya Nair',
  email: 'divya.nair@example.com',
  role: 'Sales',
  roleValue: 'SALES',
  password: 'welcome-to-sales',
} as const;
const OWN_PASSWORD = 'chosen-by-divya-1';

/**
 * Console accounts end to end: an admin creates one, its owner signs in with the initial
 * password and replaces it, and the initial password stops working.
 */
test('an admin adds a sales user, who signs in and changes their password', async ({
  openConsole,
}) => {
  const admin = await openConsole('admin');

  await test.step('the Staff page is for admins only', async () => {
    const sales = await openConsole('sales');
    await expect(sales.nav('technicians')).toBeVisible();
    await expect(sales.nav('staff')).toHaveCount(0);
    await sales.goto('/staff');
    await expect(sales.page.getByTestId('empty-state')).toContainText(
      'Staff accounts is not part of your role',
    );
    await expect(sales.page.getByTestId('staff-table')).toHaveCount(0);
  });

  await test.step('the admin sees the accounts that exist', async () => {
    await admin.nav('staff').click();
    const page = admin.page;
    await expect(page.getByTestId('page-description')).toContainText(
      '2 people can sign in to the console.',
    );
    await expect(page.locator('[data-testid^="staff-row-"][data-role="TECHNICIAN"]')).toHaveCount(
      4,
    );
    for (const account of Object.values(STAFF)) {
      await expect(admin.staffRow(account.email)).toContainText(account.name);
      await expect(admin.staffRow(account.email)).toContainText(account.role);
    }
    await expect(admin.staffRow(STAFF.admin.email)).toContainText('(you)');
    await expect(admin.staffRow(NEW_HIRE.email)).toHaveCount(0);

    await page.getByTestId('permission-role').selectOption('SALES');
    await expect(page.getByTestId('permission-sales.manage')).toBeChecked();
    await page.getByTestId('permission-sales.manage').uncheck();
    await page.getByTestId('save-role-permissions').click();
    await expect(admin.toast('success').last()).toHaveText('Sales permissions saved.');
    await page.getByTestId('permission-sales.manage').check();
    await page.getByTestId('save-role-permissions').click();
    await expect(admin.toast('success').last()).toHaveText('Sales permissions saved.');
  });

  await test.step('the dialog checks the details before and after sending them', async () => {
    const page = admin.page;
    await page.getByTestId('add-staff').click();
    await expect(page.getByTestId('staff-dialog')).toBeVisible();
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('error-name')).toHaveText('Name is required');
    await expect(page.getByTestId('error-email')).toHaveText('Work email is required');
    await expect(page.getByTestId('error-password')).toHaveText('Initial password is required');

    // An address that already has an account: the API's answer lands on the field.
    await page.getByTestId('staff-name').fill(NEW_HIRE.name);
    await page.getByTestId('staff-email').fill(STAFF.sales.email);
    await page.getByTestId('staff-password').fill('too short');
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('error-password')).toHaveText(
      'Initial password must be at least 10 characters',
    );
    await page.getByTestId('staff-password').fill(NEW_HIRE.password);
    await page.getByTestId('staff-submit').click();
    await expect(page.getByTestId('error-email')).toHaveText(
      'A user with this email already exists',
    );
    await expect(page.getByTestId('staff-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('staff-dialog')).toBeHidden();
  });

  await test.step('the admin adds a sales user', async () => {
    await admin.addStaff(NEW_HIRE);
    await expect(admin.toast('success').last()).toHaveText(
      `${NEW_HIRE.name} added. They can sign in to the console now.`,
    );
    await expect(admin.page.getByTestId('staff-dialog')).toBeHidden();
    const row = admin.staffRow(NEW_HIRE.email);
    await expect(row).toHaveAttribute('data-role', 'SALES');
    await expect(row).toContainText(NEW_HIRE.name);
    await expect(row).toContainText('Sales');
    await expect(admin.page.getByTestId('page-description')).toContainText(
      '3 people can sign in to the console.',
    );
  });

  const divya = await openConsole('sales', { signedOut: true });
  const page = divya.page;

  await test.step('the new user signs in with the initial password, as sales', async () => {
    await divya.goto('/');
    await divya.signInAs(NEW_HIRE);
    await expect(divya.nav('tickets')).toBeVisible();
    await expect(divya.nav('staff')).toHaveCount(0);
    await expect(divya.nav('reviews')).toHaveCount(0);
  });

  await test.step('a wrong current password changes nothing and keeps them signed in', async () => {
    await divya.changePassword('not-the-password', OWN_PASSWORD);
    await expect(page.getByTestId('error-currentPassword')).toHaveText(
      'This is not your current password',
    );
    await expect(page.getByTestId('password-dialog')).toBeVisible();
    await expect(page.getByTestId('current-user-name')).toHaveText(NEW_HIRE.name);
  });

  await test.step('the new password must be long enough and typed the same twice', async () => {
    await divya.changePassword(NEW_HIRE.password, 'too short');
    await expect(page.getByTestId('error-newPassword')).toHaveText(
      'New password must be at least 10 characters',
    );
    await divya.changePassword(NEW_HIRE.password, OWN_PASSWORD, `${OWN_PASSWORD}-typo`);
    await expect(page.getByTestId('error-confirmPassword')).toHaveText(
      'The two new passwords do not match',
    );
    await expect(page.getByTestId('password-dialog')).toBeVisible();
  });

  await test.step('they change their password and stay signed in', async () => {
    await divya.changePassword(NEW_HIRE.password, OWN_PASSWORD);
    await expect(divya.toast('success').last()).toHaveText(
      'Password changed. Use the new one next time you sign in.',
    );
    await expect(page.getByTestId('password-dialog')).toBeHidden();
    await expect(page.getByTestId('current-user-name')).toHaveText(NEW_HIRE.name);
    await divya.nav('tickets').click();
    await expect(page.getByTestId('tickets-table')).toBeVisible();
  });

  await test.step('the old password is refused; the new one signs in', async () => {
    await divya.signOut();
    await divya.submitLogin(NEW_HIRE.email, NEW_HIRE.password);
    await expect(page.getByTestId('login-error')).toHaveText('Email or password is not correct');
    await expect(page.getByTestId('current-user-name')).toHaveCount(0);

    await divya.signInAs({ ...NEW_HIRE, password: OWN_PASSWORD });
    await expect(divya.nav('tickets')).toBeVisible();
  });
});
