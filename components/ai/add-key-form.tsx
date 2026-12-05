"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PROVIDER_INFO, type KeyProvider } from "@/lib/ai/constants";
import { addKeySchema } from "@/lib/ai/schemas";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";

/**
 * Add an API key. The secret is sent once to the server and never comes back.
 * When admins can view stored keys, the disclosure must be accepted (BP §4.6).
 */
export function AddKeyForm({
  providers,
  action,
  requireDisclosure = false,
  submitLabel = "Save and test key",
}: {
  providers: readonly KeyProvider[];
  action: (input: unknown) => Promise<ActionResult<{ tested: boolean; testMessage: string }>>;
  requireDisclosure?: boolean;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [provider, setProvider] = useState<KeyProvider>(providers[0]);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: addKeySchema,
    action,
    defaultValues: { provider: providers[0], label: "", secret: "", acknowledge: false },
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  const info = PROVIDER_INFO[provider];
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="provider" label="Provider" error={e.provider?.message}>
          <NativeSelect {...fieldAria("provider", e.provider?.message)} {...form.register("provider", { onChange: (ev) => setProvider(ev.target.value) })}>
            {providers.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_INFO[p].label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="label" label="Label (optional)" error={e.label?.message} description="Helps you tell keys apart, e.g. “Personal”.">
          <Input maxLength={80} {...fieldAria("label", e.label?.message, true)} {...form.register("label")} />
        </Field>
      </div>
      <Field
        id="secret"
        label="API key"
        error={e.secret?.message}
        description={
          <>
            Create one at{" "}
            <a href={info.keyUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
              {new URL(info.keyUrl).hostname}
            </a>
            . It is encrypted before it is stored and only the last 4 characters are ever shown again.
          </>
        }
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={info.placeholder}
          className="font-mono"
          {...fieldAria("secret", e.secret?.message, true)}
          {...form.register("secret")}
        />
      </Field>
      {requireDisclosure ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-medium">The administrator of this platform can view keys stored here.</p>
          <p className="mt-1">Only add a key you&apos;re comfortable sharing, and set a spend cap.</p>
          <label className="mt-2 flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...form.register("acknowledge")} />
            <span>I understand</span>
          </label>
        </div>
      ) : null}
      <div>
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
