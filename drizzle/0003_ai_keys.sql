CREATE TABLE "ai_logs" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"prompt" jsonb,
	"response" jsonb,
	"tool_calls" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"user_id" uuid,
	"feature" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"key_source" text NOT NULL,
	"key_id" uuid,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"est_cost_usd" numeric(12, 6),
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_request_key" UNIQUE("request_id")
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"user_id" uuid,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"ciphertext" text NOT NULL,
	"iv" text NOT NULL,
	"auth_tag" text NOT NULL,
	"key_version" integer NOT NULL,
	"last4" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"status_message" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"monthly_cap_usd" numeric(10, 2),
	"preferred_model" text,
	"visibility_acknowledged_at" timestamp with time zone,
	"last_tested_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_owner_check" CHECK (("api_keys"."owner_type" = 'platform' and "api_keys"."user_id" is null) or ("api_keys"."owner_type" = 'user' and "api_keys"."user_id" is not null)),
	CONSTRAINT "api_keys_status_check" CHECK ("api_keys"."status" in ('active','invalid','revoked','quota_exceeded')),
	CONSTRAINT "api_keys_provider_check" CHECK ("api_keys"."provider" in ('anthropic','openai','google','openrouter','groq','tavily','brave','serper','exa')),
	CONSTRAINT "api_keys_cap_check" CHECK ("api_keys"."monthly_cap_usd" is null or "api_keys"."monthly_cap_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "model_configs" (
	"feature" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"temperature" real,
	"max_output_tokens" integer NOT NULL,
	"timeout_ms" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "model_prices" (
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_per_mtok" numeric(12, 6) NOT NULL,
	"output_per_mtok" numeric(12, 6) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_prices_provider_model_pk" PRIMARY KEY("provider","model"),
	CONSTRAINT "model_prices_nonneg" CHECK ("model_prices"."input_per_mtok" >= 0 and "model_prices"."output_per_mtok" >= 0)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_override" text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "ai" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_logs" ADD CONSTRAINT "ai_logs_request_id_ai_usage_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."ai_usage"("request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_user_idx" ON "ai_usage" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_key_idx" ON "ai_usage" USING btree ("key_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_created_idx" ON "ai_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_source_idx" ON "ai_usage" USING btree ("key_source","created_at");--> statement-breakpoint
CREATE INDEX "api_keys_user_idx" ON "api_keys" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_platform_default" ON "api_keys" USING btree ("provider") WHERE "api_keys"."owner_type" = 'platform' and "api_keys"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_user_default" ON "api_keys" USING btree ("user_id","provider") WHERE "api_keys"."owner_type" = 'user' and "api_keys"."is_default";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_ai_override_check" CHECK ("users"."ai_override" in ('default','force_platform','force_byok','blocked'));