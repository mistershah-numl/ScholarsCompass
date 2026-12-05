import Link from "next/link";
import { ActionButton } from "@/components/actions/action-button";
import { requireUser } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { listNotifications } from "@/lib/notifications";
import { markReadAction } from "./actions";

export const metadata = { title: "Notifications" };

/** Only internal links are followed from notifications. */
const safeLink = (link: string | null) => (link && link.startsWith("/") && !link.startsWith("//") ? link : null);

export default async function NotificationsPage() {
  const ctx = await requireUser({ next: "/dashboard/notifications" });
  const items = await listNotifications(ctx.user.id, 100);
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <div className="grid max-w-3xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="text-sm text-muted-foreground">{unread ? `${unread} unread` : "All caught up."}</p>
        </div>
        {unread ? (
          <ActionButton variant="outline" action={markReadAction.bind(null, undefined)}>
            Mark all as read
          </ActionButton>
        ) : null}
      </div>
      {items.length ? (
        <ul className="grid gap-2" data-testid="notifications">
          {items.map((n) => {
            const link = safeLink(n.link);
            return (
              <li key={n.id} className={`rounded-lg border p-4 ${n.readAt ? "" : "border-primary/50 bg-primary/5"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-medium">
                    {!n.readAt ? <span className="sr-only">Unread: </span> : null}
                    {n.title}
                  </p>
                  <span className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </div>
                {n.body ? <p className="mt-1 text-sm text-muted-foreground">{n.body}</p> : null}
                <div className="mt-2 flex gap-3 text-sm">
                  {link ? (
                    <Link href={link} className="underline underline-offset-4">
                      Open
                    </Link>
                  ) : null}
                  {!n.readAt ? (
                    <ActionButton size="sm" variant="ghost" action={markReadAction.bind(null, n.id)}>
                      Mark as read
                    </ActionButton>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          No notifications yet. You&apos;ll be told here about problems with your API keys and changes to your account.
        </p>
      )}
    </div>
  );
}
