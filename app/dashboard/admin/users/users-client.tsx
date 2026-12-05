"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ActionButton } from "@/components/actions/action-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reactivateUserAction, restrictUserAction, revokeUserSessionsAction, setAdminRoleAction } from "./actions";

export function UserRowActions({
  user,
  actorIsOwner,
  actorId,
}: {
  user: { id: string; email: string; status: string; role: string | null };
  actorIsOwner: boolean;
  actorId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (user.role === "owner" || user.id === actorId) return <span className="text-xs text-muted-foreground">No actions</span>;
  if (user.role === "admin" && !actorIsOwner) return <span className="text-xs text-muted-foreground">Owner only</span>;

  const restrict = (status: "suspended" | "banned") =>
    startTransition(async () => {
      setError(null);
      const result = await restrictUserAction({ userId: user.id, status, reason });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      setReason("");
      router.refresh();
    });

  return (
    <div className="grid justify-items-end gap-2">
      <div className="flex flex-wrap justify-end gap-1">
        {user.status === "active" ? (
          <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            Suspend or ban
          </Button>
        ) : (
          <ActionButton size="sm" variant="outline" action={() => reactivateUserAction(user.id)}>
            Reactivate
          </ActionButton>
        )}
        <ActionButton size="sm" variant="ghost" action={() => revokeUserSessionsAction(user.id)} confirm={`Sign ${user.email} out of every device?`}>
          Sign out everywhere
        </ActionButton>
        {actorIsOwner ? (
          <ActionButton
            size="sm"
            variant="ghost"
            action={() => setAdminRoleAction(user.id, user.role !== "admin")}
            confirm={user.role === "admin" ? `Remove admin rights from ${user.email}?` : `Make ${user.email} an administrator? They will have to set up two-factor authentication.`}
          >
            {user.role === "admin" ? "Remove admin" : "Make admin"}
          </ActionButton>
        ) : null}
      </div>
      {open ? (
        <div className="grid w-full max-w-sm gap-2 rounded-lg border p-3 text-left">
          <label htmlFor={`reason-${user.id}`} className="text-sm font-medium">
            Reason (shown to the user)
          </label>
          <Textarea id={`reason-${user.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={pending} onClick={() => restrict("suspended")}>
              Suspend
            </Button>
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => restrict("banned")}>
              Ban
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
