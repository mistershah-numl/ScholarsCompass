"use client";

import { useRouter } from "next/navigation";
import { Controller } from "react-hook-form";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { PROFESSOR_TITLES, PROFESSOR_TITLE_LABELS } from "@/lib/professors/constants";
import { professorFormSchema, type ProfessorFormInput } from "@/lib/professors/schemas";
import { COUNTRY_OPTIONS } from "@/lib/profile/reference";

export const EMPTY_PROFESSOR_FORM: ProfessorFormInput = {
  fullName: "",
  university: "",
  profileUrl: "",
  title: "unknown",
  department: "",
  lab: "",
  labUrl: "",
  country: "",
  city: "",
  researchAreas: [],
  researchSummary: "",
  emails: [],
  supervisionLanguages: [],
  applicationInstructions: "",
  doNotEmail: false,
};

export function ProfessorForm({
  defaults,
  action,
  submitLabel,
  redirectTo,
}: {
  defaults: ProfessorFormInput;
  action: (input: unknown) => Promise<ActionResult<{ id: string }>>;
  submitLabel: string;
  redirectTo?: (id: string) => string;
}) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: professorFormSchema,
    action,
    defaultValues: defaults,
    onSuccess: ({ data }) => router.push(redirectTo ? redirectTo(data.id) : `/dashboard/professors/${data.id}`),
  });
  const e = form.formState.errors;
  const err = (v: unknown) => (v as { message?: string } | undefined)?.message;
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <section className="grid gap-4" aria-labelledby="sec-who">
        <h2 id="sec-who" className="font-medium">
          Who
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="fullName" label="Full name" error={e.fullName?.message}>
            <Input autoComplete="off" {...fieldAria("fullName", e.fullName?.message)} {...form.register("fullName")} />
          </Field>
          <Field id="title" label="Title">
            <NativeSelect id="title" {...form.register("title")}>
              {PROFESSOR_TITLES.map((t) => (
                <option key={t} value={t}>
                  {PROFESSOR_TITLE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="university" label="University" error={e.university?.message}>
            <Input {...fieldAria("university", e.university?.message)} {...form.register("university")} />
          </Field>
          <Field id="department" label="Department" error={e.department?.message}>
            <Input {...fieldAria("department", e.department?.message)} {...form.register("department")} />
          </Field>
          <Field id="country" label="Country" error={e.country?.message}>
            <NativeSelect id="country" {...form.register("country")}>
              <option value="">—</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="city" label="City" error={e.city?.message}>
            <Input {...fieldAria("city", e.city?.message)} {...form.register("city")} />
          </Field>
        </div>
        <Field id="profileUrl" label="Official profile link" error={e.profileUrl?.message} description="Their page on the university's website.">
          <Input type="url" placeholder="https://" {...fieldAria("profileUrl", e.profileUrl?.message, true)} {...form.register("profileUrl")} />
        </Field>
      </section>
      <section className="grid gap-4" aria-labelledby="sec-research">
        <h2 id="sec-research" className="font-medium">
          Research
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="lab" label="Lab or group" error={e.lab?.message}>
            <Input {...fieldAria("lab", e.lab?.message)} {...form.register("lab")} />
          </Field>
          <Field id="labUrl" label="Lab link" error={e.labUrl?.message}>
            <Input type="url" placeholder="https://" {...fieldAria("labUrl", e.labUrl?.message)} {...form.register("labUrl")} />
          </Field>
        </div>
        <Field id="researchAreas" label="Research areas" error={err(e.researchAreas)}>
          <Controller
            control={form.control}
            name="researchAreas"
            render={({ field }) => <TagInput id="researchAreas" value={field.value ?? []} onChange={field.onChange} max={20} placeholder="Add an area" invalid={Boolean(e.researchAreas)} />}
          />
        </Field>
        <Field id="researchSummary" label="Summary (optional)" error={e.researchSummary?.message}>
          <Textarea rows={3} {...fieldAria("researchSummary", e.researchSummary?.message)} {...form.register("researchSummary")} />
        </Field>
      </section>
      <section className="grid gap-4" aria-labelledby="sec-contact">
        <h2 id="sec-contact" className="font-medium">
          Contact
        </h2>
        <Field
          id="emails"
          label="Emails"
          error={err(e.emails)}
          description="Each address is checked on the profile page when you save. Found there: verified. Not found: kept as unverified, and drafting stays off until you verify it."
        >
          <Controller
            control={form.control}
            name="emails"
            render={({ field }) => <TagInput id="emails" value={field.value ?? []} onChange={field.onChange} max={5} placeholder="name@university.edu" invalid={Boolean(e.emails)} describedBy="emails-description" />}
          />
        </Field>
        <Field id="supervisionLanguages" label="Supervision languages" error={err(e.supervisionLanguages)}>
          <Controller
            control={form.control}
            name="supervisionLanguages"
            render={({ field }) => <TagInput id="supervisionLanguages" value={field.value ?? []} onChange={field.onChange} max={6} placeholder="e.g. English" />}
          />
        </Field>
        <Field id="applicationInstructions" label="Their instructions for prospective students (optional)" error={e.applicationInstructions?.message}>
          <Textarea rows={3} {...fieldAria("applicationInstructions", e.applicationInstructions?.message)} {...form.register("applicationInstructions")} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[var(--primary)]" {...form.register("doNotEmail")} />
          Their page asks students not to email them
        </label>
      </section>
      <div>
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
