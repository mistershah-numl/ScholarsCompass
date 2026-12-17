/** pnpm secrets:generate — print fresh random values for the bootstrap secrets. */
import { randomBytes } from "node:crypto";

const lines = [
  `AUTH_SECRET=${randomBytes(48).toString("base64url")}`,
  `KEY_ENCRYPTION_SECRET=${randomBytes(32).toString("base64")}`,
  `SETUP_TOKEN=${randomBytes(24).toString("base64url")}`,
  `LATEX_WORKER_SECRET=${randomBytes(32).toString("base64url")}`,
  `CRON_SECRET=${randomBytes(32).toString("base64url")}`,
  `FETCH_WORKER_SECRET=${randomBytes(32).toString("base64url")}`,
  "# Self-hosted Inngest only (Inngest Cloud gives you its own keys):",
  `INNGEST_EVENT_KEY=${randomBytes(16).toString("hex")}`,
  `INNGEST_SIGNING_KEY=${randomBytes(32).toString("hex")}`,
];
console.log(lines.join("\n"));
console.log("\nPaste these into your .env file. Store them safely: losing KEY_ENCRYPTION_SECRET makes stored API keys unreadable.");
