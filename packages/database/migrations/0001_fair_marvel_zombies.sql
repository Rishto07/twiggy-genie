ALTER TABLE "order_status_events" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'placed';--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "token_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "budget_paise" integer;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "profile_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "delivery_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "requires_high_value" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "high_value_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expected_delivery_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "confirmations_token_hash_unique" ON "order_confirmations" USING btree ("token_hash") WHERE token_hash <> '';--> statement-breakpoint
CREATE UNIQUE INDEX "order_events_order_status_unique" ON "order_status_events" USING btree ("order_id","status");--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "confirmations_budget" CHECK (budget_paise is null or budget_paise > 0);--> statement-breakpoint
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_events_status_valid" CHECK (status in ('placed','accepted','preparing','out_for_delivery','delivered','cancelled'));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_status_valid" CHECK (status in ('placed','accepted','preparing','out_for_delivery','delivered','cancelled'));--> statement-breakpoint
DROP TYPE "public"."order_status";