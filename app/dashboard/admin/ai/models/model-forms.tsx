"use client";

import { useState, useTransition } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PROVIDER_INFO, type AiFeature, type AiProvider } from "@/lib/ai/constants";
import type { ProviderModel } from "@/lib/ai/provider-http";
import { byokModelsSchema, modelConfigSchema } from "@/lib/ai/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { listModelsAction, saveByokModelsAction, saveModelConfigAction } from "../actions";

/** Loads the provider's live model list into a <datalist> on demand. */
function useModelList() {
  const [models, setModels] = useState<Record<string, ProviderModel[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = (provider: string) =>
    start(async () => {
      setError(null);
      const result = await listModelsAction(provider);
      if (!result.ok) setError(result.error);
      else setModels((m) => ({ ...m, [provider]: result.data.models }));
    });
  return { models, error, pending, load };
}

export function ModelConfigForm({
  feature,
  label,
  providers,
  defaults,
}: {
  feature: AiFeature;
  label: string;
  providers: readonly AiProvider[];
  defaults: { provider: AiProvider; model: string; temperature: number | null; maxOutputTokens: number; timeoutMs: number } | null;
}) {
  const list = useModelList();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: modelConfigSchema,
    action: saveModelConfigAction,
    defaultValues: {
      feature,
      provider: defaults?.provider ?? providers[0],
      model: defaults?.model ?? "",
      temperature: defaults?.temperature ?? "",
      maxOutputTokens: defaults?.maxOutputTokens ?? 16000,
      timeoutMs: defaults?.timeoutMs ?? 120000,
    },
  });
  const provider = form.watch("provider");
  const e = form.formState.errors;
  const listId = `models-${feature}`;
  const id = (name: string) => `${feature}-${name}`;
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-lg border p-4" noValidate aria-label={label}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{label}</h3>
        {!defaults ? <span className="text-xs text-amber-700 dark:text-amber-400">Not configured</span> : null}
      </div>
      <FormAlert error={serverError ?? list.error} message={message} />
      <input type="hidden" {...form.register("feature")} />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Field id={id("provider")} label="Provider" error={e.provider?.message}>
          <NativeSelect {...fieldAria(id("provider"), e.provider?.message)} {...form.register("provider")}>
            {providers.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_INFO[p].label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id={id("model")} label="Model ID" error={e.model?.message}>
          <div className="flex gap-2">
            <Input list={listId} className="font-mono" {...fieldAria(id("model"), e.model?.message)} {...form.register("model")} />
            <Button type="button" variant="outline" disabled={list.pending} onClick={() => list.load(provider)}>
              {list.pending ? "Loading…" : "Load models"}
            </Button>
          </div>
          <datalist id={listId}>
            {(list.models[provider] ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </datalist>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={id("temperature")} label="Temperature" error={e.temperature?.message} description="Leave empty for the model default (required for Claude 5.5 models).">
          <Input type="number" step="0.1" min={0} max={2} {...fieldAria(id("temperature"), e.temperature?.message, true)} {...form.register("temperature")} />
        </Field>
        <Field id={id("maxOutputTokens")} label="Max output tokens" error={e.maxOutputTokens?.message}>
          <Input type="number" min={1} {...fieldAria(id("maxOutputTokens"), e.maxOutputTokens?.message)} {...form.register("maxOutputTokens")} />
        </Field>
        <Field id={id("timeoutMs")} label="Timeout (ms)" error={e.timeoutMs?.message}>
          <Input type="number" min={5000} step={1000} {...fieldAria(id("timeoutMs"), e.timeoutMs?.message)} {...form.register("timeoutMs")} />
        </Field>
      </div>
      <div>
        <SubmitButton pending={pending} size="sm">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}

export function ByokModelsForm({ provider, models }: { provider: AiProvider; models: string[] }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: byokModelsSchema,
    action: saveByokModelsAction,
    defaultValues: { provider, models: models.join("\n") },
  });
  const id = `byok-${provider}`;
  return (
    <form onSubmit={onSubmit} className="grid gap-2" noValidate>
      <FormAlert error={serverError} message={message} />
      <input type="hidden" {...form.register("provider")} />
      <Field id={id} label={PROVIDER_INFO[provider].label} description="One model ID per line. The first is used when the user picks none. Empty: the feature's configured model is used.">
        <Textarea id={id} rows={3} className="font-mono text-xs" {...form.register("models")} />
      </Field>
      <div>
        <SubmitButton pending={pending} size="sm">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}
