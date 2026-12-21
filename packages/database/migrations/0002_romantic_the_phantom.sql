ALTER TABLE "carts" ADD COLUMN "budget_ceiling_paise" integer;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "state" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "checkout_state" text DEFAULT 'IDLE' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "pending_confirmation_ciphertext" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "pending_confirmation_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "pending_cart_version" integer;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "pending_requires_high_value" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "request_budget_paise" integer;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_budget_ceiling_pos" CHECK (budget_ceiling_paise is null or budget_ceiling_paise > 0);--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_checkout_state_valid" CHECK (checkout_state in ('IDLE','BROWSING','CART_READY','AWAITING_CONFIRMATION','AWAITING_HIGH_VALUE_CONFIRMATION','PLACING_ORDER','ORDER_PLACED','CONFIRMATION_EXPIRED','RECOVERABLE_ERROR'));--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_request_budget_pos" CHECK (request_budget_paise is null or request_budget_paise > 0);