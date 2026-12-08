/**
 * Writes docs/04-api.md from the contract: the route table, the step inputs, the error
 * codes and the realtime events. Run with `npm run docs:api -w @fsm/api` after any change
 * to `packages/contract`.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as contract from '@fsm/contract';
import {
  allRoutes,
  API_PREFIX,
  ERROR_HTTP_STATUS,
  ErrorCode,
  RAW_PATHS,
  RealtimeEvent,
  type RealtimeEventType,
  type RouteAuth,
  type RouteDef,
  routes,
  RULES,
  STEP_INPUT,
  stepDefinition,
  StepKey,
} from '@fsm/contract';
import { format, resolveConfig } from 'prettier';
import { z } from 'zod';
import { REPO_ROOT } from '../src/paths';

const OUTPUT = path.join(REPO_ROOT, 'docs', '04-api.md');

/* ------------------------------ schema to text ------------------------------ */

/** Exported schemas by identity, so a route's `Session` prints as "Session", not its fields. */
const SCHEMA_NAMES = new Map<unknown, string>(
  Object.entries(contract)
    .filter(([, value]) => value instanceof z.ZodType)
    .map(([name, value]) => [value, name]),
);

function describeObject(schema: z.AnyZodObject): string {
  const fields = Object.entries(schema.shape as Record<string, z.ZodTypeAny>).map(
    ([key, field]) => `${key}${field.isOptional() ? '?' : ''}: ${describe(field)}`,
  );
  return fields.length > 0 ? `{ ${fields.join(', ')} }` : '{}';
}

/** A short TypeScript-like rendering of a zod schema, using contract names where they exist. */
function describe(schema: z.ZodTypeAny): string {
  const name = SCHEMA_NAMES.get(schema);
  if (name) return name;
  if (schema instanceof z.ZodObject) return describeObject(schema);
  if (schema instanceof z.ZodArray) return `${describe(schema.element as z.ZodTypeAny)}[]`;
  if (schema instanceof z.ZodOptional) return describe(schema.unwrap() as z.ZodTypeAny);
  if (schema instanceof z.ZodDefault) return describe(schema.removeDefault() as z.ZodTypeAny);
  if (schema instanceof z.ZodNullable) return `${describe(schema.unwrap() as z.ZodTypeAny)} | null`;
  if (schema instanceof z.ZodEffects) return describe(schema.innerType() as z.ZodTypeAny);
  if (schema instanceof z.ZodEnum) {
    return (schema.options as string[]).map((option) => `"${option}"`).join(' | ');
  }
  if (schema instanceof z.ZodLiteral) return JSON.stringify(schema.value);
  if (schema instanceof z.ZodString) return 'string';
  if (schema instanceof z.ZodNumber) return 'number';
  if (schema instanceof z.ZodBoolean) return 'boolean';
  if (schema instanceof z.ZodRecord) {
    return `Record<${describe(schema.keySchema as z.ZodTypeAny)}, ${describe(schema.valueSchema as z.ZodTypeAny)}>`;
  }
  return 'unknown';
}

/* --------------------------------- markdown --------------------------------- */

/** Inline code that is safe inside a table cell. */
const code = (text: string): string => `\`${text.replace(/\|/g, '\\|')}\``;

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

/* ---------------------------------- routes ---------------------------------- */

const GROUP_TITLE: Record<keyof typeof routes, string> = {
  config: 'Config',
  auth: 'Auth',
  me: 'Technician: my work',
  offers: 'Job offers',
  tickets: 'Tickets',
  technicians: 'Technicians',
  staff: 'Staff and role permissions',
  devices: 'Devices',
  stock: 'Stock and item models',
  dashboard: 'Dashboard',
  plans: 'Subscription plans',
  customers: 'Customers',
  sales: 'Sales',
  subscriptions: 'Subscriptions',
  customerUsers: 'Subscription users',
  notifications: 'Notifications',
  simulator: 'Simulator',
};

function authLabel(auth: RouteAuth): string {
  if (auth === 'public') return 'Public';
  if (auth === 'any') return 'Any signed-in user';
  return auth.join(', ');
}

function requestLabel(route: RouteDef): string {
  const parts: string[] = [];
  if (route.query) parts.push(`query ${code(describe(route.query))}`);
  if (route.path.endsWith('/steps/:step/complete'))
    parts.push('body `STEP_INPUT[step]`, see below');
  else if (route.body) parts.push(`body ${code(describe(route.body))}`);
  return parts.join('<br>') || '-';
}

function routeRows(group: string): string[][] {
  return allRoutes()
    .filter(({ name }) => name.startsWith(`${group}.`))
    .map(({ def }) => [
      def.method,
      code(`${API_PREFIX}${def.path}`),
      authLabel(def.auth),
      def.permission ? code(def.permission) : '-',
      def.summary,
      requestLabel(def),
      code(describe(def.response)),
    ]);
}

function routeSections(): string {
  const header = ['Method', 'Path', 'Auth', 'Permission scope', 'Summary', 'Request', 'Response'];
  return (Object.keys(routes) as Array<keyof typeof routes>)
    .map((group) => `### ${GROUP_TITLE[group]}\n\n${table(header, routeRows(group))}`)
    .join('\n\n');
}

function rawEndpoints(): string {
  const maxMb = RULES.maxPhotoBytes / (1024 * 1024);
  return table(
    ['Method', 'Path', 'Auth', 'Permission scope', 'Summary', 'Request', 'Response'],
    [
      [
        'POST',
        code(`${API_PREFIX}/tickets/:id/photos`),
        'TECHNICIAN (assignee)',
        code('field.jobs'),
        'Upload one photo into a slot. Uploading to a filled slot replaces the photo',
        `\`multipart/form-data\`: text fields \`workflow\` and \`slot\`, then file \`file\`. JPEG, PNG or WebP, up to ${maxMb} MB`,
        code('Photo'),
      ],
      [
        'GET',
        code(`${API_PREFIX}${RAW_PATHS.file}`),
        'Signed URL',
        'Signed URL',
        'Photo bytes. The URL comes from `Photo.url`; no bearer token is needed',
        'query `exp`, `sig`',
        'image bytes',
      ],
      [
        'GET',
        code(`${API_PREFIX}${RAW_PATHS.events}`),
        'Any signed-in user',
        'Filtered by event scope',
        'Server-sent events stream. Bearer token in the `Authorization` header',
        '-',
        '`text/event-stream`, see Realtime events',
      ],
      [
        'GET',
        code('/healthz'),
        'Public',
        '-',
        'Liveness and database check',
        '-',
        code('{ status: "ok", version: string }'),
      ],
    ],
  );
}

function stepInputs(): string {
  return table(
    ['Step', 'Title', 'Body'],
    StepKey.options.map((key) => [
      code(key),
      stepDefinition(key).title,
      code(describe(STEP_INPUT[key])),
    ]),
  );
}

/* ---------------------------------- errors ---------------------------------- */

const ERROR_MEANING: Record<ErrorCode, { meaning: string; details?: string }> = {
  UNAUTHENTICATED: { meaning: 'Missing, invalid or expired token, or the user was deactivated' },
  FORBIDDEN: {
    meaning:
      'Wrong role or missing permission scope, not the assignee of the ticket, a bad photo signature, or a simulated device the caller may not touch',
  },
  NOT_FOUND: {
    meaning: 'No such route, ticket, offer or photo, or the simulator is switched off',
  },
  VALIDATION_ERROR: {
    meaning: 'Params, query or body failed schema validation, or a field broke a business rule',
    details: '`{ fieldErrors: Record<string, string[]>, formErrors: string[] }`',
  },
  INVALID_OTP: {
    meaning:
      'Wrong, expired or already used OTP (one answer for all three), or the number is locked for 15 minutes after five wrong attempts',
  },
  INVALID_CREDENTIALS: {
    meaning: 'Wrong email or password, or a wrong current password when changing it',
  },
  RATE_LIMITED: {
    meaning:
      'Too many requests to an auth route from one address, or a login code requested for a phone too soon (30 s), too often (5 in 15 minutes) or while the number is locked',
  },
  OFFER_UNAVAILABLE: {
    meaning: 'Another technician accepted first, the offer expired or the ticket was cancelled',
  },
  INVALID_STATE: { meaning: 'The ticket or step is not in a state that allows this action' },
  STEP_LOCKED: { meaning: 'An earlier step (or workflow) must be completed first' },
  CHECK_FAILED: {
    meaning: 'Live device telemetry did not meet the conditions of the step or command',
    details: '`{ failures: string[] }`, one sentence per unmet condition, ready to display',
  },
  DEVICE_NOT_FOUND: {
    meaning: 'The identifier is not in inventory, or the ticket has no tracker to read yet',
  },
  DEVICE_NOT_IN_INVENTORY: { meaning: 'The device exists but this technician does not hold it' },
  DEVICE_PLAN_MISMATCH: { meaning: 'The device type does not match the plan on the ticket' },
  DEVICE_UNAVAILABLE: {
    meaning:
      'The device is held by someone else, installed, lost, faulty, or in use on another running ticket',
  },
  PHOTOS_MISSING: {
    meaning: 'Required photos are not uploaded yet',
    details: '`{ missing: PhotoSlot[] }`',
  },
  FILE_TOO_LARGE: { meaning: 'The uploaded photo is over the size limit' },
  UNSUPPORTED_FILE: { meaning: 'The uploaded file is not a JPEG, PNG or WebP image' },
  INTERNAL: { meaning: 'Unexpected server error' },
};

function errorTable(): string {
  return table(
    ['Code', 'HTTP', 'Meaning', '`details`'],
    ErrorCode.options.map((errorCode) => [
      code(errorCode),
      String(ERROR_HTTP_STATUS[errorCode]),
      ERROR_MEANING[errorCode].meaning,
      ERROR_MEANING[errorCode].details ?? '-',
    ]),
  );
}

/* ---------------------------------- events ---------------------------------- */

const EVENT_AUDIENCE: Record<RealtimeEventType, { to: string; when: string; scope: string }> = {
  'offer.created': {
    to: 'The technician the offer belongs to',
    when: 'An admin offers them a job, a ticket is offered to their whole city, or they go online with city-wide offers waiting',
    scope: '`field.jobs`',
  },
  'offer.closed': {
    to: 'The technician the offer belongs to',
    when: 'Someone else accepted, an admin gave the job to someone else or withdrew it, it was cancelled, or the offer expired',
    scope: '`field.jobs`',
  },
  'ticket.updated': {
    to: 'The assignee and all staff',
    when: 'Any change to a ticket: raised, accepted, assigned, step completed, submitted, reviewed, cancelled, or its offers were re-broadcast or expired',
    scope: '`field.jobs` for technicians; `tickets.view` for staff',
  },
  'review.changed': {
    to: 'ADMIN',
    when: 'The review queue changed: a ticket was submitted, approved, rejected, or cancelled while in review',
    scope: '`tickets.review`',
  },
  'inventory.changed': {
    to: 'The technician whose stock changed',
    when: 'A device was claimed, reported lost or found, issued or returned by an admin, or installed on approval',
    scope: '`field.inventory` for technicians; `inventory.view` for staff',
  },
  'notification.created': {
    to: 'The one person the notification is for',
    when: 'A sale needs dispatching, a job was offered, accepted, rejected, expired, withdrawn, cancelled, submitted, approved or sent back',
    scope: 'Any signed-in user (it is addressed to them)',
  },
  ping: {
    to: 'Every open stream',
    when: 'On connect, then every 25 seconds',
    scope: 'Any signed-in user',
  },
};

function eventTable(): string {
  const rows = RealtimeEvent.options.map((option) => {
    const { type, ...payload } = option.shape as { type: z.ZodLiteral<RealtimeEventType> } & Record<
      string,
      z.ZodTypeAny
    >;
    const fields = Object.entries(payload).map(([key, field]) => `${key}: ${describe(field)}`);
    const audience = EVENT_AUDIENCE[type.value];
    return [
      code(type.value),
      fields.length > 0 ? code(`{ ${fields.join(', ')} }`) : '-',
      audience.scope,
      audience.to,
      audience.when,
    ];
  });
  return table(['Event', 'Payload (besides `type`)', 'Permission scope', 'Sent to', 'When'], rows);
}

/* --------------------------------- document --------------------------------- */

function document(): string {
  return `# API reference

> Generated from \`packages/contract\` by \`npm run docs:api -w @fsm/api\`. Do not edit by
> hand: change the contract, then regenerate.

Every route below is served under \`${API_PREFIX}\`. Schema names such as \`TicketDetail\`
refer to the zod schemas exported by \`@fsm/contract\`
(\`packages/contract/src/schemas.ts\`); the typed client in \`client.ts\` calls all of them.

## Conventions

- **Auth.** Send \`Authorization: Bearer <token>\`. Tokens come from the OTP or login routes
  and last 7 days. The Auth column lists the roles a route accepts; the Permission scope
  column is an additional capability that an admin can narrow per role on the Staff page.
- **Role permissions.** \`CurrentUser.permissions\` lists the signed-in role's active scopes.
  The contract role check remains a hard ceiling, and the API checks both role and scope.
- **Success.** Every successful call answers \`200\` with JSON.
- **Errors.** Every other response is \`{ "error": { "code", "message", "details"? } }\`.
  \`message\` is written for the person using the app and can be shown as it is.
- **Bodies.** JSON. A route without a body can be called with no body at all.
- **Dates.** Timestamps are ISO-8601 in UTC; calendar dates are \`YYYY-MM-DD\`.
- **Positions.** \`TicketWorkflow.position\` and \`TicketStep.position\` start at 1.
- **Sorting.** \`GET /me/tickets\` sorts by due date. \`GET /tickets\` sorts by the time the
  ticket was raised, except with \`status=IN_REVIEW\`, where it sorts by submission time
  (\`sort=asc\` gives the review queue oldest first).
- **Photo URLs.** \`Photo.url\` is a path relative to the API origin, signed and valid for
  30 to 60 minutes. Re-read the ticket to get a fresh one.

## Routes

${routeSections()}

### Not in the route table

${rawEndpoints()}

## Step inputs

Body of \`POST ${API_PREFIX}/tickets/:id/workflows/:workflow/steps/:step/complete\`, by step.
Check steps take \`{}\`: the server reads live device telemetry and decides.

${stepInputs()}

## Error codes

${errorTable()}

## Realtime events

\`GET ${API_PREFIX}${RAW_PATHS.events}\` is a server-sent events stream. Each frame is
\`event: <type>\\ndata: <json>\\n\\n\`, where the JSON is one of the shapes below and always
carries \`type\`. Events are hints: on receipt, refetch the affected queries.

The server ends a stream when its token expires or its user is deactivated (checked at
every ping), when the same user opens a sixth stream (the oldest of them is closed), and
when the client has stopped reading and about 1 MB is waiting for it. Reconnect with
backoff, as the typed client does.

${eventTable()}
`;
}

async function main(): Promise<void> {
  const options = await resolveConfig(OUTPUT);
  const formatted = await format(document(), { ...options, parser: 'markdown' });
  await writeFile(OUTPUT, formatted, 'utf8');
  console.log(`Wrote ${path.relative(REPO_ROOT, OUTPUT)} (${allRoutes().length} routes)`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
