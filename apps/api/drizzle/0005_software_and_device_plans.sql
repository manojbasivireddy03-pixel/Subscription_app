ALTER TABLE "subscription_plans" ALTER COLUMN "hardware" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ALTER COLUMN "duration_months" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ALTER COLUMN "renewal_price" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "vehicle_number" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "kind" text DEFAULT 'DEVICE' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "lifetime" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "validity_days" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "max_users" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "eway_fetch_limit_per_truck" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "eway_renewal_period" text;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "gst_filings_quota" integer;--> statement-breakpoint
UPDATE "subscription_plans" SET "validity_days" = round("duration_months" * 365.0 / 12) WHERE "validity_days" IS NULL AND "duration_months" IS NOT NULL;
