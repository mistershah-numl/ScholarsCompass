"use client";

import { useState } from "react";
import { IdentityForm } from "@/components/admin/identity-form";
import { ActionButton } from "@/components/actions/action-button";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/lib/forms/use-action-form";
import { legalSchema, type LegalSettings } from "@/lib/legal";
import { saveEmailSettingsAction, saveLegalAction, saveSignInOptionsAction, saveSiteIdentityAction, sendTestEmailAction } from "./actions";
import { emailFormSchema, signInFormSchema } from "./schemas";

export function SiteIdentityForm(props: {
  defaults: { siteName: string; supportEmail: string; defaultCurrency: string };
  storageReady: boolean;
  hasLogo: boolean;
}) {
  return <IdentityForm {...props} action={saveSiteIdentityAction} submitLabel="Save identity" />;
}

type EmailDefaults = {
  provider: "none" | "resend" | "smtp";
  from: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  hasSecret: boolean;
};

export function EmailSettingsForm({ defaults }: { defaults: EmailDefaults }) {
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: emailFormSchema,
    action: saveEmailSettingsAction,
    defaultValues: {
      provider: defaults.provider,
      from: defaults.from,
      apiKey: "",
      host: defaults.host,
      port: defaults.port,
      secure: defaults.secure,
      user: defaults.user,
      password: "",
    } as never,
  });
  const provider = form.watch("provider");
  const e = form.formState.errors as Record<string, { message?: string } | undefined>;
  const secretHint = defaults.hasSecret ? "Leave blank to keep the saved value." : undefined;
  return (
    <form onSubmit={onSubmit} className="grid max-w-lg gap-4" noValidate>
      <FormAlert error={serverError} message={message ?? testMessage} />
      <Field id="provider" label="Provider">
        <NativeSelect id="provider" {...form.register("provider")}>
          <option value="none">None (email off)</option>
          <option value="resend">Resend</option>
          <option value="smtp">SMTP</option>
        </NativeSelect>
      </Field>
      {provider !== "none" ? (
        <Field id="from" label="Sender" error={e.from?.message} description="For example: Scholar Compass <no-reply@your.domain>">
          <Input {...fieldAria("from", e.from?.message, true)} {...form.register("from" as never)} />
        </Field>
      ) : null}
      {provider === "resend" ? (
        <Field id="apiKey" label="Resend API key" error={e.apiKey?.message} description={secretHint}>
          <Input type="password" autoComplete="off" {...fieldAria("apiKey", e.apiKey?.message, Boolean(secretHint))} {...form.register("apiKey" as never)} />
        </Field>
      ) : null}
      {provider === "smtp" ? (
        <>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field id="host" label="SMTP host" error={e.host?.message}>
              <Input {...fieldAria("host", e.host?.message)} {...form.register("host" as never)} />
            </Field>
            <Field id="port" label="Port" error={e.port?.message}>
              <Input type="number" {...fieldAria("port", e.port?.message)} {...form.register("port" as never)} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--primary)]" {...form.register("secure" as never)} />
            Use TLS from the start (usually port 465)
          </label>
          <Field id="user" label="Username (optional)" error={e.user?.message}>
            <Input autoComplete="off" {...fieldAria("user", e.user?.message)} {...form.register("user" as never)} />
          </Field>
          <Field id="password" label="Password" error={e.password?.message} description={secretHint}>
            <Input type="password" autoComplete="off" {...fieldAria("password", e.password?.message, Boolean(secretHint))} {...form.register("password" as never)} />
          </Field>
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending}>Save email settings</SubmitButton>
        {defaults.provider !== "none" ? (
          <ActionButton variant="outline" action={sendTestEmailAction} onDone={(r) => setTestMessage(r.ok ? (r.message ?? null) : null)}>
            Send a test email to me
          </ActionButton>
        ) : null}
      </div>
    </form>
  );
}

export function SignInOptionsForm({
  defaults,
}: {
  defaults: { googleClientId: string; hasGoogleSecret: boolean; turnstileSiteKey: string; hasTurnstileSecret: boolean; callbackUrl: string };
}) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: signInFormSchema,
    action: saveSignInOptionsAction,
    defaultValues: {
      googleClientId: defaults.googleClientId,
      googleClientSecret: "",
      clearGoogle: false,
      turnstileSiteKey: defaults.turnstileSiteKey,
      turnstileSecret: "",
      clearTurnstile: false,
    },
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid max-w-lg gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Google sign-in</legend>
        <p className="text-sm text-muted-foreground">
          Create an OAuth client (type Web application) in Google Cloud Console and add this redirect URI:{" "}
          <code className="break-all">{defaults.callbackUrl}</code>
        </p>
        <Field id="googleClientId" label="Client ID" error={e.googleClientId?.message}>
          <Input autoComplete="off" {...fieldAria("googleClientId", e.googleClientId?.message)} {...form.register("googleClientId")} />
        </Field>
        <Field
          id="googleClientSecret"
          label="Client secret"
          error={e.googleClientSecret?.message}
          description={defaults.hasGoogleSecret ? "Leave blank to keep the saved secret." : undefined}
        >
          <Input type="password" autoComplete="off" {...fieldAria("googleClientSecret", e.googleClientSecret?.message, defaults.hasGoogleSecret)} {...form.register("googleClientSecret")} />
        </Field>
        {defaults.googleClientId ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--primary)]" {...form.register("clearGoogle")} />
            Turn off Google sign-in and delete its credentials
          </label>
        ) : null}
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Cloudflare Turnstile (bot check on sign-up)</legend>
        <Field id="turnstileSiteKey" label="Site key" error={e.turnstileSiteKey?.message}>
          <Input autoComplete="off" {...fieldAria("turnstileSiteKey", e.turnstileSiteKey?.message)} {...form.register("turnstileSiteKey")} />
        </Field>
        <Field
          id="turnstileSecret"
          label="Secret key"
          error={e.turnstileSecret?.message}
          description={defaults.hasTurnstileSecret ? "Leave blank to keep the saved secret." : undefined}
        >
          <Input type="password" autoComplete="off" {...fieldAria("turnstileSecret", e.turnstileSecret?.message, defaults.hasTurnstileSecret)} {...form.register("turnstileSecret")} />
        </Field>
        {defaults.turnstileSiteKey ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--primary)]" {...form.register("clearTurnstile")} />
            Turn off Turnstile and delete its keys
          </label>
        ) : null}
      </fieldset>
      <div>
        <SubmitButton pending={pending}>Save sign-in options</SubmitButton>
      </div>
    </form>
  );
}

export function LegalForm({ defaults }: { defaults: LegalSettings }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({ schema: legalSchema, action: saveLegalAction, defaultValues: defaults });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="operatorName" label="Operator (person or organisation)" error={e.operatorName?.message}>
          <Input {...fieldAria("operatorName", e.operatorName?.message)} {...form.register("operatorName")} />
        </Field>
        <Field id="contactEmail" label="Privacy contact email" error={e.contactEmail?.message}>
          <Input type="email" {...fieldAria("contactEmail", e.contactEmail?.message)} {...form.register("contactEmail")} />
        </Field>
        <Field id="jurisdiction" label="Jurisdiction (optional)" error={e.jurisdiction?.message}>
          <Input placeholder="e.g. Québec, Canada" {...fieldAria("jurisdiction", e.jurisdiction?.message)} {...form.register("jurisdiction")} />
        </Field>
      </div>
      <Field id="privacyExtra" label="Extra privacy text (Markdown, optional)" error={e.privacyExtra?.message} description="Added at the end of /privacy.">
        <Textarea rows={5} {...fieldAria("privacyExtra", e.privacyExtra?.message, true)} {...form.register("privacyExtra")} />
      </Field>
      <Field id="termsExtra" label="Extra terms (Markdown, optional)" error={e.termsExtra?.message} description="Added at the end of /terms.">
        <Textarea rows={5} {...fieldAria("termsExtra", e.termsExtra?.message, true)} {...form.register("termsExtra")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Save privacy and terms</SubmitButton>
      </div>
    </form>
  );
}
