# Field Service Platform

Ticketing for fleet-IoT field work. Sales raises a job, every technician in the city gets
the offer on their phone, the first to accept owns it, and the app walks them through
the installation or repair step by step, checking live device data at each stage, until
the IoT team reviews the evidence and activates the device.

| App                | Path                | What it is                                                                         |
| ------------------ | ------------------- | ---------------------------------------------------------------------------------- |
| **Technician app** | `apps/technician`   | Mobile-first installable PWA: job offers, tickets, guided steps, photos, inventory |
| **Console**        | `apps/console`      | Back office: raise tickets, dispatch, IoT review queue, technicians, device stock  |
| **API**            | `apps/api`          | Node + Fastify + Postgres, realtime over server-sent events                        |
| **Contract**       | `packages/contract` | Shared enums, zod schemas, route table, workflow rules, typed client               |
| **Brand**          | `packages/brand`    | Product name, contacts, icon and theme tokens. Rebrand here                        |

## Quick start

Requires Node 20.11 or newer. No database to install: development runs on an embedded
Postgres (PGlite) and seeds itself with demo data on first boot.

```bash
npm install
npm run dev
```

| Service        | URL                            |
| -------------- | ------------------------------ |
| Technician app | http://localhost:5173          |
| Console        | http://localhost:5174/console/ |
| API            | http://localhost:4000/api/v1   |

To use the technician app from a phone on the same network, open
`http://<your-computer-ip>:5173`. Camera scanning and install-to-home-screen need HTTPS,
so for that put the dev server behind a tunnel or deploy the production build.

### Demo logins

| Role        | Where          | Login                                                                                                                           |
| ----------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Technician  | Technician app | Phone `9000000001`, `9000000002`, `9000000003` (Chennai) or `9000000004` (Bengaluru). The OTP is shown on screen in development |
| Sales (CRO) | Console        | `sales@example.com` / `demo1234`                                                                                                |
| Admin       | Console        | `admin@example.com` / `demo1234`                                                                                                |

### Try the whole loop in five minutes

1. Open the technician app in two browser windows and sign in as `9000000001` and
   `9000000002`.
2. In the console, sign in as sales and **raise a ticket** for Chennai.
3. Both technician windows show the **job offer**. Accept in one; the other is told the
   job is taken.
4. In the winning window open the ticket and work through the steps. The **Simulator**
   chip stands in for the real device: flip ignition, power, GPS fix and fuel level to
   make each check pass or fail.
5. Upload the photos and **submit**.
6. In the console, sign in as admin, open the **review queue**, approve or send it
   back with a note.

## Scripts

| Command               | Does                                                            |
| --------------------- | --------------------------------------------------------------- |
| `npm run dev`         | API + both apps with hot reload                                 |
| `npm run build`       | Production builds of both apps and the API                      |
| `npm start`           | Run the built API; it also serves both built apps (one process) |
| `npm test`            | Contract and API test suites                                    |
| `npm run e2e`         | Playwright end-to-end suite across both apps (build first)      |
| `npm run screenshots` | Regenerate `docs/screenshots/` from the seeded demo data        |
| `npm run typecheck`   | TypeScript across all workspaces                                |
| `npm run lint`        | ESLint                                                          |
| `npm run format`      | Prettier                                                        |
| `npm run db:reset`    | Wipe the dev database and reseed demo data                      |

## Rebranding

Edit two files in `packages/brand/src/`:

- `index.ts`: product name, app names, support phone and email, theme colour
- `theme.css`: the brand colour scale, status colours, font, radii

Replace `icon.svg` and run `npm run icons -w @fsm/technician` to regenerate the PWA
icons. Nothing else in the repo hard-codes the name or a colour.

## Production

```bash
npm run build
NODE_ENV=production \
DATABASE_URL=postgres://... \
JWT_SECRET=<32+ random characters> \
FILE_SIGNING_SECRET=<32+ random characters> \
BOOTSTRAP_ADMIN_EMAIL=you@yourcompany.com \
BOOTSTRAP_ADMIN_PASSWORD=<12+ characters> \
npm start
```

One Node process serves the API under `/api/v1`, the technician PWA at `/` and the
console at `/console/`. The first boot creates the admin account from the two
`BOOTSTRAP_ADMIN_*` variables; that admin adds the rest of the staff from the console's
Staff page.

In production mode the API refuses to start with missing, short or development
secrets, without `DATABASE_URL`, or with the development OTP or demo seeding switched
on, and the device simulator controls are off. For a hosted demo that should behave
like development, set `ALLOW_INSECURE_DEMO=true` (and `SIMULATOR_CONTROLS=all` if you
want the simulator). Every variable is listed in
[docs/02-architecture.md](docs/02-architecture.md#8-configuration-appsapienv). A
`Dockerfile` is included as a starting point; it has not been exercised yet.

Before real use, replace the three development stand-ins: the device **simulator**, the
on-screen **OTP**, and **local-disk** photo storage. Each sits behind an interface; see
the roadmap.

## Documentation

| Doc                                        | Read it for                                                       |
| ------------------------------------------ | ----------------------------------------------------------------- |
| [01 Product spec](docs/01-product-spec.md) | What the product does, screen by screen, and the ticket lifecycle |
| [02 Architecture](docs/02-architecture.md) | System shape, data model, workflow engine, settled behaviour      |
| [03 Design brief](docs/03-design.md)       | Visual and interaction rules for both apps                        |
| [04 API reference](docs/04-api.md)         | Every endpoint, error code and realtime event (generated)         |
| [05 Roadmap](docs/05-roadmap.md)           | What is not built yet and where it plugs in                       |
