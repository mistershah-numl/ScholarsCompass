/**
 * Runs before every test file. Points the app's db layer at the disposable test
 * database (never the dev/prod URLs) and supplies throwaway bootstrap secrets.
 */
import { randomBytes } from "node:crypto";

const testUrl = process.env.TEST_DATABASE_URL;
process.env.DB_DRIVER = "node-postgres";
process.env.DATABASE_URL = testUrl ?? "postgres://unit-tests:unused@127.0.0.1:1/none";
delete process.env.DIRECT_DATABASE_URL;
process.env.AUTH_SECRET ??= randomBytes(48).toString("base64url");
process.env.KEY_ENCRYPTION_SECRET ??= randomBytes(32).toString("base64");
process.env.SETUP_TOKEN ??= randomBytes(24).toString("base64url");
process.env.LOG_LEVEL = "silent";
