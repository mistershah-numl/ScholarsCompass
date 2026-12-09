/**
 * pnpm keys:rotate-master — re-encrypt every stored secret under the current
 * master key. Steps (also in the README):
 *   1. pnpm secrets:generate  → copy a new KEY_ENCRYPTION_SECRET
 *   2. In .env: KEY_ENCRYPTION_PREVIOUS="<old version>:<old secret>",
 *      KEY_ENCRYPTION_SECRET=<new>, KEY_ENCRYPTION_KEY_VERSION=<old version + 1>
 *   3. Restart the app, then run this script.
 *   4. Remove KEY_ENCRYPTION_PREVIOUS and restart again.
 */
import { recordAudit } from "@/lib/audit";
import { rotateMasterKey } from "@/lib/ai/rotate";
import { CLI_ACTOR, runCli } from "../admin/_cli";

void runCli("pnpm keys:rotate-master", async () => {
  const report = await rotateMasterKey();
  await recordAudit({ actor: CLI_ACTOR, action: "keys.rotate_master", diff: report });
  console.log(`Re-encrypted under key version ${report.version}:`);
  console.log(`  API keys:         ${report.apiKeys}`);
  console.log(`  Mailbox tokens:   ${report.mailboxTokens}`);
  console.log(`  2FA secrets:      ${report.totpSecrets}`);
  console.log(`  Settings secrets: ${report.settingsSecrets}`);
  console.log("Done. You can now remove KEY_ENCRYPTION_PREVIOUS from the environment and restart.");
});
