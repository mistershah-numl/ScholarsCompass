"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RecoveryCodes } from "@/components/auth/totp-enrollment";
import { ActionButton } from "@/components/actions/action-button";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { changePasswordSchema } from "@/lib/auth/schemas";
import { PASSWORD_MIN } from "@/lib/constants";
import { useActionForm } from "@/lib/forms/use-action-form";
import { changePasswordAction, disableTwoFactorAction, regenerateRecoveryCodesAction, revokeOtherSessionsAction, revokeSessionAction } from "./actions";

export function ChangePasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: changePasswordSchema,
    action: changePasswordAction,
    defaultValues: { current: hasPassword ? "" : "-", password: "", confirm: "" },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid max-w-md gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      {hasPassword ? (
        <Field id="current" label="Current password" error={e.current?.message}>
          <Input type="password" autoComplete="current-password" {...fieldAria("current", e.current?.message)} {...form.register("current")} />
        </Field>
      ) : null}
      <Field id="new-password" label="New password" error={e.password?.message} description={`At least ${PASSWORD_MIN} characters.`}>
        <Input type="password" autoComplete="new-password" {...fieldAria("new-password", e.password?.message, true)} {...form.register("password")} />
      </Field>
      <Field id="confirm-password" label="Confirm new password" error={e.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...fieldAria("confirm-password", e.confirm?.message)} {...form.register("confirm")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>{hasPassword ? "Change password" : "Set password"}</SubmitButton>
      </div>
    </form>
  );
}

export function TwoFactorControls({ canDisable }: { canDisable: boolean }) {
  const router = useRouter();
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <RecoveryCodes codes={codes} doneLabel="Done" onDone={() => setCodes(null)} />;
  return (
    <div className="flex flex-wrap gap-2">
      <ActionButton
        variant="outline"
        action={regenerateRecoveryCodesAction}
        confirm="Generate new recovery codes? Your old codes will stop working."
        onDone={(r) => r.ok && setCodes((r.data as { codes: string[] }).codes)}
      >
        Generate new recovery codes
      </ActionButton>
      {canDisable ? (
        <ActionButton
          variant="destructive"
          action={disableTwoFactorAction}
          confirm="Turn off two-factor authentication? You will be signed out everywhere."
          onDone={() => router.replace("/login")}
        >
          Turn off two-factor
        </ActionButton>
      ) : null}
    </div>
  );
}

export function RevokeSessionButton({ id }: { id: string }) {
  return (
    <ActionButton size="sm" variant="outline" action={() => revokeSessionAction(id)}>
      Sign out
    </ActionButton>
  );
}

export function RevokeOthersButton() {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <FormAlert message={message} />
      <div>
        <ActionButton variant="outline" action={revokeOtherSessionsAction} onDone={(r) => setMessage(r.ok ? (r.message ?? null) : null)}>
          Sign out all other sessions
        </ActionButton>
      </div>
    </div>
  );
}
