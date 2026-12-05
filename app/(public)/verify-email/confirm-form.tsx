"use client";

import { useState, useTransition } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { confirmEmailChangeAction } from "./actions";

export function ConfirmEmailForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await confirmEmailChangeAction(token);
          if (result && !result.ok) setError(result.error);
        });
      }}
    >
      <FormAlert error={error} />
      <SubmitButton pending={pending}>Confirm new email</SubmitButton>
    </form>
  );
}
