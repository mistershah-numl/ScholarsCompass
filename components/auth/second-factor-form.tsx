"use client";

import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { secondFactorSchema } from "@/lib/auth/schemas";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";

export function SecondFactorForm({
  action,
  next,
  submitLabel = "Verify",
}: {
  action: (input: unknown) => Promise<ActionResult | void>;
  next?: string;
  submitLabel?: string;
}) {
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: secondFactorSchema,
    action,
    defaultValues: { code: "", next },
  });
  const error = form.formState.errors.code?.message;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} />
      <Field
        id="code"
        label="Authentication code"
        error={error}
        description="Enter the 6-digit code from your authenticator app, or one of your recovery codes."
      >
        <Input
          autoComplete="one-time-code"
          inputMode="text"
          autoFocus
          className="font-mono tracking-widest"
          {...fieldAria("code", error, true)}
          {...form.register("code")}
        />
      </Field>
      <SubmitButton pending={pending} className="w-full">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
