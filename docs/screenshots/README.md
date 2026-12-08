# Screenshots

Both apps on the seeded demo data, in the order of the product's story. Phone shots are
390 x 844 at device scale factor 2; console shots are 1440 x 900.

Regenerate them with `npm run build && npm run screenshots` (the script is
`e2e/screenshots/handover.spec.ts`; it starts its own freshly seeded server).

The dashed **Simulator** chip on the step screens and the **Development OTP** box on the
login screen are the demo stand-ins for the real device and the SMS; neither appears in
production.

## Technician app

| File                                    | What it shows                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `01-technician-login-otp.png`           | Login, second step: the 6-digit code, with the development OTP shown on screen                 |
| `02-technician-tickets.png`             | Tickets tab: the Available jobs strip, open tickets, and a "pending since 41 days" banner      |
| `03-technician-job-offer.png`           | Job-offer sheet: job facts only; the customer's details stay hidden until the job is accepted  |
| `04-technician-ticket-detail.png`       | Ticket detail after accepting: client details, Call FO / Call CRO, the step list               |
| `05-technician-step-imei.png`           | Enter IMEI number: a valid IMEI picked from the technician's own inventory                     |
| `06-technician-power-check-failed.png`  | Power check 1 failing: live readings, the unmet condition, and the plain-language failure list |
| `07-technician-power-check-passing.png` | Power check 2 with every condition met on the live readings, ready to run                      |
| `08-technician-relay-check.png`         | Relay check, second stage: vehicle immobilised, technician confirms the engine did not start   |
| `09-technician-photos.png`              | Installation photos: three of six added, one opened to its preview                             |
| `10-technician-fuel-calibration.png`    | Fuel sensor calibration: the live sensor reading and the points captured so far                |
| `11-technician-success.png`             | "Data captured successfully!" after submitting for IoT review                                  |
| `12-technician-inventory.png`           | GPS inventory: My inventory and Lost tabs, type chips with counts, Add GPS                     |
| `13-technician-account.png`             | Account: profile, Available for jobs switch, ticket counters, support contacts, sign out       |

## Console

| File                                    | What it shows                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `14-console-dashboard.png`              | Dashboard: the eight counters and the two "needs attention" lists                            |
| `15-console-ticket-drawer-dispatch.png` | Tickets table with the drawer open on an unclaimed ticket: who was offered, dispatch actions |
| `16-console-raise-ticket.png`           | Raise ticket form, part filled                                                               |
| `17-console-review.png`                 | Review page: step-by-step evidence on the left, the decision panel on the right              |
| `18-console-inventory.png`              | Inventory: every device, its status, holder and vehicle                                      |
| `19-console-simulator.png`              | Simulator: controls for a tracker on a job in progress, and what the device reports          |
