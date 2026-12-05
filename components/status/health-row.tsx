import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import type { ServiceHealth } from "@/lib/storage";

const ICONS = {
  ok: <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />,
  error: <CircleAlert className="size-4 text-destructive" aria-hidden="true" />,
  not_configured: <CircleDashed className="size-4 text-muted-foreground" aria-hidden="true" />,
};
const LABELS = { ok: "Working", error: "Problem", not_configured: "Not configured" };

export function HealthRow({ name, health, impact }: { name: string; health: ServiceHealth; impact?: string }) {
  return (
    <li className="flex gap-3 py-3">
      <span className="mt-0.5">{ICONS[health.status]}</span>
      <div className="grid gap-0.5 text-sm">
        <p className="font-medium">
          {name} <span className="font-normal text-muted-foreground">· {LABELS[health.status]}</span>
          {health.latencyMs !== undefined && health.status === "ok" ? (
            <span className="font-normal text-muted-foreground"> · {health.latencyMs} ms</span>
          ) : null}
        </p>
        <p className="text-muted-foreground">{health.message}</p>
        {health.status !== "ok" && impact ? <p className="text-muted-foreground">{impact}</p> : null}
      </div>
    </li>
  );
}
