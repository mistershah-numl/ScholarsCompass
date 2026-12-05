"use client";

import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { resetPasswordSchema } from "@/lib/auth/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { resetPasswordAction } from "../actions";

export function ResetForm({ token }: { token: string }) {
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: resetPasswordSchema,
    action: resetPasswordAction,
    defaultValues: { token, password: "", confirm: "" },
  });
  const errors = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} />
      <Field id="password" label="New password" error={errors.password?.message}>
        <Input type="password" autoComplete="new-password" {...fieldAria("password", errors.password?.message)} {...form.register("password")} />
      </Field>
      <Field id="confirm" label="Confirm new password" error={errors.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...fieldAria("confirm", errors.confirm?.message)} {...form.register("confirm")} />
      </Field>
      <SubmitButton pending={pending} className="w-full">
        Set new password
      </SubmitButton>
    </form>
  );
}
