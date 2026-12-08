import type { ServerResponse } from 'node:http';
import { API_PREFIX, RAW_PATHS, type PermissionScope, type RealtimeEvent } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { authenticateSession, isStillSignedIn, type Session } from '../../core/auth';
import { getRolePermissions } from '../../core/role-permissions';

export const DEFAULT_HEARTBEAT_MS = 25_000;
/** A client that has stopped reading is cut off once this much is waiting to be sent to it. */
export const MAX_BUFFERED_BYTES = 1024 * 1024;
/** Open streams one user may hold: a few tabs and a phone. Opening one more closes the oldest. */
export const MAX_STREAMS_PER_USER = 5;

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // Tells nginx-style proxies not to buffer the stream.
  'X-Accel-Buffering': 'no',
};

/** One SSE frame, exactly as the contract's client parses it. */
export function sseFrame(event: RealtimeEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** The open streams, oldest first per user. */
class OpenStreams {
  private readonly byUser = new Map<string, ServerResponse[]>();

  /** Register a stream, ending the user's oldest ones to stay within the cap. */
  add(userId: string, stream: ServerResponse): void {
    const streams = this.byUser.get(userId) ?? [];
    while (streams.length >= MAX_STREAMS_PER_USER) streams.shift()?.end();
    streams.push(stream);
    this.byUser.set(userId, streams);
  }

  remove(userId: string, stream: ServerResponse): void {
    const remaining = (this.byUser.get(userId) ?? []).filter((open) => open !== stream);
    if (remaining.length > 0) this.byUser.set(userId, remaining);
    else this.byUser.delete(userId);
  }

  endAll(): void {
    for (const streams of this.byUser.values()) for (const stream of streams) stream.end();
  }
}

/**
 * Write a frame. A reader that keeps up never has much waiting; one that has stopped
 * reading makes every frame pile up in memory, so past the limit the connection is dropped
 * (not ended: ending would wait for the backlog to drain) and the client reconnects.
 */
function writeFrame(stream: ServerResponse, event: RealtimeEvent): void {
  if (stream.destroyed || stream.writableEnded) return;
  const keepingUp = stream.write(sseFrame(event));
  if (!keepingUp && stream.writableLength > MAX_BUFFERED_BYTES) stream.destroy();
}

function mayReceive(
  event: RealtimeEvent,
  role: Session['user']['role'],
  permissions: PermissionScope[],
): boolean {
  // Pings, and notifications, which are only ever addressed to the person they are for.
  if (event.type === 'ping' || event.type === 'notification.created') return true;
  const required =
    event.type === 'offer.created' || event.type === 'offer.closed'
      ? 'field.jobs'
      : event.type === 'ticket.updated'
        ? role === 'TECHNICIAN'
          ? 'field.jobs'
          : 'tickets.view'
        : event.type === 'inventory.changed'
          ? role === 'TECHNICIAN'
            ? 'field.inventory'
            : 'inventory.view'
          : 'tickets.review';
  return permissions.includes(required);
}

/**
 * `GET /events`: a server-sent-events stream, authenticated by bearer header.
 * Each connection subscribes to the bus as its user, gets a `ping` every 25 s so proxies
 * keep the stream open, and is unsubscribed the moment the client goes away. The sign-in is
 * checked again at every ping: a stream outlives neither its token nor its user's access.
 */
export function registerRealtimeRoutes(app: FastifyInstance, heartbeatMs: number): void {
  const ctx = app.ctx;
  const openStreams = new OpenStreams();

  // Open streams would otherwise keep `app.close()` waiting forever.
  app.addHook('preClose', async () => openStreams.endAll());

  /** End the stream unless its session still stands. A failed check counts as "no". */
  async function heartbeat(
    stream: ServerResponse,
    session: Session,
    permissions: PermissionScope[],
  ): Promise<void> {
    const stillAuthorized = await isStillSignedIn(ctx.db, session)
      .then(async (signedIn) => {
        if (!signedIn) return false;
        const current = await getRolePermissions(ctx.db, session.user.role);
        return (
          current.length === permissions.length &&
          current.every((scope) => permissions.includes(scope))
        );
      })
      .catch(() => false);
    if (stillAuthorized) writeFrame(stream, { type: 'ping' });
    else stream.end();
  }

  app.get(`${API_PREFIX}${RAW_PATHS.events}`, async (request, reply) => {
    const session = await authenticateSession(ctx.db, request);
    const { user } = session;
    const permissions = await getRolePermissions(ctx.db, user.role);

    reply.hijack();
    const stream = reply.raw;
    // Headers set by earlier hooks (CORS, security headers) are not sent automatically once hijacked.
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) stream.setHeader(name, value);
    }
    stream.writeHead(200, SSE_HEADERS);

    const send = (event: RealtimeEvent) => {
      if (mayReceive(event, user.role, permissions)) writeFrame(stream, event);
    };
    const unsubscribe = ctx.bus.subscribe({ userId: user.id, role: user.role }, send);
    const timer = setInterval(() => void heartbeat(stream, session, permissions), heartbeatMs);
    openStreams.add(user.id, stream);

    stream.on('close', () => {
      clearInterval(timer);
      unsubscribe();
      openStreams.remove(user.id, stream);
    });

    // A first frame right away tells the client (and any proxy) the stream is live.
    send({ type: 'ping' });
  });
}
