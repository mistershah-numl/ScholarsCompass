import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles, reminderSends, users } from "@/lib/db/schema";
import { listDeadlines } from "@/lib/deadlines";
import { getEmailSender } from "@/lib/email";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notifications";
import { REMINDER_OFFSETS } from "@/lib/profile/constants";
import { readSettingsFresh } from "@/lib/settings";
import { daysBetween, localParts } from "./time";

/**
 * Deadline and follow-up reminders (SPEC §N.2): from 08:00 in each user's time zone (the first run at or after it),
 * for each offset the user chose (default 14, 7, 3, 1 days) and on follow-up dates.
 * Each item and offset is sent once, ever (unique row in reminder_sends).
 */

const DEFAULT_OFFSETS = REMINDER_OFFSETS.filter((d) => d !== 30);
const MAX_PER_USER = 20;

export function reminderText(title: string, days: number, kind: string): string {
  if (kind === "follow_up") return days <= 0 ? `Follow up today: ${title}` : `Follow up in ${days} day${days === 1 ? "" : "s"}: ${title}`;
  if (days <= 0) return `${title} is due today`;
  return `${title} closes in ${days} day${days === 1 ? "" : "s"}`;
}

export async function runReminders(now = new Date()): Promise<{ users: number; sent: number }> {
  const settings = await readSettingsFresh();
  const sender = getEmailSender(settings.email);
  const rows = await db.select({ userId: profiles.userId, timezone: profiles.timezone, preferences: profiles.preferences, email: users.email, status: users.status }).from(profiles).innerJoin(users, eq(users.id, profiles.userId));
  let usersDone = 0;
  let sent = 0;
  for (const r of rows) {
    if (r.status !== "active") continue;
    const local = localParts(now, r.timezone);
    if (local.hour < 8) continue; // on or after 08:00 local; reminder_sends keeps it to once per item and offset
    usersDone++;
    const offsets = new Set<number>(r.preferences.reminderOffsets?.length ? r.preferences.reminderOffsets : DEFAULT_OFFSETS);
    let items;
    try {
      items = await listDeadlines(r.userId, { since: new Date(now.getTime() - 86_400_000) });
    } catch (error) {
      logger.warn({ err: error }, "reminders: listing deadlines failed");
      continue;
    }
    const lines: string[] = [];
    for (const item of items) {
      if (lines.length >= MAX_PER_USER) break;
      if (item.doneAt || (item.snoozedUntil && item.snoozedUntil > now)) continue;
      const days = daysBetween(local.date, localParts(item.dueAt, r.timezone).date);
      const due = item.kind === "follow_up" ? days === 0 : offsets.has(days) || days === 0;
      if (!due || days < 0) continue;
      const [fresh] = await db.insert(reminderSends).values({ userId: r.userId, itemKey: item.key, offsetDays: days }).onConflictDoNothing().returning({ id: reminderSends.id });
      if (!fresh) continue;
      const text = reminderText(item.title, days, item.kind);
      await notify(r.userId, { kind: item.kind === "follow_up" ? "follow_up.due" : "deadline.reminder", title: text, body: item.subtitle, link: item.href && item.href.startsWith("/") ? item.href : "/dashboard/deadlines" });
      lines.push(`- ${text}`);
      sent++;
    }
    if (lines.length && sender && r.preferences.emailNotifications) {
      try {
        await sender.send({ to: r.email, subject: lines.length === 1 ? lines[0].slice(2) : `${lines.length} reminders for today`, text: `${lines.join("\n")}\n\nOpen your deadlines: ${process.env.APP_URL ?? ""}/dashboard/deadlines\n\nYou get these because email reminders are on in Settings → Notifications.` });
      } catch (error) {
        logger.warn({ err: error }, "reminder email failed");
      }
    }
  }
  return { users: usersDone, sent };
}
