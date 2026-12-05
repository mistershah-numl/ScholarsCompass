import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications, userRoles } from "@/lib/db/schema";

export type NotificationInput = { kind: string; title: string; body?: string | null; link?: string | null };

/** In-app notification for one user. */
export async function notify(userId: string, input: NotificationInput): Promise<void> {
  await db.insert(notifications).values({ userId, kind: input.kind, title: input.title, body: input.body ?? null, link: input.link ?? null });
}

/** In-app notification for the owner and every admin. */
export async function notifyAdmins(input: NotificationInput): Promise<void> {
  const admins = await db.select({ userId: userRoles.userId }).from(userRoles);
  if (!admins.length) return;
  await db
    .insert(notifications)
    .values(admins.map((a) => ({ userId: a.userId, kind: input.kind, title: input.title, body: input.body ?? null, link: input.link ?? null })));
}

export async function listNotifications(userId: string, limit = 50) {
  return db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
}

export async function unreadNotificationCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export async function markNotificationsRead(userId: string, id?: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), id ? eq(notifications.id, id) : undefined));
}
