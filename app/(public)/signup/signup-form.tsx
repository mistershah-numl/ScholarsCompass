"use client";

import { Turnstile } from "@/components/auth/turnstile";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { PASSWORD_MIN } from "@/lib/constants";
import { signupSchema } from "@/lib/auth/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { signupAction } from "../actions";

export function SignupForm({ invite, turnstileSiteKey, nonce }: { invite?: string; turnstileSiteKey?: string; nonce?: string }) {
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: signupSchema,
    action: signupAction,
    defaultValues: { name: "", email: "", password: "", invite, turnstileToken: "" },
  });
  const errors = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} />
      <Field id="name" label="Full name" error={errors.name?.message}>
        <Input autoComplete="name" {...fieldAria("name", errors.name?.message)} {...form.register("name")} />
      </Field>
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" {...fieldAria("email", errors.email?.message)} {...form.register("email")} />
      </Field>
      <Field id="password" label="Password" error={errors.password?.message} description={`At least ${PASSWORD_MIN} characters.`}>
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldAria("password", errors.password?.message, true)}
          {...form.register("password")}
        />
      </Field>
      {turnstileSiteKey ? (
        <Turnstile siteKey={turnstileSiteKey} nonce={nonce} onToken={(t) => form.setValue("turnstileToken", t)} />
      ) : null}
      <SubmitButton pending={pending} className="w-full">
        Create account
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">
        By creating an account you agree to the{" "}
        <a href="/terms" className="underline underline-offset-4">
          terms
        </a>{" "}
        and{" "}
        <a href="/privacy" className="underline underline-offset-4">
          privacy policy
        </a>
        .
      </p>
    </form>
  );
}
