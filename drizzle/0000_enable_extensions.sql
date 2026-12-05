-- Phase 0: enable required Postgres extensions (BUILD_PROMPT §1A).
-- All four are available on Neon and in the pgvector/pgvector:pg17 image.
CREATE EXTENSION IF NOT EXISTS "vector";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "pg_trgm";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "citext";--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
