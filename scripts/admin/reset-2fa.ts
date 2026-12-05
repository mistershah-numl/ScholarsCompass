/** pnpm admin:reset-2fa <email> — remove a user's two-factor setup and sign them out everywhere. */
import { recordAudit } from "@/lib/audit";
import { findUserByEmail, removeTotp } from "@/lib/auth/service";
import { CLI_ACTOR, requireArg, runCli } from "./_cli";

void runCli("pnpm admin:reset-2fa <email>", async (args) => {
  const email = requireArg(args, 0, "email");
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No account found for ${email}.`);
  await removeTotp(user.id);
  await recordAudit({ actor: CLI_ACTOR, action: "auth.mfa_reset_via_cli", targetType: "user", targetId: user.id });
  console.log(`Two-factor authentication removed for ${user.email}; all their sessions were signed out.`);
  if (user.role) console.log("As an administrator they must enrol again at their next sign-in.");
});
