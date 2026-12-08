import {
  ROLE_PERMISSION_SCOPES,
  PERMISSION_REQUIREMENTS,
  Role,
  type CreateStaffBody,
  type PermissionScope,
  type RolePermissionSet,
  type StaffMember,
  UpdateStaffBody,
} from '@fsm/contract';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../core/context';
import { getRolePermissions } from '../../core/role-permissions';
import { fieldError, notFound } from '../../core/errors';
import { isUuid } from '../../core/ids';
import { type UserRow, rolePermissions, users } from '../../db/schema';
import { hashPassword } from '../auth/service';

type NewStaff = z.output<typeof CreateStaffBody>;
type StaffUpdate = z.output<typeof UpdateStaffBody>;

const BOOTSTRAP_ADMIN_NAME = 'Administrator';

function toStaffMember(row: UserRow): StaffMember {
  return {
    id: row.id,
    role: row.role,
    name: row.name,
    email: row.email,
    phone: row.phone,
    city: row.city,
    active: row.active,
    isOnline: row.isOnline,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Every account, including blocked staff and technicians. */
export async function listStaff(ctx: Ctx): Promise<{ items: StaffMember[] }> {
  const rows = await ctx.db.select().from(users).orderBy(asc(users.name), asc(users.email));
  return { items: rows.map(toStaffMember) };
}

async function insertStaff(ctx: Ctx, staff: NewStaff): Promise<UserRow | null> {
  const [created] = await ctx.db
    .insert(users)
    .values({
      role: staff.role,
      name: staff.name,
      email: staff.email,
      passwordHash: await hashPassword(staff.password),
      createdAt: ctx.clock.now(),
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  return created ?? null;
}

/** Give someone a console account. They sign in with the initial password and change it. */
export async function createStaff(ctx: Ctx, body: NewStaff): Promise<StaffMember> {
  const created = await insertStaff(ctx, body);
  if (!created) throw fieldError('email', 'A user with this email already exists');
  return toStaffMember(created);
}

export async function updateStaff(
  ctx: Ctx,
  id: string,
  body: StaffUpdate,
  actorId: string,
): Promise<StaffMember> {
  if (!isUuid(id)) throw notFound('No such staff account');
  const [before] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, id), ne(users.role, 'TECHNICIAN')))
    .limit(1);
  if (!before) throw notFound('No such staff account');

  if (
    before.id === actorId &&
    (body.active === false || (body.role !== undefined && body.role !== before.role))
  ) {
    throw fieldError(
      body.active === false ? 'active' : 'role',
      'You cannot change your own role or block your own account',
    );
  }

  if (body.email && body.email !== before.email) {
    const [existing] = await ctx.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, body.email), ne(users.id, id)))
      .limit(1);
    if (existing) throw fieldError('email', 'A user with this email already exists');
  }

  const nextRole = body.role ?? before.role;
  const nextActive = body.active ?? before.active;
  if (before.role === 'ADMIN' && (nextRole !== 'ADMIN' || !nextActive)) {
    const [otherAdmin] = await ctx.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.active, true), ne(users.id, id)))
      .limit(1);
    if (!otherAdmin) {
      throw fieldError(
        body.role !== undefined ? 'role' : 'active',
        'At least one active admin account must remain',
      );
    }
  }

  const [updated] = await ctx.db
    .update(users)
    .set({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.email !== undefined ? { email: body.email } : {}),
      ...(body.role !== undefined ? { role: body.role } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
    })
    .where(eq(users.id, id))
    .returning();
  if (!updated) throw notFound('No such staff account');
  return toStaffMember(updated);
}

export async function listRolePermissionSets(ctx: Ctx): Promise<{ items: RolePermissionSet[] }> {
  const items = await Promise.all(
    Role.options.map(async (role) => ({
      role,
      permissions: await getRolePermissions(ctx.db, role),
    })),
  );
  return { items };
}

export async function updateRolePermissions(
  ctx: Ctx,
  role: Role,
  selected: PermissionScope[],
): Promise<RolePermissionSet> {
  const supported = ROLE_PERMISSION_SCOPES[role];
  if (selected.some((scope) => !supported.includes(scope))) {
    throw fieldError(
      'permissions',
      'This role cannot be assigned one or more selected permissions',
    );
  }
  if (role === 'ADMIN' && !selected.includes('staff.manage')) {
    throw fieldError('permissions', 'Admin access to staff and permissions cannot be removed');
  }
  for (const scope of selected) {
    const missing = (PERMISSION_REQUIREMENTS[scope] ?? []).filter(
      (required) => !selected.includes(required),
    );
    if (missing.length > 0) {
      throw fieldError('permissions', `${scope} requires ${missing.join(', ')}`);
    }
  }

  await ctx.db.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.role, role));
    await tx.insert(rolePermissions).values(
      supported.map((scope) => ({
        role,
        scope,
        enabled: selected.includes(scope),
      })),
    );
  });

  return { role, permissions: selected };
}

export type BootstrapOutcome = 'CREATED' | 'ADMIN_EXISTS' | 'EMAIL_TAKEN' | 'NOT_CONFIGURED';

/**
 * A fresh production database has no accounts and no route creates the first one, so the
 * operator names it in the environment. Does nothing once any admin exists.
 */
export async function bootstrapAdmin(ctx: Ctx): Promise<BootstrapOutcome> {
  const wanted = ctx.config.bootstrapAdmin;
  if (!wanted) return 'NOT_CONFIGURED';
  const [admin] = await ctx.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'ADMIN'))
    .limit(1);
  if (admin) return 'ADMIN_EXISTS';

  const created = await insertStaff(ctx, {
    role: 'ADMIN',
    name: BOOTSTRAP_ADMIN_NAME,
    email: wanted.email,
    password: wanted.password,
  });
  return created ? 'CREATED' : 'EMAIL_TAKEN';
}
