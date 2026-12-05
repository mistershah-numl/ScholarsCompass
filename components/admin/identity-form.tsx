"use client";

import { useState, useTransition } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CURRENCIES } from "@/lib/constants";
import type { ActionResult } from "@/lib/forms/result";

/** Site name, support email, currency and logo. Posts multipart FormData (for the file). */
export function IdentityForm({
  defaults,
  storageReady,
  hasLogo,
  action,
  submitLabel,
  onSaved,
}: {
  defaults: { siteName: string; supportEmail: string; defaultCurrency: string };
  storageReady: boolean;
  hasLogo: boolean;
  action: (data: FormData) => Promise<ActionResult>;
  submitLabel: string;
  onSaved?: (message?: string) => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid max-w-lg gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        startTransition(async () => {
          setServerError(null);
          setMessage(null);
          const result = await action(data);
          if (result.ok) {
            setErrors({});
            setMessage(result.message ?? null);
            const logoInput = form.elements.namedItem("logo");
            if (logoInput instanceof HTMLInputElement) logoInput.value = "";
            onSaved?.(result.message);
            return;
          }
          setServerError(result.error);
          setErrors(result.fieldErrors ?? {});
        });
      }}
    >
      <FormAlert error={serverError} message={message} />
      <Field id="siteName" label="Platform name" error={errors.siteName}>
        <Input name="siteName" defaultValue={defaults.siteName} {...fieldAria("siteName", errors.siteName)} />
      </Field>
      <Field id="supportEmail" label="Support email (optional)" error={errors.supportEmail} description="Shown to users who need help.">
        <Input type="email" name="supportEmail" defaultValue={defaults.supportEmail} {...fieldAria("supportEmail", errors.supportEmail, true)} />
      </Field>
      <Field id="defaultCurrency" label="Default currency" error={errors.defaultCurrency} description="Used for plan prices.">
        <NativeSelect name="defaultCurrency" defaultValue={defaults.defaultCurrency} {...fieldAria("defaultCurrency", errors.defaultCurrency, true)}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        id="logo"
        label="Logo (optional)"
        error={errors.logo}
        description={
          storageReady
            ? `PNG, JPEG or WebP, up to 1 MB.${hasLogo ? " Uploading replaces the current logo." : ""}`
            : "File storage is not configured, so a logo cannot be uploaded yet."
        }
      >
        <Input type="file" name="logo" accept="image/png,image/jpeg,image/webp" disabled={!storageReady} {...fieldAria("logo", errors.logo, true)} />
      </Field>
      {hasLogo ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="removeLogo" value="1" className="accent-[var(--primary)]" />
          Remove the current logo
        </label>
      ) : null}
      <div>
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
