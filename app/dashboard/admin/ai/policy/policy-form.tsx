"use client";

import { ActionButton } from "@/components/actions/action-button";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { AI_FEATURES, AI_FEATURE_LABELS, KEY_POLICIES, KEY_POLICY_LABELS } from "@/lib/ai/constants";
import { policyFormSchema, type PolicyFormInput } from "@/lib/ai/schemas";
import { useActionForm } from "@/lib/forms/use-action-form";
import { savePolicyAction, setKeyRevealAction } from "../actions";

function Toggle({ label, description, ...props }: { label: string; description: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...props} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
    </label>
  );
}

export function PolicyForm({ defaults }: { defaults: PolicyFormInput }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: policyFormSchema,
    action: savePolicyAction,
    defaultValues: defaults,
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Key policy</legend>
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

      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Per-feature overrides</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {AI_FEATURES.map((f) => (
            <Field key={f} id={`fp-${f}`} label={AI_FEATURE_LABELS[f]}>
              <NativeSelect id={`fp-${f}`} {...form.register(`featurePolicies.${f}`)}>
                <option value="inherit">Same as the default</option>
                {KEY_POLICIES.map((p) => (
                  <option key={p} value={p}>
                    {KEY_POLICY_LABELS[p].title}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ))}
        </div>
      </details>

      <div className="grid gap-3">
        <Toggle
          label="Requests with a user's own key don't count against platform limits"
          description="Budgets and daily limits below only apply to requests paid by the platform."
          {...form.register("byokExemptFromCredits")}
        />
        <Toggle
          label="Fall back to the platform key when a user's key fails"
          description="Off by default, so your account is never charged without you knowing. The user is still told their key failed."
          {...form.register("fallbackToPlatformOnUserKeyFailure")}
        />
        <Toggle
          label="Owner and administrators ignore per-user daily limits"
          description="The platform monthly budget still applies to everyone."
          {...form.register("elevatedBypassLimits")}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="platformMonthlyBudgetUsd" label="Platform budget per month (USD)" error={e.platformMonthlyBudgetUsd?.message} description="Empty means no limit. You are alerted when it is reached.">
          <Input type="number" min={0} step="0.01" {...fieldAria("platformMonthlyBudgetUsd", e.platformMonthlyBudgetUsd?.message, true)} {...form.register("platformMonthlyBudgetUsd")} />
        </Field>
        <Field id="perUserDailyBudgetUsd" label="Per-user budget per day (USD)" error={e.perUserDailyBudgetUsd?.message} description="Platform-paid requests only. Empty means no limit.">
          <Input type="number" min={0} step="0.01" {...fieldAria("perUserDailyBudgetUsd", e.perUserDailyBudgetUsd?.message, true)} {...form.register("perUserDailyBudgetUsd")} />
        </Field>
        <Field id="perUserDailyRequests" label="Per-user requests per day" error={e.perUserDailyRequests?.message} description="Platform-paid requests only. Empty means no limit.">
          <Input type="number" min={0} step="1" {...fieldAria("perUserDailyRequests", e.perUserDailyRequests?.message, true)} {...form.register("perUserDailyRequests")} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem] sm:items-start">
        <Toggle
          label="Store full prompts and responses"
          description="Useful for debugging. Off stores only metadata: tokens, cost, latency and errors."
          {...form.register("storePromptBodies")}
        />
        <Field id="logRetentionDays" label="Keep stored prompts (days)" error={e.logRetentionDays?.message}>
          <Input type="number" min={1} max={365} {...fieldAria("logRetentionDays", e.logRetentionDays?.message)} {...form.register("logRetentionDays")} />
        </Field>
      </div>

      <div>
        <SubmitButton pending={pending}>Save AI policy</SubmitButton>
      </div>
    </form>
  );
}

export function KeyRevealToggle({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <ActionButton variant="outline" action={() => setKeyRevealAction(false)}>
      Turn off key viewing
    </ActionButton>
  ) : (
    <ActionButton
      variant="destructive"
      action={() => setKeyRevealAction(true)}
      confirm="Administrators will be able to view the plaintext of keys users store here. Every user with a key will be notified, and each view is recorded. Turn this on?"
    >
      Allow administrators to view user keys
    </ActionButton>
  );
}
