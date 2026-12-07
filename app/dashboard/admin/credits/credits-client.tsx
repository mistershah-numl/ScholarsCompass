"use client";

import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { CREDIT_ACTIONS, CREDIT_ACTION_LABELS, poolForAction, CREDIT_POOL_LABELS } from "@/lib/credits/constants";
import { costsFormSchema, type CostsFormInput } from "@/lib/credits/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { saveCostsAction } from "./actions";

export function CostsForm({ defaults }: { defaults: CostsFormInput }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({ schema: costsFormSchema, action: saveCostsAction, defaultValues: defaults });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CREDIT_ACTIONS.map((a) => (
          <Field key={a} id={`cost-${a}`} label={CREDIT_ACTION_LABELS[a]} error={e[a]?.message} description={`${CREDIT_POOL_LABELS[poolForAction(a)]} pool`}>
            <Input id={`cost-${a}`} inputMode="decimal" placeholder="Free" {...form.register(a)} />
          </Field>
        ))}
      </div>
      <div>
        <SubmitButton pending={pending}>Save costs</SubmitButton>
      </div>
    </form>
  );
}
