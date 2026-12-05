"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { z } from "zod";
import { IdentityForm } from "@/components/admin/identity-form";
import { TotpEnrollment } from "@/components/auth/totp-enrollment";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACCESS_MODE_LABELS } from "@/lib/access/labels";
import { emailField, nameField, newPasswordField } from "@/lib/auth/schemas";
import { ACCESS_MODES, PASSWORD_MIN, type AccessMode } from "@/lib/constants";
import { useActionForm } from "@/lib/forms/use-action-form";
import { confirmTotpEnrollmentAction } from "../(public)/actions";
import {
  createOwnerAction,
  finishSetupAction,
  goToSetupStepAction,
  saveAccessModeAction,
  saveIdentityAction,
  submitSetupTokenAction,
} from "./actions";

function useRefreshOnSuccess() {
  const router = useRouter();
  return () => router.refresh();
}

export function TokenStep() {
  const refresh = useRefreshOnSuccess();
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: z.object({ token: z.string().trim().min(1, "Enter the setup token") }),
    action: submitSetupTokenAction,
    defaultValues: { token: "" },
    onSuccess: refresh,
  });
  const error = form.formState.errors.token?.message;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} />
      <Field
        id="token"
        label="Setup token"
        error={error}
        description="The SETUP_TOKEN value from your .env file or hosting dashboard. It proves you own this server."
      >
        <Input type="password" autoComplete="off" {...fieldAria("token", error, true)} {...form.register("token")} />
      </Field>
      <SubmitButton pending={pending}>Continue</SubmitButton>
    </form>
  );
}

export function OwnerStep() {
  const refresh = useRefreshOnSuccess();
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: z.object({ name: nameField, email: emailField, password: newPasswordField }),
    action: createOwnerAction,
    defaultValues: { name: "", email: "", password: "" },
    onSuccess: refresh,
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} />
      <Field id="name" label="Your name" error={e.name?.message}>
        <Input autoComplete="name" {...fieldAria("name", e.name?.message)} {...form.register("name")} />
      </Field>
      <Field id="email" label="Email" error={e.email?.message}>
        <Input type="email" autoComplete="email" {...fieldAria("email", e.email?.message)} {...form.register("email")} />
      </Field>
      <Field id="password" label="Password" error={e.password?.message} description={`At least ${PASSWORD_MIN} characters.`}>
        <Input type="password" autoComplete="new-password" {...fieldAria("password", e.password?.message, true)} {...form.register("password")} />
      </Field>
      <SubmitButton pending={pending}>Create owner account</SubmitButton>
    </form>
  );
}

export function OwnerTwoFactorStep({ qrDataUrl, secret }: { qrDataUrl: string; secret: string }) {
  const refresh = useRefreshOnSuccess();
  return <TotpEnrollment qrDataUrl={qrDataUrl} secret={secret} action={confirmTotpEnrollmentAction} onDone={refresh} />;
}

export function IdentityStep({
  defaults,
  storageReady,
  hasLogo,
}: {
  defaults: { siteName: string; supportEmail: string; defaultCurrency: string };
  storageReady: boolean;
  hasLogo: boolean;
}) {
  const refresh = useRefreshOnSuccess();
  return (
    <IdentityForm
      defaults={defaults}
      storageReady={storageReady}
      hasLogo={hasLogo}
      action={saveIdentityAction}
      submitLabel="Save and continue"
      onSaved={refresh}
    />
  );
}

export function AccessStep({ current }: { current: AccessMode }) {
  const refresh = useRefreshOnSuccess();
  const [mode, setMode] = useState<AccessMode>(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await saveAccessModeAction({ accessMode: mode });
          if (result.ok) refresh();
          else setError(result.error);
        });
      }}
    >
      <FormAlert error={error} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Who can use this instance?</legend>
        {ACCESS_MODES.map((value) => (
          <label
            key={value}
            className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5"
          >
            <input
              type="radio"
              name="accessMode"
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
              className="mt-1 accent-[var(--primary)]"
            />
            <span>
              <span className="block text-sm font-medium">{ACCESS_MODE_LABELS[value].title}</span>
              <span className="block text-sm text-muted-foreground">{ACCESS_MODE_LABELS[value].description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">You can change this any time in Admin, Access.</p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => startTransition(async () => { await goToSetupStepAction("identity"); refresh(); })}>
          Back
        </Button>
        <SubmitButton pending={pending}>Save and continue</SubmitButton>
      </div>
    </form>
  );
}

export function FinishStep() {
  const refresh = useRefreshOnSuccess();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => startTransition(async () => { await goToSetupStepAction("ai_models"); refresh(); })}>
        Back
      </Button>
      <Button type="button" variant="outline" onClick={refresh}>
        Run the checks again
      </Button>
      <form action={finishSetupAction}>
        <SubmitButton pending={pending}>Finish setup</SubmitButton>
      </form>
    </div>
  );
}
