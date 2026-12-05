"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ActionButton } from "@/components/actions/action-button";
import { AddKeyForm } from "@/components/ai/add-key-form";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { AI_PROVIDERS, KEY_POLICIES, KEY_POLICY_LABELS, KEY_PROVIDERS, KEY_STATUS_LABELS, PROVIDER_INFO, type AiProvider, type KeyPolicy, type KeyProvider, type KeyStatus } from "@/lib/ai/constants";
import type { ProviderModel } from "@/lib/ai/provider-http";
import { setupModelSchema, setupPolicySchema } from "@/lib/ai/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import {
  addSetupKeyAction,
  continueFromKeysAction,
  deleteSetupKeyAction,
  goToSetupStepAction,
  listSetupModelsAction,
  saveSetupModelAction,
  saveSetupPolicyAction,
} from "./actions";

type BackStep = Parameters<typeof goToSetupStepAction>[0];

function BackButton({ to }: { to: BackStep }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await goToSetupStepAction(to);
          router.refresh();
        })
      }
    >
      Back
    </Button>
  );
}

export type SetupKey = { id: string; provider: KeyProvider; label: string; last4: string; status: KeyStatus; statusMessage: string | null };

export function AiKeysStep({ keys }: { keys: SetupKey[] }) {
  const hasAiKey = keys.some((k) => k.status === "active" && (AI_PROVIDERS as readonly string[]).includes(k.provider));
  return (
    <div className="grid gap-5">
      {keys.length ? (
        <ul className="grid gap-2" data-testid="setup-keys">
          {keys.map((k) => (
            <li key={k.id} className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
              <span>
                <span className="block font-medium">
                  {PROVIDER_INFO[k.provider].label} <span className="font-mono text-xs text-muted-foreground">••••{k.last4}</span>
                </span>
                <Badge variant={k.status === "active" ? "secondary" : "destructive"} className="mt-1">
                  {KEY_STATUS_LABELS[k.status]}
                </Badge>
                {k.statusMessage ? <span className="mt-1 block text-xs text-muted-foreground">{k.statusMessage}</span> : null}
              </span>
              <ActionButton size="sm" variant="ghost" action={() => deleteSetupKeyAction(k.id)}>
                Remove
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
      <AddKeyForm providers={KEY_PROVIDERS} action={addSetupKeyAction} submitLabel={keys.length ? "Add another key" : "Save and test key"} />
      {!hasAiKey ? (
        <p className="text-sm text-muted-foreground">
          Without a working AI key, AI features are unavailable to users who don&apos;t bring their own. You can add keys later in Admin, AI.
        </p>
      ) : null}
      <div className="flex gap-2">
        <BackButton to="access" />
        <ActionButton variant={hasAiKey ? "default" : "outline"} action={continueFromKeysAction}>
          {hasAiKey ? "Continue" : "Skip for now"}
        </ActionButton>
      </div>
    </div>
  );
}

export function AiPolicyStep({ defaults }: { defaults: { defaultPolicy: KeyPolicy; platformMonthlyBudgetUsd: number | null } }) {
  const router = useRouter();
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: setupPolicySchema,
    action: saveSetupPolicyAction,
    defaultValues: { defaultPolicy: defaults.defaultPolicy, platformMonthlyBudgetUsd: defaults.platformMonthlyBudgetUsd ?? "" },
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert error={serverError} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Who pays for AI requests?</legend>
        {KEY_POLICIES.map((value) => (
          <label key={value} className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5">
            <input type="radio" value={value} className="mt-1 accent-[var(--primary)]" {...form.register("defaultPolicy")} />
            <span>
              <span className="block text-sm font-medium">{KEY_POLICY_LABELS[value].title}</span>
              <span className="block text-sm text-muted-foreground">{KEY_POLICY_LABELS[value].description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        id="platformMonthlyBudgetUsd"
        label="Monthly budget for platform keys (USD, optional)"
        error={e.platformMonthlyBudgetUsd?.message}
        description="When reached, platform-paid AI pauses until next month and you are alerted. Leave empty for no limit."
      >
        <Input type="number" min={0} step="0.01" {...fieldAria("platformMonthlyBudgetUsd", e.platformMonthlyBudgetUsd?.message, true)} {...form.register("platformMonthlyBudgetUsd")} />
      </Field>
      <p className="text-xs text-muted-foreground">Per-feature rules, per-user limits and logging are in Admin, AI, Policy.</p>
      <div className="flex gap-2">
        <BackButton to="ai_keys" />
        <SubmitButton pending={pending}>Save and continue</SubmitButton>
      </div>
    </form>
  );
}

export function AiModelsStep({ defaults, keyProviders }: { defaults: { provider: AiProvider; model: string }; keyProviders: AiProvider[] }) {
  const router = useRouter();
  const [models, setModels] = useState<ProviderModel[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: setupModelSchema,
    action: saveSetupModelAction,
    defaultValues: defaults,
    onSuccess: () => router.refresh(),
  });
  const provider = form.watch("provider");
  const e = form.formState.errors;
  const canLoad = keyProviders.includes(provider);
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert error={serverError ?? listError} />
      <p className="text-sm text-muted-foreground">
        One model for every AI feature to start with. The default is Claude Opus 5.5 from Anthropic. You can choose per feature later in Admin, AI,
        Models.
      </p>
      <Field id="setup-provider" label="Provider" error={e.provider?.message}>
        <NativeSelect
          {...fieldAria("setup-provider", e.provider?.message)}
          {...form.register("provider", {
            onChange: () => {
              setModels(null);
              setListError(null);
            },
          })}
        >
          {AI_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_INFO[p].label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="setup-model" label="Model ID" error={e.model?.message}>
        <div className="flex gap-2">
          <Input list="setup-models" className="font-mono" {...fieldAria("setup-model", e.model?.message)} {...form.register("model")} />
          {canLoad ? (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() =>
                start(async () => {
                  setListError(null);
                  const result = await listSetupModelsAction(provider);
                  if (result.ok) setModels(result.data.models);
                  else setListError(result.error);
                })
              }
            >
              {loading ? "Loading…" : "Load models"}
            </Button>
          ) : null}
        </div>
        <datalist id="setup-models">
          {(models ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </datalist>
      </Field>
      <div className="flex gap-2">
        <BackButton to="ai_policy" />
        <SubmitButton pending={pending}>Save and continue</SubmitButton>
      </div>
    </form>
  );
}
