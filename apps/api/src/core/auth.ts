import type { Role, RouteAuth } from '@fsm/contract';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client';
import { users, type UserRow } from '../db/schema';
import { forbidden, unauthenticated } from './errors';

/** What a session token carries. */
export interface TokenPayload {
  sub: string;
  role: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: TokenPayload;
    user: TokenPayload;
  }
}

/** The signed-in user a service acts on behalf of. */
export type Actor = Pick<UserRow, 'id' | 'role' | 'name' | 'city'>;

export const isStaff = (actor: Pick<Actor, 'role'>): boolean => actor.role !== 'TECHNICIAN';

async function findActiveUser(db: Db, id: string): Promise<UserRow | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id), eq(users.active, true)))
    .limit(1);
  return user ?? null;
}

/** A verified sign-in: who it is, and when the token that proved it runs out. */
export interface Session {
  user: UserRow;
  /** Null for a token issued without an expiry. */
  expiresAt: Date | null;
}

/** Verify the bearer token and load its user. A deactivated user is signed out everywhere. */
export async function authenticateSession(db: Db, request: FastifyRequest): Promise<Session> {
  let payload: TokenPayload & { exp?: number };
  try {
    payload = await request.jwtVerify<TokenPayload & { exp?: number }>();
  } catch {
    throw unauthenticated('Your session has ended. Sign in again.');
  }
  const user = await findActiveUser(db, payload.sub);
  if (!user) throw unauthenticated('Your session has ended. Sign in again.');
  return { user, expiresAt: payload.exp === undefined ? null : new Date(payload.exp * 1000) };
}

export async function authenticate(db: Db, request: FastifyRequest): Promise<UserRow> {
  return (await authenticateSession(db, request)).user;
}

/**
 * For a connection that stays open after the request that authenticated it: is the token
 * still within its life, and the user still active? Token expiry is wall-clock time, as it
 * is when the token is verified.
 */
export async function isStillSignedIn(db: Db, session: Session): Promise<boolean> {
  if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) return false;
  return (await findActiveUser(db, session.user.id)) !== null;
}

/** Enforce a route's `auth` field from the contract. */
export function authorise(auth: RouteAuth, user: Pick<UserRow, 'role'>): void {
  if (auth === 'public' || auth === 'any') return;
  if (!auth.includes(user.role)) throw forbidden('Your role is not allowed to do this');
}
