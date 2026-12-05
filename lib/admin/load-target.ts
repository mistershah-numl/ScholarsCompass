import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AuthContext } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { userRoles, users } from "@/lib/db/schema";
import { canAdminister, type UserAdminAction } from "./user-policy";

/** Re-read the target from the database; never trust role/status sent by the browser. */
export async function loadTarget(ctx: AuthContext, userId: unknown, action: UserAdminAction) {
  if (!z.string().uuid().safeParse(userId).success) return { error: "Unknown user." } as const;
  const [target] = await db
    .select({ id: users.id, email: users.email, status: users.status, role: userRoles.role })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.id, userId as string));
  if (!target) return { error: "Unknown user." } as const;
  const allowed = canAdminister({ id: ctx.user.id, role: ctx.user.role }, { id: target.id, role: target.role ?? null }, action);
  if (!allowed.ok) return { error: allowed.reason } as const;
  return { target } as const;
}
