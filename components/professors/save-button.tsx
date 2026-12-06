"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { saveProfessorAction } from "@/app/dashboard/professors/actions";

export function SaveProfessorButton({ professorId, size = "sm" }: { professorId: string; size?: "sm" | "default" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        size={size}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await saveProfessorAction(professorId);
            setMsg(r.ok ? (r.message ?? null) : r.error);
            if (r.ok) router.refresh();
          })
        }
      >
        Save
      </Button>
      {msg ? (
        <span role="status" className="text-xs text-muted-foreground">
          {msg}
        </span>
      ) : null}
    </span>
  );
}
