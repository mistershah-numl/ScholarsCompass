CREATE TABLE "email_change_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"new_email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"preferred_name" text,
	"citizenships" text[] DEFAULT '{}'::text[] NOT NULL,
	"residence_country" text,
	"city" text,
	"timezone" text,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"date_of_birth" date,
	"current_status" text,
	"education" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"test_scores" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"degree_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"target_countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"preferred_places" text[] DEFAULT '{}'::text[] NOT NULL,
	"intakes" text[] DEFAULT '{}'::text[] NOT NULL,
	"funding_requirement" text,
	"budget_amount" numeric(14, 2),
	"budget_currency" text,
	"study_languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"thesis_preference" text,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"research_interests" text,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"experiences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"publications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"awards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"onboarding_step" smallint DEFAULT 1 NOT NULL,
	"onboarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_onboarding_step" CHECK ("profiles"."onboarding_step" between 1 and 5),
	CONSTRAINT "profiles_research_interests_length" CHECK (char_length("profiles"."research_interests") <= 1500),
	CONSTRAINT "profiles_budget_nonnegative" CHECK ("profiles"."budget_amount" is null or "profiles"."budget_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "legal" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "email_change_tokens" ADD CONSTRAINT "email_change_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;