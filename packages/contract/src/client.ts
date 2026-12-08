import type { z } from 'zod';
import type { PhotoSlot, StepKey, WorkflowKey } from './enums';
import { ApiError, ErrorBody } from './errors';
import { RealtimeEvent } from './events';
import { API_PREFIX, RAW_PATHS, type RouteDef, routes } from './routes';
import { Photo, type TicketDetail } from './schemas';
import type { StepInput } from './workflows';

/* ------------------------------ type plumbing ------------------------------ */

type Has<T> = [NonNullable<T>] extends [never] ? false : true;
type In<T> = NonNullable<T> extends z.ZodTypeAny ? z.input<NonNullable<T>> : never;

/** What a caller passes for a route: `{ params?, query?, body? }` typed from its schemas. */
export type RouteInput<R extends RouteDef> = (Has<R['params']> extends true
  ? { params: In<R['params']> }
  : { params?: never }) &
  (Has<R['query']> extends true ? { query?: In<R['query']> } : { query?: never }) &
  (Has<R['body']> extends true ? { body: In<R['body']> } : { body?: never });

/** What a route resolves to. */
export type RouteOutput<R extends RouteDef> = z.output<R['response']>;

type NeedsInput<R extends RouteDef> =
  Has<R['params']> extends true ? true : Has<R['body']> extends true ? true : false;

type CallArgs<R extends RouteDef> =
  NeedsInput<R> extends true ? [input: RouteInput<R>] : [input?: RouteInput<R>];

/* --------------------------------- options --------------------------------- */

export interface ApiClientOptions {
  /** API origin, e.g. "https://api.example.com". Empty string means same origin. */
  baseUrl?: string;
  /** Returns the bearer token, or null when signed out. */
  getToken: () => string | null;
  /** Called on any 401 so the app can clear the session and show the login screen. */
  onUnauthorized?: () => void;
  /** Parse every response with its zod schema. Useful in development and tests. */
  validateResponses?: boolean;
  fetch?: typeof fetch;
}

export type StreamStatus = 'connecting' | 'open' | 'closed';

export type ApiClient = ReturnType<typeof createApiClient>;

/* --------------------------------- helpers --------------------------------- */

export function buildPath(path: string, params?: Record<string, unknown>): string {
  return path.replace(/:([A-Za-z]+)/g, (_, key: string) => {
    const value = params?.[key];
    if (value === undefined || value === null) throw new Error(`Missing path param "${key}"`);
    return encodeURIComponent(String(value));
  });
}

export function buildQuery(query?: Record<string, unknown>): string {
  if (!query) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/* ---------------------------------- client --------------------------------- */

export function createApiClient(options: ApiClientOptions) {
  const doFetch: typeof fetch = options.fetch ?? ((...args) => fetch(...args));
  const base = `${options.baseUrl ?? ''}${API_PREFIX}`;

  function authHeaders(): Record<string, string> {
    const token = options.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async function toError(res: Response): Promise<ApiError> {
    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      /* non-JSON error body */
    }
    const parsed = ErrorBody.safeParse(payload);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      return new ApiError(res.status, code, message, details);
    }
    return new ApiError(res.status, 'INTERNAL', `Request failed (${res.status})`);
  }

  async function send(
    method: string,
    url: string,
    body?: BodyInit,
    json = false,
  ): Promise<unknown> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        headers: { ...authHeaders(), ...(json ? { 'Content-Type': 'application/json' } : {}) },
        body,
      });
    } catch {
      throw new ApiError(0, 'INTERNAL', 'No connection. Check your network and try again.');
    }
    if (!res.ok) {
      const error = await toError(res);
      // A wrong password is a 401 too, and says nothing about the session: only a refused
      // token ends it.
      if (res.status === 401 && error.code !== 'INVALID_CREDENTIALS') options.onUnauthorized?.();
      throw error;
    }
    if (res.status === 204) return undefined;
    return res.json();
  }

  /** Call any route from the table with typed input and output. */
  async function call<R extends RouteDef>(route: R, ...args: CallArgs<R>): Promise<RouteOutput<R>> {
    const input = (args[0] ?? {}) as {
      params?: Record<string, unknown>;
      query?: Record<string, unknown>;
      body?: unknown;
    };
    const url = `${base}${buildPath(route.path, input.params)}${buildQuery(input.query)}`;
    const hasBody = route.body !== undefined && route.method !== 'GET';
    const data = await send(
      route.method,
      url,
      hasBody ? JSON.stringify(input.body ?? {}) : undefined,
      hasBody,
    );
    return (options.validateResponses ? route.response.parse(data) : data) as RouteOutput<R>;
  }

  /** Complete a workflow step with input typed for that step. */
  function completeStep<K extends StepKey>(
    ticketId: number,
    workflow: WorkflowKey,
    step: K,
    input: StepInput<K>,
  ): Promise<TicketDetail> {
    return call(routes.tickets.completeStep, {
      params: { id: ticketId, workflow, step },
      body: input,
    });
  }

  /** Upload one installation photo. Compress on the client before calling. */
  async function uploadPhoto(
    ticketId: number,
    input: { workflow: WorkflowKey; slot: PhotoSlot; file: Blob; filename?: string },
  ): Promise<Photo> {
    const form = new FormData();
    // Fields first: the server reads them before it streams the file.
    form.append('workflow', input.workflow);
    form.append('slot', input.slot);
    form.append('file', input.file, input.filename ?? `${input.slot.toLowerCase()}.jpg`);
    const data = await send('POST', `${base}${RAW_PATHS.uploadPhoto(ticketId)}`, form);
    return options.validateResponses ? Photo.parse(data) : (data as Photo);
  }

  /** Absolute URL for a relative API path such as a photo's signed `url`. */
  function absoluteUrl(pathOrUrl: string): string {
    if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
    return `${options.baseUrl ?? ''}${pathOrUrl}`;
  }

  /**
   * Open the realtime stream. Reconnects with backoff until the returned
   * function is called. Uses fetch streaming so the bearer token travels in a
   * header rather than the URL.
   */
  function subscribe(
    onEvent: (event: RealtimeEvent) => void,
    onStatus?: (status: StreamStatus) => void,
  ): () => void {
    let stopped = false;
    let controller: AbortController | null = null;
    let attempt = 0;

    const handleFrame = (frame: string) => {
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) return;
      try {
        const parsed = RealtimeEvent.safeParse(JSON.parse(data));
        if (parsed.success) onEvent(parsed.data);
      } catch {
        /* ignore malformed frames */
      }
    };

    const run = async () => {
      while (!stopped) {
        if (!options.getToken()) {
          await sleep(1000);
          continue;
        }
        onStatus?.('connecting');
        controller = new AbortController();
        try {
          const res = await doFetch(`${base}${RAW_PATHS.events}`, {
            headers: { ...authHeaders(), Accept: 'text/event-stream' },
            signal: controller.signal,
          });
          if (res.status === 401) {
            options.onUnauthorized?.();
            break;
          }
          if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);
          attempt = 0;
          onStatus?.('open');
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
            let split = buffer.indexOf('\n\n');
            while (split !== -1) {
              handleFrame(buffer.slice(0, split));
              buffer = buffer.slice(split + 2);
              split = buffer.indexOf('\n\n');
            }
          }
        } catch {
          /* aborted or network error: fall through to reconnect */
        }
        if (stopped) break;
        attempt += 1;
        await sleep(Math.min(15_000, 500 * 2 ** Math.min(attempt, 5)));
      }
      onStatus?.('closed');
    };

    void run();
    return () => {
      stopped = true;
      controller?.abort();
    };
  }

  return { call, completeStep, uploadPhoto, absoluteUrl, subscribe, routes };
}
