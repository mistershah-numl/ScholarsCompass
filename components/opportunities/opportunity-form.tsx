"use client";

import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useFieldArray } from "react-hook-form";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CURRENCIES } from "@/lib/constants";
import { useActionForm } from "@/lib/forms/use-action-form";
import type { ActionResult } from "@/lib/forms/result";
import {
  APPLICATION_ROUTES,
  APPLICATION_ROUTE_LABELS,
  ELIGIBILITY_SCOPES,
  FUNDING_TYPES,
  FUNDING_TYPE_LABELS,
  MONEY_PERIODS,
  OPP_DEGREE_LEVELS,
  OPP_DEGREE_LEVEL_LABELS,
  OPPORTUNITY_TYPES,
  OPPORTUNITY_TYPE_LABELS,
  THESIS_MODES,
} from "@/lib/opportunities/constants";
import { opportunityFormSchema, type OpportunityFormInput } from "@/lib/opportunities/schemas";
import { COUNTRY_OPTIONS, timeZones } from "@/lib/profile/reference";

const SCOPE_LABELS: Record<(typeof ELIGIBILITY_SCOPES)[number], string> = {
  any: "Open to all nationalities",
  list: "Listed nationalities only",
  domestic: "Domestic applicants only",
  unknown: "Not stated",
};
const THESIS_LABELS: Record<(typeof THESIS_MODES)[number], string> = { thesis: "Thesis-based", course: "Course-based", either: "Either", unknown: "Not stated" };

export function OpportunityForm({
  defaults,
  action,
  fetchDetails,
  submitLabel,
}: {
  defaults: OpportunityFormInput;
  action: (input: unknown) => Promise<ActionResult<{ id: string }>>;
  fetchDetails?: (url: string) => Promise<ActionResult<{ values: Partial<OpportunityFormInput>; found: string[] }>>;
  submitLabel: string;
}) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: opportunityFormSchema,
    action,
    defaultValues: defaults,
    onSuccess: ({ data }) => router.push(`/dashboard/opportunities/${data.id}`),
  });
  const deadlines = useFieldArray({ control: form.control, name: "deadlines" });
  const [fetching, startFetch] = useTransition();
  const [fetchNote, setFetchNote] = useState<{ ok: boolean; text: string } | null>(null);
  const e = form.formState.errors;
  const scope = form.watch("eligibilityScope");
  const err = (v: unknown) => (v as { message?: string } | undefined)?.message;

  const tags = (name: "topics" | "languages" | "startTerms" | "requiredDocuments" | "eligibleCitizenships", props: { max: number; placeholder: string; countries?: boolean }) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <TagInput id={name} value={field.value ?? []} onChange={field.onChange} max={props.max} placeholder={props.placeholder} options={props.countries ? COUNTRY_OPTIONS : undefined} invalid={Boolean(e[name])} />
      )}
    />
  );

  const select = (name: "stipendCurrency" | "tuitionCurrency" | "applicationFeeCurrency", label: string) => (
    <Field id={name} label={label}>
      <NativeSelect id={name} {...form.register(name)}>
        <option value="">—</option>
        {CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const period = (name: "stipendPeriod" | "tuitionPeriod", label: string) => (
    <Field id={name} label={label}>
      <NativeSelect id={name} {...form.register(name)}>
        <option value="">—</option>
        {MONEY_PERIODS.map((p) => (
          <option key={p} value={p}>
            per {p}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <section className="grid gap-4" aria-labelledby="sec-basics">
        <h2 id="sec-basics" className="font-medium">
          Basics
        </h2>
        <Field id="officialUrl" label="Official link" error={e.officialUrl?.message} description="The program's or funder's own page, not a listing site.">
          <div className="flex flex-wrap gap-2">
            <Input type="url" className="min-w-64 flex-1" placeholder="https://" {...fieldAria("officialUrl", e.officialUrl?.message, true)} {...form.register("officialUrl")} />
            {fetchDetails ? (
              <Button
                type="button"
                variant="outline"
                disabled={fetching}
                onClick={() =>
                  startFetch(async () => {
                    setFetchNote(null);
                    const r = await fetchDetails(form.getValues("officialUrl"));
                    if (!r.ok) return setFetchNote({ ok: false, text: r.error });
                    const current = form.getValues();
                    form.reset({ ...current, ...r.data.values, officialUrl: r.data.values.officialUrl || current.officialUrl });
                    setFetchNote({ ok: true, text: r.message ?? "Filled in." });
                  })
                }
              >
                <Sparkles aria-hidden="true" />
                {fetching ? "Reading the page…" : "Fetch details"}
              </Button>
            ) : null}
          </div>
        </Field>
        {fetchNote ? (
          <p role="status" className={fetchNote.ok ? "text-sm" : "text-sm text-destructive"}>
            {fetchNote.text}
          </p>
        ) : fetchDetails ? (
          <p className="-mt-2 text-xs text-muted-foreground">Fetch details reads the page once with AI and fills in only what it literally says. You review it before saving.</p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
          <Field id="title" label="Title" error={e.title?.message}>
            <Input {...fieldAria("title", e.title?.message)} {...form.register("title")} />
          </Field>
          <Field id="type" label="Type">
            <NativeSelect id="type" {...form.register("type")}>
              {OPPORTUNITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {OPPORTUNITY_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="institution" label="University or institution (optional)">
            <Input id="institution" {...form.register("institution")} />
          </Field>
          <Field id="provider" label="Funder, if not a university (optional)">
            <Input id="provider" {...form.register("provider")} />
          </Field>
          <Field id="department" label="Department or faculty (optional)">
            <Input id="department" {...form.register("department")} />
          </Field>
          <Field id="lab" label="Lab (optional)">
            <Input id="lab" {...form.register("lab")} />
          </Field>
          <Field id="country" label="Country (optional)" error={e.country?.message}>
            <NativeSelect id="country" {...form.register("country")}>
              <option value="">—</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="city" label="City (optional)">
            <Input id="city" {...form.register("city")} />
          </Field>
        </div>
        <Field id="description" label="Description (optional)">
          <Textarea id="description" rows={4} {...form.register("description")} />
        </Field>
      </section>

      <section className="grid gap-4" aria-labelledby="sec-dates">
        <h2 id="sec-dates" className="font-medium">
          Dates
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="timezone" label="Institution's time zone" description="Deadlines without a time end at 23:59 in this zone (UTC if empty).">
            <NativeSelect id="timezone" {...form.register("timezone")}>
              <option value="">UTC / unknown</option>
              {timeZones().map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, " ")}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="opensOn" label="Applications open on (optional)" error={e.opensOn?.message}>
            <Input id="opensOn" type="date" {...form.register("opensOn")} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[var(--primary)]" {...form.register("rolling")} />
          Rolling admission (applications reviewed as they arrive)
        </label>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Deadlines</legend>
          {deadlines.fields.map((f, i) => (
            <div key={f.id} className="grid grid-cols-[1fr_10rem_7rem_auto] items-end gap-2">
              <Field id={`deadlines.${i}.label`} label="Label (optional)">
                <Input id={`deadlines.${i}.label`} placeholder="e.g. International applicants" {...form.register(`deadlines.${i}.label`)} />
              </Field>
              <Field id={`deadlines.${i}.date`} label="Date" error={e.deadlines?.[i]?.date?.message}>
                <Input id={`deadlines.${i}.date`} type="date" {...form.register(`deadlines.${i}.date`)} />
              </Field>
              <Field id={`deadlines.${i}.time`} label="Time (optional)">
                <Input id={`deadlines.${i}.time`} type="time" {...form.register(`deadlines.${i}.time`)} />
              </Field>
              <Button type="button" variant="ghost" size="icon" onClick={() => deadlines.remove(i)} aria-label={`Remove deadline ${i + 1}`}>
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => deadlines.append({ label: "", date: "", time: "" })} disabled={deadlines.fields.length >= 10}>
            <Plus aria-hidden="true" /> Add deadline
          </Button>
        </fieldset>
        <Field id="startTerms" label="Start terms (optional)">
          {tags("startTerms", { max: 6, placeholder: "e.g. Fall 2027" })}
        </Field>
      </section>

      <section className="grid gap-4" aria-labelledby="sec-fit">
        <h2 id="sec-fit" className="font-medium">
          Fit and eligibility
        </h2>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 w-full text-sm font-medium">Degree levels</legend>
          {OPP_DEGREE_LEVELS.map((l) => (
            <label key={l} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="checkbox" value={l} className="accent-[var(--primary)]" {...form.register("degreeLevels")} />
              {OPP_DEGREE_LEVEL_LABELS[l]}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="topics" label="Fields and topics (optional)" error={err(e.topics)}>
            {tags("topics", { max: 20, placeholder: "Add a topic" })}
          </Field>
          <Field id="languages" label="Languages of instruction (optional)">
            {tags("languages", { max: 6, placeholder: "e.g. French" })}
          </Field>
          <Field id="thesisMode" label="Program style">
            <NativeSelect id="thesisMode" {...form.register("thesisMode")}>
              {THESIS_MODES.map((t) => (
                <option key={t} value={t}>
                  {THESIS_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="eligibilityScope" label="Who can apply">
            <NativeSelect id="eligibilityScope" {...form.register("eligibilityScope")}>
              {ELIGIBILITY_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {SCOPE_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {scope === "list" ? (
          <Field id="eligibleCitizenships" label="Eligible nationalities" error={err(e.eligibleCitizenships)}>
            {tags("eligibleCitizenships", { max: 250, placeholder: "Type a country", countries: true })}
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="minGpa" label="Minimum GPA (optional)" error={e.minGpa?.message}>
            <Input id="minGpa" type="number" step="0.01" min={0} {...form.register("minGpa")} />
          </Field>
          <Field id="minGpaScale" label="GPA scale" description="e.g. 4, 10, 20, 100">
            <Input id="minGpaScale" {...form.register("minGpaScale")} />
          </Field>
        </div>
        <Field id="eligibilityNotes" label="Other eligibility notes (optional)">
          <Textarea id="eligibilityNotes" rows={3} {...form.register("eligibilityNotes")} />
        </Field>
      </section>

      <section className="grid gap-4" aria-labelledby="sec-money">
        <h2 id="sec-money" className="font-medium">
          Money
        </h2>
        <Field id="fundingType" label="Funding">
          <NativeSelect id="fundingType" className="sm:max-w-xs" {...form.register("fundingType")}>
            {FUNDING_TYPES.map((f) => (
              <option key={f} value={f}>
                {FUNDING_TYPE_LABELS[f]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="stipendAmount" label="Stipend (optional)" error={e.stipendAmount?.message}>
            <Input id="stipendAmount" type="number" min={0} {...form.register("stipendAmount")} />
          </Field>
          {select("stipendCurrency", "Currency")}
          {period("stipendPeriod", "Period")}
          <Field id="tuitionAmount" label="Tuition (optional)" error={e.tuitionAmount?.message}>
            <Input id="tuitionAmount" type="number" min={0} {...form.register("tuitionAmount")} />
          </Field>
          {select("tuitionCurrency", "Currency")}
          {period("tuitionPeriod", "Period")}
          <Field id="applicationFee" label="Application fee (optional)" error={e.applicationFee?.message}>
            <Input id="applicationFee" type="number" min={0} {...form.register("applicationFee")} />
          </Field>
          {select("applicationFeeCurrency", "Currency")}
        </div>
      </section>

      <section className="grid gap-4" aria-labelledby="sec-apply">
        <h2 id="sec-apply" className="font-medium">
          Applying
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="applicationRoute" label="How to apply">
            <NativeSelect id="applicationRoute" {...form.register("applicationRoute")}>
              {APPLICATION_ROUTES.map((r) => (
                <option key={r} value={r}>
                  {APPLICATION_ROUTE_LABELS[r]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="portalUrl" label="Application portal (optional)" error={e.portalUrl?.message}>
            <Input id="portalUrl" type="url" placeholder="https://" {...form.register("portalUrl")} />
          </Field>
          <Field id="contactEmail" label="Contact email (optional)" error={e.contactEmail?.message}>
            <Input id="contactEmail" type="email" {...form.register("contactEmail")} />
          </Field>
        </div>
        <Field id="requiredDocuments" label="Required documents (optional)" description="Becomes your checklist when you save it.">
          {tags("requiredDocuments", { max: 20, placeholder: "e.g. Statement of purpose" })}
        </Field>
        <Field id="instructions" label="Application instructions (optional)">
          <Textarea id="instructions" rows={4} {...form.register("instructions")} />
        </Field>
      </section>
      <div>
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
