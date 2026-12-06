CREATE TABLE "application_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"saved_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_feeds" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_feeds_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "deadline_marks" (
	"user_id" uuid NOT NULL,
	"deadline_key" text NOT NULL,
	"done_at" timestamp with time zone,
	"snoozed_until" timestamp with time zone,
	CONSTRAINT "deadline_marks_user_id_deadline_key_pk" PRIMARY KEY("user_id","deadline_key")
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"university_id" uuid,
	"institution" text,
	"department" text,
	"lab" text,
	"provider" text,
	"country" text,
	"city" text,
	"timezone" text,
	"description" text,
	"degree_levels" text[] DEFAULT '{}' NOT NULL,
	"topics" text[] DEFAULT '{}' NOT NULL,
	"languages" text[] DEFAULT '{}' NOT NULL,
	"thesis_mode" text DEFAULT 'unknown' NOT NULL,
	"eligibility_scope" text DEFAULT 'unknown' NOT NULL,
	"eligible_citizenships" text[] DEFAULT '{}' NOT NULL,
	"min_gpa" numeric(6, 2),
	"min_gpa_scale" text,
	"language_requirements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eligibility_notes" text,
	"funding_type" text DEFAULT 'unknown' NOT NULL,
	"stipend_amount" numeric(14, 2),
	"stipend_currency" text,
	"stipend_period" text,
	"tuition_amount" numeric(14, 2),
	"tuition_currency" text,
	"tuition_period" text,
	"application_fee" numeric(10, 2),
	"application_fee_currency" text,
	"fee_waiver" boolean,
	"opens_at" timestamp with time zone,
	"rolling" boolean DEFAULT false NOT NULL,
	"start_terms" text[] DEFAULT '{}' NOT NULL,
	"intake_year" integer,
	"application_route" text DEFAULT 'unknown' NOT NULL,
	"portal_url" text,
	"contact_email" text,
	"required_documents" text[] DEFAULT '{}' NOT NULL,
	"instructions" text,
	"official_url" text NOT NULL,
	"url_key" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"link_status" text DEFAULT 'unchecked' NOT NULL,
	"final_url" text,
	"link_checked_at" timestamp with time zone,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"flagged" boolean DEFAULT false NOT NULL,
	"dedup_key" text NOT NULL,
	"created_via" text NOT NULL,
	"created_by" uuid,
	"visibility" text NOT NULL,
	"merged_into" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunities_private_owner" CHECK ("opportunities"."visibility" = 'catalog' or "opportunities"."created_by" is not null or "opportunities"."merged_into" is not null),
	CONSTRAINT "opportunities_url_http" CHECK ("opportunities"."official_url" ~* '^https?://')
);
--> statement-breakpoint
CREATE TABLE "opportunity_deadlines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"label" text,
	"due_at" timestamp with time zone NOT NULL,
	"source_text" text
);
--> statement-breakpoint
CREATE TABLE "opportunity_dismissals" (
	"user_id" uuid NOT NULL,
	"dedup_key" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opportunity_dismissals_user_id_dedup_key_pk" PRIMARY KEY("user_id","dedup_key")
);
--> statement-breakpoint
CREATE TABLE "opportunity_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb,
	"source" text,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunity_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"user_id" uuid,
	"kind" text NOT NULL,
	"reason" text,
	"field" text,
	"value" text,
	"source_url" text,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "personal_deadlines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text DEFAULT 'personal' NOT NULL,
	"title" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"opportunity_id" uuid,
	"url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"kind" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"hint" text,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"report" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text,
	"started_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"status" text DEFAULT 'saved' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"personal_deadline" date,
	"notes" text,
	"checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"application_ref" text,
	"submitted_at" date,
	"decision_at" date,
	"outcome" text,
	"interview_at" timestamp with time zone,
	"interview_mode" text,
	"archived_at" timestamp with time zone,
	"closed_notice_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "universities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"country" text,
	"city" text,
	"website" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_saved_id_saved_opportunities_id_fk" FOREIGN KEY ("saved_id") REFERENCES "public"."saved_opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deadline_marks" ADD CONSTRAINT "deadline_marks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_deadlines" ADD CONSTRAINT "opportunity_deadlines_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_dismissals" ADD CONSTRAINT "opportunity_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_history" ADD CONSTRAINT "opportunity_history_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_history" ADD CONSTRAINT "opportunity_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_reports" ADD CONSTRAINT "opportunity_reports_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_reports" ADD CONSTRAINT "opportunity_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_reports" ADD CONSTRAINT "opportunity_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_deadlines" ADD CONSTRAINT "personal_deadlines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_deadlines" ADD CONSTRAINT "personal_deadlines_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_runs" ADD CONSTRAINT "research_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_opportunities" ADD CONSTRAINT "saved_opportunities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_opportunities" ADD CONSTRAINT "saved_opportunities_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_events_saved_idx" ON "application_events" USING btree ("saved_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_catalog_dedup_uq" ON "opportunities" USING btree ("dedup_key") WHERE "opportunities"."visibility" = 'catalog' and "opportunities"."merged_into" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_catalog_url_uq" ON "opportunities" USING btree ("url_key") WHERE "opportunities"."visibility" = 'catalog' and "opportunities"."merged_into" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_private_dedup_uq" ON "opportunities" USING btree ("created_by","dedup_key") WHERE "opportunities"."visibility" = 'private' and "opportunities"."merged_into" is null;--> statement-breakpoint
CREATE INDEX "opportunities_country_idx" ON "opportunities" USING btree ("country");--> statement-breakpoint
CREATE INDEX "opportunities_type_idx" ON "opportunities" USING btree ("type");--> statement-breakpoint
CREATE INDEX "opportunities_title_trgm_idx" ON "opportunities" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "opportunity_deadlines_opp_idx" ON "opportunity_deadlines" USING btree ("opportunity_id","due_at");--> statement-breakpoint
CREATE INDEX "opportunity_deadlines_due_idx" ON "opportunity_deadlines" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "opportunity_history_opp_idx" ON "opportunity_history" USING btree ("opportunity_id","created_at");--> statement-breakpoint
CREATE INDEX "opportunity_reports_status_idx" ON "opportunity_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "personal_deadlines_user_idx" ON "personal_deadlines" USING btree ("user_id","due_at");--> statement-breakpoint
CREATE INDEX "research_runs_user_idx" ON "research_runs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "research_runs_one_active_uq" ON "research_runs" USING btree ("user_id") WHERE "research_runs"."status" in ('queued', 'running', 'cancelling');--> statement-breakpoint
CREATE UNIQUE INDEX "saved_opportunities_user_opp_uq" ON "saved_opportunities" USING btree ("user_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "saved_opportunities_user_status_idx" ON "saved_opportunities" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "universities_name_country_uq" ON "universities" USING btree ("normalized_name",coalesce("country", ''));