"use client";

import { RefreshCw, Trash2, Unplug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { MAIL_PROVIDER_LABELS, type MailProvider, type MailScanSettings } from "@/lib/mailbox/constants";
import { scanSettingsSchema } from "@/lib/mailbox/schemas";
import { deleteImportedAction, disconnectAction, syncNowAction, updateScanSettingsAction } from "@/app/dashboard/professors/mailbox/actions";

/** Connect buttons, enabled once the disclosure is acknowledged. */
export function ConnectPanel({ providers }: { providers: { provider: MailProvider; configured: boolean }[] }) {
  const [ack, setAck] = useState(false);
  return (
    <div className="grid gap-3">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>I have read what is imported and who can see it.</span>
      </label>
      <div className="flex flex-wrap gap-2">
        {providers.map((p) =>
          p.configured ? (
            <a
              key={p.provider}
              href={ack ? `/api/mailbox/connect/${p.provider}?ack=1` : undefined}
              aria-disabled={!ack}
              className={buttonVariants({ variant: "outline", className: ack ? "" : "pointer-events-none opacity-50" })}
            >
              Connect {MAIL_PROVIDER_LABELS[p.provider]}
            </a>
          ) : (
            <span key={p.provider} className="text-sm text-muted-foreground">
              {MAIL_PROVIDER_LABELS[p.provider]}: not set up by the site administrator.
            </span>
          ),
        )}
      </div>
    </div>
  );
}

/** Refresh the page while a sync runs, so progress shows without reloading. */
export function SyncPoller({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}

export function ConnectionActions({ id, label, revoked, syncing }: { id: string; label: string; revoked: boolean; syncing: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<ActionResult<unknown>>) =>
    start(async () => {
      const r = await fn();
      setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      router.refresh();
    });
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {!revoked ? (
          <Button variant="outline" disabled={pending || syncing} onClick={() => run(() => syncNowAction(id))}>
            <RefreshCw aria-hidden="true" /> {syncing ? "Syncing…" : "Sync now"}
          </Button>
        ) : null}
        {!revoked ? (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Disconnect ${label}? Scholar Compass stops reading it. Imported mail stays until you delete it.`)) run(() => disconnectAction(id));
            }}
          >
            <Unplug aria-hidden="true" /> Disconnect
          </Button>
        ) : null}
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Delete everything imported from ${label}, including the timeline entries it added? Statuses you confirmed stay.`)) run(() => deleteImportedAction(id, false));
          }}
        >
          <Trash2 aria-hidden="true" /> Delete imported mail
        </Button>
        {revoked ? (
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Remove ${label} and everything imported from it?`)) run(() => deleteImportedAction(id, true));
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}

export function ScanSettingsForm({ id, label, settings }: { id: string; label: string; settings: MailScanSettings }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: scanSettingsSchema,
    action: (v) => updateScanSettingsAction(id, v),
    defaultValues: { label, keywords: settings.keywords, since: settings.since, domains: settings.domains },
  });
  const err = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`label-${id}`} label="Name" error={err.label?.message} description="Shown as the source on outreach and in exports.">
          <Input id={`label-${id}`} {...form.register("label")} />
        </Field>
        <Field id={`since-${id}`} label="Scan mail sent since" error={err.since?.message}>
          <Input id={`since-${id}`} type="date" {...form.register("since")} />
        </Field>
      </div>
      <Field id={`kw-${id}`} label="Keywords" error={err.keywords?.message} description="A sent email to a university address counts as outreach when it contains one of these.">
        <Controller control={form.control} name="keywords" render={({ field }) => <TagInput id={`kw-${id}`} value={field.value ?? []} onChange={field.onChange} max={40} placeholder="Add a keyword" />} />
      </Field>
      <Field
        id={`dom-${id}`}
        label="Extra academic domains"
        error={err.domains?.message ?? (Array.isArray(err.domains) ? err.domains.find(Boolean)?.message : undefined)}
        description="Domains that do not look like a university (for example a research institute). Mail to them counts even without a keyword."
      >
        <Controller control={form.control} name="domains" render={({ field }) => <TagInput id={`dom-${id}`} value={field.value ?? []} onChange={field.onChange} max={50} placeholder="e.g. mila.quebec" />} />
      </Field>
      <div>
        <SubmitButton pending={pending} variant="outline">
          Save scan settings
        </SubmitButton>
      </div>
    </form>
  );
}
