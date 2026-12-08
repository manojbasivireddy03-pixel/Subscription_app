# API reference

> Generated from `packages/contract` by `npm run docs:api -w @fsm/api`. Do not edit by
> hand: change the contract, then regenerate.

Every route below is served under `/api/v1`. Schema names such as `TicketDetail`
refer to the zod schemas exported by `@fsm/contract`
(`packages/contract/src/schemas.ts`); the typed client in `client.ts` calls all of them.

## Conventions

- **Auth.** Send `Authorization: Bearer <token>`. Tokens come from the OTP or login routes
  and last 7 days. The Auth column lists the roles a route accepts; the Permission scope
  column is an additional capability that an admin can narrow per role on the Staff page.
- **Role permissions.** `CurrentUser.permissions` lists the signed-in role's active scopes.
  The contract role check remains a hard ceiling, and the API checks both role and scope.
- **Success.** Every successful call answers `200` with JSON.
- **Errors.** Every other response is `{ "error": { "code", "message", "details"? } }`.
  `message` is written for the person using the app and can be shown as it is.
- **Bodies.** JSON. A route without a body can be called with no body at all.
- **Dates.** Timestamps are ISO-8601 in UTC; calendar dates are `YYYY-MM-DD`.
- **Positions.** `TicketWorkflow.position` and `TicketStep.position` start at 1.
- **Sorting.** `GET /me/tickets` sorts by due date. `GET /tickets` sorts by the time the
  ticket was raised, except with `status=IN_REVIEW`, where it sorts by submission time
  (`sort=asc` gives the review queue oldest first).
- **Photo URLs.** `Photo.url` is a path relative to the API origin, signed and valid for
  30 to 60 minutes. Re-read the ticket to get a fresh one.

## Routes

### Config

| Method | Path             | Auth   | Permission scope | Summary                      | Request | Response    |
| ------ | ---------------- | ------ | ---------------- | ---------------------------- | ------- | ----------- |
| GET    | `/api/v1/config` | Public | -                | Runtime switches for clients | -       | `AppConfig` |

### Auth

| Method | Path                           | Auth               | Permission scope | Summary                                                                         | Request                   | Response                 |
| ------ | ------------------------------ | ------------------ | ---------------- | ------------------------------------------------------------------------------- | ------------------------- | ------------------------ |
| POST   | `/api/v1/auth/otp/request`     | Public             | -                | Send a login OTP to a technician phone. Answers the same for any number         | body `OtpRequestBody`     | `OtpRequestResponse`     |
| POST   | `/api/v1/auth/otp/verify`      | Public             | -                | Exchange phone + OTP for a session                                              | body `OtpVerifyBody`      | `Session`                |
| POST   | `/api/v1/auth/login`           | Public             | -                | Login with email and password: staff, and technicians who have set a password   | body `LoginBody`          | `Session`                |
| GET    | `/api/v1/auth/me`              | Any signed-in user | -                | Current user                                                                    | -                         | `CurrentUser`            |
| POST   | `/api/v1/auth/password`        | SALES, ADMIN       | -                | Change my own password. Wrong current password answers INVALID_CREDENTIALS      | body `ChangePasswordBody` | `Ok`                     |
| POST   | `/api/v1/auth/password/forgot` | Public             | -                | Email a technician a link to set a new password. Answers the same for any email | body `ForgotPasswordBody` | `ForgotPasswordResponse` |
| POST   | `/api/v1/auth/password/reset`  | Public             | -                | Set a new password with the token from a password email                         | body `ResetPasswordBody`  | `Ok`                     |

### Technician: my work

| Method | Path                                    | Auth       | Permission scope  | Summary                                            | Request                  | Response             |
| ------ | --------------------------------------- | ---------- | ----------------- | -------------------------------------------------- | ------------------------ | -------------------- |
| GET    | `/api/v1/me/tickets`                    | TECHNICIAN | `field.jobs`      | Technician's open or closed tickets                | query `MyTicketsQuery`   | `TicketList`         |
| GET    | `/api/v1/me/offers`                     | TECHNICIAN | `field.jobs`      | Pending job offers for this technician             | -                        | `{ items: Offer[] }` |
| GET    | `/api/v1/me/stats`                      | TECHNICIAN | `field.account`   | Account tab counters                               | -                        | `MyStats`            |
| PATCH  | `/api/v1/me/availability`               | TECHNICIAN | `field.account`   | Go online or offline for job offers                | body `AvailabilityBody`  | `CurrentUser`        |
| GET    | `/api/v1/me/inventory`                  | TECHNICIAN | `field.inventory` | Devices the technician holds, or has reported lost | query `MyInventoryQuery` | `MyInventory`        |
| POST   | `/api/v1/me/inventory`                  | TECHNICIAN | `field.inventory` | Add a scanned device to my inventory               | body `ClaimDeviceBody`   | `Device`             |
| POST   | `/api/v1/me/inventory/:id/report-lost`  | TECHNICIAN | `field.inventory` | Report a held device as lost                       | -                        | `Device`             |
| POST   | `/api/v1/me/inventory/:id/report-found` | TECHNICIAN | `field.inventory` | Move a lost device back to my inventory            | -                        | `Device`             |

### Job offers

| Method | Path                         | Auth       | Permission scope | Summary                                                           | Request | Response       |
| ------ | ---------------------------- | ---------- | ---------------- | ----------------------------------------------------------------- | ------- | -------------- |
| POST   | `/api/v1/offers/:id/accept`  | TECHNICIAN | `field.jobs`     | Accept a job. First technician wins; others get OFFER_UNAVAILABLE | -       | `TicketDetail` |
| POST   | `/api/v1/offers/:id/decline` | TECHNICIAN | `field.jobs`     | Decline a job offer                                               | -       | `Ok`           |

### Tickets

| Method | Path                                                           | Auth               | Permission scope   | Summary                                                       | Request                            | Response                      |
| ------ | -------------------------------------------------------------- | ------------------ | ------------------ | ------------------------------------------------------------- | ---------------------------------- | ----------------------------- |
| GET    | `/api/v1/tickets`                                              | SALES, ADMIN       | `tickets.view`     | All tickets, filterable (console)                             | query `TicketListQuery`            | `TicketList`                  |
| POST   | `/api/v1/tickets`                                              | SALES, ADMIN       | `tickets.create`   | Raise a ticket and broadcast it to technicians in the city    | body `CreateTicketBody`            | `TicketDetail`                |
| GET    | `/api/v1/tickets/:id`                                          | Any signed-in user | `tickets.view`     | Ticket detail. Assignee or staff only                         | -                                  | `TicketDetail`                |
| GET    | `/api/v1/tickets/:id/offers`                                   | SALES, ADMIN       | `tickets.view`     | Who the ticket was offered to and how they responded          | -                                  | `{ items: OfferRecipient[] }` |
| POST   | `/api/v1/tickets/:id/rebroadcast`                              | SALES, ADMIN       | `tickets.dispatch` | Offer an unclaimed ticket again                               | -                                  | `{ offersCreated: number }`   |
| POST   | `/api/v1/tickets/:id/assign`                                   | SALES, ADMIN       | `tickets.dispatch` | Assign an unclaimed ticket to a technician directly           | body `AssignBody`                  | `TicketDetail`                |
| POST   | `/api/v1/tickets/:id/cancel`                                   | SALES, ADMIN       | `tickets.dispatch` | Cancel a ticket that is not yet closed                        | body `CancelBody`                  | `TicketDetail`                |
| POST   | `/api/v1/tickets/:id/workflows/:workflow/steps/:step/complete` | TECHNICIAN         | `field.jobs`       | Complete a workflow step. Body is STEP_INPUT[step]            | body `STEP_INPUT[step]`, see below | `TicketDetail`                |
| GET    | `/api/v1/tickets/:id/device-health`                            | Any signed-in user | `tickets.view`     | Live telemetry of the tracker on this ticket ("Reload")       | -                                  | `DeviceHealth`                |
| POST   | `/api/v1/tickets/:id/relay`                                    | TECHNICIAN         | `field.jobs`       | Send an immobilise or mobilise command through the relay      | body `RelayCommandBody`            | `DeviceHealth`                |
| POST   | `/api/v1/tickets/:id/fuel/pair`                                | TECHNICIAN         | `field.jobs`       | Pair the fuel sensor with the tracker                         | -                                  | `DeviceHealth`                |
| DELETE | `/api/v1/tickets/:id/photos/:photoId`                          | TECHNICIAN         | `field.jobs`       | Remove an uploaded photo                                      | -                                  | `Ok`                          |
| POST   | `/api/v1/tickets/:id/submit`                                   | TECHNICIAN         | `field.jobs`       | Send the finished job to the IoT team for review              | -                                  | `TicketDetail`                |
| POST   | `/api/v1/tickets/:id/review`                                   | ADMIN              | `tickets.review`   | Approve (activate and close) or reject (send back for rework) | body `ReviewBody`                  | `TicketDetail`                |

### Technicians

| Method | Path                               | Auth         | Permission scope     | Summary                                                               | Request                          | Response                  |
| ------ | ---------------------------------- | ------------ | -------------------- | --------------------------------------------------------------------- | -------------------------------- | ------------------------- |
| GET    | `/api/v1/technicians`              | SALES, ADMIN | `technicians.view`   | Technicians with workload counters; active ones unless includeBlocked | query `TechnicianListQuery`      | `{ items: Technician[] }` |
| POST   | `/api/v1/technicians`              | ADMIN        | `technicians.manage` | Onboard a technician                                                  | body `CreateTechnicianBody`      | `Technician`              |
| PATCH  | `/api/v1/technicians/:id`          | ADMIN        | `technicians.manage` | Change a technician’s details, or block or unblock their sign-in      | body `UpdateTechnicianBody`      | `Technician`              |
| POST   | `/api/v1/technicians/:id/password` | ADMIN        | `technicians.manage` | Set a technician’s password for email sign-in                         | body `SetTechnicianPasswordBody` | `Ok`                      |

### Staff and role permissions

| Method | Path                              | Auth  | Permission scope | Summary                                                  | Request                     | Response                   |
| ------ | --------------------------------- | ----- | ---------------- | -------------------------------------------------------- | --------------------------- | -------------------------- |
| GET    | `/api/v1/staff`                   | ADMIN | `staff.manage`   | Staff and technician accounts for the admin access page  | -                           | `{ items: StaffMember[] }` |
| POST   | `/api/v1/staff`                   | ADMIN | `staff.manage`   | Create a sales or admin account with an initial password | body `CreateStaffBody`      | `StaffMember`              |
| PATCH  | `/api/v1/staff/:id`               | ADMIN | `staff.manage`   | Edit a staff account or block or unblock sign-in         | body `UpdateStaffBody`      | `StaffMember`              |
| GET    | `/api/v1/staff/permissions`       | ADMIN | `staff.manage`   | Permission scopes configured for each role               | -                           | `RolePermissions`          |
| PATCH  | `/api/v1/staff/permissions/:role` | ADMIN | `staff.manage`   | Update the permission scopes for one role                | body `RolePermissionUpdate` | `RolePermissionSet`        |

### Devices

| Method | Path                            | Auth         | Permission scope   | Summary                                                                 | Request                                 | Response     |
| ------ | ------------------------------- | ------------ | ------------------ | ----------------------------------------------------------------------- | --------------------------------------- | ------------ |
| GET    | `/api/v1/devices`               | SALES, ADMIN | `inventory.view`   | Device stock                                                            | query `DeviceListQuery`                 | `DeviceList` |
| POST   | `/api/v1/devices/:id/assign`    | ADMIN        | `inventory.manage` | Issue a device to a technician, or return it to stock with null         | body `{ technicianId: string \| null }` | `Device`     |
| POST   | `/api/v1/devices/:id/defective` | ADMIN        | `inventory.manage` | Take a device out of use as defective. Return it to stock once repaired | -                                       | `Device`     |

### Stock and item models

| Method | Path                                | Auth  | Permission scope   | Summary                                                                          | Request                    | Response                                  |
| ------ | ----------------------------------- | ----- | ------------------ | -------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------- |
| GET    | `/api/v1/stock/models`              | ADMIN | `inventory.view`   | The item catalogue with unit counts per model and for the whole warehouse        | query `ItemModelListQuery` | `ItemModelList`                           |
| POST   | `/api/v1/stock/models`              | ADMIN | `inventory.manage` | Add an item model to the catalogue                                               | body `ItemModelBody`       | `ItemModel`                               |
| PATCH  | `/api/v1/stock/models/:id`          | ADMIN | `inventory.manage` | Rename an item model or change its tax defaults                                  | body `UpdateItemModelBody` | `ItemModel`                               |
| DELETE | `/api/v1/stock/models/:id`          | ADMIN | `inventory.manage` | Remove an item model that never received stock                                   | -                          | `Ok`                                      |
| GET    | `/api/v1/stock/models/:id/receipts` | ADMIN | `inventory.view`   | Stock receipts recorded against one item model, newest first                     | -                          | `StockReceiptList`                        |
| POST   | `/api/v1/stock/receipts`            | ADMIN | `inventory.manage` | Record stock that arrived at the warehouse (an inward entry)                     | body `ReceiveStockBody`    | `{ receiptId: number, quantity: number }` |
| POST   | `/api/v1/stock/models/:id/move`     | ADMIN | `inventory.manage` | Counted items: issue to a technician, mark defective, or put repaired units back | body `MoveStockBody`       | `ItemModel`                               |

### Dashboard

| Method | Path                        | Auth         | Permission scope | Summary               | Request | Response           |
| ------ | --------------------------- | ------------ | ---------------- | --------------------- | ------- | ------------------ |
| GET    | `/api/v1/dashboard/summary` | SALES, ADMIN | `dashboard.view` | Console home counters | -       | `DashboardSummary` |

### Subscription plans

| Method | Path                | Auth         | Permission scope | Summary                                                            | Request               | Response           |
| ------ | ------------------- | ------------ | ---------------- | ------------------------------------------------------------------ | --------------------- | ------------------ |
| GET    | `/api/v1/plans`     | SALES, ADMIN | `plans.view`     | Subscription plans. activeOnly=true for the plans that can be sold | query `PlanListQuery` | `PlanList`         |
| POST   | `/api/v1/plans`     | ADMIN        | `plans.manage`   | Add a subscription plan                                            | body `CreatePlanBody` | `SubscriptionPlan` |
| PATCH  | `/api/v1/plans/:id` | ADMIN        | `plans.manage`   | Change a plan, or deactivate it so it can no longer be sold        | body `UpdatePlanBody` | `SubscriptionPlan` |

### Customers

| Method | Path                | Auth         | Permission scope | Summary                                                      | Request                   | Response       |
| ------ | ------------------- | ------------ | ---------------- | ------------------------------------------------------------ | ------------------------- | -------------- |
| GET    | `/api/v1/customers` | SALES, ADMIN | `sales.view`     | Fleet owners, for picking an existing customer on a new sale | query `CustomerListQuery` | `CustomerList` |

### Sales

| Method | Path                        | Auth         | Permission scope | Summary                                                                                                               | Request                  | Response   |
| ------ | --------------------------- | ------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------- |
| GET    | `/api/v1/sales`             | SALES, ADMIN | `sales.view`     | Sales, newest first                                                                                                   | query `SaleListQuery`    | `SaleList` |
| GET    | `/api/v1/sales/:id`         | SALES, ADMIN | `sales.view`     | One sale with its customer and subscriptions                                                                          | -                        | `Sale`     |
| POST   | `/api/v1/sales`             | SALES, ADMIN | `sales.manage`   | Record a sale: the customer, a plan and the vehicles. Raises one installation ticket and one subscription per vehicle | body `CreateSaleBody`    | `Sale`     |
| PATCH  | `/api/v1/sales/:id/payment` | SALES, ADMIN | `sales.manage`   | Record the payment of a sale, e.g. mark it paid                                                                       | body `UpdatePaymentBody` | `Sale`     |

### Subscription users

| Method | Path                          | Auth  | Permission scope        | Summary                                                                    | Request                       | Response           |
| ------ | ----------------------------- | ----- | ----------------------- | -------------------------------------------------------------------------- | ----------------------------- | ------------------ |
| GET    | `/api/v1/customer-users`      | ADMIN | `customer_users.manage` | People at each customer who sign in to its software, with seats used       | query `CustomerUserListQuery` | `CustomerUserList` |
| POST   | `/api/v1/customer-users`      | ADMIN | `customer_users.manage` | Add a user to a customer, within the users its active software plans allow | body `CreateCustomerUserBody` | `CustomerUser`     |
| PATCH  | `/api/v1/customer-users/:id`  | ADMIN | `customer_users.manage` | Change a user, or deactivate them to free their seat                       | body `UpdateCustomerUserBody` | `CustomerUser`     |
| GET    | `/api/v1/customers/:id/seats` | ADMIN | `customer_users.manage` | Users a customer may have, and how many are in use                         | -                             | `CustomerSeats`    |

### Subscriptions

| Method | Path                                 | Auth  | Permission scope       | Summary                                                              | Request                       | Response           |
| ------ | ------------------------------------ | ----- | ---------------------- | -------------------------------------------------------------------- | ----------------------------- | ------------------ |
| GET    | `/api/v1/subscriptions`              | ADMIN | `subscriptions.manage` | Every subscription with customer, vehicle, plan, dates and days left | query `SubscriptionListQuery` | `SubscriptionList` |
| POST   | `/api/v1/subscriptions/:id/extend`   | ADMIN | `subscriptions.manage` | Add days of cover to an active subscription                          | body `ExtendSubscriptionBody` | `Subscription`     |
| POST   | `/api/v1/subscriptions/:id/lifetime` | ADMIN | `subscriptions.manage` | Turn an active subscription into one that never ends                 | -                             | `Subscription`     |
| POST   | `/api/v1/subscriptions/:id/cancel`   | ADMIN | `subscriptions.manage` | Cancel an active subscription, with a reason                         | body `CancelSubscriptionBody` | `Subscription`     |

### Simulator

| Method | Path                                    | Auth               | Permission scope   | Summary                                                                        | Request               | Response       |
| ------ | --------------------------------------- | ------------------ | ------------------ | ------------------------------------------------------------------------------ | --------------------- | -------------- |
| GET    | `/api/v1/simulator/devices/:identifier` | Any signed-in user | `simulator.manage` | Simulated device state. Who may call it depends on AppConfig.simulatorControls | -                     | `DeviceHealth` |
| PATCH  | `/api/v1/simulator/devices/:identifier` | Any signed-in user | `simulator.manage` | Flip simulated device state (ignition, power, GPS fix, fuel level...)          | body `SimulatorPatch` | `DeviceHealth` |

### Not in the route table

| Method | Path                         | Auth                  | Permission scope        | Summary                                                                     | Request                                                                                                   | Response                                 |
| ------ | ---------------------------- | --------------------- | ----------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| POST   | `/api/v1/tickets/:id/photos` | TECHNICIAN (assignee) | `field.jobs`            | Upload one photo into a slot. Uploading to a filled slot replaces the photo | `multipart/form-data`: text fields `workflow` and `slot`, then file `file`. JPEG, PNG or WebP, up to 8 MB | `Photo`                                  |
| GET    | `/api/v1/files/:photoId`     | Signed URL            | Signed URL              | Photo bytes. The URL comes from `Photo.url`; no bearer token is needed      | query `exp`, `sig`                                                                                        | image bytes                              |
| GET    | `/api/v1/events`             | Any signed-in user    | Filtered by event scope | Server-sent events stream. Bearer token in the `Authorization` header       | -                                                                                                         | `text/event-stream`, see Realtime events |
| GET    | `/healthz`                   | Public                | -                       | Liveness and database check                                                 | -                                                                                                         | `{ status: "ok", version: string }`      |

## Step inputs

Body of `POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete`, by step.
Check steps take `{}`: the server reads live device telemetry and decides.

| Step               | Title               | Body                                                                                                         |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `REPAIR_CHECK`     | Repair check        | `{ issue: RepairIssue, actions: RepairAction[], notes?: string }`                                            |
| `VEHICLE_TYPE`     | Select vehicle type | `{ vehicleType: VehicleType, batteryVoltage: BatteryVoltage }`                                               |
| `IMEI`             | Enter IMEI number   | `{ imei: Imei }`                                                                                             |
| `CONNECTIVITY`     | Connectivity check  | `{}`                                                                                                         |
| `POWER_1`          | Power check 1       | `{}`                                                                                                         |
| `POWER_2`          | Power check 2       | `{}`                                                                                                         |
| `LOCATION`         | Location check      | `{ phone?: { lat: number, lng: number, accuracyMetres?: number } }`                                          |
| `RELAY`            | Relay check         | `{ engineCutConfirmed: true }`                                                                               |
| `CAMERA_CHECK`     | Camera check        | `{ angleConfirmed: true }`                                                                                   |
| `FUEL_BASIC`       | Basic details       | `{ sensorSerial: DeviceIdentifier, tankCapacityLitres: number, tankShape: TankShape, tankHeightMm: number }` |
| `FUEL_PAIRING`     | Pairing             | `{}`                                                                                                         |
| `FUEL_CALIBRATION` | Calibration         | `{ points: CalibrationPoint[] }`                                                                             |
| `FUEL_VERIFY`      | Verification        | `{ confirmed: true }`                                                                                        |
| `PHOTOS`           | Installation photos | `{}`                                                                                                         |

## Error codes

| Code                      | HTTP | Meaning                                                                                                                                                               | `details`                                                                    |
| ------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `UNAUTHENTICATED`         | 401  | Missing, invalid or expired token, or the user was deactivated                                                                                                        | -                                                                            |
| `FORBIDDEN`               | 403  | Wrong role or missing permission scope, not the assignee of the ticket, a bad photo signature, or a simulated device the caller may not touch                         | -                                                                            |
| `NOT_FOUND`               | 404  | No such route, ticket, offer or photo, or the simulator is switched off                                                                                               | -                                                                            |
| `VALIDATION_ERROR`        | 400  | Params, query or body failed schema validation, or a field broke a business rule                                                                                      | `{ fieldErrors: Record<string, string[]>, formErrors: string[] }`            |
| `INVALID_OTP`             | 400  | Wrong, expired or already used OTP (one answer for all three), or the number is locked for 15 minutes after five wrong attempts                                       | -                                                                            |
| `INVALID_CREDENTIALS`     | 401  | Wrong email or password, or a wrong current password when changing it                                                                                                 | -                                                                            |
| `RATE_LIMITED`            | 429  | Too many requests to an auth route from one address, or a login code requested for a phone too soon (30 s), too often (5 in 15 minutes) or while the number is locked | -                                                                            |
| `OFFER_UNAVAILABLE`       | 409  | Another technician accepted first, the offer expired or the ticket was cancelled                                                                                      | -                                                                            |
| `INVALID_STATE`           | 409  | The ticket or step is not in a state that allows this action                                                                                                          | -                                                                            |
| `STEP_LOCKED`             | 409  | An earlier step (or workflow) must be completed first                                                                                                                 | -                                                                            |
| `CHECK_FAILED`            | 422  | Live device telemetry did not meet the conditions of the step or command                                                                                              | `{ failures: string[] }`, one sentence per unmet condition, ready to display |
| `DEVICE_NOT_FOUND`        | 404  | The identifier is not in inventory, or the ticket has no tracker to read yet                                                                                          | -                                                                            |
| `DEVICE_NOT_IN_INVENTORY` | 409  | The device exists but this technician does not hold it                                                                                                                | -                                                                            |
| `DEVICE_PLAN_MISMATCH`    | 400  | The device type does not match the plan on the ticket                                                                                                                 | -                                                                            |
| `DEVICE_UNAVAILABLE`      | 409  | The device is held by someone else, installed, lost, faulty, or in use on another running ticket                                                                      | -                                                                            |
| `PHOTOS_MISSING`          | 422  | Required photos are not uploaded yet                                                                                                                                  | `{ missing: PhotoSlot[] }`                                                   |
| `FILE_TOO_LARGE`          | 413  | The uploaded photo is over the size limit                                                                                                                             | -                                                                            |
| `UNSUPPORTED_FILE`        | 415  | The uploaded file is not a JPEG, PNG or WebP image                                                                                                                    | -                                                                            |
| `INTERNAL`                | 500  | Unexpected server error                                                                                                                                               | -                                                                            |

## Realtime events

`GET /api/v1/events` is a server-sent events stream. Each frame is
`event: <type>\ndata: <json>\n\n`, where the JSON is one of the shapes below and always
carries `type`. Events are hints: on receipt, refetch the affected queries.

The server ends a stream when its token expires or its user is deactivated (checked at
every ping), when the same user opens a sixth stream (the oldest of them is closed), and
when the client has stopped reading and about 1 MB is waiting for it. Reconnect with
backoff, as the typed client does.

| Event               | Payload (besides `type`)                                                                                                | Permission scope                                              | Sent to                             | When                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `offer.created`     | `{ offer: Offer }`                                                                                                      | `field.jobs`                                                  | The technician the offer belongs to | A ticket is raised or re-broadcast in their city, or they go online with unclaimed tickets waiting                                             |
| `offer.closed`      | `{ offerId: string, ticketId: number, reason: "ACCEPTED_BY_OTHER" \| "CANCELLED" \| "EXPIRED" \| "ASSIGNED_MANUALLY" }` | `field.jobs`                                                  | The technician the offer belongs to | Someone else accepted, the ticket was assigned manually or cancelled, or the offer expired                                                     |
| `ticket.updated`    | `{ ticketId: number, status: TicketStatus }`                                                                            | `field.jobs` for technicians; `tickets.view` for staff        | The assignee and all staff          | Any change to a ticket: raised, accepted, assigned, step completed, submitted, reviewed, cancelled, or its offers were re-broadcast or expired |
| `review.changed`    | -                                                                                                                       | `tickets.review`                                              | ADMIN                               | The review queue changed: a ticket was submitted, approved, rejected, or cancelled while in review                                             |
| `inventory.changed` | -                                                                                                                       | `field.inventory` for technicians; `inventory.view` for staff | The technician whose stock changed  | A device was claimed, reported lost or found, issued or returned by an admin, or installed on approval                                         |
| `ping`              | -                                                                                                                       | Any signed-in user                                            | Every open stream                   | On connect, then every 25 seconds                                                                                                              |
