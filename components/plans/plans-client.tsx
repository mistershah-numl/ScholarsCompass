"use client";

import { Check, Copy } from "lucide-react";
import { formatMb } from "@/lib/uploads/platform";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/lib/forms/use-action-form";
import { planFormSchema, planSettingsSchema, reviewSchema, type PlanFormInput } from "@/lib/plans/schemas";
import { startPaymentAction } from "@/app/dashboard/plans/actions";
import { approvePaymentAction, rejectPaymentAction, requestInfoAction, reversePaymentAction } from "@/app/dashboard/admin/payments/actions";
import { deactivateAccountAction, deletePlanAction, savePlanAction, savePlanSettingsAction } from "@/app/dashboard/admin/plans/actions";

export function ChoosePlanButton({ planId, label = "Choose" }: { planId: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-1">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await startPaymentAction(planId);
            if (!r.ok) return setError(r.error);
            router.push(`/dashboard/plans/payments/${r.data.id}`);
          })
        }
      >
        {label}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1 font-mono">
        {value}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
      </span>
    </div>
  );
}

/** Step 3: amount, account, transaction ID, date, proof (SPEC §M.3). */
export function ProofForm({ paymentId, accounts, expected, needsInfo, maxBytes }: { paymentId: string; accounts: { id: string; label: string }[]; expected: { amount: number; currency: string }; needsInfo: boolean; maxBytes: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        setFields({});
        const data = new FormData(e.currentTarget);
        const proof = data.get("proof");
        if (proof instanceof File && proof.size > maxBytes) {
          setBusy(false);
          setFields({ proof: `The file is larger than ${formatMb(maxBytes)}.` });
          return;
        }
        const res = await fetch(`/api/payments/${paymentId}/proof`, { method: "POST", body: data });
        const body = (await res.json().catch(() => ({}))) as { error?: string; fieldErrors?: Record<string, string> };
        setBusy(false);
        if (!res.ok) {
          setError(body.error ?? "The submission failed.");
          setFields(body.fieldErrors ?? {});
          return;
        }
        router.refresh();
      }}
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="amountPaid" label="Amount paid" error={fields.amountPaid}>
          <Input id="amountPaid" name="amountPaid" inputMode="decimal" defaultValue={String(expected.amount)} required />
        </Field>
        <Field id="currencyPaid" label="Currency" error={fields.currencyPaid}>
          <Input id="currencyPaid" name="currencyPaid" defaultValue={expected.currency} maxLength={3} required />
        </Field>
        <Field id="accountId" label="Account you paid" error={fields.accountId}>
          <NativeSelect id="accountId" name="accountId" required defaultValue={accounts[0]?.id}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="paidOn" label="Payment date" error={fields.paidOn}>
          <Input id="paidOn" name="paidOn" type="date" required />
        </Field>
      </div>
      <Field id="transactionId" label="Transaction ID or reference" error={fields.transactionId}>
        <Input id="transactionId" name="transactionId" required />
      </Field>
      <Field id="proof" label={needsInfo ? "Proof (optional if already sent)" : "Proof of payment"} description={`An image or PDF, up to ${formatMb(maxBytes)}.`} error={fields.proof}>
        <Input id="proof" name="proof" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" required={!needsInfo} />
      </Field>
      {needsInfo ? (
        <Field id="reply" label="Your answer to the administrator">
          <Textarea id="reply" name="reply" rows={3} required />
        </Field>
      ) : null}
      <Field id="note" label="Note (optional)">
        <Textarea id="note" name="note" rows={2} />
      </Field>
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : needsInfo ? "Re-submit" : "Submit proof"}
        </Button>
      </div>
    </form>
  );
}

function ReasonForm({ label, placeholder, action, onDone }: { label: string; placeholder: string; action: (v: { text: string }) => ReturnType<typeof rejectPaymentAction>; onDone: () => void }) {
  const { form, onSubmit, serverError, pending } = useActionForm({ schema: reviewSchema, action, defaultValues: { text: "" }, onSuccess: onDone });
  return (
    <form onSubmit={onSubmit} className="grid gap-2" noValidate>
      <FormAlert error={serverError} />
      <label htmlFor={`r-${label}`} className="text-sm font-medium">
        {label}
      </label>
      <Textarea id={`r-${label}`} rows={2} placeholder={placeholder} {...form.register("text")} />
      <div>
        <SubmitButton pending={pending} variant="outline">
          {label}
        </SubmitButton>
      </div>
    </form>
  );
}

export function ReviewActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const done = () => router.refresh();
  return (
    <div className="grid gap-4">
      {status === "pending" || status === "needs_info" ? (
        <>
          <div>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await approvePaymentAction(id);
                  setNote(r.ok ? { ok: true, text: r.message ?? "Approved." } : { ok: false, text: r.error });
                  done();
                })
              }
            >
              <Check aria-hidden="true" /> Approve
            </Button>
          </div>
          <ReasonForm label="Reject" placeholder="Why (the user sees this)" action={(v) => rejectPaymentAction(id, v)} onDone={done} />
          {status === "pending" ? <ReasonForm label="Request info" placeholder="What you need from the user" action={(v) => requestInfoAction(id, v)} onDone={done} /> : null}
        </>
      ) : null}
      {status === "approved" ? <ReasonForm label="Reverse approval" placeholder="Reason (chargeback, fraud…). Needs a fresh 2FA code." action={(v) => reversePaymentAction(id, v)} onDone={done} /> : null}
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}

export function PlanForm({ id, defaults }: { id: string | null; defaults: PlanFormInput }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: planFormSchema,
    action: (v) => savePlanAction(id, v),
    defaultValues: defaults,
    onSuccess: () => {
      if (!id) form.reset(defaults);
      router.refresh();
    },
  });
  const e = form.formState.errors;
  const num = (name: keyof PlanFormInput, label: string, desc?: string) => (
    <Field id={`${id ?? "new"}-${name}`} label={label} error={(e[name] as { message?: string } | undefined)?.message} description={desc}>
      <Input inputMode="decimal" {...fieldAria(`${id ?? "new"}-${name}`, (e[name] as { message?: string } | undefined)?.message, Boolean(desc))} {...form.register(name)} />
    </Field>
  );
  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`${id ?? "new"}-name`} label="Name" error={e.name?.message}>
          <Input {...fieldAria(`${id ?? "new"}-name`, e.name?.message)} {...form.register("name")} />
        </Field>
        {num("priceAmount", "Price")}
        <Field id={`${id ?? "new"}-currency`} label="Currency" error={e.currency?.message}>
          <Input maxLength={3} {...fieldAria(`${id ?? "new"}-currency`, e.currency?.message)} {...form.register("currency")} />
        </Field>
        {num("durationDays", "Duration (days)", "Blank: one-time, no expiry")}
        {num("creditsGeneral", "General credits")}
        {num("creditsCoach", "Coach credits")}
        {num("storageQuotaMb", "Storage (MB)", "Blank: the site default")}
        {num("maxRunsPerDay", "Searches per day", "Blank: no limit")}
        {num("sortOrder", "Order")}
      </div>
      <Field id={`${id ?? "new"}-description`} label="Description">
        <Textarea rows={2} {...form.register("description")} />
      </Field>
      <div className="flex flex-wrap gap-4 text-sm">
        {(
          [
            ["active", "Offered"],
            ["recommended", "Recommended badge"],
            ["deepDiscovery", "Deep searches allowed"],
            ["autoRecommendations", "Auto-recommendations allowed"],
          ] as const
        ).map(([name, label]) => (
          <label key={name} className="flex items-center gap-2">
            <Controller control={form.control} name={name} render={({ field }) => <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={Boolean(field.value)} onChange={(ev) => field.onChange(ev.target.checked)} />} />
            {label}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <SubmitButton pending={pending}>{id ? "Save plan" : "Add plan"}</SubmitButton>
        {id ? (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            onClick={async () => {
              if (!window.confirm("Delete this plan? If anyone bought it, it is deactivated instead.")) return;
              await deletePlanAction(id);
              router.refresh();
            }}
          >
            Delete
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function AccountForm({ account }: { account: { id: string; label: string; bankName: string; accountTitle: string; accountNumber: string; iban: string; wallet: string; instructions: string; active: boolean; sortOrder: number } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const a = account;
  const key = a?.id ?? "new";
  return (
    <form
      className="grid gap-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const fd = new FormData(e.currentTarget);
        if (a) fd.set("id", a.id);
        fd.set("active", (e.currentTarget.elements.namedItem("active") as HTMLInputElement).checked ? "1" : "0");
        const res = await fetch("/api/admin/accounts", { method: "POST", body: fd });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setBusy(false);
        setNote(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: body.error ?? "Failed." });
        if (res.ok) {
          if (!a) e.currentTarget.reset();
          router.refresh();
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["label", "Label (e.g. Meezan Bank)", a?.label],
            ["bankName", "Bank", a?.bankName],
            ["accountTitle", "Account title", a?.accountTitle],
            ["accountNumber", "Account number", a?.accountNumber],
            ["iban", "IBAN", a?.iban],
            ["wallet", "Wallet (e.g. JazzCash, crypto address)", a?.wallet],
          ] as const
        ).map(([name, label, value]) => (
          <Field key={name} id={`${key}-${name}`} label={label}>
            <Input id={`${key}-${name}`} name={name} defaultValue={value ?? ""} required={name === "label"} />
          </Field>
        ))}
      </div>
      <Field id={`${key}-instructions`} label="Instructions">
        <Textarea id={`${key}-instructions`} name="instructions" rows={2} defaultValue={a?.instructions ?? ""} />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`${key}-qr`} label="QR image (optional)">
          <Input id={`${key}-qr`} name="qr" type="file" accept="image/png,image/jpeg,image/webp" />
        </Field>
        <Field id={`${key}-sort`} label="Order">
          <Input id={`${key}-sort`} name="sortOrder" type="number" min={0} defaultValue={a?.sortOrder ?? 0} className="w-20" />
        </Field>
        <label className="flex items-center gap-2 pb-2">
          <input type="checkbox" name="active" className="size-4 accent-[var(--primary)]" defaultChecked={a?.active ?? true} /> Active
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {a ? "Save account" : "Add account"}
        </Button>
        {a?.active ? (
          <Button
            type="button"
            variant="ghost"
            onClick={async () => {
              await deactivateAccountAction(a.id);
              router.refresh();
            }}
          >
            Deactivate
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={note.ok ? "" : "text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </form>
  );
}

export function PlanSettingsForm({ plans, defaults }: { plans: { id: string; name: string }[]; defaults: { defaultPlanId: string; expireUnusedAtPlanEnd: boolean; exchangeNote: string } }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({ schema: planSettingsSchema, action: savePlanSettingsAction, defaultValues: defaults });
  return (
    <form onSubmit={onSubmit} className="grid max-w-xl gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="defaultPlanId" label="Default plan for new users">
        <NativeSelect id="defaultPlanId" {...form.register("defaultPlanId")}>
          <option value="">None</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" {...form.register("expireUnusedAtPlanEnd")} /> Expire unused credits at plan end
      </label>
      <Field id="exchangeNote" label="Exchange note (shown on the payment page)">
        <Textarea id="exchangeNote" rows={2} {...form.register("exchangeNote")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Save</SubmitButton>
      </div>
    </form>
  );
}
