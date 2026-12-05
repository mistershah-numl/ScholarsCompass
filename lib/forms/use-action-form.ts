"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import type { z } from "zod";
import type { ActionResult } from "@/lib/forms/result";

/**
 * React Hook Form + Zod on the client, the same schema re-checked by the
 * Server Action. Server field errors are mapped back onto the form.
 */
export function useActionForm<S extends z.ZodType<FieldValues, FieldValues>, T>(options: {
  schema: S;
  action: (values: z.output<S>) => Promise<ActionResult<T> | undefined | void>;
  defaultValues?: DefaultValues<z.input<S>>;
  onSuccess?: (result: { data: T; message?: string }) => void;
  resetOnSuccess?: boolean;
}) {
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    // zodResolver generics cannot see through the generic schema type; the runtime contract is identical.
    resolver: zodResolver(options.schema as never) as unknown as Resolver<z.input<S>, unknown, z.output<S>>,
    defaultValues: options.defaultValues,
  });
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setMessage(null);
    const result = await options.action(values);
    // A redirect() inside the action navigates away and returns nothing.
    if (!result) return;
    if (!result.ok) {
      if (result.code === "fresh_mfa_required") {
        router.push(`/two-factor/verify?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setServerError(result.error);
      for (const [field, error] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(field as Path<z.input<S>>, { type: "server", message: error });
      }
      return;
    }
    setMessage(result.message ?? null);
    if (options.resetOnSuccess) form.reset();
    options.onSuccess?.(result);
  });

  return { form, onSubmit, serverError, message, pending: form.formState.isSubmitting };
}
