import { routes } from '@fsm/contract';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config';
import { users } from '../src/db/schema';
import { bootstrapAdmin } from '../src/modules/staff/service';
import { createTestApp, type TestApp } from './helpers/app';
import { addUser, createWorld, type World } from './helpers/world';

describe('staff accounts', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await createTestApp();
    w = await createWorld(t);
  });
  afterAll(() => t.close());

  const newStaff = { name: 'Divya Nair', email: 'divya@test.example', password: 'first-password' };

  it('lets an admin create an account that can sign in and change its own password', async () => {
    const created = await t.ok(routes.staff.create, w.admin.token, {
      body: { ...newStaff, name: '  Divya Nair ', email: ' Divya@Test.Example ', role: 'SALES' },
    });
    expect(created).toEqual({
      id: expect.any(String),
      role: 'SALES',
      name: 'Divya Nair',
      email: 'divya@test.example',
      phone: null,
      city: null,
      active: true,
      isOnline: false,
      createdAt: t.clock.now().toISOString(),
    });

    const session = await t.ok(routes.auth.login, null, {
      body: { email: newStaff.email, password: newStaff.password },
    });
    expect(session.user).toMatchObject({ id: created.id, role: 'SALES', name: 'Divya Nair' });
    // The new account has its role's rights and no more.
    await t.ok(routes.tickets.list, session.token);
    expect((await t.fail(routes.staff.list, session.token)).code).toBe('FORBIDDEN');

    await t.ok(routes.auth.changePassword, session.token, {
      body: { currentPassword: newStaff.password, newPassword: 'my-own-password' },
    });
    const old = await t.fail(routes.auth.login, null, {
      body: { email: newStaff.email, password: newStaff.password },
    });
    expect(old.code).toBe('INVALID_CREDENTIALS');
    await t.ok(routes.auth.login, null, {
      body: { email: newStaff.email, password: 'my-own-password' },
    });
  });

  it('never stores or returns the password itself', async () => {
    const created = await t.ok(routes.staff.create, w.admin.token, {
      body: { ...newStaff, email: 'hashed@test.example', role: 'SALES' },
    });
    expect(JSON.stringify(created)).not.toContain('password');
    const [row] = await t.ctx.db.select().from(users).where(eq(users.id, created.id));
    expect(row?.passwordHash).not.toContain(newStaff.password);
    expect(await bcrypt.compare(newStaff.password, row?.passwordHash ?? '')).toBe(true);
    const list = await t.app.inject({
      method: 'GET',
      url: '/api/v1/staff',
      headers: { authorization: `Bearer ${w.admin.token}` },
    });
    expect(list.body).not.toMatch(/password|\$2[aby]\$/i);
  });

  it('answers a duplicate email with a field error, however it is typed', async () => {
    await t.ok(routes.staff.create, w.admin.token, {
      body: { ...newStaff, email: 'twice@test.example', role: 'SALES' },
    });
    const duplicate = await t.fail(routes.staff.create, w.admin.token, {
      body: { ...newStaff, name: 'Someone Else', email: 'TWICE@test.example', role: 'ADMIN' },
    });
    expect(duplicate).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(duplicate.details.fieldErrors).toEqual({
      email: ['A user with this email already exists'],
    });
  });

  it('validates name, email, role and the initial password', async () => {
    const create = (body: object) =>
      t.fail(routes.staff.create, w.admin.token, {
        body: { ...newStaff, email: 'valid@test.example', role: 'SALES', ...body } as never,
      });
    expect((await create({ name: 'X' })).details.fieldErrors).toHaveProperty('name');
    expect((await create({ email: 'nope' })).details.fieldErrors).toHaveProperty('email');
    expect((await create({ role: 'TECHNICIAN' })).details.fieldErrors).toHaveProperty('role');
    expect((await create({ role: 'IOT_REVIEWER' })).details.fieldErrors).toHaveProperty('role');
    const short = await create({ password: 'too short' });
    expect(short.details.fieldErrors).toEqual({ password: ['Use at least 10 characters'] });
  });

  it('lists all staff and technicians, including blocked accounts, by name', async () => {
    await addUser(t, {
      role: 'SALES',
      name: 'Aaron Left',
      email: 'gone@test.example',
      active: false,
    });
    const { items } = await t.ok(routes.staff.list, w.admin.token);
    expect(items.map((item) => item.name)).toEqual([...items.map((item) => item.name)].sort());
    expect(items.map((item) => item.email)).toEqual(
      expect.arrayContaining(['admin@test.example', 'sales@test.example']),
    );
    expect(items.some((item) => item.role === 'TECHNICIAN')).toBe(true);
    expect(items.find((item) => item.email === 'gone@test.example')).toMatchObject({
      role: 'SALES',
      active: false,
    });
    expect(items.find((item) => item.id === w.admin.id)).toEqual({
      id: w.admin.id,
      role: 'ADMIN',
      name: 'Admin Person',
      email: 'admin@test.example',
      phone: null,
      city: null,
      active: true,
      isOnline: false,
      createdAt: expect.any(String),
    });
  });

  it('edits staff identity and sign-in state without allowing self-lockout', async () => {
    const target = await addUser(t, {
      role: 'SALES',
      name: 'Edit Target',
      email: 'edit-target@test.example',
    });
    const updated = await t.ok(routes.staff.update, w.admin.token, {
      params: { id: target.id },
      body: { name: 'Sales Lead', role: 'ADMIN', active: false },
    });
    expect(updated).toMatchObject({
      id: target.id,
      name: 'Sales Lead',
      role: 'ADMIN',
      active: false,
    });

    const selfBlock = await t.fail(routes.staff.update, w.admin.token, {
      params: { id: w.admin.id },
      body: { active: false },
    });
    expect(selfBlock).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: { fieldErrors: { active: expect.any(Array) } },
    });
  });

  it('persists role permissions and enforces them in API requests', async () => {
    const salesUser = await addUser(t, {
      role: 'SALES',
      name: 'Permission Test Sales',
      email: 'permission-sales@test.example',
    });
    const { items } = await t.ok(routes.staff.permissions, w.admin.token);
    const sales = items.find((item) => item.role === 'SALES');
    // Sales record sales; raising tickets and choosing technicians is not theirs to grant.
    expect(sales?.permissions).not.toContain('tickets.create');
    expect(sales?.permissions).not.toContain('tickets.dispatch');
    expect(sales?.permissions).toContain('sales.manage');
    expect(sales?.permissions).toContain('tickets.view');

    const permissions = (sales?.permissions ?? []).filter((scope) => scope !== 'sales.manage');
    const saved = await t.ok(routes.staff.updatePermissions, w.admin.token, {
      params: { role: 'SALES' },
      body: { permissions },
    });
    expect(saved.permissions).not.toContain('sales.manage');
    expect((await t.ok(routes.auth.me, salesUser.token)).permissions).not.toContain('sales.manage');
    expect((await t.fail(routes.sales.create, salesUser.token)).code).toBe('FORBIDDEN');
    const ceiling = await t.fail(routes.staff.updatePermissions, w.admin.token, {
      params: { role: 'SALES' },
      body: { permissions: [...permissions, 'tickets.dispatch'] },
    });
    expect(ceiling.details.fieldErrors).toHaveProperty('permissions');
    await t.ok(routes.tickets.list, salesUser.token);

    const adminPermissions = items.find((item) => item.role === 'ADMIN')?.permissions ?? [];
    const lockout = await t.fail(routes.staff.updatePermissions, w.admin.token, {
      params: { role: 'ADMIN' },
      body: { permissions: adminPermissions.filter((scope) => scope !== 'staff.manage') },
    });
    expect(lockout.details.fieldErrors).toHaveProperty('permissions');

    const unsupported = await t.fail(routes.staff.updatePermissions, w.admin.token, {
      params: { role: 'SALES' },
      body: { permissions: [...permissions, 'staff.manage'] },
    });
    expect(unsupported.details.fieldErrors).toHaveProperty('permissions');

    const missingRead = await t.fail(routes.staff.updatePermissions, w.admin.token, {
      params: { role: 'SALES' },
      body: { permissions: (sales?.permissions ?? []).filter((scope) => scope !== 'sales.view') },
    });
    expect(missingRead.details.fieldErrors).toHaveProperty('permissions');
  });

  it('is for admins only', async () => {
    const body = { ...newStaff, email: 'sneaky@test.example', role: 'ADMIN' as const };
    for (const who of [w.sales, w.techA]) {
      expect((await t.fail(routes.staff.list, who.token)).code).toBe('FORBIDDEN');
      expect((await t.fail(routes.staff.create, who.token, { body })).code).toBe('FORBIDDEN');
    }
    expect((await t.fail(routes.staff.list, null)).status).toBe(401);
    expect(await t.ctx.db.select().from(users).where(eq(users.email, body.email))).toEqual([]);
  });
});

describe('first admin', () => {
  const BOOTSTRAP = {
    BOOTSTRAP_ADMIN_EMAIL: 'owner@test.example',
    BOOTSTRAP_ADMIN_PASSWORD: 'a-strong-first-password',
  };

  it('is created at boot from the environment when the database has no admin', async () => {
    const t = await createTestApp({ env: BOOTSTRAP });
    try {
      expect(await bootstrapAdmin(t.ctx)).toBe('CREATED');
      const session = await t.ok(routes.auth.login, null, {
        body: {
          email: BOOTSTRAP.BOOTSTRAP_ADMIN_EMAIL,
          password: BOOTSTRAP.BOOTSTRAP_ADMIN_PASSWORD,
        },
      });
      expect(session.user).toMatchObject({ role: 'ADMIN', email: 'owner@test.example' });
      // That admin can now create everyone else.
      await t.ok(routes.staff.create, session.token, {
        body: {
          name: 'First Hire',
          email: 'hire@test.example',
          role: 'SALES',
          password: 'initial-password',
        },
      });

      // A second boot, or a changed password in the environment, changes nothing.
      expect(await bootstrapAdmin(t.ctx)).toBe('ADMIN_EXISTS');
      const changed = {
        ...t.ctx,
        config: parseConfig({ ...BOOTSTRAP, BOOTSTRAP_ADMIN_PASSWORD: 'another-password' }),
      };
      expect(await bootstrapAdmin(changed)).toBe('ADMIN_EXISTS');
      expect((await t.ok(routes.staff.list, session.token)).items).toHaveLength(2);
      await t.ok(routes.auth.login, null, {
        body: {
          email: BOOTSTRAP.BOOTSTRAP_ADMIN_EMAIL,
          password: BOOTSTRAP.BOOTSTRAP_ADMIN_PASSWORD,
        },
      });
    } finally {
      await t.close();
    }
  });

  it('does nothing when an admin already exists, or when it is not configured', async () => {
    const t = await createTestApp({ env: BOOTSTRAP });
    const plain = await createTestApp();
    try {
      await createWorld(t);
      expect(await bootstrapAdmin(t.ctx)).toBe('ADMIN_EXISTS');
      expect(
        await t.ctx.db.select().from(users).where(eq(users.email, 'owner@test.example')),
      ).toEqual([]);

      expect(await bootstrapAdmin(plain.ctx)).toBe('NOT_CONFIGURED');
      expect(await plain.ctx.db.select().from(users)).toEqual([]);
    } finally {
      await t.close();
      await plain.close();
    }
  });

  it('does not take over an account that already uses the email', async () => {
    const t = await createTestApp({ env: BOOTSTRAP });
    try {
      await addUser(t, { role: 'SALES', name: 'Already Here', email: 'owner@test.example' });
      expect(await bootstrapAdmin(t.ctx)).toBe('EMAIL_TAKEN');
      const [row] = await t.ctx.db
        .select()
        .from(users)
        .where(eq(users.email, 'owner@test.example'));
      expect(row).toMatchObject({ role: 'SALES', name: 'Already Here', passwordHash: null });
    } finally {
      await t.close();
    }
  });
});
