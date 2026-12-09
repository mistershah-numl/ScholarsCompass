import { listDeadlines, userForCalendarToken } from "@/lib/deadlines";
import { buildIcs } from "@/lib/deadlines/ics";
import { getPublicOrigin } from "@/lib/request";

/**
 * Private calendar feed (SPEC §N.1): /api/calendar/<token>.ics for Google, Apple
 * or Outlook. The token is the only credential (stored hashed); regenerating it
 * invalidates the old URL. Unknown tokens get a plain 404.
 */
export async function GET(_req: Request, { params }: RouteContext<"/api/calendar/[token]">) {
  const { token: raw } = await params;
  const token = raw.replace(/\.ics$/i, "");
  const userId = await userForCalendarToken(token);
  if (!userId) return new Response("Not found", { status: 404 });
  const origin = await getPublicOrigin();
  const items = await listDeadlines(userId, { since: new Date(Date.now() - 30 * 864e5) });
  const ics = buildIcs(
    "Scholar Compass deadlines",
    items.map((i) => ({
      uid: `${i.key.replace(":", "-")}@scholar-compass`,
      title: `${i.kind === "interview" || i.kind === "follow_up" || i.kind === "plan" ? "" : "Deadline: "}${i.title}`,
      start: i.dueAt,
      description: [i.subtitle, i.href ? `${origin}${i.href}` : null].filter(Boolean).join("\n"),
      url: i.url,
    })),
  );
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=900" } });
}
