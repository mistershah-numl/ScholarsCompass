"use client";

import { ActionButton } from "@/components/actions/action-button";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { AI_PROVIDERS, PROVIDER_INFO } from "@/lib/ai/constants";
import { priceSchema } from "@/lib/ai/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { useRouter } from "next/navigation";
import { deletePriceAction, savePriceAction } from "../actions";

export function PriceForm() {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: priceSchema,
    action: savePriceAction,
    defaultValues: { provider: "anthropic", model: "", inputPerMtok: "" as unknown as number, outputPerMtok: "" as unknown as number },
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr_9rem_9rem_auto] sm:items-end">
        <Field id="price-provider" label="Provider" error={e.provider?.message}>
          <NativeSelect {...fieldAria("price-provider", e.provider?.message)} {...form.register("provider")}>
            {AI_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_INFO[p].label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="price-model" label="Model ID" error={e.model?.message}>
          <Input className="font-mono" {...fieldAria("price-model", e.model?.message)} {...form.register("model")} />
        </Field>
        <Field id="price-in" label="Input $/M tokens" error={e.inputPerMtok?.message}>
          <Input type="number" step="0.001" min={0} {...fieldAria("price-in", e.inputPerMtok?.message)} {...form.register("inputPerMtok")} />
        </Field>
        <Field id="price-out" label="Output $/M tokens" error={e.outputPerMtok?.message}>
          <Input type="number" step="0.001" min={0} {...fieldAria("price-out", e.outputPerMtok?.message)} {...form.register("outputPerMtok")} />
        </Field>
        <SubmitButton pending={pending}>Save price</SubmitButton>
      </div>
    </form>
  );
}

export function DeletePriceButton({ provider, model }: { provider: string; model: string }) {
  return (
    <ActionButton size="sm" variant="ghost" action={() => deletePriceAction(provider, model)} confirm={`Delete the price for ${model}?`}>
      Delete
    </ActionButton>
  );
}
