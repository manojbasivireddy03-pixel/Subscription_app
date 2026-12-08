ALTER TABLE "tickets" ADD COLUMN "dispatch_mode" text;
--> statement-breakpoint
UPDATE "tickets" SET "dispatch_mode" = 'BROADCAST' WHERE "status" = 'OPEN';
--> statement-breakpoint
ALTER TABLE "job_offers" ADD COLUMN "direct" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "job_offers" ADD COLUMN "offered_by" uuid;
--> statement-breakpoint
ALTER TABLE "job_offers" ADD COLUMN "decline_reason" text;
--> statement-breakpoint
ALTER TABLE "job_offers" ADD CONSTRAINT "job_offers_offered_by_users_id_fk" FOREIGN KEY ("offered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"ticket_id" integer,
	"sale_id" integer,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "notifications_recipient_created_idx" ON "notifications" USING btree ("recipient_id","created_at");
--> statement-breakpoint
CREATE INDEX "notifications_recipient_read_idx" ON "notifications" USING btree ("recipient_id","read_at");
--> statement-breakpoint
DELETE FROM "role_permissions" WHERE "role" = 'SALES' AND "scope" IN ('tickets.create', 'tickets.dispatch');
