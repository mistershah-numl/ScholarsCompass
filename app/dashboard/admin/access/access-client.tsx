"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/components/actions/action-button";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ACCESS_MODE_LABELS, FEATURE_LABELS } from "@/lib/access/labels";
import { ACCESS_MODES, FEATURE_FLAGS, type AccessMode, type FeatureFlags } from "@/lib/constants";
import { useActionForm } from "@/lib/forms/use-action-form";
import {
  addAllowlistAction,
  createInviteAction,
  removeAllowlistAction,
  revokeInviteAction,
  saveAccessAction,
  saveFeatureFlagsAction,
} from "./actions";
import { accessFormSchema, allowlistFormSchema, featureFlagsSchema, inviteFormSchema } from "./schemas";

export function AccessForm(props: { accessMode: AccessMode; maintenanceMode: boolean; maintenanceMessage: string }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: accessFormSchema,
    action: saveAccessAction,
    defaultValues: props,
  });
  const mode = form.watch("accessMode");
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert error={serverError} message={message} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Access mode</legend>
        {ACCESS_MODES.map((value) => (
          <label key={value} className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5">
            <input type="radio" value={value} className="mt-1 accent-[var(--primary)]" {...form.register("accessMode")} />
            <span>
              <span className="block text-sm font-medium">{ACCESS_MODE_LABELS[value].title}</span>
              <span className="block text-sm text-muted-foreground">{ACCESS_MODE_LABELS[value].description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === "private" && props.accessMode !== "private" ? (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
          Normal users will be signed out on their next request.
        </p>
      ) : null}
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...form.register("maintenanceMode")} />
        <span>
          <span className="block text-sm font-medium">Maintenance mode</span>
          <span className="block text-sm text-muted-foreground">Users see a maintenance page. Administrators can still use the site.</span>
        </span>
      </label>
      <Field id="maintenanceMessage" label="Maintenance message (optional)" error={form.formState.errors.maintenanceMessage?.message}>
        <Textarea rows={3} {...fieldAria("maintenanceMessage", form.formState.errors.maintenanceMessage?.message)} {...form.register("maintenanceMessage")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Save access settings</SubmitButton>
      </div>
    </form>
  );
}

export function FeatureFlagsForm({ flags }: { flags: FeatureFlags }) {
  const defaults = Object.fromEntries(FEATURE_FLAGS.map((f) => [f, flags[f] ?? "on"]));
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: featureFlagsSchema,
    action: saveFeatureFlagsAction,
    defaultValues: defaults as never,
  });
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-3 sm:grid-cols-2">
        {FEATURE_FLAGS.map((flag) => (
          <Field key={flag} id={`flag-${flag}`} label={FEATURE_LABELS[flag]}>
            <NativeSelect id={`flag-${flag}`} {...form.register(flag)}>
              <option value="on">On for everyone</option>
              <option value="admins">Administrators only</option>
              <option value="off">Off</option>
            </NativeSelect>
          </Field>
        ))}
      </div>
      <div>
        <SubmitButton pending={pending}>Save feature flags</SubmitButton>
      </div>
    </form>
  );
}

export function CreateInviteForm() {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: inviteFormSchema,
    action: createInviteAction,
    defaultValues: { maxUses: 1, expiresInDays: 14, note: "" },
    onSuccess: ({ data }) => {
      setLink(data.link);
      setCopied(false);
    },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  return (
    <div className="grid gap-4">
      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-[8rem_10rem_1fr_auto] sm:items-end" noValidate>
        <Field id="maxUses" label="Uses" error={e.maxUses?.message}>
          <Input type="number" min={1} {...fieldAria("maxUses", e.maxUses?.message)} {...form.register("maxUses")} />
        </Field>
        <Field id="expiresInDays" label="Expires in (days)" error={e.expiresInDays?.message}>
          <Input type="number" min={0} {...fieldAria("expiresInDays", e.expiresInDays?.message)} {...form.register("expiresInDays")} />
        </Field>
        <Field id="note" label="Note (optional)" error={e.note?.message}>
          <Input placeholder="e.g. For the lab group" {...fieldAria("note", e.note?.message)} {...form.register("note")} />
        </Field>
        <SubmitButton pending={pending}>Create invite</SubmitButton>
      </form>
      <FormAlert error={serverError} />
      {link ? (
        <div role="status" className="grid gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
          <p className="text-sm font-medium">Invite link. Copy it now: it will not be shown again.</p>
          <div className="flex gap-2">
            <Input readOnly value={link} aria-label="Invite link" data-testid="invite-link" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function RevokeInviteButton({ id }: { id: string }) {
  return (
    <ActionButton size="sm" variant="outline" action={() => revokeInviteAction(id)} confirm="Revoke this invite? Its link will stop working.">
      Revoke
    </ActionButton>
  );
}

export function AllowlistForm() {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: allowlistFormSchema,
    action: addAllowlistAction,
    defaultValues: { pattern: "" },
    resetOnSuccess: true,
  });
  const error = form.formState.errors.pattern?.message;
  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="flex items-start gap-2">
        <Field id="pattern" label="Email or domain" error={error} description="Examples: ada@uni.edu, uqac.ca, *.uqac.ca" className="flex-1">
          <Input {...fieldAria("pattern", error, true)} {...form.register("pattern")} />
        </Field>
        <SubmitButton pending={pending} className="mt-6">
          Add
        </SubmitButton>
      </div>
    </form>
  );
}

export function RemoveAllowlistButton({ id, pattern }: { id: string; pattern: string }) {
  return (
    <ActionButton size="sm" variant="ghost" action={() => removeAllowlistAction(id)} aria-label={`Remove ${pattern}`}>
      Remove
    </ActionButton>
  );
}
