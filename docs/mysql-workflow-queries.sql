-- ======================================================================================
-- Field Service Platform: every role's actions as MySQL queries, in the order a job happens
-- ======================================================================================
-- Companion to "Role-Workflow-Queries-MySQL.docx". Action ids (A2, S2, T5 ...) match the
-- document, which explains each one.
--
-- Run it on an EMPTY database that already has the tables from mysql-schema.sql:
--     mysql -u <user> -p fsm < mysql-workflow-queries.sql
-- It plays a whole job: the admin sets up staff and stock, sales raises a ticket, the
-- technician signs in, accepts and does the work, the admin rejects once and then approves.
-- A second ticket shows decline, re-broadcast, direct assignment and cancel.
--
-- @variables stand for values the API gets from the request or from the login token.
-- Password and code hashes are placeholders: the application makes the real ones.
-- Checks marked "app refuses if" are done in application code between the statements.
-- ======================================================================================


-- ======================================================================================
-- 1. Set-up: first admin, staff, technician, stock
-- ======================================================================================

-- [A1] First admin account (created when the server starts)
--      Who: System    API: No API call: runs at server start when BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are set

SET @admin_id = UUID();
SET @admin_hash = '$2b$10$BCRYPT.HASH.OF.THE.BOOTSTRAP.PASSWORD.MADE.BY.THE.APP......';

SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1;   -- any row: stop here

INSERT IGNORE INTO users (id, role, name, email, password_hash, is_online, active, created_at)
VALUES (@admin_id, 'ADMIN', 'Administrator', 'admin@example.com', @admin_hash, FALSE, TRUE, UTC_TIMESTAMP(3));

-- [C1] Check the signed-in user on every request
--      Who: Any    API: Any /api/v1/... call that needs a login

SET @user_id = @admin_id;   -- the id inside the login token

SELECT * FROM users WHERE id = @user_id AND active = TRUE LIMIT 1;

-- [C2] Staff login (email and password)
--      Who: Admin    API: POST /api/v1/auth/login

SET @email = 'admin@example.com';

SELECT * FROM users
 WHERE email = LOWER(TRIM(@email)) AND role <> 'TECHNICIAN' AND active = TRUE
 LIMIT 1;

-- [C3] Change my password
--      Who: Admin    API: POST /api/v1/auth/password

SET @user_id = @admin_id;
SET @new_hash = '$2b$10$NEW.BCRYPT.HASH.MADE.BY.THE.APP.FROM.THE.NEW.PASSWORD.....';

SELECT * FROM users WHERE id = @user_id LIMIT 1;   -- app checks the current password

UPDATE users SET password_hash = @new_hash WHERE id = @user_id;

-- [A2] Create a staff account (Sales or Admin)
--      Who: Admin    API: POST /api/v1/staff   (console: Staff tab, "Add staff")

SET @sales_id = UUID();
SET @sales_hash = '$2b$10$BCRYPT.HASH.OF.RAJUS.STARTING.PASSWORD.MADE.BY.THE.APP...';

INSERT IGNORE INTO users (id, role, name, email, password_hash, is_online, active, created_at)
VALUES (@sales_id, 'SALES', 'Raju', 'raju@gmail.com', @sales_hash, FALSE, TRUE, UTC_TIMESTAMP(3));

SELECT ROW_COUNT() AS created;   -- 1 = created, 0 = email already exists

-- [A3] List staff accounts
--      Who: Admin    API: GET /api/v1/staff   (console: Staff tab)

SELECT id, role, name, email, created_at
  FROM users
 WHERE role <> 'TECHNICIAN' AND active = TRUE
 ORDER BY name, email;

-- [A4] Onboard a technician
--      Who: Admin    API: POST /api/v1/technicians   (console: Technicians tab)

SET @tech_id = UUID();

INSERT IGNORE INTO users (id, role, name, phone, city, is_online, active, created_at)
VALUES (@tech_id, 'TECHNICIAN', 'Kumar', '9000000009', 'Chennai', FALSE, TRUE, UTC_TIMESTAMP(3));

SELECT ROW_COUNT() AS created;

-- [A6] Add devices to warehouse stock
--      Who: Admin    API: POST /api/v1/devices   (console: Inventory tab)

INSERT IGNORE INTO devices (id, identifier, type, status, sim_number, updated_at) VALUES
  (UUID(), '356938035643809', 'AIS',         'IN_STOCK', '8991000000000000001', UTC_TIMESTAMP(3)),
  (UUID(), '356938035643817', 'AIS',         'IN_STOCK', '8991000000000000002', UTC_TIMESTAMP(3)),
  (UUID(), 'FS-000123',       'FUEL_SENSOR', 'IN_STOCK', NULL,                  UTC_TIMESTAMP(3));

SELECT ROW_COUNT() AS created;

-- [A7] Issue a device to a technician, or return it to stock
--      Who: Admin    API: POST /api/v1/devices/:id/assign   body { technicianId }  (null = back to stock)

SET @device_id = (SELECT id FROM devices WHERE identifier = '356938035643809');

START TRANSACTION;

SELECT * FROM devices WHERE id = @device_id LIMIT 1;   -- refused if status = 'INSTALLED'

-- Must not be in use on an open ticket (expect no row)
SELECT t.id
  FROM ticket_devices td JOIN tickets t ON t.id = td.ticket_id
 WHERE td.device_id = @device_id AND t.status NOT IN ('CLOSED', 'CANCELLED')
 LIMIT 1;

-- The technician must exist and be active
SELECT id, name FROM users
 WHERE id = @tech_id AND role = 'TECHNICIAN' AND active = TRUE LIMIT 1;

UPDATE devices
   SET status = 'WITH_TECHNICIAN', holder_id = @tech_id,
       ticket_id = NULL, vehicle_number = NULL, updated_at = UTC_TIMESTAMP(3)
 WHERE id = @device_id;
-- Return to stock instead: SET status = 'IN_STOCK', holder_id = NULL, ...

COMMIT;


-- ======================================================================================
-- 2. Sales raises a job; the technician signs in and takes it
-- ======================================================================================

-- [C2] Staff login (email and password)
--      Who: Sales    API: POST /api/v1/auth/login

SET @email = 'raju@gmail.com';

SELECT * FROM users
 WHERE email = LOWER(TRIM(@email)) AND role <> 'TECHNICIAN' AND active = TRUE
 LIMIT 1;

-- [S2] Raise a ticket and offer it to technicians
--      Who: Sales    API: POST /api/v1/tickets   (console: "Raise ticket")
--      Note: Kumar is still offline, so 0 offers are created here.

START TRANSACTION;

-- SERVICE tickets only: the existing device must be installed on this vehicle
-- SELECT * FROM devices WHERE identifier = @existing_device LIMIT 1;

INSERT INTO tickets
  (type, plan, status, vehicle_number, fo_name, fo_phone, cro_id,
   appointment_from, appointment_to, due_date, city, state, street_address,
   relay_installation, service_charge_applicable, issue_description,
   existing_device_identifier, created_at, updated_at)
VALUES
  ('INSTALLATION', 'AIS', 'OPEN', 'TN01AB1234', 'Ravi Transport', '9876543210', @sales_id,
   '2026-12-08', '2026-12-09', '2026-12-09', 'Chennai', 'Tamil Nadu', '12 Anna Salai',
   FALSE, FALSE, NULL,
   NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3));
SET @ticket_id = LAST_INSERT_ID();

-- Checklist for plan AIS (GPS workflow): first step open, the rest locked
INSERT INTO ticket_steps (ticket_id, workflow, step_key, workflow_position, position, status) VALUES
  (@ticket_id, 'GPS', 'VEHICLE_TYPE', 1, 1, 'AVAILABLE'),
  (@ticket_id, 'GPS', 'IMEI',         1, 2, 'LOCKED'),
  (@ticket_id, 'GPS', 'CONNECTIVITY', 1, 3, 'LOCKED'),
  (@ticket_id, 'GPS', 'POWER_1',      1, 4, 'LOCKED'),
  (@ticket_id, 'GPS', 'POWER_2',      1, 5, 'LOCKED'),
  (@ticket_id, 'GPS', 'LOCATION',     1, 6, 'LOCKED'),
  (@ticket_id, 'GPS', 'RELAY',        1, 7, 'LOCKED'),
  (@ticket_id, 'GPS', 'PHOTOS',       1, 8, 'LOCKED');

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'CREATED', @sales_id, 'Installation ticket raised for TN01AB1234', UTC_TIMESTAMP(3));

-- Offer the job to every active, online technician in the ticket's city
INSERT IGNORE INTO job_offers (id, ticket_id, technician_id, status, created_at, expires_at)
SELECT UUID(), @ticket_id, u.id, 'PENDING', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 30 MINUTE
  FROM users u
 WHERE u.role = 'TECHNICIAN' AND u.active = TRUE AND u.is_online = TRUE
   AND LOWER(u.city) = (SELECT LOWER(TRIM(city)) FROM tickets WHERE id = @ticket_id);
SET @offers = ROW_COUNT();

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'BROADCAST', @sales_id, CONCAT('Offered to ', @offers, ' technicians'), UTC_TIMESTAMP(3));

COMMIT;

-- [T1] Request a sign-in code (OTP)
--      Who: Technician    API: POST /api/v1/auth/otp/request   body { phone }

SET @phone     = '9000000009';
SET @code_hash = SHA2('otp:9000000009:123456', 256);   -- the app uses an HMAC with a secret key

SELECT * FROM users
 WHERE phone = @phone AND role = 'TECHNICIAN' AND active = TRUE LIMIT 1;

START TRANSACTION;

SELECT * FROM otp_challenges WHERE phone = @phone FOR UPDATE;
-- app refuses if: locked_until > now
--             or  last_sent_at > now - 30 seconds
--             or  request_count >= 5 and request_window_started_at > now - 15 minutes

INSERT INTO otp_challenges
  (phone, code_hash, expires_at, attempts, last_sent_at, request_count, request_window_started_at)
VALUES
  (@phone, @code_hash, UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE, 0, UTC_TIMESTAMP(3), 1, UTC_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE
  -- MySQL applies these left to right: the window is checked before it is moved
  request_count = IF(request_window_started_at IS NULL
                     OR request_window_started_at <= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE,
                     1, request_count + 1),
  request_window_started_at = IF(request_window_started_at IS NULL
                     OR request_window_started_at <= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE,
                     UTC_TIMESTAMP(3), request_window_started_at),
  code_hash = @code_hash,
  expires_at = UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE,
  attempts = 0,
  last_sent_at = UTC_TIMESTAMP(3);

COMMIT;

-- [T2] Sign in with the code
--      Who: Technician    API: POST /api/v1/auth/otp/verify   body { phone, code }

SELECT * FROM users
 WHERE phone = @phone AND role = 'TECHNICIAN' AND active = TRUE LIMIT 1;

-- Count the guess (counted as wrong until proven right)
UPDATE otp_challenges
   SET attempts = attempts + 1,
       failed_attempts = IF(failed_window_started_at IS NULL
                            OR failed_window_started_at <= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE,
                            1, failed_attempts + 1),
       locked_until = IF(failed_attempts >= 5, UTC_TIMESTAMP(3) + INTERVAL 15 MINUTE, locked_until),
       failed_window_started_at = IF(failed_window_started_at IS NULL
                            OR failed_window_started_at <= UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE,
                            UTC_TIMESTAMP(3), failed_window_started_at)
 WHERE phone = @phone
   AND attempts < 5
   AND expires_at > UTC_TIMESTAMP(3)
   AND (locked_until IS NULL OR locked_until <= UTC_TIMESTAMP(3));
-- ROW_COUNT() = 0: no live code, or the number is locked

SELECT code_hash, locked_until FROM otp_challenges WHERE phone = @phone;
-- app compares the hash of the typed code with code_hash

-- Right code: forget the number. ROW_COUNT() = 1 means signed in.
DELETE FROM otp_challenges WHERE phone = @phone AND code_hash = @code_hash;

-- [T3] Go online ("Available for jobs")
--      Who: Technician    API: PATCH /api/v1/me/availability   body { isOnline }
--      Note: Going online offers Kumar the ticket raised while he was offline.

START TRANSACTION;

UPDATE users SET is_online = TRUE WHERE id = @tech_id;

INSERT IGNORE INTO job_offers (id, ticket_id, technician_id, status, created_at, expires_at)
SELECT UUID(), t.id, @tech_id, 'PENDING', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 30 MINUTE
  FROM tickets t
 WHERE t.status = 'OPEN'
   AND LOWER(t.city) = (SELECT LOWER(TRIM(city)) FROM users WHERE id = @tech_id)
   AND NOT EXISTS (SELECT 1 FROM job_offers o
                    WHERE o.ticket_id = t.id AND o.technician_id = @tech_id)
 ORDER BY t.id;

COMMIT;

-- [T4] See my job offers
--      Who: Technician    API: GET /api/v1/me/offers

SELECT o.id AS offer_id, o.expires_at, t.id AS ticket_id, t.type, t.plan,
       t.vehicle_number, t.city, t.state, t.appointment_from, t.appointment_to, t.due_date,
       t.relay_installation, t.service_charge_applicable
  FROM job_offers o JOIN tickets t ON t.id = o.ticket_id
 WHERE o.technician_id = @tech_id
   AND o.status = 'PENDING' AND o.expires_at > UTC_TIMESTAMP(3)
   AND t.status = 'OPEN'
 ORDER BY o.created_at DESC, t.id DESC;

-- [S4] See who a ticket was offered to
--      Who: Sales    API: GET /api/v1/tickets/:id/offers   (console: Dispatch)

SELECT o.id AS offer_id, o.technician_id, u.name AS technician_name,
       CASE WHEN o.status = 'PENDING' AND o.expires_at <= UTC_TIMESTAMP(3)
            THEN 'EXPIRED' ELSE o.status END AS status,
       o.responded_at
  FROM job_offers o JOIN users u ON u.id = o.technician_id
 WHERE o.ticket_id = @ticket_id
 ORDER BY u.name;

-- [T5] Accept a job (first technician wins)
--      Who: Technician    API: POST /api/v1/offers/:id/accept

SET @offer_id = (SELECT id FROM job_offers
                  WHERE ticket_id = @ticket_id AND technician_id = @tech_id);

START TRANSACTION;

SELECT * FROM job_offers WHERE id = @offer_id AND technician_id = @tech_id LIMIT 1;

UPDATE tickets
   SET assignee_id = @tech_id, status = 'ASSIGNED', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'OPEN' AND assignee_id IS NULL
   AND EXISTS (SELECT 1 FROM job_offers o
                WHERE o.id = @offer_id AND o.status = 'PENDING' AND o.expires_at > UTC_TIMESTAMP(3));
-- ROW_COUNT() = 0: someone else won, or the offer expired -> ROLLBACK

UPDATE job_offers SET status = 'ACCEPTED', responded_at = UTC_TIMESTAMP(3)
 WHERE id = @offer_id AND status = 'PENDING';

UPDATE job_offers SET status = 'EXPIRED'
 WHERE ticket_id = @ticket_id AND status = 'PENDING';

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'ACCEPTED', @tech_id, 'Accepted by Kumar', UTC_TIMESTAMP(3));

COMMIT;


-- ======================================================================================
-- 3. The technician does the work
-- ======================================================================================

-- [T7] Add a scanned device to my inventory
--      Who: Technician    API: POST /api/v1/me/inventory   body { identifier }   (app: Inventory tab, "Add GPS")

SET @scanned = '356938035643817';

UPDATE devices
   SET status = 'WITH_TECHNICIAN', holder_id = @tech_id, updated_at = UTC_TIMESTAMP(3)
 WHERE identifier = @scanned AND status = 'IN_STOCK';

SELECT * FROM devices WHERE identifier = @scanned LIMIT 1;

-- [T9] Report a device lost, or found again
--      Who: Technician    API: POST /api/v1/me/inventory/:id/report-lost  |  /report-found

SET @device2_id = (SELECT id FROM devices WHERE identifier = '356938035643817');

-- Report lost
SELECT t.id
  FROM ticket_devices td JOIN tickets t ON t.id = td.ticket_id
 WHERE td.device_id = @device2_id AND t.status NOT IN ('CLOSED', 'CANCELLED')
 LIMIT 1;   -- expect no row

UPDATE devices SET status = 'LOST', updated_at = UTC_TIMESTAMP(3)
 WHERE id = @device2_id AND holder_id = @tech_id AND status = 'WITH_TECHNICIAN';

-- Report found
UPDATE devices SET status = 'WITH_TECHNICIAN', updated_at = UTC_TIMESTAMP(3)
 WHERE id = @device2_id AND holder_id = @tech_id AND status = 'LOST';

-- [T8] My inventory
--      Who: Technician    API: GET /api/v1/me/inventory?bucket=held|lost

SELECT * FROM devices
 WHERE holder_id = @tech_id AND status IN ('WITH_TECHNICIAN', 'LOST')
 ORDER BY type, identifier;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'VEHICLE_TYPE';
SET @step_title = 'Select vehicle type (GPS Installation)';
SET @step_data  = JSON_OBJECT('vehicleType', 'TRUCK', 'batteryVoltage', '24V');

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T12] IMEI step: link the device to the ticket
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/GPS/steps/IMEI/complete   body { imei }

SET @imei = '356938035643809';

SELECT * FROM devices WHERE identifier = @imei LIMIT 1;
SET @device_id = (SELECT id FROM devices WHERE identifier = @imei);

-- Not in use on another open ticket (expect no row)
SELECT t.id
  FROM ticket_devices td JOIN tickets t ON t.id = td.ticket_id
 WHERE td.device_id = @device_id AND t.status NOT IN ('CLOSED', 'CANCELLED')
   AND t.id <> @ticket_id
 LIMIT 1;

START TRANSACTION;
SELECT * FROM devices WHERE id = @device_id FOR UPDATE;
INSERT INTO ticket_devices (ticket_id, workflow, device_id)
VALUES (@ticket_id, 'GPS', @device_id)
ON DUPLICATE KEY UPDATE device_id = @device_id;
COMMIT;

-- Values for the T11 statements, which complete the step
SET @workflow   = 'GPS';
SET @step       = 'IMEI';
SET @step_title = 'Enter IMEI number (GPS Installation)';
SET @step_data  = (SELECT JSON_OBJECT('imei', identifier, 'deviceType', type,
                                      'simNumber', sim_number)
                     FROM devices WHERE id = @device_id);

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

-- (values set by T12 above)

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'CONNECTIVITY';
SET @step_title = 'Connectivity check (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'POWER_1';
SET @step_title = 'Power check 1 (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'POWER_2';
SET @step_title = 'Power check 2 (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for
--      Note: This ticket has no relay, so the RELAY step is SKIPPED and PHOTOS opens.

SET @workflow   = 'GPS';
SET @step       = 'LOCATION';
SET @step_title = 'Location check (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T13] Relay test (immobilise / restore the vehicle)
--      Who: Technician    API: POST /api/v1/tickets/:id/relay   body { command: "IMMOBILISE" | "MOBILISE" }
--      Note: Changes nothing here: the RELAY step was skipped.

START TRANSACTION;
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

UPDATE ticket_steps
   SET progress = JSON_OBJECT('relay', JSON_OBJECT('immobilisedAt', UTC_TIMESTAMP(3), 'restoredAt', NULL))
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE';
-- after the restore is confirmed, restoredAt is filled in the same way
COMMIT;

-- [Y2] Device simulator state (development and demo only)
--      Who: Technician    API: GET / PATCH /api/v1/simulator/devices/:identifier

SELECT state FROM sim_devices WHERE identifier = '356938035643809';

INSERT INTO sim_devices (identifier, state, updated_at)
VALUES ('356938035643809', JSON_OBJECT('ignition', TRUE, 'gpsFix', TRUE, 'online', TRUE), UTC_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE
  state = JSON_OBJECT('ignition', TRUE, 'gpsFix', TRUE, 'online', TRUE),
  updated_at = UTC_TIMESTAMP(3);

-- [T14] Upload a photo
--      Who: Technician    API: POST /api/v1/tickets/:id/photos   multipart: workflow, slot, file

SET @slot = 'DEVICE_IMEI';
SET @storage_key = CONCAT('tickets/', @ticket_id, '/', UUID(), '.jpg');

START TRANSACTION;

SELECT storage_key FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;   -- old file to delete

DELETE FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;

INSERT INTO ticket_photos
  (id, ticket_id, workflow, slot, storage_key, mime, size_bytes, uploaded_by, created_at)
VALUES
  (UUID(), @ticket_id, 'GPS', @slot, @storage_key, 'image/jpeg', 245760, @tech_id, UTC_TIMESTAMP(3));

COMMIT;

-- [T14] Upload a photo
--      Who: Technician    API: POST /api/v1/tickets/:id/photos   multipart: workflow, slot, file

SET @slot = 'VEHICLE_NUMBER_PLATE';
SET @storage_key = CONCAT('tickets/', @ticket_id, '/', UUID(), '.jpg');

START TRANSACTION;

SELECT storage_key FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;   -- old file to delete

DELETE FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;

INSERT INTO ticket_photos
  (id, ticket_id, workflow, slot, storage_key, mime, size_bytes, uploaded_by, created_at)
VALUES
  (UUID(), @ticket_id, 'GPS', @slot, @storage_key, 'image/jpeg', 245760, @tech_id, UTC_TIMESTAMP(3));

COMMIT;

-- [T15] Remove a photo
--      Who: Technician    API: DELETE /api/v1/tickets/:id/photos/:photoId

SET @photo_id = (SELECT id FROM ticket_photos
                  WHERE ticket_id = @ticket_id AND slot = 'VEHICLE_NUMBER_PLATE');

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;
SELECT * FROM ticket_photos WHERE id = @photo_id AND ticket_id = @ticket_id LIMIT 1;
SELECT status FROM ticket_steps
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND step_key = 'PHOTOS';   -- not COMPLETED

DELETE FROM ticket_photos WHERE id = @photo_id;

COMMIT;
-- then the app deletes the file from storage

-- [T14] Upload a photo
--      Who: Technician    API: POST /api/v1/tickets/:id/photos   multipart: workflow, slot, file

SET @slot = 'VEHICLE_NUMBER_PLATE';
SET @storage_key = CONCAT('tickets/', @ticket_id, '/', UUID(), '.jpg');

START TRANSACTION;

SELECT storage_key FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;   -- old file to delete

DELETE FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;

INSERT INTO ticket_photos
  (id, ticket_id, workflow, slot, storage_key, mime, size_bytes, uploaded_by, created_at)
VALUES
  (UUID(), @ticket_id, 'GPS', @slot, @storage_key, 'image/jpeg', 245760, @tech_id, UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'PHOTOS';
SET @step_title = 'Installation photos (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T16] Submit the job for review
--      Who: Technician    API: POST /api/v1/tickets/:id/submit

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;
SET @was = (SELECT status FROM tickets WHERE id = @ticket_id);

-- Steps still to do (expect no row)
SELECT step_key FROM ticket_steps
 WHERE ticket_id = @ticket_id AND status NOT IN ('COMPLETED', 'SKIPPED')
 ORDER BY workflow_position, position LIMIT 1;

UPDATE tickets SET status = 'IN_REVIEW', submitted_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status IN ('ASSIGNED', 'IN_PROGRESS', 'REWORK');

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'SUBMITTED', @tech_id,
        IF(@was = 'REWORK', 'Resubmitted after rework', 'Submitted for IoT review'), UTC_TIMESTAMP(3));

COMMIT;


-- ======================================================================================
-- 4. Admin reviews: reject, rework, approve
-- ======================================================================================

-- [S3] List and search tickets
--      Who: Admin    API: GET /api/v1/tickets?status=&type=&plan=&city=&assigneeId=&q=&page=&pageSize=

SET @status = 'IN_REVIEW';   -- the admin's review queue

SELECT COUNT(*) AS total FROM tickets WHERE status = @status;

SELECT t.*, u.name AS assignee_name
  FROM tickets t LEFT JOIN users u ON u.id = t.assignee_id
 WHERE t.status = @status
 ORDER BY t.submitted_at DESC, t.id DESC
 LIMIT 20 OFFSET 0;

-- Search example: q = 'ravi'
-- WHERE (t.fo_name LIKE '%ravi%' OR t.fo_phone LIKE '%ravi%'
--        OR t.vehicle_number LIKE '%RAVI%' OR CAST(t.id AS CHAR) LIKE 'ravi%')

-- [C4] Open a ticket (full detail)
--      Who: Admin    API: GET /api/v1/tickets/:id

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;

-- Sales owner and technician names
SELECT u.id, u.name, u.phone, u.email
  FROM users u JOIN tickets t ON u.id IN (t.assignee_id, t.cro_id)
 WHERE t.id = @ticket_id;

-- Checklist, in order
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id ORDER BY workflow_position, position;

-- Photos
SELECT * FROM ticket_photos WHERE ticket_id = @ticket_id ORDER BY created_at, slot;

-- Devices fitted on this ticket
SELECT td.workflow, d.identifier, d.type
  FROM ticket_devices td JOIN devices d ON d.id = td.device_id
 WHERE td.ticket_id = @ticket_id ORDER BY td.workflow;

-- Latest review (approve / reject)
SELECT r.decision, r.note, u.name AS reviewer_name, r.created_at
  FROM ticket_reviews r LEFT JOIN users u ON u.id = r.reviewer_id
 WHERE r.ticket_id = @ticket_id ORDER BY r.id DESC LIMIT 1;

-- Timeline
SELECT e.id, e.type, u.name AS actor_name, e.message, e.created_at
  FROM ticket_events e LEFT JOIN users u ON u.id = e.actor_id
 WHERE e.ticket_id = @ticket_id ORDER BY e.id;

-- [A9] Review: reject a submitted job (send back for rework)
--      Who: Admin    API: POST /api/v1/tickets/:id/review   body { decision: "REJECT", note, reopenFrom? }

SET @reopen_workflow = 'GPS';
SET @reopen_step     = 'PHOTOS';
SET @reopen_title    = 'Installation photos (GPS Installation)';
SET @note            = 'Number plate photo is blurred';

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;   -- must be IN_REVIEW

SELECT workflow_position, position INTO @wp, @pos
  FROM ticket_steps
 WHERE ticket_id = @ticket_id AND workflow = @reopen_workflow AND step_key = @reopen_step;

-- Reopen the chosen step
UPDATE ticket_steps SET status = 'AVAILABLE', progress = NULL, completed_at = NULL
 WHERE ticket_id = @ticket_id AND workflow = @reopen_workflow AND step_key = @reopen_step;

-- Lock every step after it
UPDATE ticket_steps SET status = 'LOCKED', progress = NULL, completed_at = NULL
 WHERE ticket_id = @ticket_id
   AND (workflow_position > @wp OR (workflow_position = @wp AND position > @pos));

UPDATE tickets SET status = 'REWORK', updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'IN_REVIEW';

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'REJECTED', @admin_id,
        CONCAT('Sent back for rework from ', @reopen_title, ': ', @note), UTC_TIMESTAMP(3));

INSERT INTO ticket_reviews (ticket_id, decision, note, reviewer_id, created_at)
VALUES (@ticket_id, 'REJECT', @note, @admin_id, UTC_TIMESTAMP(3));

COMMIT;

-- [T14] Upload a photo
--      Who: Technician    API: POST /api/v1/tickets/:id/photos   multipart: workflow, slot, file

SET @slot = 'VEHICLE_NUMBER_PLATE';
SET @storage_key = CONCAT('tickets/', @ticket_id, '/', UUID(), '.jpg');

START TRANSACTION;

SELECT storage_key FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;   -- old file to delete

DELETE FROM ticket_photos
 WHERE ticket_id = @ticket_id AND workflow = 'GPS' AND slot = @slot;

INSERT INTO ticket_photos
  (id, ticket_id, workflow, slot, storage_key, mime, size_bytes, uploaded_by, created_at)
VALUES
  (UUID(), @ticket_id, 'GPS', @slot, @storage_key, 'image/jpeg', 245760, @tech_id, UTC_TIMESTAMP(3));

COMMIT;

-- [T11] Complete a checklist step
--      Who: Technician    API: POST /api/v1/tickets/:id/workflows/:workflow/steps/:step/complete   body = what the step asks for

SET @workflow   = 'GPS';
SET @step       = 'PHOTOS';
SET @step_title = 'Installation photos (GPS Installation)';
SET @step_data  = JSON_OBJECT();

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;    -- assignee? editable status?
SELECT * FROM ticket_steps WHERE ticket_id = @ticket_id
 ORDER BY workflow_position, position;                     -- is the step AVAILABLE?

START TRANSACTION;

-- Lock the ticket so a cancel or review cannot change it at the same moment.
SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;

-- Store what was captured and mark the step done (only if it is still the open step).
UPDATE ticket_steps
   SET status = 'COMPLETED', data = @step_data, progress = NULL, completed_at = UTC_TIMESTAMP(3)
 WHERE ticket_id = @ticket_id AND workflow = @workflow AND step_key = @step
   AND status = 'AVAILABLE';

-- Open the next step in order. It may be in the next workflow (GPS -> FUEL_SENSOR).
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED'
 ORDER BY workflow_position, position
 LIMIT 1;

-- A RELAY step on a ticket without relay installation is skipped, and the one after it opens.
UPDATE ticket_steps SET status = 'SKIPPED'
 WHERE ticket_id = @ticket_id AND step_key = 'RELAY' AND status = 'AVAILABLE'
   AND (SELECT relay_installation FROM tickets WHERE id = @ticket_id) = FALSE;
SET @skipped = ROW_COUNT();
UPDATE ticket_steps SET status = 'AVAILABLE'
 WHERE ticket_id = @ticket_id AND status = 'LOCKED' AND @skipped > 0
 ORDER BY workflow_position, position
 LIMIT 1;

-- The first completed step moves the ticket from ASSIGNED to IN_PROGRESS.
UPDATE tickets SET status = 'IN_PROGRESS', started_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'ASSIGNED';
UPDATE tickets SET updated_at = UTC_TIMESTAMP(3) WHERE id = @ticket_id;

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'STEP_COMPLETED', @tech_id, CONCAT('Completed ', @step_title), UTC_TIMESTAMP(3));

COMMIT;

-- [T16] Submit the job for review
--      Who: Technician    API: POST /api/v1/tickets/:id/submit

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;
SET @was = (SELECT status FROM tickets WHERE id = @ticket_id);

-- Steps still to do (expect no row)
SELECT step_key FROM ticket_steps
 WHERE ticket_id = @ticket_id AND status NOT IN ('COMPLETED', 'SKIPPED')
 ORDER BY workflow_position, position LIMIT 1;

UPDATE tickets SET status = 'IN_REVIEW', submitted_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status IN ('ASSIGNED', 'IN_PROGRESS', 'REWORK');

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'SUBMITTED', @tech_id,
        IF(@was = 'REWORK', 'Resubmitted after rework', 'Submitted for IoT review'), UTC_TIMESTAMP(3));

COMMIT;

-- [A8] Review: approve a submitted job (activate and close)
--      Who: Admin    API: POST /api/v1/tickets/:id/review   body { decision: "APPROVE" }

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;   -- must be IN_REVIEW
SET @vehicle = (SELECT vehicle_number FROM tickets WHERE id = @ticket_id);

UPDATE tickets SET status = 'CLOSED', closed_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'IN_REVIEW';
-- ROW_COUNT() = 0: someone else decided it a moment ago

-- Devices fitted on this ticket (each must be WITH_TECHNICIAN held by the assignee)
SELECT td.workflow, d.*
  FROM ticket_devices td JOIN devices d ON d.id = td.device_id
 WHERE td.ticket_id = @ticket_id;

-- SERVICE tickets only: hardware of the same kind still on the vehicle was replaced
SET @fitted_kinds = (
  SELECT GROUP_CONCAT(DISTINCT CASE WHEN d.type IN ('AIS', 'NON_AIS', 'AIS_4G')
                                    THEN 'TRACKER' ELSE d.type END)
    FROM ticket_devices td JOIN devices d ON d.id = td.device_id
   WHERE td.ticket_id = @ticket_id);
UPDATE devices
   SET status = 'FAULTY', holder_id = NULL, ticket_id = @ticket_id, updated_at = UTC_TIMESTAMP(3)
 WHERE (SELECT type FROM tickets WHERE id = @ticket_id) = 'SERVICE'
   AND status = 'INSTALLED' AND vehicle_number = @vehicle
   AND id NOT IN (SELECT device_id FROM ticket_devices WHERE ticket_id = @ticket_id)
   AND FIND_IN_SET(CASE WHEN type IN ('AIS', 'NON_AIS', 'AIS_4G')
                        THEN 'TRACKER' ELSE type END, @fitted_kinds) > 0;

-- The fitted devices are now live on the vehicle
UPDATE devices
   SET status = 'INSTALLED', holder_id = NULL, vehicle_number = @vehicle,
       ticket_id = @ticket_id, updated_at = UTC_TIMESTAMP(3)
 WHERE id IN (SELECT device_id FROM ticket_devices WHERE ticket_id = @ticket_id);

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'APPROVED', @admin_id, CONCAT('Approved and activated on ', @vehicle), UTC_TIMESTAMP(3));

INSERT INTO ticket_reviews (ticket_id, decision, note, reviewer_id, created_at)
VALUES (@ticket_id, 'APPROVE', NULL, @admin_id, UTC_TIMESTAMP(3));

COMMIT;


-- ======================================================================================
-- 5. A second job: decline, re-broadcast, direct assignment, cancel
-- ======================================================================================

-- [S2] Raise a ticket and offer it to technicians
--      Who: Sales    API: POST /api/v1/tickets   (console: "Raise ticket")
--      Note: Kumar is online now, so he gets an offer straight away.

START TRANSACTION;

-- SERVICE tickets only: the existing device must be installed on this vehicle
-- SELECT * FROM devices WHERE identifier = @existing_device LIMIT 1;

INSERT INTO tickets
  (type, plan, status, vehicle_number, fo_name, fo_phone, cro_id,
   appointment_from, appointment_to, due_date, city, state, street_address,
   relay_installation, service_charge_applicable, issue_description,
   existing_device_identifier, created_at, updated_at)
VALUES
  ('INSTALLATION', 'AIS', 'OPEN', 'TN01AB1234', 'Ravi Transport', '9876543210', @sales_id,
   '2026-12-08', '2026-12-09', '2026-12-09', 'Chennai', 'Tamil Nadu', '12 Anna Salai',
   FALSE, FALSE, NULL,
   NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3));
SET @ticket_id = LAST_INSERT_ID();

-- Checklist for plan AIS (GPS workflow): first step open, the rest locked
INSERT INTO ticket_steps (ticket_id, workflow, step_key, workflow_position, position, status) VALUES
  (@ticket_id, 'GPS', 'VEHICLE_TYPE', 1, 1, 'AVAILABLE'),
  (@ticket_id, 'GPS', 'IMEI',         1, 2, 'LOCKED'),
  (@ticket_id, 'GPS', 'CONNECTIVITY', 1, 3, 'LOCKED'),
  (@ticket_id, 'GPS', 'POWER_1',      1, 4, 'LOCKED'),
  (@ticket_id, 'GPS', 'POWER_2',      1, 5, 'LOCKED'),
  (@ticket_id, 'GPS', 'LOCATION',     1, 6, 'LOCKED'),
  (@ticket_id, 'GPS', 'RELAY',        1, 7, 'LOCKED'),
  (@ticket_id, 'GPS', 'PHOTOS',       1, 8, 'LOCKED');

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'CREATED', @sales_id, 'Installation ticket raised for TN01AB1234', UTC_TIMESTAMP(3));

-- Offer the job to every active, online technician in the ticket's city
INSERT IGNORE INTO job_offers (id, ticket_id, technician_id, status, created_at, expires_at)
SELECT UUID(), @ticket_id, u.id, 'PENDING', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 30 MINUTE
  FROM users u
 WHERE u.role = 'TECHNICIAN' AND u.active = TRUE AND u.is_online = TRUE
   AND LOWER(u.city) = (SELECT LOWER(TRIM(city)) FROM tickets WHERE id = @ticket_id);
SET @offers = ROW_COUNT();

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'BROADCAST', @sales_id, CONCAT('Offered to ', @offers, ' technicians'), UTC_TIMESTAMP(3));

COMMIT;

-- [T6] Decline a job
--      Who: Technician    API: POST /api/v1/offers/:id/decline

SET @offer_id = (SELECT id FROM job_offers
                  WHERE ticket_id = @ticket_id AND technician_id = @tech_id);

SELECT * FROM job_offers WHERE id = @offer_id AND technician_id = @tech_id LIMIT 1;

UPDATE job_offers SET status = 'DECLINED', responded_at = UTC_TIMESTAMP(3)
 WHERE id = @offer_id AND status = 'PENDING';

-- [S5] Offer an unclaimed ticket again (re-broadcast)
--      Who: Sales    API: POST /api/v1/tickets/:id/rebroadcast

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id FOR UPDATE;   -- must be OPEN

UPDATE job_offers
   SET status = 'PENDING', expires_at = UTC_TIMESTAMP(3) + INTERVAL 30 MINUTE, responded_at = NULL
 WHERE ticket_id = @ticket_id
   AND (status IN ('DECLINED', 'EXPIRED')
        OR (status = 'PENDING' AND expires_at <= UTC_TIMESTAMP(3)));
SET @reopened = ROW_COUNT();

-- New offers for technicians who have none yet (the unique key skips the rest)
INSERT IGNORE INTO job_offers (id, ticket_id, technician_id, status, created_at, expires_at)
SELECT UUID(), @ticket_id, u.id, 'PENDING', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 30 MINUTE
  FROM users u
 WHERE u.role = 'TECHNICIAN' AND u.active = TRUE AND u.is_online = TRUE
   AND LOWER(u.city) = (SELECT LOWER(TRIM(city)) FROM tickets WHERE id = @ticket_id);
SET @created = ROW_COUNT();

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'BROADCAST', @sales_id,
        CONCAT('Offered again to ', @reopened + @created, ' technicians'), UTC_TIMESTAMP(3));

COMMIT;

-- [S6] Assign an unclaimed ticket to a technician directly
--      Who: Sales    API: POST /api/v1/tickets/:id/assign   body { technicianId }

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;
SELECT id, name FROM users
 WHERE id = @tech_id AND role = 'TECHNICIAN' AND active = TRUE LIMIT 1;

UPDATE tickets
   SET assignee_id = @tech_id, status = 'ASSIGNED', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status = 'OPEN' AND assignee_id IS NULL;
-- ROW_COUNT() = 0: "Only an unclaimed ticket can be assigned"

UPDATE job_offers SET status = 'EXPIRED'
 WHERE ticket_id = @ticket_id AND status = 'PENDING';

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'ASSIGNED_MANUALLY', @sales_id, 'Assigned to Kumar by Raju', UTC_TIMESTAMP(3));

COMMIT;

-- [S7] Cancel a ticket
--      Who: Sales    API: POST /api/v1/tickets/:id/cancel   body { reason }

SET @reason = 'Customer postponed the visit';

START TRANSACTION;

SELECT * FROM tickets WHERE id = @ticket_id LIMIT 1;

UPDATE tickets
   SET status = 'CANCELLED', cancel_reason = @reason, closed_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3)
 WHERE id = @ticket_id AND status NOT IN ('CLOSED', 'CANCELLED');

UPDATE job_offers SET status = 'EXPIRED'
 WHERE ticket_id = @ticket_id AND status = 'PENDING';

INSERT INTO ticket_events (ticket_id, type, actor_id, message, created_at)
VALUES (@ticket_id, 'CANCELLED', @sales_id, CONCAT('Cancelled: ', @reason), UTC_TIMESTAMP(3));

COMMIT;

-- [Y1] Expire old job offers (every minute)
--      Who: System    API: No API call: runs every minute inside the server

UPDATE job_offers SET status = 'EXPIRED'
 WHERE status = 'PENDING' AND expires_at <= UTC_TIMESTAMP(3);


-- ======================================================================================
-- 6. Lists and counters
-- ======================================================================================

-- [S1] Dashboard counters
--      Who: Admin    API: GET /api/v1/dashboard/summary   (console home)

SET @ist_today  = DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'));
SET @week_start = CONVERT_TZ(DATE_SUB(@ist_today, INTERVAL WEEKDAY(@ist_today) DAY),
                             '+05:30', '+00:00');

SELECT status, COUNT(*) AS total FROM tickets GROUP BY status;

SELECT COUNT(*) AS closed_this_week
  FROM tickets WHERE status = 'CLOSED' AND closed_at >= @week_start;

SELECT is_online, COUNT(*) AS total
  FROM users WHERE role = 'TECHNICIAN' AND active = TRUE GROUP BY is_online;

SELECT COUNT(*) AS devices_in_stock FROM devices WHERE status = 'IN_STOCK';

-- [A5] List technicians with their workload
--      Who: Admin    API: GET /api/v1/technicians

SELECT * FROM users WHERE role = 'TECHNICIAN' AND active = TRUE ORDER BY name;

SELECT assignee_id, status, COUNT(*) AS total
  FROM tickets
 WHERE status IN ('ASSIGNED', 'IN_PROGRESS', 'REWORK', 'IN_REVIEW', 'CLOSED')
 GROUP BY assignee_id, status;

SELECT holder_id, COUNT(*) AS devices_held
  FROM devices
 WHERE status = 'WITH_TECHNICIAN'
 GROUP BY holder_id;

-- [S8] Device stock list
--      Who: Admin    API: GET /api/v1/devices?status=&type=&holderId=&q=&page=&pageSize=

SELECT COUNT(*) AS total FROM devices;

SELECT d.*, u.name AS holder_name
  FROM devices d LEFT JOIN users u ON u.id = d.holder_id
 ORDER BY d.updated_at DESC, d.identifier
 LIMIT 20 OFFSET 0;

-- [T10] My tickets and my counters
--      Who: Technician    API: GET /api/v1/me/tickets?bucket=open|closed   and   GET /api/v1/me/stats

SET @ist_today   = DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'));
SET @month_start = CONVERT_TZ(DATE_FORMAT(@ist_today, '%Y-%m-01'), '+05:30', '+00:00');

SELECT * FROM tickets
 WHERE assignee_id = @tech_id
   AND status IN ('ASSIGNED', 'IN_PROGRESS', 'REWORK', 'IN_REVIEW')
 ORDER BY due_date, id;

SELECT SUM(status IN ('ASSIGNED', 'IN_PROGRESS'))                AS open_jobs,
       SUM(status = 'IN_REVIEW')                                 AS in_review,
       SUM(status = 'REWORK')                                    AS rework,
       SUM(status = 'CLOSED' AND closed_at >= @month_start)      AS closed_this_month,
       SUM(status = 'CLOSED')                                    AS closed_total
  FROM tickets WHERE assignee_id = @tech_id;

SELECT COUNT(*) AS pending_offers
  FROM job_offers o JOIN tickets t ON t.id = o.ticket_id
 WHERE o.technician_id = @tech_id AND o.status = 'PENDING'
   AND o.expires_at > UTC_TIMESTAMP(3) AND t.status = 'OPEN';
