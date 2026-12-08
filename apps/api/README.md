# @fsm/api

The Node API behind the technician app and the console: Fastify 5, Drizzle ORM on
Postgres, realtime over server-sent events. It implements the route table in
`packages/contract` and nothing else; the generated reference is
[docs/04-api.md](../../docs/04-api.md).

## Run it

From the repo root (dependencies are installed there):

```bash
npm run dev -w @fsm/api        # http://localhost:4000, restarts on change
```

There is nothing to install or configure. With no `DATABASE_URL` the API runs on an
embedded Postgres (PGlite) stored in `apps/api/.data/pg`, applies its migrations at boot
and, when the database is empty, loads the demo data below.

```bash
curl localhost:4000/healthz
curl localhost:4000/api/v1/config
```

Production build, one process serving the API and both built frontends:

```bash
npm run build                  # both apps, then the API bundle (apps/api/dist/server.js)
NODE_ENV=production DATABASE_URL=postgres://... JWT_SECRET=... FILE_SIGNING_SECRET=... \
BOOTSTRAP_ADMIN_EMAIL=you@yourcompany.example BOOTSTRAP_ADMIN_PASSWORD=... npm start
```

Production is strict on purpose; see [Production](#production) below.

## Scripts

Run with `npm run <script> -w @fsm/api`.

| Script        | Does                                                                         |
| ------------- | ---------------------------------------------------------------------------- |
| `dev`         | Start with hot reload (`tsx watch`)                                          |
| `build`       | Bundle to `dist/server.js` (tsup; the contract package is compiled in)       |
| `start`       | Run the bundle                                                               |
| `typecheck`   | `tsc` over `src`, `test` and `scripts`                                       |
| `test`        | vitest: HTTP-level tests through `app.inject` on in-memory PGlite            |
| `db:generate` | After changing `src/db/schema.ts`: write a new SQL migration into `drizzle/` |
| `db:seed`     | Load the demo data into an empty database (refused in production)            |
| `db:reset`    | Wipe every table and the uploaded photos, then load the demo data            |
| `docs:api`    | Regenerate `docs/04-api.md` from the contract                                |

The embedded database belongs to one process at a time: stop the dev server before
running `db:seed` or `db:reset`.

## Configuration

Environment variables, read from the process environment and from `apps/api/.env`
(copy `.env.example`).

| Variable                   | Default                                | Purpose                                                                                                                                     |
| -------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                 | `development`                          | `production` flips the defaults marked below and applies the rules under [Production](#production)                                          |
| `PORT`                     | `4000`                                 |                                                                                                                                             |
| `HOST`                     | `0.0.0.0`                              |                                                                                                                                             |
| `DATABASE_URL`             | _(unset)_                              | Postgres URL. Unset means embedded PGlite at `PGLITE_DIR`. Required in production                                                           |
| `PGLITE_DIR`               | `apps/api/.data/pg`                    | Folder of the embedded database. `memory://` for a throwaway one                                                                            |
| `JWT_SECRET`               | dev value                              | Signs session tokens. Production: required, 32+ characters, not the dev value. Any environment: 16+                                         |
| `FILE_SIGNING_SECRET`      | dev value                              | Signs photo URLs. Same rules as `JWT_SECRET`                                                                                                |
| `STORAGE_DIR`              | `apps/api/.data/uploads`               | Photo files                                                                                                                                 |
| `OTP_DEV_MODE`             | `true`, `false` in production          | Return the OTP in the API response instead of sending it. `true` is refused in production                                                   |
| `DEVICE_GATEWAY`           | `simulator`                            | The only implementation today                                                                                                               |
| `SIMULATOR_CONTROLS`       | `all`, `off` in production             | Who may use the simulator routes: `all`, `staff` or `off`. See [The simulator](#the-simulator)                                              |
| `OFFER_TTL_MINUTES`        | `30`                                   | How long a job offer stays open                                                                                                             |
| `CORS_ORIGINS`             | `localhost` and `127.0.0.1`, 5173/5174 | Comma-separated browser origins allowed to call the API                                                                                     |
| `SERVE_STATIC`             | `false`, `true` in production          | Serve `apps/technician/dist` at `/` and `apps/console/dist` at `/console/`                                                                  |
| `SEED_ON_EMPTY`            | `true`, `false` in production          | Load the demo data into an empty database at boot. `true` is refused in production                                                          |
| `ALLOW_INSECURE_DEMO`      | `false`                                | Production only. Lets a hosted demo use embedded PGlite, `OTP_DEV_MODE=true` and `SEED_ON_EMPTY=true`. Never lifts the rules on the secrets |
| `BOOTSTRAP_ADMIN_EMAIL`    | _(unset)_                              | With `BOOTSTRAP_ADMIN_PASSWORD`: create the first admin at boot when the database has none                                                  |
| `BOOTSTRAP_ADMIN_PASSWORD` | _(unset)_                              | 12 to 72 characters. Set both or neither                                                                                                    |
| `AUTH_RATE_LIMIT_MAX`      | `30`                                   | Requests per minute per IP on each `/auth` route. `0` turns it off                                                                          |
| `TRUST_PROXY`              | `false`                                | Whose `X-Forwarded-For` is believed. `false`, a hop count, or proxy addresses. See [Behind a reverse proxy](#behind-a-reverse-proxy)        |
| `LOG_LEVEL`                | `info`                                 | pino level; `silent` to mute                                                                                                                |

`PGLITE_DIR` and `STORAGE_DIR` given as relative paths are resolved from the working
directory. Left unset, they live under `apps/api/.data` wherever the process starts. With
`PGLITE_DIR=memory://` and no `STORAGE_DIR`, photos go to a folder in the OS temp directory,
so a throwaway database leaves nothing behind in the repository.

## Production

With `NODE_ENV=production` the server checks its environment before it does anything else
and **refuses to boot**, with a message that names the variable, when:

- `JWT_SECRET` or `FILE_SIGNING_SECRET` is missing, is the development value from
  `.env.example` (which is public), or is shorter than 32 characters;
- `DATABASE_URL` is missing (the embedded database is for development);
- `OTP_DEV_MODE=true` (it hands the login code to whoever asks);
- `SEED_ON_EMPTY=true` (the demo accounts have a public password).

`ALLOW_INSECURE_DEMO=true` is the one escape hatch, for a hosted demo with no real data: it
permits the embedded database, dev OTP and seeding in production mode, and logs a loud
warning at every boot. It never permits the development secrets. `npm run db:seed` follows
the same rule; `npm run db:reset` never runs in production. A demo that wants the
simulator controls also sets `SIMULATOR_CONTROLS=all` (or `staff`): they are off by
default in production mode, demo or not.

**The first admin.** A production database starts empty and no route creates the first
account, so name it in the environment:

```bash
BOOTSTRAP_ADMIN_EMAIL=you@yourcompany.example BOOTSTRAP_ADMIN_PASSWORD='at least 12 characters'
```

At boot, if (and only if) no admin exists yet, an admin with that email is created. Sign in
to the console, change the password (sidebar, "Change password"), add your colleagues on the
Staff page, and remove `BOOTSTRAP_ADMIN_PASSWORD` from the environment. Once any admin
exists the variables are ignored.

The admin Staff page lists staff and technician accounts together, including blocked
accounts. It can edit staff roles and sign-in access, and configure role permission scopes.
The route's role allow-list remains a hard ceiling: role scopes only narrow access, and the
API enforces them on requests. Changes are shared by every account with that role.

**Technician login needs an SMS sender.** With `OTP_DEV_MODE=false` and no `OtpSender`
plugged in (see [Replacing the stand-ins](#replacing-the-stand-ins)) nobody can be sent a
code: the server warns at boot and every code request fails with a plain error rather
than pretending.

**The simulator is off.** `SIMULATOR_CONTROLS` defaults to `off` in production: the
simulator routes answer 404 for everyone. Checks still read the simulated gateway until a
vendor gateway replaces it.

Every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
`Referrer-Policy: no-referrer`, plus `Strict-Transport-Security` in production, so serve
it over HTTPS. The frontends are built without source maps, and `.map` files are never
served.

### Behind a reverse proxy

The login routes are rate limited per client IP. Behind a proxy the client's IP is in
`X-Forwarded-For`, which a client can also write itself, so the API believes that header
only from the proxies you name:

| `TRUST_PROXY`          | Meaning                                                                                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `false` (default)      | Not behind a proxy. The header is ignored                                                                                                                                                                            |
| `10.0.0.0/8,127.0.0.1` | Addresses or CIDR ranges of your proxies. Only they are believed. The strict choice                                                                                                                                  |
| `1`                    | The number of proxies in front of the API. The nearest N hops are believed whoever they are, so use it only when the API cannot be reached except through them (a platform whose load balancer has no fixed address) |
| `true`                 | **Refused at boot.** It would believe every client, and anyone could pick the IP the rate limit counts against                                                                                                       |

## Login codes

Technicians sign in with `POST /auth/otp/request` and `POST /auth/otp/verify`; in dev mode
the first response carries the code as `devCode`. The rules, per phone number:

- a code lives 5 minutes, takes at most 5 guesses, and works once;
- 5 wrong guesses within 15 minutes, across however many codes, lock the number for
  15 minutes: no verifying and no new code. A successful login clears the count;
- a new code can be requested every 30 seconds and 5 times in 15 minutes
  (`429 RATE_LIMITED` with a sentence that says how long to wait);
- the request route answers the same for every number, registered or not: `200` with
  `expiresAt`. For a number that is not an active technician nothing is stored or sent
  (and there is no `devCode`, which is how you can tell in dev mode); it is throttled by
  the same rules from memory, so the waits give nothing away either.

## Real Postgres

```bash
DATABASE_URL=postgres://user:password@localhost:5432/fsm npm run dev -w @fsm/api
```

That is the whole switch. The same migrations (`apps/api/drizzle/*.sql`, generated by
drizzle-kit and committed) run at every boot through the node-postgres driver, and the
application code sees one `Db` type either way. Use Postgres 14 or newer. `SEED_ON_EMPTY`
and `db:seed` / `db:reset` work against it too; `db:reset` refuses to run when
`NODE_ENV=production`.

To run the test suite on a real server instead of PGlite, point it at a role that may
create databases. Each test app gets its own database and drops it afterwards:

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test -w @fsm/api
```

Do this before merging anything that touches a transaction. PGlite runs one query at a
time, so the races in `test/races.test.ts` (two tickets binding one device, a photo deleted
while its step completes, accept against decline) can only be lost on a real server.

## Demo data

Everything is invented. Ticket numbers and identifiers are the same on every seed.

### Logins

| Who                         | Login                            | Notes                                                  |
| --------------------------- | -------------------------------- | ------------------------------------------------------ |
| Sales (CRO), Meera Krishnan | `sales@example.com` / `demo1234` | Raises, re-broadcasts, assigns, cancels                |
| Admin, Anjali Menon         | `admin@example.com` / `demo1234` | Everything: reviews jobs, technicians, stock and staff |
| Technician, Arun Kumar      | phone `9000000001`               | Chennai, online. Has the most tickets                  |
| Technician, Karthik Raja    | phone `9000000002`               | Chennai, online                                        |
| Technician, Imran Sheikh    | phone `9000000003`               | Chennai, **offline** until toggled on                  |
| Technician, Naveen Gowda    | phone `9000000004`               | Bengaluru, online                                      |

Technicians sign in with `POST /auth/otp/request`; in dev mode the response carries the
code as `devCode` (see [Login codes](#login-codes) for the waits and the lockout).

### Devices a technician can fit right away

| Holder       | AIS                                  | Non-AIS                              | AIS-4G                               | Dashcam                           | Fuel sensor                | Relay                      |
| ------------ | ------------------------------------ | ------------------------------------ | ------------------------------------ | --------------------------------- | -------------------------- | -------------------------- |
| `9000000001` | `359990100001014`, `359990100001022` | `359990200001013`, `359990200001021` | `359990300001012`, `359990300001020` | `359990400001011`                 | `FS-000101`, `FS-000102`   | `RL-000101`, `RL-000102`   |
| `9000000002` | `359990100002012`, `359990100002020` | `359990200002011`, `359990200002029` | `359990300002010`, `359990300002028` | `359990400002019`                 | `FS-000201`, `FS-000202`   | `RL-000201`, `RL-000202`   |
| `9000000003` | `359990100003010`, `359990100003028` | `359990200003019`, `359990200003027` | `359990300003018`, `359990300003026` | `359990400003017`                 | `FS-000301`, `FS-000302`   | `RL-000301`, `RL-000302`   |
| `9000000004` | `359990100004018`                    | `359990200004017`                    | `359990300004016`                    | `359990400004015`                 | `FS-000401`                | `RL-000401`                |
| Warehouse    | `359990100000016`, `…024`, `…032`    | `359990200000015`, `…023`, `…031`    | `359990300000014`, `…022`, `…030`    | `359990400000013`, `…021`, `…039` | `FS-000001` to `FS-000003` | `RL-000001` to `RL-000003` |

Warehouse devices can be claimed from the technician app ("Add GPS") or issued by the
admin. `9000000001` also has one device in the Lost tab (`359990100001907`).

### Tickets

| Ticket                                                           | State       | What it is                                                                                                            | Assignee     |
| ---------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------- | ------------ |
| `1000016`                                                        | OPEN        | AIS + relay, Chennai. Raised at seed time: live offers for `…001` and `…002`                                          | -            |
| `1000017`                                                        | OPEN        | Dashcam, Bengaluru. Live offer for `…004`                                                                             | -            |
| `1000015`                                                        | OPEN        | AIS-4G, Chennai. All three offers expired: needs a re-broadcast or a manual assign                                    | -            |
| `1000009`                                                        | ASSIGNED    | Non-AIS installation, nothing started                                                                                 | `9000000001` |
| `1000003`                                                        | ASSIGNED    | **Stale service ticket** (41 days old) on `TN11BX6606`; its tracker `359990200003506` is offline                      | `9000000001` |
| `1000010`                                                        | ASSIGNED    | Service on a fuel-sensor vehicle (`TN22DK7302`, tracker `359990300002507`, sensor `FS-000250`), assigned by the admin | `9000000002` |
| `1000008`                                                        | IN_PROGRESS | Fuel-sensor plan, GPS steps 1 and 2 done with `359990100001519`. Next: connectivity                                   | `9000000001` |
| `1000011`                                                        | REWORK      | Non-AIS installation sent back with a note; the photos step is reopened                                               | `9000000001` |
| `1000012`                                                        | IN_REVIEW   | AIS-4G + relay installation                                                                                           | `9000000002` |
| `1000014`                                                        | IN_REVIEW   | Service with the tracker replaced: approving marks `359990100001501` faulty                                           | `9000000002` |
| `1000001`, `1000002`, `1000004`, `1000006`, `1000007`, `1000013` | CLOSED      | Finished installations (Non-AIS, AIS + relay, fuel sensor, dashcam, Bengaluru, today)                                 | various      |
| `1000005`                                                        | CANCELLED   | Cancelled after it was accepted                                                                                       | `9000000003` |

Offers expire 30 minutes after the seed runs; after that `1000016` and `1000017` also show
as unclaimed with expired offers.

## The simulator

With `DEVICE_GATEWAY=simulator` the "telematics platform" is a table (`sim_devices`). A
tracker or dashcam the simulator has never seen is healthy: online, SIM verified, power
connected, **ignition off**, GPS fix at the centre of its ticket's city, relay normal,
cameras fine, no fuel sensor paired. `PATCH /api/v1/simulator/devices/:identifier` flips
any of it.

Who may call the simulator routes is set by `SIMULATOR_CONTROLS` and reported to the apps
as `simulatorControls` in `GET /config`:

| Value                              | Staff      | Technician                                                                                                                                             |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `all` (default outside production) | any device | only the tracker bound to, or already on the vehicle of, a ticket assigned to them that is `ASSIGNED`, `IN_PROGRESS` or `REWORK`; anything else is 403 |
| `staff`                            | any device | 403                                                                                                                                                    |
| `off` (default in production)      | 404        | 404                                                                                                                                                    |

The technician app's Simulator chip (the one-phone demo flow) appears only with `all`; the
console's Simulator page appears unless `off`.

Every check first requires the device to be **live**: online, with a packet in the last
five minutes. What each check needs beyond that:

| Step              | Passes when                                                                                               | From the default state                                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Connectivity      | online, SIM verified                                                                                      | passes                                                                                                                                                                               |
| Power check 1     | power connected, ignition off                                                                             | passes                                                                                                                                                                               |
| Power check 2     | power connected, ignition on                                                                              | `{"ignition": true}`                                                                                                                                                                 |
| Location          | GPS fix; within 500 m of the phone if the phone sent a position                                           | passes when the phone omits its position, or is at the city centre (Chennai `13.0827, 80.2707`, Bengaluru `12.9716, 77.5946`); otherwise move the device with `{"lat": …, "lng": …}` |
| Relay             | `POST /tickets/:id/relay` IMMOBILISE, then MOBILISE, both through this ticket since its relay step opened | turn the key off first (`{"ignition": false}`: immobilise is refused with the ignition on), then send both commands                                                                  |
| Camera check      | road camera, cabin camera and memory card healthy                                                         | passes                                                                                                                                                                               |
| Fuel pairing      | `POST /tickets/:id/fuel/pair` after Basic details                                                         | call pair                                                                                                                                                                            |
| Fuel calibration  | at least two points, volume and reading both rising                                                       | change `{"fuelRaw": …}` between captures                                                                                                                                             |
| Fuel verification | the device reports litres within the tank capacity                                                        | passes once calibrated                                                                                                                                                               |

The seeded stale service ticket starts with its device offline: send `{"online": true}`.

Cancelling a ticket whose tracker is holding the vehicle immobilised sends the restore
command as part of the cancel and notes the outcome on the timeline. The assigned
technician can also send `MOBILISE` whenever that tracker reports `IMMOBILISED`, whatever
state the ticket is in.

## How the code is laid out

```
src/
  server.ts         process entry: config, database, migrations, seed, listen
  app.ts            buildApp(deps): the Fastify instance; tests inject db, clock, gateway...
  config.ts         environment parsing (zod)
  static.ts         serving the built frontends
  core/             errors, auth guard, registerRoute, event bus, clock, transactions
  db/               schema, client (PGlite or node-postgres), migrate, seed and reset scripts
    demo/           the demo data, written through the same services the routes call
  gateway/          DeviceGateway interface and the simulator
  storage/          FileStorage interface, local disk, signed URLs
  modules/          one folder per area: routes.ts (thin) + service.ts (the rules)
drizzle/            generated SQL migrations (committed)
scripts/            gen-api-docs.ts
test/               one file per area, helpers/ for the app, fixtures and flows
```

Three rules hold everywhere:

- Routes are registered from the contract with `registerRoute(app, routes.x.y, handler)`.
  It enforces the route's `auth`, parses params, query and body with the route's schemas
  and parses the handler's result with the response schema, in every environment: only
  fields the contract names leave the server, and a drift from the contract fails a test
  (and is a 500 in production) instead of reaching a client.
- Services take a `ctx` (database, clock, gateway, storage, event bus, config) and are the
  only place with business rules. `inTransaction(ctx, …)` runs a unit of work atomically
  and releases its realtime events only after the commit.
- The device gateway is never called inside a database transaction; the simulator
  happens to be local, a vendor platform will not be.

Two more that the tests lean on:

- A validator decides on a snapshot, outside any transaction. Whatever another request
  could change in the meantime (the photos, who holds a device) is checked again in the
  step's transaction, under the ticket's row lock (and the device's, when one is bound).
- A failed query is logged as its SQLSTATE and the driver's message, never with the values
  that were bound to it, and its message is never sent to a client.

## Replacing the stand-ins

| Stand-in             | Interface                                | Wire it in                                                                                               |
| -------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Device simulator     | `DeviceGateway` (`src/gateway/types.ts`) | `buildApp({ gateway })`; the simulator routes then answer 404                                            |
| On-screen OTP        | `OtpSender` (`src/core/context.ts`)      | `buildApp({ otpSender })`, `OTP_DEV_MODE=false`. Until then technicians cannot sign in with dev mode off |
| Local-disk photos    | `FileStorage` (`src/storage/types.ts`)   | `buildApp({ storage })`                                                                                  |
| In-process event bus | `EventBus` (`src/core/bus.ts`)           | `buildApp({ bus })`                                                                                      |
