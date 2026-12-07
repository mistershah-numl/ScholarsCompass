CREATE TABLE "mailbox_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"account_email" text NOT NULL,
	"tokens" jsonb NOT NULL,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_error" text,
	"settings" jsonb NOT NULL,
	"sync_status" text DEFAULT 'idle' NOT NULL,
	"sync_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sync_progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sync_heartbeat_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"disclosure_accepted_at" timestamp with time zone NOT NULL,
	"admin_visible_at_connect" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mailbox_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider_thread_id" text NOT NULL,
	"recipient_email" text NOT NULL,
	"recipient_name" text,
	"recipient_domain" text NOT NULL,
	"university" text,
	"country" text,
	"field" text,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"first_sent_at" timestamp with time zone NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	"sent_count" integer NOT NULL,
	"last_inbound_at" timestamp with time zone,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outcome" text DEFAULT 'none' NOT NULL,
	"outcome_quote" text,
	"outcome_source" text,
	"suggested_status" text,
	"suggestion" text DEFAULT 'none' NOT NULL,
	"suggestion_key" text,
	"professor_id" uuid,
	"outreach_id" uuid,
	"matched_by" text,
	"recommendation" text DEFAULT 'wait' NOT NULL,
	"recommendation_reason" text DEFAULT '' NOT NULL,
	"corrected_email" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "microsoft_client_id" text;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "microsoft_client_secret" jsonb;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "microsoft_tenant" text DEFAULT 'common' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "admin_mail_visibility" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mailbox_connections" ADD CONSTRAINT "mailbox_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_threads" ADD CONSTRAINT "mailbox_threads_connection_id_mailbox_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."mailbox_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_threads" ADD CONSTRAINT "mailbox_threads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_threads" ADD CONSTRAINT "mailbox_threads_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_threads" ADD CONSTRAINT "mailbox_threads_outreach_id_outreach_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mailbox_connections_account_uq" ON "mailbox_connections" USING btree ("user_id","provider",lower("account_email"));--> statement-breakpoint
CREATE UNIQUE INDEX "mailbox_threads_thread_uq" ON "mailbox_threads" USING btree ("connection_id","provider_thread_id",lower("recipient_email"));--> statement-breakpoint
CREATE INDEX "mailbox_threads_user_idx" ON "mailbox_threads" USING btree ("user_id","last_sent_at");--> statement-breakpoint
CREATE INDEX "mailbox_threads_prof_idx" ON "mailbox_threads" USING btree ("professor_id");--> statement-breakpoint
CREATE INDEX "mailbox_threads_recipient_idx" ON "mailbox_threads" USING btree ("user_id",lower("recipient_email"));