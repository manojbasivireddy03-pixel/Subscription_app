import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_PERMISSION_SCOPES,
  type PermissionScope,
  type Role,
} from '@fsm/contract';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { rolePermissions } from '../db/schema';
import { forbidden } from './errors';

export async function getRolePermissions(db: Db, role: Role): Promise<PermissionScope[]> {
  const rows = await db
    .select({ scope: rolePermissions.scope, enabled: rolePermissions.enabled })
    .from(rolePermissions)
    .where(eq(rolePermissions.role, role));
  const overrides = new Map(rows.map((row) => [row.scope, row.enabled]));
  return ROLE_PERMISSION_SCOPES[role].filter(
    (scope) => overrides.get(scope) ?? DEFAULT_ROLE_PERMISSIONS[role].includes(scope),
  );
}

export async function requirePermission(db: Db, role: Role, scope: PermissionScope): Promise<void> {
  if (!(await getRolePermissions(db, role)).includes(scope)) {
    throw forbidden('Your role does not have permission to do this');
  }
}
