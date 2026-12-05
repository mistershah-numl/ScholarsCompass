/**
 * Database integration test. Runs only when TEST_DATABASE_URL points at a
 * disposable database (a Neon `test` branch or the CI Postgres service).
 * Never point it at production.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { withStrictSsl } from "@/lib/db/url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database migrations", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: withStrictSsl(url!), max: 1 });
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
  });

  it("enables vector, pg_trgm, citext and pgcrypto", async () => {
    const { rows } = await pool.query<{ extname: string }>("select extname from pg_extension");
    const names = rows.map((r) => r.extname);
    expect(names).toEqual(expect.arrayContaining(["vector", "pg_trgm", "citext", "pgcrypto"]));
  });

  it("can compute vector distances and trigram similarity", async () => {
    const { rows } = await pool.query<{ d: number; s: number }>(
      "select '[1,0]'::vector <=> '[0,1]'::vector as d, similarity('Lingyu Wang', 'L. Wang') as s",
    );
    expect(Number(rows[0].d)).toBeCloseTo(1);
    expect(Number(rows[0].s)).toBeGreaterThan(0);
  });

  it("is idempotent when run twice", async () => {
    await expect(migrate(drizzle(pool), { migrationsFolder: "./drizzle" })).resolves.toBeUndefined();
  });
});
