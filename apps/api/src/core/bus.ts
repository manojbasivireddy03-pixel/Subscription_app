import type { RealtimeEvent, Role } from '@fsm/contract';

/** Who should receive an event: specific users, everyone holding a role, or both. */
export interface Audience {
  userIds?: readonly string[];
  roles?: readonly Role[];
}

export interface Subscriber {
  userId: string;
  role: Role;
}

export type EventListener = (event: RealtimeEvent) => void;

/**
 * Fan-out of realtime events to connected clients. In-process today; with more than one API
 * instance, implement this over Postgres LISTEN/NOTIFY or Redis pub/sub.
 */
export interface EventBus {
  publish(audience: Audience, event: RealtimeEvent): void;
  subscribe(subscriber: Subscriber, listener: EventListener): () => void;
}

export function audienceIncludes(audience: Audience, subscriber: Subscriber): boolean {
  return (
    (audience.userIds?.includes(subscriber.userId) ?? false) ||
    (audience.roles?.includes(subscriber.role) ?? false)
  );
}

export class InProcessEventBus implements EventBus {
  private readonly subscriptions = new Set<{ subscriber: Subscriber; listener: EventListener }>();

  publish(audience: Audience, event: RealtimeEvent): void {
    for (const { subscriber, listener } of this.subscriptions) {
      if (!audienceIncludes(audience, subscriber)) continue;
      try {
        listener(event);
      } catch {
        // One broken connection must not stop delivery to the others.
      }
    }
  }

  subscribe(subscriber: Subscriber, listener: EventListener): () => void {
    const subscription = { subscriber, listener };
    this.subscriptions.add(subscription);
    return () => {
      this.subscriptions.delete(subscription);
    };
  }

  get subscriberCount(): number {
    return this.subscriptions.size;
  }
}

/** Collects events during a database transaction so they go out only after it commits. */
export class BufferedEventBus implements EventBus {
  private readonly pending: Array<{ audience: Audience; event: RealtimeEvent }> = [];

  constructor(private readonly target: EventBus) {}

  publish(audience: Audience, event: RealtimeEvent): void {
    this.pending.push({ audience, event });
  }

  subscribe(subscriber: Subscriber, listener: EventListener): () => void {
    return this.target.subscribe(subscriber, listener);
  }

  flush(): void {
    for (const { audience, event } of this.pending.splice(0)) this.target.publish(audience, event);
  }
}
