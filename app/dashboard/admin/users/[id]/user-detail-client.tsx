"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { ActionButton } from "@/components/actions/action-button";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { USER_AI_OVERRIDES, USER_AI_OVERRIDE_LABELS, type UserAiOverride } from "@/lib/ai/constants";
import { revealSchema } from "@/lib/ai/schemas";
import { CREDIT_POOLS, CREDIT_POOL_LABELS } from "@/lib/credits/constants";
import { adjustCreditsSchema } from "@/lib/credits/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { adjustCreditsAction, approveWriteModeAction, assignPlanAction, startImpersonationAction, adminDeleteUserKeyAction, adminSetUserKeyEnabledAction, adminTestUserKeyAction, revealUserKeyAction, setUserAiOverrideAction } from "./actions";

const REVEAL_SECONDS = 30;

export function UserKeyActions({ keyId, status, canReveal }: { keyId: string; status: string; canReveal: boolean }) {
  const [note, setNote] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  // Stable, so re-renders never restart the 30-second timer.
  const closeReveal = useCallback(() => setRevealing(false), []);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap justify-end gap-1">
        <ActionButton size="sm" variant="outline" action={() => adminTestUserKeyAction(keyId)} onDone={(r) => r.ok && setNote((r.data as { message: string }).message)}>
          Test
        </ActionButton>
        {status === "revoked" ? (
          <ActionButton size="sm" variant="outline" action={() => adminSetUserKeyEnabledAction(keyId, true)}>
            Enable
          </ActionButton>
        ) : (
          <ActionButton size="sm" variant="outline" action={() => adminSetUserKeyEnabledAction(keyId, false)} confirm="Disable this key? The user is notified.">
            Disable
          </ActionButton>
        )}
        <ActionButton size="sm" variant="destructive" action={() => adminDeleteUserKeyAction(keyId)} confirm="Delete this key permanently? The user is notified.">
          Delete
        </ActionButton>
        {canReveal && !revealing ? (
          <Button size="sm" variant="ghost" onClick={() => setRevealing(true)}>
            Reveal…
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className="text-right text-xs text-muted-foreground">
          {note}
        </p>
      ) : null}
      {revealing ? <RevealPanel keyId={keyId} onClose={closeReveal} /> : null}
    </div>
  );
}

function RevealPanel({ keyId, onClose }: { keyId: string; onClose: () => void }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [left, setLeft] = useState(REVEAL_SECONDS);
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: revealSchema,
    action: revealUserKeyAction,
    defaultValues: { keyId, password: "", code: "", reason: "" },
    onSuccess: ({ data }) => {
      form.reset({ keyId, password: "", code: "", reason: "" });
      setLeft(REVEAL_SECONDS);
      setSecret(data.secret);
    },
  });

  // The plaintext is wiped from memory after 30 seconds.
  useEffect(() => {
    if (!secret) return;
    const deadline = Date.now() + REVEAL_SECONDS * 1000;
    const timer = setInterval(() => {
      const remaining = Math.ceil((deadline - Date.now()) / 1000);
      if (remaining > 0) {
        setLeft(remaining);
        return;
      }
      clearInterval(timer);
      setSecret(null);
      onClose();
    }, 250);
    return () => clearInterval(timer);
  }, [secret, onClose]);

  const e = form.formState.errors;
  const id = (n: string) => `reveal-${keyId}-${n}`;
  if (secret) {
    return (
      <div className="grid gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-sm dark:border-amber-800 dark:bg-amber-950/40">
        <p className="font-medium">Hidden again in {left}s. This view was recorded and the user was notified.</p>
        <code className="break-all rounded bg-background p-2 font-mono text-xs" data-testid="revealed-key">
          {secret}
        </code>
        <div>
          <Button size="sm" variant="outline" onClick={() => { setSecret(null); onClose(); }}>
            Hide now
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-lg border p-3 text-left" noValidate>
      <p className="text-sm text-muted-foreground">
        Viewing a key is recorded with your reason and shown to the user in their key access history.
      </p>
      <FormAlert error={serverError} />
      <input type="hidden" {...form.register("keyId")} />
      <Field id={id("reason")} label="Reason" error={e.reason?.message}>
        <Textarea rows={2} {...fieldAria(id("reason"), e.reason?.message)} {...form.register("reason")} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={id("password")} label="Your password" error={e.password?.message}>
          <Input type="password" autoComplete="current-password" {...fieldAria(id("password"), e.password?.message)} {...form.register("password")} />
        </Field>
        <Field id={id("code")} label="6-digit code" error={e.code?.message}>
          <Input inputMode="numeric" autoComplete="one-time-code" {...fieldAria(id("code"), e.code?.message)} {...form.register("code")} />
        </Field>
      </div>
      <div className="flex gap-2">
        <SubmitButton pending={pending} size="sm" variant="destructive">
          Reveal key
        </SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AiOverrideSelect({ userId, value, disabled }: { userId: string; value: UserAiOverride; disabled?: boolean }) {
  const [current, setCurrent] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-1">
      <label htmlFor="ai-override" className="text-sm font-medium">
        AI access for this user
      </label>
      <NativeSelect
        id="ai-override"
        value={current}
        disabled={disabled || pending}
        onChange={(ev) => {
          const next = ev.target.value as UserAiOverride;
          setCurrent(next);
          setSaved(false);
          setError(null);
          start(async () => {
            const result = await setUserAiOverrideAction({ userId, override: next });
            if (!result.ok) {
              setError(result.error);
              setCurrent(value);
            } else setSaved(true);
          });
        }}
      >
        {USER_AI_OVERRIDES.map((o) => (
          <option key={o} value={o}>
            {USER_AI_OVERRIDE_LABELS[o]}
          </option>
        ))}
      </NativeSelect>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : saved ? (
        <p role="status" className="text-xs text-muted-foreground">
          Saved.
        </p>
      ) : null}
    </div>
  );
}

export function AdjustCreditsForm({ userId }: { userId: string }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: adjustCreditsSchema,
    action: (v) => adjustCreditsAction(userId, v),
    defaultValues: { pool: "general", amount: "", note: "" },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[10rem_8rem_1fr_auto] sm:items-end" noValidate>
      <div className="sm:col-span-4">
        <FormAlert error={serverError} message={message} />
      </div>
      <Field id="adj-pool" label="Pool">
        <NativeSelect id="adj-pool" {...form.register("pool")}>
          {CREDIT_POOLS.map((p) => (
            <option key={p} value={p}>
              {CREDIT_POOL_LABELS[p]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="adj-amount" label="Amount (+/−)" error={e.amount?.message}>
        <Input inputMode="decimal" {...fieldAria("adj-amount", e.amount?.message)} {...form.register("amount")} />
      </Field>
      <Field id="adj-note" label="Reason" error={e.note?.message}>
        <Input {...fieldAria("adj-note", e.note?.message)} {...form.register("note")} />
      </Field>
      <SubmitButton pending={pending}>Adjust</SubmitButton>
    </form>
  );
}

export function AssignPlanForm({ userId, plans, current }: { userId: string; plans: { id: string; name: string }[]; current: string }) {
  const [planId, setPlanId] = useState(current);
  const [grant, setGrant] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <Field id="assign-plan" label="Plan">
        <NativeSelect id="assign-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">No plan</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2 pb-2">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={grant} onChange={(e) => setGrant(e.target.checked)} /> Grant its credits
      </label>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await assignPlanAction(userId, planId, grant);
            setNote(r.ok ? (r.message ?? "Done.") : r.error);
          })
        }
      >
        Change plan
      </Button>
      {note ? <span role="status">{note}</span> : null}
    </div>
  );
}

export function ViewAsForm({ userId }: { userId: string }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-2 text-sm">
      <label htmlFor="viewas-reason" className="font-medium">
        View as this user
      </label>
      <p className="text-xs text-muted-foreground">Read-only, for up to 60 minutes. A red banner stays on screen; everything is recorded under your name. Write mode needs the owner&apos;s approval.</p>
      <div className="flex flex-wrap gap-2">
        <Input id="viewas-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (e.g. support ticket #123)" className="max-w-sm" />
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await startImpersonationAction(userId, reason);
              if (r && !r.ok) setError(r.error);
            })
          }
        >
          View as
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ApproveWriteButton({ id }: { id: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" disabled={pending} onClick={() => start(async () => setNote((await approveWriteModeAction(id)).ok ? "Approved." : "Could not approve."))}>
        Approve write mode
      </Button>
      {note ? <span role="status">{note}</span> : null}
    </span>
  );
}
