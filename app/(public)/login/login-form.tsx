"use client";

import Link from "next/link";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { loginSchema } from "@/lib/auth/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { loginAction } from "../actions";

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: loginSchema,
    action: loginAction,
    defaultValues: { email: "", password: "", next },
  });
  const errors = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={notice} />
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" {...fieldAria("email", errors.email?.message)} {...form.register("email")} />
      </Field>
      <Field id="password" label="Password" error={errors.password?.message}>
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldAria("password", errors.password?.message)}
          {...form.register("password")}
        />
      </Field>
      <SubmitButton pending={pending} className="w-full">
        Sign in
      </SubmitButton>
      <Link href="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Forgot your password?
      </Link>
    </form>
  );
}
