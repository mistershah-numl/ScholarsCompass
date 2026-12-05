/** pnpm admin:promote <email> — grant the admin role to an existing account. */
import { recordAudit } from "@/lib/audit";
import { findUserByEmail } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { userRoles } from "@/lib/db/schema";
import { CLI_ACTOR, requireArg, runCli } from "./_cli";

void runCli("pnpm admin:promote <email>", async (args) => {
  const email = requireArg(args, 0, "email");
  const user = await findUserByEmail(email);
  if (!user) throw new Error(`No account found for ${email}.`);
  if (user.role) throw new Error(`${user.email} is already ${user.role === "owner" ? "the owner" : "an administrator"}.`);
  await db.insert(userRoles).values({ userId: user.id, role: "admin" });
  await recordAudit({ actor: CLI_ACTOR, action: "user.role_granted", targetType: "user", targetId: user.id, diff: { role: { from: "user", to: "admin" } } });
  console.log(`${user.email} is now an administrator. They will be asked to set up two-factor authentication.`);
});
