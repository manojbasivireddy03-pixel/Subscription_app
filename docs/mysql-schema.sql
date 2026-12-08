-- =====================================================================
-- Field Service Platform: database schema, MySQL 8.0.13+ version
-- ---------------------------------------------------------------------
-- Converted from the PostgreSQL schema the API runs on today
-- (apps/api/drizzle migrations 0000 to 0009).
--
-- Type mapping from PostgreSQL:
--   uuid          -> CHAR(36), default UUID()
--   timestamptz   -> DATETIME(3); always store UTC
--   jsonb         -> JSON
--   boolean       -> BOOLEAN (TINYINT(1))
--   identity id   -> AUTO_INCREMENT (tickets start at 1000001)
--   text          -> VARCHAR(n) where the column is a key or indexed,
--                    TEXT for free text
--
-- NOTE: the API code currently connects only to PostgreSQL. It will not
-- run against this MySQL schema without changes to the data layer.
-- =====================================================================

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- users: admins, sales staff (CRO) and technicians
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id             CHAR(36)     NOT NULL DEFAULT (UUID()),
  role           VARCHAR(32)  NOT NULL,            -- ADMIN | SALES | TECHNICIAN
  name           VARCHAR(255) NOT NULL,
  phone          VARCHAR(20)  NULL,                -- technicians sign in by phone + OTP
  email          VARCHAR(255) NULL,                -- email + password sign-in (staff and technicians)
  password_hash  VARCHAR(255) NULL,
  password_reset_hash      CHAR(64)     NULL,           -- SHA-256 of the live password-link token
  password_reset_expires_at DATETIME(3) NULL,
  city           VARCHAR(255) NULL,
  is_online      BOOLEAN      NOT NULL DEFAULT FALSE,
  active         BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     DATETIME(3)  NOT NULL,
  CONSTRAINT users_pkey         PRIMARY KEY (id),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_phone_unique UNIQUE (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- tickets: installation and service jobs
-- ---------------------------------------------------------------------
CREATE TABLE tickets (
  id                          INT          NOT NULL AUTO_INCREMENT,
  type                        VARCHAR(64)  NOT NULL,
  plan                        VARCHAR(64)  NOT NULL,
  status                      VARCHAR(64)  NOT NULL,
  vehicle_number              VARCHAR(32)  NOT NULL,
  fo_name                     VARCHAR(255) NOT NULL,
  fo_phone                    VARCHAR(20)  NOT NULL,
  cro_id                      CHAR(36)     NULL,
  appointment_from            DATE         NOT NULL,
  appointment_to              DATE         NOT NULL,
  due_date                    DATE         NOT NULL,
  city                        VARCHAR(255) NOT NULL,
  state                       VARCHAR(255) NOT NULL,
  street_address              VARCHAR(1000) NOT NULL DEFAULT '',
  relay_installation          BOOLEAN      NOT NULL DEFAULT FALSE,
  service_charge_applicable   BOOLEAN      NOT NULL DEFAULT FALSE,
  issue_description           TEXT         NULL,
  existing_device_identifier  VARCHAR(64)  NULL,
  assignee_id                 CHAR(36)     NULL,
  assigned_at                 DATETIME(3)  NULL,
  started_at                  DATETIME(3)  NULL,
  submitted_at                DATETIME(3)  NULL,
  closed_at                   DATETIME(3)  NULL,
  cancel_reason               TEXT         NULL,
  created_at                  DATETIME(3)  NOT NULL,
  updated_at                  DATETIME(3)  NOT NULL,
  CONSTRAINT tickets_pkey PRIMARY KEY (id),
  INDEX tickets_assignee_status_idx (assignee_id, status),
  INDEX tickets_status_created_idx  (status, created_at),
  INDEX tickets_vehicle_number_idx  (vehicle_number),
  CONSTRAINT tickets_assignee_id_users_id_fk FOREIGN KEY (assignee_id) REFERENCES users (id),
  CONSTRAINT tickets_cro_id_users_id_fk      FOREIGN KEY (cro_id)      REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  AUTO_INCREMENT=1000001;

-- ---------------------------------------------------------------------
-- devices: GPS trackers, fuel sensors, dashcams, relays in stock or fitted
-- ---------------------------------------------------------------------
CREATE TABLE devices (
  id              CHAR(36)    NOT NULL DEFAULT (UUID()),
  identifier      VARCHAR(64) NOT NULL,             -- IMEI / serial number
  type            VARCHAR(64) NOT NULL,
  status          VARCHAR(64) NOT NULL,
  sim_number      VARCHAR(32) NULL,
  holder_id       CHAR(36)    NULL,                 -- technician holding it
  ticket_id       INT         NULL,
  vehicle_number  VARCHAR(32) NULL,
  updated_at      DATETIME(3) NOT NULL,
  CONSTRAINT devices_pkey              PRIMARY KEY (id),
  CONSTRAINT devices_identifier_unique UNIQUE (identifier),
  INDEX devices_holder_status_idx  (holder_id, status),
  INDEX devices_vehicle_number_idx (vehicle_number),
  CONSTRAINT devices_holder_id_users_id_fk   FOREIGN KEY (holder_id) REFERENCES users (id),
  CONSTRAINT devices_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- job_offers: a ticket offered to a technician, who accepts or declines
-- ---------------------------------------------------------------------
CREATE TABLE job_offers (
  id             CHAR(36)    NOT NULL DEFAULT (UUID()),
  ticket_id      INT         NOT NULL,
  technician_id  CHAR(36)    NOT NULL,
  status         VARCHAR(32) NOT NULL,
  created_at     DATETIME(3) NOT NULL,
  expires_at     DATETIME(3) NOT NULL,
  responded_at   DATETIME(3) NULL,
  CONSTRAINT job_offers_pkey PRIMARY KEY (id),
  CONSTRAINT job_offers_ticket_technician_unique UNIQUE (ticket_id, technician_id),
  INDEX job_offers_status_expires_idx    (status, expires_at),
  INDEX job_offers_technician_status_idx (technician_id, status),
  CONSTRAINT job_offers_technician_id_users_id_fk FOREIGN KEY (technician_id) REFERENCES users (id),
  CONSTRAINT job_offers_ticket_id_tickets_id_fk   FOREIGN KEY (ticket_id)     REFERENCES tickets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- otp_challenges: one live sign-in code per phone, with rate limiting
-- ---------------------------------------------------------------------
CREATE TABLE otp_challenges (
  phone                      VARCHAR(20)  NOT NULL,
  code_hash                  VARCHAR(255) NOT NULL,
  expires_at                 DATETIME(3)  NOT NULL,
  attempts                   INT          NOT NULL DEFAULT 0,
  failed_attempts            INT          NOT NULL DEFAULT 0,
  failed_window_started_at   DATETIME(3)  NULL,
  locked_until               DATETIME(3)  NULL,
  last_sent_at               DATETIME(3)  NULL,
  request_count              INT          NOT NULL DEFAULT 0,
  request_window_started_at  DATETIME(3)  NULL,
  CONSTRAINT otp_challenges_pkey PRIMARY KEY (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- sim_devices: state of simulated devices (development / demo gateway)
-- ---------------------------------------------------------------------
CREATE TABLE sim_devices (
  identifier  VARCHAR(64) NOT NULL,
  state       JSON        NOT NULL,
  updated_at  DATETIME(3) NOT NULL,
  CONSTRAINT sim_devices_pkey PRIMARY KEY (identifier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ticket_devices: which device is used for each workflow of a ticket
-- ---------------------------------------------------------------------
CREATE TABLE ticket_devices (
  ticket_id  INT         NOT NULL,
  workflow   VARCHAR(64) NOT NULL,
  device_id  CHAR(36)    NOT NULL,
  CONSTRAINT ticket_devices_ticket_id_workflow_pk PRIMARY KEY (ticket_id, workflow),
  INDEX ticket_devices_device_idx (device_id),
  CONSTRAINT ticket_devices_device_id_devices_id_fk FOREIGN KEY (device_id) REFERENCES devices (id),
  CONSTRAINT ticket_devices_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ticket_events: timeline / audit log of a ticket
-- ---------------------------------------------------------------------
CREATE TABLE ticket_events (
  id          INT         NOT NULL AUTO_INCREMENT,
  ticket_id   INT         NOT NULL,
  type        VARCHAR(64) NOT NULL,
  actor_id    CHAR(36)    NULL,
  message     TEXT        NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  CONSTRAINT ticket_events_pkey PRIMARY KEY (id),
  INDEX ticket_events_ticket_idx (ticket_id),
  CONSTRAINT ticket_events_actor_id_users_id_fk    FOREIGN KEY (actor_id)  REFERENCES users (id),
  CONSTRAINT ticket_events_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ticket_photos: photos uploaded during a job (file stored outside the DB)
-- ---------------------------------------------------------------------
CREATE TABLE ticket_photos (
  id           CHAR(36)     NOT NULL DEFAULT (UUID()),
  ticket_id    INT          NOT NULL,
  workflow     VARCHAR(64)  NOT NULL,
  slot         VARCHAR(64)  NOT NULL,
  storage_key  VARCHAR(512) NOT NULL,
  mime         VARCHAR(100) NOT NULL,
  size_bytes   INT          NOT NULL,
  uploaded_by  CHAR(36)     NULL,
  created_at   DATETIME(3)  NOT NULL,
  CONSTRAINT ticket_photos_pkey PRIMARY KEY (id),
  CONSTRAINT ticket_photos_slot_unique UNIQUE (ticket_id, workflow, slot),
  CONSTRAINT ticket_photos_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id)   REFERENCES tickets (id) ON DELETE CASCADE,
  CONSTRAINT ticket_photos_uploaded_by_users_id_fk FOREIGN KEY (uploaded_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ticket_reviews: approve / reject decisions on submitted work
-- ---------------------------------------------------------------------
CREATE TABLE ticket_reviews (
  id           INT         NOT NULL AUTO_INCREMENT,
  ticket_id    INT         NOT NULL,
  decision     VARCHAR(32) NOT NULL,
  note         TEXT        NULL,
  reviewer_id  CHAR(36)    NULL,
  created_at   DATETIME(3) NOT NULL,
  CONSTRAINT ticket_reviews_pkey PRIMARY KEY (id),
  INDEX ticket_reviews_ticket_idx (ticket_id),
  CONSTRAINT ticket_reviews_reviewer_id_users_id_fk FOREIGN KEY (reviewer_id) REFERENCES users (id),
  CONSTRAINT ticket_reviews_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id)   REFERENCES tickets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- ticket_steps: checklist steps a technician completes on a ticket
-- ---------------------------------------------------------------------
CREATE TABLE ticket_steps (
  ticket_id          INT         NOT NULL,
  workflow           VARCHAR(64) NOT NULL,
  step_key           VARCHAR(64) NOT NULL,
  workflow_position  INT         NOT NULL,
  `position`         INT         NOT NULL,
  status             VARCHAR(32) NOT NULL,
  data               JSON        NULL,
  completed_at       DATETIME(3) NULL,
  progress           JSON        NULL,
  CONSTRAINT ticket_steps_ticket_id_workflow_step_key_pk PRIMARY KEY (ticket_id, workflow, step_key),
  CONSTRAINT ticket_steps_ticket_id_tickets_id_fk FOREIGN KEY (ticket_id) REFERENCES tickets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- Sales and subscriptions (migration 0004). Money is whole rupees.
-- =====================================================================

-- ---------------------------------------------------------------------
-- subscription_plans: what the company sells (admin > Subscription plans)
--   DEVICE plans: hardware fitted on vehicles, priced per vehicle
--   SOFTWARE plans: users plus E-way bill and GST filing limits
-- ---------------------------------------------------------------------
CREATE TABLE subscription_plans (
  id                          CHAR(36)     NOT NULL DEFAULT (UUID()),
  name                        VARCHAR(255) NOT NULL,             -- e.g. "AIS-140 Tracker, 1 year"
  kind                        VARCHAR(16)  NOT NULL DEFAULT 'DEVICE', -- DEVICE / SOFTWARE
  price                       INT          NOT NULL,             -- device plans: per vehicle
  lifetime                    BOOLEAN      NOT NULL DEFAULT FALSE, -- TRUE = never expires
  validity_days               INT          NULL,                 -- NULL for lifetime plans
  renewal_price               INT          NULL,                 -- NULL = renews at price
  description                 TEXT         NULL,
  active                      BOOLEAN      NOT NULL DEFAULT TRUE, -- FALSE = can no longer be sold
  -- device plans
  hardware                    VARCHAR(64)  NULL,                 -- AIS / NON_AIS / AIS_4G / FUEL_SENSOR / DASHCAM
  installation_charge         INT          NOT NULL DEFAULT 0,   -- per vehicle
  -- software plans
  max_users                   INT          NULL,
  eway_fetch_limit_per_truck  INT          NULL,
  eway_renewal_period         VARCHAR(16)  NULL,                 -- MONTHLY / QUARTERLY / HALF_YEARLY / YEARLY
  gst_filings_quota           INT          NULL,
  created_at                  DATETIME(3)  NOT NULL,
  updated_at                  DATETIME(3)  NOT NULL,
  CONSTRAINT subscription_plans_pkey PRIMARY KEY (id),
  CONSTRAINT subscription_plans_name_unique UNIQUE (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- customers: fleet owners who bought (sales > New sale)
-- ---------------------------------------------------------------------
CREATE TABLE customers (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  name            VARCHAR(255)  NOT NULL,
  company_name    VARCHAR(255)  NULL,
  phone           VARCHAR(20)   NOT NULL,                -- identifies the customer
  email           VARCHAR(254)  NULL,
  gst_number      VARCHAR(15)   NULL,
  city            VARCHAR(255)  NOT NULL,
  state           VARCHAR(255)  NOT NULL,
  street_address  VARCHAR(1000) NOT NULL DEFAULT '',
  pincode         VARCHAR(6)    NULL,
  created_by      CHAR(36)      NULL,                    -- the sales user
  created_at      DATETIME(3)   NOT NULL,
  CONSTRAINT customers_pkey PRIMARY KEY (id),
  CONSTRAINT customers_phone_unique UNIQUE (phone),
  INDEX customers_name_idx (name),
  CONSTRAINT customers_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- sales: one purchase = customer + plan + vehicles + payment
-- ---------------------------------------------------------------------
CREATE TABLE sales (
  id                 INT          NOT NULL AUTO_INCREMENT,
  customer_id        CHAR(36)     NOT NULL,
  plan_id            CHAR(36)     NOT NULL,
  sold_by            CHAR(36)     NULL,
  total_amount       INT          NOT NULL,              -- everything charged, tax included
  cgst_amount        INT          NOT NULL DEFAULT 0,
  sgst_amount        INT          NOT NULL DEFAULT 0,
  gstin              VARCHAR(15)  NULL,                  -- GSTIN printed on the bill
  payment_mode       VARCHAR(32)  NOT NULL,              -- CASH / UPI / BANK_TRANSFER / CHEQUE
  payment_status     VARCHAR(32)  NOT NULL,              -- PENDING / PAID
  payment_reference  VARCHAR(80)  NULL,
  paid_at            DATETIME(3)  NULL,
  notes              TEXT         NULL,
  created_at         DATETIME(3)  NOT NULL,
  updated_at         DATETIME(3)  NOT NULL,
  CONSTRAINT sales_pkey PRIMARY KEY (id),
  INDEX sales_customer_idx (customer_id),
  INDEX sales_created_idx  (created_at),
  CONSTRAINT sales_customer_id_customers_id_fk      FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT sales_plan_id_subscription_plans_id_fk FOREIGN KEY (plan_id)     REFERENCES subscription_plans (id),
  CONSTRAINT sales_sold_by_users_id_fk              FOREIGN KEY (sold_by)     REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  AUTO_INCREMENT=50001;

-- ---------------------------------------------------------------------
-- subscriptions: one per sold vehicle, or one per software sale
--   (admin > Subscription users)
--   PENDING_INSTALL -> ACTIVE when its installation ticket is approved
--   PENDING_INSTALL -> CANCELLED when that ticket is cancelled
--   EXPIRED is not stored: status = 'ACTIVE' AND ends_on < today
-- ---------------------------------------------------------------------
CREATE TABLE subscriptions (
  id              CHAR(36)     NOT NULL DEFAULT (UUID()),
  sale_id         INT          NOT NULL,
  customer_id     CHAR(36)     NOT NULL,
  plan_id         CHAR(36)     NOT NULL,
  vehicle_number  VARCHAR(32)  NULL,                     -- NULL for software plans
  ticket_id       INT          NULL,                     -- its installation ticket
  status          VARCHAR(32)  NOT NULL,
  price           INT          NOT NULL,                 -- charged for this vehicle
  starts_on       DATE         NULL,
  ends_on         DATE         NULL,                     -- last day of cover
  cancel_reason   TEXT         NULL,                     -- why an admin cancelled it
  cancelled_at    DATETIME(3)  NULL,
  created_at      DATETIME(3)  NOT NULL,
  updated_at      DATETIME(3)  NOT NULL,
  CONSTRAINT subscriptions_pkey PRIMARY KEY (id),
  CONSTRAINT subscriptions_ticket_id_unique UNIQUE (ticket_id),
  INDEX subscriptions_customer_idx    (customer_id),
  INDEX subscriptions_vehicle_idx     (vehicle_number),
  INDEX subscriptions_status_ends_idx (status, ends_on),
  CONSTRAINT subscriptions_sale_id_sales_id_fk               FOREIGN KEY (sale_id)     REFERENCES sales (id),
  CONSTRAINT subscriptions_customer_id_customers_id_fk       FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT subscriptions_plan_id_subscription_plans_id_fk  FOREIGN KEY (plan_id)     REFERENCES subscription_plans (id),
  CONSTRAINT subscriptions_ticket_id_tickets_id_fk           FOREIGN KEY (ticket_id)   REFERENCES tickets (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- customer_users: people at a customer who sign in to its software
--   (admin > Subscription users). A customer may have as many ACTIVE users
--   as the max_users of its software plans that are active today.
-- ---------------------------------------------------------------------
CREATE TABLE customer_users (
  id           CHAR(36)     NOT NULL DEFAULT (UUID()),
  customer_id  CHAR(36)     NOT NULL,
  full_name    VARCHAR(255) NOT NULL,
  email        VARCHAR(254) NOT NULL,                -- sign-in address, unique
  phone        VARCHAR(20)  NULL,
  role         VARCHAR(32)  NOT NULL,                -- ADMIN / MANAGER / EXECUTIVE / ACCOUNTANT
  active       BOOLEAN      NOT NULL DEFAULT TRUE,   -- FALSE = blocked, uses no seat
  created_by   CHAR(36)     NULL,
  created_at   DATETIME(3)  NOT NULL,
  updated_at   DATETIME(3)  NOT NULL,
  CONSTRAINT customer_users_pkey PRIMARY KEY (id),
  CONSTRAINT customer_users_email_unique UNIQUE (email),
  INDEX customer_users_customer_idx (customer_id, active),
  CONSTRAINT customer_users_customer_id_customers_id_fk FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT customer_users_created_by_users_id_fk      FOREIGN KEY (created_by)  REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
