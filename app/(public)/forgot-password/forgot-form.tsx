"use client";

import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { forgotPasswordSchema } from "@/lib/auth/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { forgotPasswordAction } from "../actions";

export function ForgotForm() {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: forgotPasswordSchema,
    action: forgotPasswordAction,
    defaultValues: { email: "" },
  });
  const error = form.formState.errors.email?.message;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="email" label="Email" error={error}>
        <Input type="email" autoComplete="email" {...fieldAria("email", error)} {...form.register("email")} />
      </Field>
      <SubmitButton pending={pending} className="w-full">
        Send reset link
      </SubmitButton>
    </form>
  );
}
