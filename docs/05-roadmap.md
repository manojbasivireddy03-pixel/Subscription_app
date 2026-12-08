# Roadmap

What v0.1 deliberately leaves out, in the order we would pick it up.

## Before a pilot with real technicians

| Item                          | Why                                                                                        | Where it plugs in                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Vendor device gateway         | The simulator stands in for the telematics platform                                        | Implement `DeviceGateway` (`apps/api/src/gateway`)                        |
| SMS OTP provider              | Dev mode returns the OTP in the API response                                               | Implement `OtpSender`; set `OTP_DEV_MODE=false`                           |
| Background push notifications | Offers reach a technician only while the app is open (SSE). Web Push covers a locked phone | Service worker `push` handler + `web-push` on the API; subscribe on login |
| Object storage for photos     | Local disk does not survive container restarts or scale past one instance                  | Implement `FileStorage` for S3 / GCS                                      |
| Shared event bus              | The in-process bus only works with one API instance                                        | Back `EventBus` with Postgres `LISTEN/NOTIFY` or Redis                    |
| Regional languages            | Technicians read Tamil, Hindi, Telugu, Kannada before English                              | Strings are centralised per feature; add an i18n layer                    |

## Product depth

- **Offline step capture.** Queue photos and step submissions in IndexedDB and replay
  when the network returns. Yards often have poor coverage.
- **Smarter dispatch.** Rank offers by distance and current workload, cap open tickets
  per technician, stagger offers instead of broadcasting to everyone at once.
- **Removal and re-installation tickets.** Two more ticket types with their own workflows.
- **Service-charge collection.** Record payment mode and amount; send a receipt.
- **Technician earnings.** Per-job payout rules and a monthly statement in the Account tab.
- **Photo checks.** Blur and duplicate detection; OCR the IMEI and number-plate photos
  and compare with the ticket.
- **SLA reporting.** Time to claim, time to complete, first-time approval rate, by city
  and technician.
- **Customer notifications.** SMS or WhatsApp to the fleet owner when a technician is
  assigned and when the device is activated.

## Engineering

- CI: typecheck, lint, unit, API and end-to-end tests on every pull request.
- Refresh tokens and device binding for technician sessions.
- Audit log export; editing and deactivating staff accounts (the Staff page only adds
  them); signing out other sessions when a password changes.
- Rate limits per user on write endpoints; request ids threaded through logs.
- Observability: structured logs are in place; add metrics and tracing.

## Known issues in v0.1

Found in QA and review, judged safe to ship in a first version, not yet fixed.

| Area           | Issue                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| Console        | The "Closed this week" tile links to all closed tickets; the list API has no date filter                         |
| Console        | Tables scroll horizontally at 1024 px, hiding row actions until scrolled                                         |
| Technician app | A device already bound to another open ticket still looks free in the inventory picker (the server refuses it)   |
| Technician app | After a failed check the "Not passed yet" list stays until the check is run again, even once readings turn green |
| Technician app | Opening an uncached ticket while offline shows a skeleton under the offline banner instead of a message          |
| Technician app | No button to restore an immobilised vehicle from a cancelled or closed ticket (cancel restores it automatically) |
| API            | Changing a password does not end that user's other sessions (tokens last 7 days)                                 |
| API            | Admin "issue device" and technician "report lost" check then write without the device row lock                   |
| API            | The throttle for unregistered phone numbers is kept per process                                                  |
| Everywhere     | Tested in Chrome only. Safari, Firefox and real phones (camera scan, install to home screen) are unverified      |
