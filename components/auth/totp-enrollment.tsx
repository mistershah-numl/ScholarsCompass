"use client";

import { Check, Copy, Download } from "lucide-react";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Field, fieldAria } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { totpConfirmSchema } from "@/lib/auth/schemas";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";

/**
 * Scan a QR code (or type the key), confirm a code, then save the recovery
 * codes. Used by the setup wizard and by Settings → Security.
 */
export function TotpEnrollment({
  qrDataUrl,
  secret,
  action,
  onDone,
  doneLabel = "Continue",
}: {
  qrDataUrl: string;
  secret: string;
  action: (input: unknown) => Promise<ActionResult<{ recoveryCodes: string[] }>>;
  onDone: () => void;
  doneLabel?: string;
}) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const { form, onSubmit, serverError, pending } = useActionForm({
    schema: totpConfirmSchema,
    action,
    defaultValues: { code: "" },
    onSuccess: ({ data }) => setCodes(data.recoveryCodes),
  });

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} doneLabel={doneLabel} />;

  const error = form.formState.errors.code?.message;
  return (
    <div className="grid gap-5">
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted-foreground">
        <li>Open an authenticator app such as 1Password, Google Authenticator, Authy or Microsoft Authenticator.</li>
        <li>Scan the QR code, or enter the setup key by hand.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-3 rounded-lg border p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated on the server */}
        <img src={qrDataUrl} alt="QR code for your authenticator app" width={220} height={220} className="rounded-md bg-white p-2" />
        <div className="text-center">
          <p className="text-xs text-muted-foreground">Setup key</p>
          <code data-testid="totp-secret" className="font-mono text-sm break-all select-all">
            {secret}
          </code>
        </div>
      </div>
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormAlert error={serverError} />
        <Field id="totp-code" label="6-digit code" error={error}>
          <Input
            autoComplete="one-time-code"
            inputMode="numeric"
            className="font-mono tracking-widest"
            {...fieldAria("totp-code", error)}
            {...form.register("code")}
          />
        </Field>
        <SubmitButton pending={pending} className="w-full">
          Turn on two-factor authentication
        </SubmitButton>
      </form>
    </div>
  );
}

export function RecoveryCodes({ codes, onDone, doneLabel }: { codes: string[]; onDone: () => void; doneLabel: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        Save these recovery codes somewhere safe. Each one works once if you lose your authenticator. They will not be
        shown again.
      </p>
      <ul data-testid="recovery-codes" className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-4 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text + "\n"], { type: "text/plain" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "recovery-codes.txt";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download aria-hidden="true" />
          Download
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="saved-codes" checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
        <Label htmlFor="saved-codes">I have saved my recovery codes</Label>
      </div>
      <Button type="button" disabled={!saved} onClick={onDone} className="w-full">
        {doneLabel}
      </Button>
    </div>
  );
}
