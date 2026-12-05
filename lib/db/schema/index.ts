/**
 * Drizzle schema entry point. Every table module is re-exported from here so
 * drizzle-kit and the shared `db` instance see the whole schema.
 *
 * Phase 0 ships no tables: the first migration only enables the required
 * Postgres extensions (vector, pg_trgm, citext, pgcrypto). Tables arrive with
 * the phases that use them (see docs/PLAN.md).
 */
export {};
