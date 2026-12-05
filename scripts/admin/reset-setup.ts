/** pnpm admin:reset-setup — reopen the setup wizard (the owner account is kept). */
import { recordAudit } from "@/lib/audit";
import { findOwnerId } from "@/lib/auth/service";
import { updateSettings } from "@/lib/settings";
import { CLI_ACTOR, runCli } from "./_cli";

void runCli("pnpm admin:reset-setup", async () => {
  const ownerId = await findOwnerId();
  await updateSettings({ setupCompletedAt: null, setupStep: ownerId ? "identity" : "owner" }, CLI_ACTOR, {}, "setup.reset_via_cli");
  await recordAudit({ actor: CLI_ACTOR, action: "setup.reopened" });
  console.log(
    ownerId
      ? "Setup reopened. Open /setup and sign in as the owner to go through it again."
      : "Setup reopened. Open /setup and enter SETUP_TOKEN to create the owner account.",
  );
  console.log("Running servers pick this up within 30 seconds.");
});
