# Product spec

Reverse-engineered from twelve screenshots of the reference technician app plus the
product owner's description of dispatch. This is the behaviour we are building; branding
and visual design are our own.

Legend: **[seen]** observed in a screenshot · **[described]** stated by the product owner ·
**[inferred]** not visible, designed by us to complete the flow.

## 1. What the product is

A field-service ticketing system for a fleet-telematics company. The company sells
trackers, fuel sensors, immobiliser relays and dashcams to fleet owners. Someone has to
drive to the truck, fit the hardware, prove it works and hand it over. This system runs
that last mile.

| Actor                                | Uses           | Does                                                                          |
| ------------------------------------ | -------------- | ----------------------------------------------------------------------------- |
| **CRO** (sales / customer relations) | Console        | Raises a ticket when a fleet owner buys or reports a fault                    |
| **Technician**                       | Technician app | Gets the job offer, accepts, does the install or repair step by step, submits |
| **Admin**                            | Console        | Reviews submitted evidence, onboards technicians, manages stock, assigns jobs |
| **FO** (fleet owner)                 | nothing        | The customer. Receives calls from the technician                              |

## 2. Glossary

| Term         | Meaning                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------- |
| FO           | Fleet owner, the customer whose vehicle is being fitted                                  |
| CRO          | Customer relationship officer, the sales contact who raised the ticket                   |
| AIS / AIS-4G | Tracker certified to India's AIS-140 standard (2G or 4G)                                 |
| Non-AIS      | Tracker without AIS-140 certification                                                    |
| Plan         | What the FO bought. Shown as "Device Type" on the ticket. Decides hardware and workflows |
| Relay        | Immobiliser wired into the ignition line so the vehicle can be disabled remotely         |
| Fuel sensor  | Tank probe paired to the tracker; needs calibration against known fuel volumes           |
| IMEI         | 15-digit identifier of a tracker or dashcam                                              |
| IoT team     | Back-office team that reviews install data "before activating"                           |
| Workflow     | An ordered list of steps for one piece of hardware on a ticket                           |

## 3. Ticket lifecycle

```
            raise                accept / assign            first step done
 (CRO) ───────────▶ OPEN ───────────────────────▶ ASSIGNED ─────────────────▶ IN_PROGRESS
                     │  offered to every                                          │
                     │  technician in the city                                    │ submit
                     ▼                                                            ▼
                 CANCELLED ◀──── cancel (any state before CLOSED)             IN_REVIEW
                                                                               │      │
                                                              reject (note)    │      │ approve
                                             REWORK ◀──────────────────────────┘      ▼
                                               │  redo steps, submit again          CLOSED
                                               └──────────────▶ IN_REVIEW       (device activated)
```

- Technician **Open tickets** tab = `ASSIGNED`, `IN_PROGRESS`, `REWORK`, `IN_REVIEW`.
- Technician **Closed tickets** tab = `CLOSED`, `CANCELLED`.
- Steps are editable only in `ASSIGNED`, `IN_PROGRESS`, `REWORK`.

## 4. Dispatch: how a job reaches a technician **[described]**

1. CRO raises a ticket in the console. Status `OPEN`.
2. The system creates a **job offer** for every technician whose city matches the
   ticket's city and pushes it to their phones in real time.
3. Each technician sees a **job offer pop-up**: job type, plan, vehicle number, city,
   appointment window, whether a relay is included, whether a service charge applies.
   The FO's name, phone and street address are withheld until someone accepts.
4. **First accept wins.** The accept is a single atomic update; a second technician
   tapping a moment later gets "This job was just taken by another technician".
5. The winner's ticket appears under Open tickets with every client detail. Everyone
   else's pop-up closes.
6. Offers the technician has not answered stay in an "Available jobs" strip on the
   Tickets tab until the ticket is claimed, cancelled or the offer expires (default 30
   minutes). A declined offer disappears for that technician.
7. If nobody accepts, the console shows the ticket as unclaimed. A CRO or admin can
   re-broadcast it or assign it to a named technician.

## 5. Technician app screens

### 5.1 Login **[inferred]**

Phone number, then a 6-digit OTP. In development the OTP is shown on screen. The screen says
the same thing for every number ("If this number is registered you will receive a code"), so
it cannot be used to find out who is a technician.

### 5.2 Tickets tab **[seen]**

- Header: brand mark, **Call us** button (dials support).
- **Search by truck no.** and a filter button (job type, plan).
- Tabs: **Open tickets** / **Closed tickets**.
- Result count and a **Due date** sort toggle (ascending / descending).
- Ticket card:
  - vehicle number (title) and a status dot with label, e.g. `Installation`, `Service`,
    `Installation in progress (Fuel Sensor)`
  - **Assigned to**: technician name
  - **Due date**
  - **FO phone number**: a **Call FO** button
  - red banner **"Installation pending since N days"** on stale open tickets
  - footer: `ID 1000042` and a chevron into the detail screen
- **[inferred]** "Available jobs" strip above the list when offers are pending.

### 5.3 Job offer pop-up **[described]**

Bottom sheet over whatever screen the technician is on. Accept / Decline. See section 4.

### 5.4 Ticket detail **[seen]**

- Header: back, `ID <ticket id>`.
- Summary card: FO phone number (bold) with status; then **FO name**, **Appointment
  date** (range), **City, State**, **Street address**, **Vehicle number**, **CRO
  contact**, **Device type** (the plan), **Relay installation** (Yes / No),
  **Service charge** (Applicable badge).
- Workflows as step lists. Each step row shows `Step n`, the title and its state:
  green tick (done), **Start** (next), greyed out (locked).
  - Installation, tracker plan: one list, **GPS Installation**.
  - Installation, fuel-sensor plan: two collapsible sections, **GPS Installation** then
    **Fuel Sensor Installation**; the second is locked until the first is finished.
  - Service: **Repair check** first, then the same checks as an installation.
- **[inferred]** On `REWORK`, a banner with the reviewer's note. On `IN_REVIEW`, a
  read-only notice.

### 5.5 Step screens **[seen]**

Header: back, `<vehicle> GPS` (or `Fuel Sensor`), **Reload** (re-read live device data),
**Call us**. A horizontal stepper shows where you are in the workflow.

**GPS installation (8 steps)**

| #   | Step                | What the technician does                           | What must be true to pass                                                                |
| --- | ------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Select vehicle type | Picks body type and battery voltage                | Valid selection                                                                          |
| 2   | Enter IMEI number   | Scans or types the IMEI of the device being fitted | Device is in the technician's inventory **and its type matches the plan**                |
| 3   | Connectivity check  | Powers the device, taps Reload                     | Device online, SIM verified, last packet under 5 minutes old                             |
| 4   | Power check 1       | Ignition **off**                                   | Device reports main power connected and ignition off                                     |
| 5   | Power check 2       | Ignition **on**                                    | Device reports main power connected and ignition on                                      |
| 6   | Location check      | Stands by the vehicle                              | Device has a GPS fix within 500 m of the phone's location                                |
| 7   | Relay check         | Immobilise, try to start the engine, restore       | Both relay commands acknowledged and engine cut confirmed. Skipped when no relay on plan |
| 8   | Installation photos | Uploads each required photo                        | All required slots filled                                                                |

The reference app rejects step 2 or the final submit with _"Device type is not matching
with the plan"_ **[seen]**. We enforce that rule at the IMEI step so the technician finds
out before doing five more checks.

Required photos, GPS **[seen]**: device IMEI · power and ignition connection · earthing
connection · device placement · reflector sticker · vehicle with number plate.

**Fuel sensor installation (5 steps)** **[seen: Basic details, Pairing, Calibration]**

| #   | Step          | What the technician does                                           | What must be true to pass                                         |
| --- | ------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 1   | Basic details | Sensor serial, tank capacity, tank shape, tank height              | Sensor is in inventory; capacity 20 to 1500 L                     |
| 2   | Pairing       | Taps **Pair device**; waits for "Sensor reading" to appear         | Sensor paired to the tracker and a fresh reading received         |
| 3   | Calibration   | At each known volume, captures the live sensor reading             | At least 2 points, readings rise with volume, max within capacity |
| 4   | Verification  | Compares reported level ("40 / 322 L") with the gauge and confirms | Device reports a calibrated level                                 |
| 5   | Photos        | Sensor placement, tank, wiring and seal                            | All required slots filled                                         |

**Service (repair) flow** **[seen]**

Step 1 **Repair check** shows live **GPS data** (device status, ignition status, power
status, SIM number, IMEI, last location, last updated) and, on fuel plans, **Fuel sensor
data** (fuel level, last updated). The technician records the fault and the action taken
(for a fuel sensor: clean, re-calibrate or replace) and continues. If the device was
replaced, step 2 takes the new IMEI from inventory and the old device is marked faulty.
On fuel-sensor plans the fuel-sensor workflow runs again after the service steps.

**Dashcam installation** **[described: dashcams are in scope]**

Vehicle type, IMEI, connectivity, power check 1, power check 2, **camera check** (road
and cabin streams healthy, memory card healthy, angle confirmed), photos.

### 5.6 Submit **[seen]**

After the final photos step the technician submits. Success screen: **"Data captured
successfully! IoT team will review before activating"** with a **Done** button. The ticket
moves to `IN_REVIEW` and becomes read-only.

### 5.7 Inventory tab **[seen]**

- Title **GPS inventory**; tabs **My inventory (n)** and **Lost (n)**.
- Filter chips with counts: All, AIS, Non-AIS, AIS-4G, Fuel sensor, Dashcam, Relay.
- Empty state: "No GPS in this group".
- **Add GPS** button: scan or type an identifier to pull a device from warehouse stock
  into your own inventory.
- **[inferred]** Report a held device as lost; move a lost device back when found.

### 5.8 Account tab **[inferred]**

Name, phone, city; **Available for jobs** toggle; counters (open, in review, rework,
closed this month); support contacts; sign out.

## 6. Console (sales, IoT review, admin) **[inferred from the described back-office]**

| Page         | Who                    | What                                                                                                        |
| ------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| Dashboard    | all staff              | Counts: unclaimed, assigned, in progress, in review, rework, closed this week, techs online                 |
| Tickets      | all staff              | Search and filter every ticket; open one to see details, offers, steps, photos, timeline                    |
| Raise ticket | sales, admin           | Form for the fields in 5.4; on save the job is broadcast                                                    |
| Dispatch     | sales, admin           | On an unclaimed ticket: who was offered, re-broadcast, assign directly, cancel                              |
| Review queue | admin                  | Oldest first. Evidence per step, photos, device health. Approve, or reject with a note and the step to redo |
| Technicians  | all staff; admin adds  | Roster with online status and workload                                                                      |
| Inventory    | all staff; admin edits | Device stock; add devices; issue to a technician or return to stock                                         |
| Staff        | admin                  | Who has a console account and in which role; add a sales or admin account                                   |
| Simulator    | all staff (demo only)  | Flip a device's ignition, power, GPS fix, fuel level, camera health                                         |

Every member of staff can change their own password from the signed-in user area of the sidebar.

## 7. Rules worth knowing

- A technician can open a ticket only if they are its assignee.
- Steps are strictly sequential within a workflow; workflows are sequential within a ticket.
- Check steps take no input from the phone. The server reads live telemetry and decides.
  A failed check returns the list of unmet conditions so the app can show exactly what
  to fix.
- A device can be bound to a ticket only if the technician holds it, or (service tickets)
  it is already installed on that ticket's vehicle.
- Approving a ticket marks its devices `INSTALLED` on the vehicle and closes the ticket.
- Rejecting reopens a chosen step and everything after it.
- Every state change is written to the ticket's timeline.

## 8. Gaps in the reference app we deliberately fixed

| Reference app                                              | Ours                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------- |
| Result count renders as "true Results"                     | Real count                                              |
| Raw JSON error shown to the technician (`400 : {"error"…`) | Plain-language message with the unmet conditions listed |
| Plan mismatch discovered at final submit                   | Caught at the IMEI step                                 |
| Header title overlaps Reload button on long titles         | Title truncates; actions keep their space               |
