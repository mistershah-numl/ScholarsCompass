"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useTheme } from "next-themes";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionForm } from "@/lib/forms/use-action-form";
import { writeSidebarCookie } from "@/components/shell/sidebar-cookie";
import { REMINDER_OFFSETS, THEMES } from "@/lib/profile/constants";
import { appearanceSchema, deleteAccountSchema, emailChangeSchema, nameSchema, notificationPrefsSchema, type NotificationPrefsInput } from "@/lib/profile/schemas";
import { deleteAccountAction, requestDataExportAction, requestEmailChangeAction, saveAppearanceAction, saveNotificationPrefsAction, updateNameAction } from "./actions";

export function NameForm({ name }: { name: string }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({ schema: nameSchema, action: updateNameAction, defaultValues: { name } });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:max-w-md" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="name" label="Full name" error={e.name?.message}>
        <Input autoComplete="name" {...fieldAria("name", e.name?.message)} {...form.register("name")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Save name</SubmitButton>
      </div>
    </form>
  );
}

export function EmailChangeForm({ disabledReason }: { disabledReason: string | null }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: emailChangeSchema,
    action: requestEmailChangeAction,
    defaultValues: { newEmail: "", password: "" },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  if (disabledReason) return <p className="text-sm text-muted-foreground">{disabledReason}</p>;
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:max-w-md" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="newEmail" label="New email" error={e.newEmail?.message}>
        <Input type="email" autoComplete="email" {...fieldAria("newEmail", e.newEmail?.message)} {...form.register("newEmail")} />
      </Field>
      <Field id="email-password" label="Current password" error={e.password?.message}>
        <Input type="password" autoComplete="current-password" {...fieldAria("email-password", e.password?.message)} {...form.register("password")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Send confirmation link</SubmitButton>
      </div>
    </form>
  );
}

export function NotificationPrefsForm({ defaults, emailAvailable }: { defaults: NotificationPrefsInput; emailAvailable: boolean }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: notificationPrefsSchema,
    action: saveNotificationPrefsAction,
    defaultValues: { ...defaults, reminderOffsets: (defaults.reminderOffsets ?? []).map(String) as never },
  });
  const e = form.formState.errors;
  const auto = form.watch("autoRecommendations");
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Deadline reminders</legend>
        <p className="-mt-1 text-xs text-muted-foreground">Days before each deadline. Reminders are sent at 08:00 in your time zone.</p>
        <div className="flex flex-wrap gap-2">
          {REMINDER_OFFSETS.map((d) => (
            <label key={d} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="checkbox" value={String(d)} className="accent-[var(--primary)]" {...form.register("reminderOffsets")} />
              {d === 1 ? "1 day" : `${d} days`}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="followUpDays" label="Suggest a follow-up after (days)" error={e.followUpDays?.message} description="Used when you mark an email to a professor as sent." className="sm:max-w-xs">
        <Input type="number" min={3} max={90} {...fieldAria("followUpDays", e.followUpDays?.message, true)} {...form.register("followUpDays")} />
      </Field>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 accent-[var(--primary)]" disabled={!emailAvailable} {...form.register("emailNotifications")} />
        <span>
          <span className="block text-sm font-medium">Also send notifications by email</span>
          <span className="block text-sm text-muted-foreground">
            {emailAvailable ? "In-app notifications are always on." : "Email isn't configured on this site, so notifications are in-app only."}
          </span>
        </span>
      </label>
      <fieldset className="grid gap-3 rounded-lg border p-4">
        <legend className="px-1 text-sm font-medium">Automatic recommendations</legend>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...form.register("autoRecommendations")} />
          <span>
            <span className="block text-sm font-medium">Look for new matches up to twice a day</span>
            <span className="block text-sm text-muted-foreground">Uses quick discovery and your credits, never more than the daily limit below.</span>
          </span>
        </label>
        <Field id="autoRecommendationDailyCredits" label="Daily credit limit" error={e.autoRecommendationDailyCredits?.message} className="sm:max-w-xs">
          <Input
            type="number"
            min={0}
            step="0.5"
            disabled={!auto}
            {...fieldAria("autoRecommendationDailyCredits", e.autoRecommendationDailyCredits?.message)}
            {...form.register("autoRecommendationDailyCredits")}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="autoRecommendationKinds" label="Look for">
            <NativeSelect id="autoRecommendationKinds" disabled={!auto} {...form.register("autoRecommendationKinds")}>
              <option value="both">Opportunities and professors</option>
              <option value="opportunities">Opportunities</option>
              <option value="professors">Professors</option>
            </NativeSelect>
          </Field>
          <Field id="autoRecommendationSlots" label="When (your time zone)">
            <NativeSelect id="autoRecommendationSlots" disabled={!auto} {...form.register("autoRecommendationSlots")}>
              <option value="both">Morning (07:00) and evening (18:00)</option>
              <option value="morning">Morning only</option>
              <option value="evening">Evening only</option>
            </NativeSelect>
          </Field>
        </div>
        <Field id="autoRecommendationHint" label="Hint (optional)" description="Added to your profile and goals, e.g. “funded MASc in IoT security in Québec”.">
          <Input id="autoRecommendationHint" disabled={!auto} maxLength={300} {...form.register("autoRecommendationHint")} />
        </Field>
      </fieldset>
      <div>
        <SubmitButton pending={pending}>Save notification settings</SubmitButton>
      </div>
    </form>
  );
}

export function AppearanceForm({ defaults }: { defaults: { theme: (typeof THEMES)[number]; sidebarCollapsed: boolean } }) {
  const { setTheme } = useTheme();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: appearanceSchema,
    action: saveAppearanceAction,
    defaultValues: defaults,
    onSuccess: () => {
      const v = form.getValues();
      setTheme(v.theme);
      writeSidebarCookie(v.sidebarCollapsed);
    },
  });
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Theme</legend>
        <div className="flex flex-wrap gap-2">
          {THEMES.map((t) => (
            <label key={t} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm capitalize has-checked:border-primary has-checked:bg-primary/5">
              <input type="radio" value={t} className="accent-[var(--primary)]" {...form.register("theme")} />
              {t === "system" ? "Match my device" : t}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...form.register("sidebarCollapsed")} />
        <span>
          <span className="block text-sm font-medium">Start with the sidebar collapsed</span>
          <span className="block text-sm text-muted-foreground">Shows icons only. You can still expand it at any time.</span>
        </span>
      </label>
      <div>
        <SubmitButton pending={pending}>Save appearance</SubmitButton>
      </div>
    </form>
  );
}

export function DeleteAccountForm({ hasPassword, hasTotp }: { hasPassword: boolean; hasTotp: boolean }) {
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: deleteAccountSchema,
    action: deleteAccountAction,
    defaultValues: { confirm: "" as "DELETE", password: "", code: "" },
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:max-w-md" noValidate>
      <FormAlert error={serverError} />
      {hasPassword ? (
        <Field id="delete-password" label="Your password" error={e.password?.message}>
          <Input type="password" autoComplete="current-password" {...fieldAria("delete-password", e.password?.message)} {...form.register("password")} />
        </Field>
      ) : null}
      {hasTotp ? (
        <Field id="delete-code" label="Two-factor code" error={e.code?.message} description="A code from your app, or a recovery code.">
          <Input autoComplete="one-time-code" {...fieldAria("delete-code", e.code?.message, true)} {...form.register("code")} />
        </Field>
      ) : null}
      <Field id="delete-confirm" label="Type DELETE to confirm" error={e.confirm?.message}>
        <Input autoComplete="off" {...fieldAria("delete-confirm", e.confirm?.message)} {...form.register("confirm")} />
      </Field>
      <div>
        <SubmitButton pending={pending} variant="destructive">
          Delete my account permanently
        </SubmitButton>
      </div>
    </form>
  );
}

export function ExportZipButton() {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="grid gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await requestDataExportAction();
            setNote(r.ok ? { ok: true, text: r.message ?? "Started." } : { ok: false, text: r.error });
            router.refresh();
          })
        }
      >
        Build a ZIP with all my files
      </Button>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
