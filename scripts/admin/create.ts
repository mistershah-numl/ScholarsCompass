/** pnpm admin:create <email> "<name>" — create an administrator with a one-time password. */
import { randomBytes } from "node:crypto";
import { recordAudit } from "@/lib/audit";
import { findUserByEmail, registerUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { userRoles } from "@/lib/db/schema";
import { CLI_ACTOR, requireArg, runCli } from "./_cli";

void runCli('pnpm admin:create <email> "<full name>"', async (args) => {
  const email = requireArg(args, 0, "email");
  const name = requireArg(args, 1, "name");
  if (await findUserByEmail(email)) throw new Error(`${email} already has an account. Use: pnpm admin:promote ${email}`);
  const password = randomBytes(15).toString("base64url");
  const user = await registerUser({ email, name, password, consumeInvite: false });
  await db.insert(userRoles).values({ userId: user.id, role: "admin" });
  await recordAudit({ actor: CLI_ACTOR, action: "user.created_admin_via_cli", targetType: "user", targetId: user.id, diff: { email } });
  console.log(`Created administrator ${user.email}.`);
  console.log(`One-time password: ${password}`);
  console.log("They must set up two-factor authentication at first sign-in, then change this password in Settings, Security.");
});
