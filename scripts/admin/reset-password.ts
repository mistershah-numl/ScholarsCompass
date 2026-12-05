/** pnpm admin:reset-password <email> — print a one-hour password reset link (for instances without email). */
import { recordAudit } from "@/lib/audit";
import { createPasswordResetToken, findUserByEmail } from "@/lib/auth/service";
import { CLI_ACTOR, requireArg, runCli } from "./_cli";

void runCli("pnpm admin:reset-password <email>", async (args) => {
  const email = requireArg(args, 0, "email");
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No account found for ${email}.`);
  const token = await createPasswordResetToken(user.id);
  await recordAudit({ actor: CLI_ACTOR, action: "auth.password_reset_link_via_cli", targetType: "user", targetId: user.id });
  const origin = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  console.log(`Reset link for ${user.email} (valid for one hour, single use):`);
  console.log(`${origin}/reset-password?token=${encodeURIComponent(token)}`);
});
