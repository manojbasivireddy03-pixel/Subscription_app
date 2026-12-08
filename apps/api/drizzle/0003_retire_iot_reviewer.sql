-- The IoT reviewer role is gone: admins review submitted jobs. Existing reviewer accounts become admins.
UPDATE "users" SET "role" = 'ADMIN' WHERE "role" = 'IOT_REVIEWER';
