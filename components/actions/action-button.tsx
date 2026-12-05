"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/forms/result";

/**
 * A button that runs a Server Action, with optional confirmation, pending state,
 * error display, and the fresh-2FA redirect for sensitive actions.
 */
export function ActionButton({
  action,
  confirm,
  children,
  onDone,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "action"> & {
  action: () => Promise<ActionResult<unknown> | void>;
  confirm?: string;
  onDone?: (result: ActionResult<unknown>) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        disabled={pending || props.disabled}
        aria-busy={pending || undefined}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          setError(null);
          startTransition(async () => {
            const result = await action();
            if (result && !result.ok) {
              if (result.code === "fresh_mfa_required") {
                router.push(`/two-factor/verify?next=${encodeURIComponent(window.location.pathname)}`);
                return;
              }
              setError(result.error);
              return;
            }
            if (result) onDone?.(result);
            router.refresh();
          });
        }}
        {...props}
      >
        {children}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}
