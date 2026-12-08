# Architecture

## 1. Shape of the system

```
┌──────────────────┐     ┌──────────────────┐
│ Technician PWA   │     │ Ops console      │      React 19 · Vite · TypeScript
│ apps/technician  │     │ apps/console     │      Tailwind v4 · TanStack Query
└────────┬─────────┘     └────────┬─────────┘
         │   JSON over HTTPS  +  SSE (/events)
         └────────────┬───────────┘
              ┌───────▼────────┐
              │ API            │   Fastify 5 · TypeScript · zod
              │ apps/api       │
              └─┬─────┬─────┬──┘
                │     │     │
     ┌──────────▼┐ ┌──▼────────────┐ ┌▼──────────────┐
     │ Postgres  │ │ DeviceGateway │ │ FileStorage   │
     │ (Drizzle) │ │ simulator now │ │ local disk now│
     └───────────┘ │ vendor later  │ │ S3 later      │
                   └───────────────┘ └───────────────┘
```

One contract package is the seam between everything:

- `packages/contract` **(source of truth)**: enums, zod schemas, the route table,
  workflow definitions and business rules, error codes, realtime events, a typed client.
  The API registers its handlers from the route table; both apps call through the typed
  client. A change to the API is a change to this package first.
- `packages/brand`: product name, support contacts, icon, theme tokens. Rebrand here.

## 2. Repository layout

```
field-service-platform/
├─ packages/
│  ├─ contract/            shared API contract (no build step, consumed as TS source)
│  └─ brand/               name, icon, theme.css
├─ apps/
│  ├─ api/
│  │  ├─ src/
│  │  │  ├─ server.ts            process entry: load config, build app, listen
│  │  │  ├─ app.ts               buildApp(deps): Fastify instance (used by tests too)
│  │  │  ├─ config.ts            env parsing (zod)
│  │  │  ├─ core/                errors, auth guard, route registrar, event bus, clock
│  │  │  ├─ db/                  schema.ts, client.ts, migrate.ts, seed.ts, reset.ts
│  │  │  ├─ gateway/             DeviceGateway interface + simulator
│  │  │  ├─ storage/             FileStorage interface + local disk + URL signing
│  │  │  └─ modules/             one folder per domain area
│  │  │     ├─ auth/             routes.ts + service.ts
│  │  │     ├─ tickets/          routes.ts, service.ts, mapper.ts
│  │  │     ├─ dispatch/         offers: broadcast, accept, decline, expire
│  │  │     ├─ workflow/         step engine + one validator per step
│  │  │     ├─ photos/
│  │  │     ├─ review/
│  │  │     ├─ inventory/
│  │  │     ├─ technicians/
│  │  │     ├─ staff/            console accounts, first-admin bootstrap
│  │  │     ├─ dashboard/
│  │  │     ├─ simulator/
│  │  │     └─ realtime/         SSE endpoint
│  │  ├─ drizzle/                generated SQL migrations (committed)
│  │  └─ test/                   vitest, HTTP-level via app.inject
│  ├─ technician/
│  │  └─ src/
│  │     ├─ app/                 router, providers, layout shells
│  │     ├─ components/ui/       buttons, cards, sheets, inputs, stepper...
│  │     ├─ features/            auth, tickets, offers, workflow, inventory, account
│  │     │  └─ <feature>/        pages/, components/, queries.ts
│  │     └─ lib/                 api client instance, session store, realtime, utils
│  └─ console/
│     └─ src/                    same structure as technician
├─ e2e/                          Playwright: full lifecycle across both apps
└─ docs/
```

Rules of the road:

- **Routes are thin.** A route handler authorises, calls one service function, returns.
  Business rules live in services. Services take a `ctx` (db, gateway, storage, bus,
  clock, config) so tests can swap any of it.
- **No `any`.** `unknown` at the edges, zod to narrow.
- **Server decides.** Clients never compute whether a check passed; they render what
  the API returns.
- **Events are hints.** On an SSE event a client invalidates the matching queries; it
  never patches cached state from the event payload (the offer pop-up is the one place
  the payload is rendered directly).
- **One name per thing.** Use the contract's enum literals and labels everywhere.

## 3. Data model (PostgreSQL)

Drizzle ORM with the Postgres dialect. Development and tests run on **PGlite**
(Postgres compiled to WASM, in-process, zero install); production points
`DATABASE_URL` at a real Postgres. Same schema, same SQL, same migrations.

| Table            | Key columns                                                                                                                                                                                                                                                                                                                                                                | Notes                                                                                                                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`          | id (uuid), role, name, phone (unique, nullable), email (unique, nullable), password_hash, city, is_online, active                                                                                                                                                                                                                                                          | technicians have phone; staff have email + password                                                                                                                                                                 |
| `otp_challenges` | phone (pk), code_hash, expires_at, attempts, failed_attempts, failed_window_started_at, locked_until, last_sent_at, request_count, request_window_started_at                                                                                                                                                                                                               | one row per technician phone: the live code plus the throttle counters; deleted by a successful login                                                                                                               |
| `tickets`        | id (serial, starts at 1000001), type, plan, status, vehicle_number, fo_name, fo_phone, cro_id, appointment_from, appointment_to, due_date, city, state, street_address, relay_installation, service_charge_applicable, issue_description, existing_device_identifier, assignee_id, assigned_at, started_at, submitted_at, closed_at, cancel_reason, created_at, updated_at | index on (assignee_id, status), (status, created_at), vehicle_number                                                                                                                                                |
| `ticket_steps`   | ticket_id, workflow, step_key, workflow_position, position, status, data (jsonb), progress (jsonb), completed_at                                                                                                                                                                                                                                                           | pk (ticket_id, workflow, step_key); rows created with the ticket. `progress` holds what an open step has earned so far (the relay commands acknowledged through this ticket) and is wiped when the step is reopened |
| `ticket_devices` | ticket_id, workflow, device_id                                                                                                                                                                                                                                                                                                                                             | hardware bound by IMEI / fuel basic steps; pk (ticket_id, workflow)                                                                                                                                                 |
| `ticket_photos`  | id (uuid), ticket_id, workflow, slot, storage_key, mime, size_bytes, uploaded_by, created_at                                                                                                                                                                                                                                                                               | unique (ticket_id, workflow, slot): re-upload replaces                                                                                                                                                              |
| `ticket_reviews` | id, ticket_id, decision, note, reviewer_id, created_at                                                                                                                                                                                                                                                                                                                     | history; latest row is "the" review                                                                                                                                                                                 |
| `ticket_events`  | id, ticket_id, type, actor_id, message, created_at                                                                                                                                                                                                                                                                                                                         | timeline                                                                                                                                                                                                            |
| `job_offers`     | id (uuid), ticket_id, technician_id, status, created_at, expires_at, responded_at                                                                                                                                                                                                                                                                                          | unique (ticket_id, technician_id)                                                                                                                                                                                   |
| `devices`        | id (uuid), identifier (unique), type, status, sim_number, holder_id, ticket_id, vehicle_number, updated_at                                                                                                                                                                                                                                                                 | inventory                                                                                                                                                                                                           |
| `sim_devices`    | identifier (pk), state (jsonb), updated_at                                                                                                                                                                                                                                                                                                                                 | simulator state only; a vendor gateway would not use this table                                                                                                                                                     |

**The accept is one statement:**
`UPDATE tickets SET assignee_id = $tech, status = 'ASSIGNED', assigned_at = now()
WHERE id = $id AND status = 'OPEN' AND assignee_id IS NULL RETURNING id`.
Zero rows back means someone else won: respond `409 OFFER_UNAVAILABLE`.

## 4. Workflow engine

- When a ticket is created the engine materialises `ticket_steps` from
  `resolveWorkflows(type, plan)` and `workflowStepKeys(workflow, plan)`: first step of
  the first workflow `AVAILABLE`, the rest `LOCKED`.
- `completeStep(ticket, workflow, step, input)`:
  1. guard: caller is assignee (`FORBIDDEN`), ticket status is editable (`INVALID_STATE`),
     step is `AVAILABLE` (`STEP_LOCKED` if locked, `INVALID_STATE` if already completed)
  2. parse input with `STEP_INPUT[step]`
  3. run the step's validator (may read telemetry through the gateway, inventory, photos)
  4. in one transaction, with the ticket row locked: run the validator's `commit` (binding
     a device, and a second look at anything another request could have changed since
     step 3: the photos are counted again, the device row is locked and its holder and
     status checked again), then store captured data (input + a telemetry snapshot for
     check steps) on the step row
  5. unlock the next step; if the next step is `RELAY` and the ticket has no relay, mark
     it `SKIPPED` and unlock the one after; when a workflow's last step completes,
     unlock the next workflow's first step
  6. first completion flips the ticket `ASSIGNED → IN_PROGRESS`
  7. write a timeline event, publish `ticket.updated`
- `submit`: every step `COMPLETED` or `SKIPPED` → `IN_REVIEW`, publish to reviewers.
- `review(APPROVE)`: `CLOSED`; bound devices → `INSTALLED` with vehicle and ticket set;
  a device replaced during service → `FAULTY`.
- `review(REJECT, reopenFrom)`: `REWORK`; the named step becomes `AVAILABLE` and every
  later step (same and later workflows) becomes `LOCKED`, keeping captured data so the
  technician sees what they sent. `progress` on those steps is wiped: a reopened relay
  check needs a new immobilise and restore.

### Step validators (server side)

| Step             | Passes when                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REPAIR_CHECK     | input valid (each action at most once)                                                                                                                                                                                                                                                                                                                                                                 |
| VEHICLE_TYPE     | input valid                                                                                                                                                                                                                                                                                                                                                                                            |
| IMEI             | device exists (`DEVICE_NOT_FOUND`); held by caller, or on SERVICE tickets it is the ticket's `existing_device_identifier` **and** inventory has it `INSTALLED` on the ticket's vehicle (`DEVICE_NOT_IN_INVENTORY`); type ∈ `PLAN_ALLOWED_TRACKERS[plan]` (`DEVICE_PLAN_MISMATCH`). Binds the device to the ticket. On SERVICE with action `DEVICE_REPLACED` the IMEI must differ from the existing one |
| CONNECTIVITY     | live, simVerified                                                                                                                                                                                                                                                                                                                                                                                      |
| POWER_1          | live, powerConnected, ignition **off**                                                                                                                                                                                                                                                                                                                                                                 |
| POWER_2          | live, powerConnected, ignition **on**                                                                                                                                                                                                                                                                                                                                                                  |
| LOCATION         | live, device has a location; if the phone position was sent, distance ≤ `RULES.locationToleranceMetres`                                                                                                                                                                                                                                                                                                |
| RELAY            | live, relay.state = NORMAL, and an IMMOBILISE then a MOBILISE both acknowledged **through this ticket** since its relay step last became available (recorded on the step by `POST /tickets/:id/relay`)                                                                                                                                                                                                 |
| CAMERA_CHECK     | live, camera.roadOk, camera.cabinOk, camera.sdCardOk                                                                                                                                                                                                                                                                                                                                                   |
| FUEL_BASIC       | sensor exists, type FUEL_SENSOR, held by caller (or already installed on this vehicle for SERVICE). Binds sensor; tells gateway the capacity                                                                                                                                                                                                                                                           |
| FUEL_PAIRING     | live, fuel.paired with this ticket's sensor, fuel.raw present and fresh                                                                                                                                                                                                                                                                                                                                |
| FUEL_CALIBRATION | `calibrationProblem(points, capacity)` is null. Pushes the table to the gateway                                                                                                                                                                                                                                                                                                                        |
| FUEL_VERIFY      | live, fuel.litres present and fresh, 0 ≤ litres ≤ capacity                                                                                                                                                                                                                                                                                                                                             |
| PHOTOS           | every slot in `requiredPhotoSlots(workflow, plan)` uploaded (`PHOTOS_MISSING` with `details.missing`), checked again inside the step's transaction                                                                                                                                                                                                                                                     |

**Live** is one shared guard (`liveFailures`): the device is online and its last packet is
within `RULES.telemetryFreshSeconds`. Every telemetry-based validator starts with it, so a
reading from before the device lost power is never evidence.

A failed telemetry check is `422 CHECK_FAILED` with `details.failures: string[]`, each a
sentence a technician can act on ("Ignition is still ON. Turn the key off and reload").

## 5. Device gateway

```ts
interface DeviceGateway {
  getHealth(identifier: string): Promise<DeviceHealth | null>;
  sendRelayCommand(identifier: string, command: RelayCommand): Promise<DeviceHealth>;
  pairFuelSensor(
    identifier: string,
    sensorSerial: string,
    capacityLitres: number,
  ): Promise<DeviceHealth>;
  setFuelCalibration(identifier: string, points: CalibrationPoint[]): Promise<void>;
}
```

The **simulator** implements it on the `sim_devices` table and adds `patch(identifier,
SimulatorPatch)` for the demo controls. Defaults for a never-seen identifier of a known
inventory device: online, SIM verified, power connected, ignition off, GPS fix at the
city centre of the ticket it is bound to (or Chennai), relay normal, cameras healthy,
fuel unpaired. `lastPacketAt` is "now" whenever the simulated device is online.
Swapping in a vendor platform means writing one class.

## 6. Realtime

`GET /api/v1/events` is a server-sent-events stream authenticated by bearer header.
An in-process event bus fans out to connected clients by user id, role and permission
scope (see `events.ts`). A heartbeat `ping` every 25 s keeps proxies from closing the stream.
A background sweep every 60 s expires stale offers and emits `offer.closed`.

A stream is not allowed to outlive what justified it or to cost unbounded memory:

- at every heartbeat the user, token expiry and current role permissions are checked; a
  deactivated user, expired token or changed permissions ends the stream;
- a user holds at most 5 streams; opening a sixth ends the oldest;
- a client that stops reading is dropped once about 1 MB is waiting to be sent to it.

Scaling note: the bus is an interface. With more than one API instance, back it with
Postgres `LISTEN/NOTIFY` or Redis pub/sub.

## 7. Auth

- Technicians: phone + 6-digit OTP. `OTP_DEV_MODE=true` returns the code in the response
  and accepts it; production plugs an SMS provider into `OtpSender`. With dev mode off and
  no provider, every code request fails honestly and the server says so at boot.
- Staff: email + password (bcrypt). A member of staff changes their own password with
  `POST /auth/password`; admins create accounts with `POST /staff`. A fresh database has no
  accounts: `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD` create the first admin at
  boot, and only while no admin exists.
- Both yield a JWT (HS256 only, on signing and on verifying; 7-day expiry) carrying `sub`
  and `role`. Route `auth` roles are a hard ceiling; persisted per-role permission scopes
  can narrow those capabilities and are checked by the API. The unified Staff page lists
  staff and technicians, edits account access, and configures each role's scopes. Admins
  cannot remove their own staff-management access. Ticket-level access (assignee only) is
  checked in the service.
- Photo URLs are HMAC-signed with an expiry so `<img>` tags work without headers.

**Login codes.** The rules are per phone number (`modules/auth/otp-ledger.ts`):

- A code lives 5 minutes and is stored only as an HMAC under a key derived from
  `JWT_SECRET` for that purpose (never the JWT secret itself).
- Verifying counts the guess **before** comparing, in one statement
  (`UPDATE otp_challenges SET attempts = attempts + 1 ... WHERE attempts < 5 AND expires_at > now AND not locked RETURNING code_hash`),
  so guesses sent in parallel cannot all be compared against the same count. A code takes
  5 guesses and works once (the row is deleted by the request that redeems it).
- Wrong guesses are also counted per phone across codes: 5 within 15 minutes lock the
  number for 15 minutes (no verifying, no new code). Asking for a new code never resets
  that count; a successful login clears it.
- A new code can be requested every 30 s and 5 times per 15 minutes. Refusals answer
  `RATE_LIMITED` with a sentence that says how long to wait. A successful login clears
  these counters too.
- `POST /auth/otp/request` answers the same for every number: `200 { expiresAt }`, and a
  `devCode` only in dev mode for a registered technician. For a number that is not an
  active technician no code is stored or sent. So that the waits and the lockout do not
  give registration away either, such numbers follow the same rules from a bounded
  in-memory ledger; nothing about them is written to the database. `POST /auth/otp/verify`
  answers a wrong, expired, used and never-issued code with one message.
- The `/auth` routes are also rate limited per client IP (`AUTH_RATE_LIMIT_MAX`). The IP
  is the socket's unless `TRUST_PROXY` names the proxies in front of the API (see below).

## 8. Configuration (`apps/api/.env`)

| Variable                                            | Default                                       | Purpose                                                                                                                                                      |
| --------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                                              | `4000`                                        |                                                                                                                                                              |
| `HOST`                                              | `0.0.0.0`                                     |                                                                                                                                                              |
| `DATABASE_URL`                                      | _(unset)_                                     | Postgres URL. Unset means embedded PGlite at `PGLITE_DIR`. **Required in production**                                                                        |
| `PGLITE_DIR`                                        | `.data/pg`                                    | `memory://` for throwaway                                                                                                                                    |
| `JWT_SECRET`                                        | dev value                                     | **Production: required, 32+ characters, not the dev value**                                                                                                  |
| `FILE_SIGNING_SECRET`                               | dev value                                     | **Production: required, 32+ characters, not the dev value**                                                                                                  |
| `STORAGE_DIR`                                       | `.data/uploads`                               | photo files                                                                                                                                                  |
| `OTP_DEV_MODE`                                      | `true` outside production                     | return OTP in API response. **`true` is refused in production**                                                                                              |
| `DEVICE_GATEWAY`                                    | `simulator`                                   | only implementation today                                                                                                                                    |
| `SIMULATOR_CONTROLS`                                | `all` outside production, `off` in production | who may use the simulator routes: `all`, `staff` or `off` (section 12)                                                                                       |
| `OFFER_TTL_MINUTES`                                 | `30`                                          |                                                                                                                                                              |
| `CORS_ORIGINS`                                      | localhost dev ports                           | comma-separated                                                                                                                                              |
| `SERVE_STATIC`                                      | `true` in production                          | serve built apps: technician at `/`, console at `/console/`                                                                                                  |
| `SEED_ON_EMPTY`                                     | `true` outside production                     | load demo data into an empty database at boot. **`true` is refused in production**                                                                           |
| `ALLOW_INSECURE_DEMO`                               | `false`                                       | production only: permits embedded PGlite, `OTP_DEV_MODE=true` and `SEED_ON_EMPTY=true` for a hosted demo. Never the dev secrets. Logs a loud warning at boot |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | _(unset)_                                     | create the first ADMIN at boot when no admin exists. Set both or neither; password 12 to 72 characters                                                       |
| `AUTH_RATE_LIMIT_MAX`                               | `30`                                          | requests per minute per IP on each `/auth` route; `0` turns it off                                                                                           |
| `TRUST_PROXY`                                       | `false`                                       | whose `X-Forwarded-For` is believed: `false`, a number of proxy hops, or a comma-separated list of proxy addresses / CIDR ranges. `true` is refused          |

With `NODE_ENV=production` the server **refuses to boot**, naming the variable, when a
secret is missing, is the documented dev value or is shorter than 32 characters, when
`DATABASE_URL` is missing, or when `OTP_DEV_MODE` or `SEED_ON_EMPTY` is `true`.
`ALLOW_INSECURE_DEMO=true` lifts the last three (not the secrets) for a throwaway demo.
`db:seed` follows the same rule; `db:reset` never runs in production.

`TRUST_PROXY=true` would believe `X-Forwarded-For` from any client, letting anyone choose
the IP the login rate limit counts against, so it is rejected at boot. A list of proxy
addresses is the strict form: only those peers are believed. A hop count believes the
nearest N hops whoever they are, which is right only when the API cannot be reached
except through those N proxies (Fastify itself treats a bare number as "trust nobody",
so the API spells the hop count out as a trust function).

## 9. Ports and URLs in development

| Service        | URL                          |
| -------------- | ---------------------------- |
| API            | http://localhost:4000/api/v1 |
| Technician PWA | http://localhost:5173        |
| Console        | http://localhost:5174        |

Both Vite dev servers proxy `/api` to the API, so the apps always call same-origin paths.

## 10. Seed data (fictional)

All names, phones, vehicles and identifiers in the seed are invented. Never copy data
from the reference screenshots.

- Staff: `sales@example.com`, `admin@example.com`, password `demo1234`.
  Demo data only: seeding is refused in production unless `ALLOW_INSECURE_DEMO=true`.
- Technicians (OTP in dev mode): 3 in Chennai (`9000000001`..`3`), 1 in Bengaluru
  (`9000000004`).
- Devices: a spread of every type; some in stock, some held by each technician, with
  valid Luhn IMEIs (use `completeImei`).
- Tickets covering every state: unclaimed with pending offers, assigned, in progress
  (fuel-sensor plan, GPS steps 1 and 2 done), a stale service ticket, in review, rework
  with a note, several closed.

## 11. Testing

| Layer      | Tool                       | Covers                                                                                                                                                                                                                                                   |
| ---------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract   | vitest                     | validators, workflow resolution, calibration maths, route table sanity                                                                                                                                                                                   |
| API        | vitest + `app.inject`      | auth, dispatch race, every step validator pass/fail, submit, review, inventory, access. `test/races.test.ts` fires pairs of conflicting requests together; those only bite on real Postgres (`TEST_DATABASE_URL`), since PGlite runs one query at a time |
| End to end | Playwright (system Chrome) | raise → offer → accept → install → submit → approve across console and PWA                                                                                                                                                                               |

## 12. Behaviour decisions

Small rules that are easy to implement two different ways. These are settled.

**Dispatch**

- A new ticket is offered to every **active, online** technician whose city matches
  (case-insensitive). Timeline gets `CREATED` then `BROADCAST` ("Offered to N technicians").
- When a technician goes online (`PATCH /me/availability`), they are offered every
  still-`OPEN` ticket in their city they have no offer for yet.
- `GET /me/offers` returns only `PENDING`, unexpired offers on tickets that are still `OPEN`.
- On accept: the winner's offer → `ACCEPTED`; every other pending offer on that ticket →
  `EXPIRED` and its technician receives `offer.closed` (`ACCEPTED_BY_OTHER`). Accepting an
  offer that is not pending, expired, or on a ticket no longer `OPEN` → `OFFER_UNAVAILABLE`.
- Manual assign and cancel close pending offers the same way (`ASSIGNED_MANUALLY`,
  `CANCELLED`). Re-broadcast resets declined/expired offers to `PENDING` with a fresh
  expiry and creates offers for newly eligible technicians.
- Declining does not affect the ticket. Declining an offer already declined or expired
  is a no-op; declining one that is `ACCEPTED`, or that an accept by the same technician
  overtook mid-request, answers `INVALID_STATE` (the job is theirs). The accept and the
  decline each write the offer only while it is still `PENDING`, so exactly one of two
  sent together takes effect.

**Access**

- `GET /tickets/:id`: staff always; a technician only when they are the assignee,
  otherwise `FORBIDDEN`. Same rule for device health.
- `foPhone` is populated for the assignee and for staff.
- `GET /me/tickets` is not paginated; `total` equals `items.length`.

**Devices**

- `GET /tickets/:id/device-health` reads the tracker bound to the ticket by its IMEI
  step. Before that step on a SERVICE ticket it reads `existingDeviceIdentifier`, but
  only while inventory has that device `INSTALLED` on the ticket's vehicle.
  No tracker known → `DEVICE_NOT_FOUND`. Fuel data rides on the tracker's health.
- **A ticket naming a device is never enough.** "Already on the vehicle" always means
  `device.status = INSTALLED` and `device.vehicleNumber = ticket.vehicleNumber`, for the
  IMEI step, the fuel sensor, device health, the simulator and what approval retires.
  `POST /tickets` refuses a SERVICE ticket whose `existingDeviceIdentifier` is unknown or
  not installed on that vehicle: `VALIDATION_ERROR` on `existingDeviceIdentifier`.
- A device already bound to another ticket that is not `CLOSED`/`CANCELLED` cannot be
  bound again → `DEVICE_UNAVAILABLE`. Binding locks the device row
  (`SELECT ... FOR UPDATE`) inside the step's transaction and checks holder, status and
  other bindings again under that lock, so two tickets entering the same device at once
  cannot both win.
- A bound device stays `WITH_TECHNICIAN` until approval, then becomes `INSTALLED`
  (holder cleared, vehicle and ticket set). Approval is refused (`INVALID_STATE`) if a
  bound device is by then neither in the assignee's inventory nor installed on the
  ticket's vehicle; a replaced device is marked `FAULTY` only if inventory had it on
  that vehicle.
- Claiming (`POST /me/inventory`): unknown → `DEVICE_NOT_FOUND`; `IN_STOCK` → mine;
  already mine → returned unchanged; anything else → `DEVICE_UNAVAILABLE`.
- `POST /tickets/:id/fuel/pair` needs `FUEL_BASIC` completed.

**Relay**

- `POST /tickets/:id/relay` with `IMMOBILISE` needs the `RELAY` step `AVAILABLE`, the
  device online and the ignition **off** (`CHECK_FAILED` with a sentence otherwise).
- `MOBILISE` is open to the assignee whenever the ticket's tracker reports the relay
  `IMMOBILISED`, whatever the step or the ticket's status (cancelled and closed
  included). When the relay is not immobilised, `MOBILISE` follows the same step rule
  as `IMMOBILISE`.
- Each acknowledged command sent while the step is `AVAILABLE` is recorded on the step
  row (`progress.relay`: an immobilise starts a test, a restore finishes it). The
  `RELAY` validator judges that record, not the device's own `testPassed` flag, and
  copies it into the step's evidence as `relayCommands`.
- On ticket-scoped responses (`device-health`, `relay`, `fuel/pair`) `relay.testPassed`
  says whether the test has passed **on this ticket**. The simulator routes keep
  reporting the device's own flag.
- Cancelling a ticket whose tracker reports `IMMOBILISED` sends `MOBILISE` after the
  cancel has committed and adds a timeline line (type `CANCELLED`): "Vehicle restored…",
  or "Vehicle is still immobilised…" when the command fails or is not acknowledged. The
  cancel succeeds either way.

**Simulator**

- The routes stay `auth: any` in the contract; the simulator module narrows them by
  `SIMULATOR_CONTROLS` (reported to clients as `AppConfig.simulatorControls`):
  `off`, or a gateway that is not the simulator → `NOT_FOUND` for everyone;
  `staff` → technicians get `FORBIDDEN`;
  `all` → staff may read and patch any device, a technician only a tracker bound to, or
  already on the vehicle of, a ticket assigned to them in `ASSIGNED`, `IN_PROGRESS` or
  `REWORK`. Anything else is `FORBIDDEN`, decided before the device is looked up.
- The technician app shows its Simulator chip only for `all`; the console shows its
  Simulator page unless `off`.

**Photos**

- Upload is allowed to the assignee while the ticket is editable and the photo's
  workflow is not `LOCKED`. The slot must be in `requiredPhotoSlots(workflow, plan)`.
  Uploading to a filled slot replaces the photo. JPEG, PNG or WebP only.
- Deleting a photo and completing the `PHOTOS` step both take the ticket's row lock, and
  the step counts the photos again under it: a step that completes has every slot filled.
- A file written for an upload whose row could not be saved is deleted again.
- `/files/:photoId` answers with `Content-Security-Policy: default-src 'none'; sandbox`
  and `Content-Disposition: inline`.

**Review**

- Reject without `reopenFrom` reopens the last workflow's `PHOTOS` step.
- A `REWORK` ticket stays `REWORK` while steps are redone, until it is submitted again.

**Responses, headers and logs**

- Every contract route's result is parsed with the route's response schema in every
  environment: fields the contract does not name are dropped, and a result that breaks
  the contract is a 500 (its detail goes to the log; outside production also to the client).
- Every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
  `Referrer-Policy: no-referrer`; in production also `Strict-Transport-Security`. The
  frontends are built without source maps and static serving refuses `.map` files.
- A failed query is logged as its SQLSTATE, the driver's message and the statement with
  placeholders, never the bound values. A database error's message is never copied into
  a response, in any environment.
