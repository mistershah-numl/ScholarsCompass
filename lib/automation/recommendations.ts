import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { featureAllowed } from "@/lib/access/features";
import { AiUnavailableError, resolveClient } from "@/lib/ai/client";
import { CreditError, creditCost, reserve } from "@/lib/credits";
import { db } from "@/lib/db";
import { autoRecRuns, profiles, researchRuns, userRoles, users } from "@/lib/db/schema";
import { createRun } from "@/lib/discovery/opportunities";
import { createProfessorRun } from "@/lib/discovery/professors";
import { enqueueRun } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notifications";
import { planAllowances } from "@/lib/plans";
import { savePreferences } from "@/lib/profile";
import { readSettingsFresh } from "@/lib/settings";
import { localParts, slotForHour } from "./time";

/**
 * Auto-recommendations (SPEC §N.4): opt-in, quick mode only, in the morning and/or
 * evening of the user's time zone, capped by a daily credit limit. One run per
 * user, date and slot (unique row). Pauses itself after 7 runs in a row with no
 * results, or on a credit or key failure, and tells the user.
 */

const ZERO_STREAK = 7;

async function pause(userId: string, reason: string) {
  await savePreferences(userId, { autoRecommendationsPaused: reason });
  await notify(userId, { kind: "recommendations.paused", title: "Auto-recommendations paused", body: `${reason} Resume them in Settings → Notifications.`, link: "/dashboard/settings/notifications" });
}

/** Fill in how many results finished auto runs found, and report a zero streak. */
async function zeroStreak(userId: string): Promise<boolean> {
  const recent = await db.select().from(autoRecRuns).where(and(eq(autoRecRuns.userId, userId), eq(autoRecRuns.status, "started"))).orderBy(desc(autoRecRuns.createdAt)).limit(ZERO_STREAK);
  const pending = recent.filter((r) => r.newResults === null && r.runId);
  if (pending.length) {
    const runs = await db
      .select({ id: researchRuns.id, status: researchRuns.status, n: sql<number>`coalesce(jsonb_array_length(${researchRuns.results}), 0)::int` })
      .from(researchRuns)
      .where(inArray(researchRuns.id, pending.map((p) => p.runId!)));
    for (const run of runs) {
      if (!["done", "failed", "cancelled"].includes(run.status)) continue;
      await db.update(autoRecRuns).set({ newResults: run.status === "done" ? run.n : 0 }).where(eq(autoRecRuns.runId, run.id));
      const r = recent.find((x) => x.runId === run.id);
      if (r) r.newResults = run.status === "done" ? run.n : 0;
    }
  }
  return recent.length === ZERO_STREAK && recent.every((r) => r.newResults === 0);
}

export async function runAutoRecommendations(now = new Date()): Promise<{ started: number; skipped: number }> {
  const settings = await readSettingsFresh();
  const rows = await db
    .select({ userId: profiles.userId, timezone: profiles.timezone, preferences: profiles.preferences, onboardedAt: profiles.onboardedAt, status: users.status, role: userRoles.role })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(sql`(${profiles.preferences} ->> 'autoRecommendations') = 'true'`);
  let started = 0;
  let skipped = 0;
  for (const r of rows) {
    const prefs = r.preferences;
    if (r.status !== "active" || !r.onboardedAt || prefs.autoRecommendationsPaused) continue;
    const local = localParts(now, r.timezone);
    const slot = slotForHour(local.hour);
    const slots = prefs.autoRecommendationSlots ?? "both";
    if (!slot || (slots !== "both" && slots !== slot)) continue;
    // Claim the slot first: a second worker (or a retry) finds the row and stops.
    const kinds = prefs.autoRecommendationKinds ?? "both";
    const kind: "opportunities" | "professors" =
      kinds !== "both" ? kinds : slots === "both" ? (slot === "morning" ? "opportunities" : "professors") : Number(local.date.slice(-2)) % 2 ? "professors" : "opportunities";
    const [claim] = await db.insert(autoRecRuns).values({ userId: r.userId, day: local.date, slot, kind, status: "skipped" }).onConflictDoNothing().returning({ id: autoRecRuns.id });
    if (!claim) continue;
    const skip = async (note: string) => {
      await db.update(autoRecRuns).set({ status: "skipped", note }).where(eq(autoRecRuns.id, claim.id));
      skipped++;
    };
    try {
      if (await zeroStreak(r.userId)) {
        await pause(r.userId, `The last ${ZERO_STREAK} searches found nothing new.`);
        await skip("zero streak");
        continue;
      }
      const isAdmin = r.role !== null;
      const flag = kind === "opportunities" ? "discovery" : "professor_finding";
      if (!featureAllowed(settings.featureFlags, flag, isAdmin) || !featureAllowed(settings.featureFlags, "auto_recommendations", isAdmin)) {
        await skip("feature off");
        continue;
      }
      const client = await resolveClient(r.userId, kind === "opportunities" ? "discovery" : "professor_finding");
      const allow = await planAllowances(r.userId);
      if (client.keySource === "platform" && !allow.autoRecommendations) {
        await skip("plan does not include auto-recommendations");
        continue;
      }
      const action = kind === "opportunities" ? "discovery_quick" : "professor_quick";
      const cost = (await creditCost(action)) ?? 0;
      const [spent] = await db
        .select({ n: sql<string>`coalesce(sum(${autoRecRuns.credits}), 0)` })
        .from(autoRecRuns)
        .where(and(eq(autoRecRuns.userId, r.userId), eq(autoRecRuns.day, local.date)));
      const cap = prefs.autoRecommendationDailyCredits ?? 2;
      if (client.keySource === "platform" && cost > 0 && Number(spent?.n ?? 0) + cost > cap) {
        await skip("daily credit limit reached");
        continue;
      }
      const hint = (prefs.autoRecommendationHint ?? "").slice(0, 300);
      const runId = kind === "opportunities" ? await createRun(r.userId, { mode: "quick", hint, filters: { countries: [], types: [], topics: [] } }) : await createProfessorRun(r.userId, { mode: "quick", hint, filters: { countries: [], topics: [], recruitingOnly: false } });
      try {
        const reservation = await reserve(r.userId, action, client.keySource, { ref: `run:${runId}` });
        await db.update(autoRecRuns).set({ status: "started", runId, credits: reservation?.amount ?? 0 }).where(eq(autoRecRuns.id, claim.id));
      } catch (error) {
        await db.delete(researchRuns).where(eq(researchRuns.id, runId));
        throw error;
      }
      await enqueueRun(runId);
      started++;
    } catch (error) {
      if (error instanceof CreditError) await pause(r.userId, "You ran out of credits.");
      else if (error instanceof AiUnavailableError) await pause(r.userId, error.userMessage);
      else if ((error as { name?: string }).name === "RunError") {
        await skip("another search was running");
        continue;
      } else logger.warn({ err: error }, "auto-recommendation failed");
      await db.update(autoRecRuns).set({ status: "failed", note: (error as Error).message?.slice(0, 300) ?? "failed" }).where(eq(autoRecRuns.id, claim.id));
    }
  }
  return { started, skipped };
}

/** Recent auto-recommendation activity for the settings page. */
export async function recentAutoRuns(userId: string) {
  return db
    .select()
    .from(autoRecRuns)
    .where(and(eq(autoRecRuns.userId, userId), gte(autoRecRuns.createdAt, new Date(Date.now() - 14 * 86_400_000))))
    .orderBy(desc(autoRecRuns.createdAt))
    .limit(14);
}
