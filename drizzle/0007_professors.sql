CREATE TABLE "email_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"professor_id" uuid,
	"opportunity_id" uuid,
	"purpose" text NOT NULL,
	"language" text DEFAULT 'English' NOT NULL,
	"length" text DEFAULT 'short' NOT NULL,
	"to_email" text,
	"subject" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"sent_at" timestamp with time zone,
	"sent_to" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"professor_id" uuid NOT NULL,
	"status" text DEFAULT 'to_contact' NOT NULL,
	"priority" text,
	"fit_reason" text,
	"follow_up_at" timestamp with time zone,
	"last_contacted_at" timestamp with time zone,
	"next_action" text,
	"notes" text,
	"mailbox_source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outreach_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "professor_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"professor_id" uuid NOT NULL,
	"email" text NOT NULL,
	"state" text NOT NULL,
	"source_url" text,
	"checked_at" timestamp with time zone,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "professor_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"professor_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb,
	"source" text,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "professor_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"professor_id" uuid NOT NULL,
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
CREATE TABLE "professors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"name_variants" text[] DEFAULT '{}' NOT NULL,
	"title" text DEFAULT 'unknown' NOT NULL,
	"department" text,
	"lab" text,
	"lab_url" text,
	"university_id" uuid,
	"university" text NOT NULL,
	"country" text,
	"city" text,
	"profile_url" text NOT NULL,
	"url_key" text NOT NULL,
	"phone" text,
	"research_areas" text[] DEFAULT '{}' NOT NULL,
	"research_summary" text,
	"activity_level" text DEFAULT 'unknown' NOT NULL,
	"recent_paper_count" integer,
	"emeritus" boolean DEFAULT false NOT NULL,
	"recruiting" jsonb,
	"supervision_languages" text[] DEFAULT '{}' NOT NULL,
	"application_instructions" text,
	"do_not_email" boolean DEFAULT false NOT NULL,
	"moved_from" text,
	"affiliation_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"openalex_id" text,
	"orcid" text,
	"semantic_scholar_id" text,
	"dblp_pid" text,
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
	CONSTRAINT "professors_private_owner" CHECK ("professors"."visibility" = 'catalog' or "professors"."created_by" is not null or "professors"."merged_into" is not null),
	CONSTRAINT "professors_url_http" CHECK ("professors"."profile_url" ~* '^https?://')
);
--> statement-breakpoint
CREATE TABLE "publications_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"professor_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"year" integer,
	"venue" text,
	"url" text,
	"coauthors" text[] DEFAULT '{}' NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"model" text NOT NULL,
	"dims" integer NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"content_hash" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "research_runs" ADD COLUMN "state" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_events" ADD CONSTRAINT "outreach_events_outreach_id_outreach_id_fk" FOREIGN KEY ("outreach_id") REFERENCES "public"."outreach"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_emails" ADD CONSTRAINT "professor_emails_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_emails" ADD CONSTRAINT "professor_emails_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_history" ADD CONSTRAINT "professor_history_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_history" ADD CONSTRAINT "professor_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_reports" ADD CONSTRAINT "professor_reports_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_reports" ADD CONSTRAINT "professor_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professor_reports" ADD CONSTRAINT "professor_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professors" ADD CONSTRAINT "professors_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professors" ADD CONSTRAINT "professors_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications_cache" ADD CONSTRAINT "publications_cache_professor_id_professors_id_fk" FOREIGN KEY ("professor_id") REFERENCES "public"."professors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_drafts_user_prof_idx" ON "email_drafts" USING btree ("user_id","professor_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_user_prof_uq" ON "outreach" USING btree ("user_id","professor_id");--> statement-breakpoint
CREATE INDEX "outreach_user_status_idx" ON "outreach" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "outreach_events_outreach_idx" ON "outreach_events" USING btree ("outreach_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "professor_emails_uq" ON "professor_emails" USING btree ("professor_id",lower("email"));--> statement-breakpoint
CREATE INDEX "professor_history_prof_idx" ON "professor_history" USING btree ("professor_id","created_at");--> statement-breakpoint
CREATE INDEX "professor_reports_status_idx" ON "professor_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "professors_catalog_dedup_uq" ON "professors" USING btree ("dedup_key") WHERE "professors"."visibility" = 'catalog' and "professors"."merged_into" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "professors_private_dedup_uq" ON "professors" USING btree ("created_by","dedup_key") WHERE "professors"."visibility" = 'private' and "professors"."merged_into" is null;--> statement-breakpoint
CREATE INDEX "professors_url_idx" ON "professors" USING btree ("url_key");--> statement-breakpoint
CREATE INDEX "professors_country_idx" ON "professors" USING btree ("country");--> statement-breakpoint
CREATE INDEX "professors_name_trgm_idx" ON "professors" USING gin ("full_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "professors_university_trgm_idx" ON "professors" USING gin ("university" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "publications_cache_uq" ON "publications_cache" USING btree ("professor_id","source","external_id");--> statement-breakpoint
CREATE INDEX "publications_cache_year_idx" ON "publications_cache" USING btree ("professor_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "embeddings_entity_model_uq" ON "embeddings" USING btree ("entity_type","entity_id","model");--> statement-breakpoint
CREATE INDEX "embeddings_hnsw_idx" ON "embeddings" USING hnsw ("embedding" vector_cosine_ops);