"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Controller, useFieldArray, type FieldError } from "react-hook-form";
import { Field, fieldAria } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { lookupPublicationsAction } from "@/app/dashboard/profile/actions";
import {
  CURRENT_STATUSES,
  CURRENT_STATUS_LABELS,
  DEGREE_LEVELS,
  DEGREE_LEVEL_LABELS,
  DEGREE_TYPES,
  DEGREE_TYPE_LABELS,
  FUNDING_LABELS,
  FUNDING_REQUIREMENTS,
  GPA_SCALES,
  GPA_SCALE_LABELS,
  LANGUAGE_LEVELS,
  LINK_KEYS,
  LINK_LABELS,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPES,
  SKILL_LEVELS,
  TESTS,
  THESIS_LABELS,
  THESIS_PREFERENCES,
} from "@/lib/profile/constants";
import { COUNTRY_OPTIONS, currencies, timeZones } from "@/lib/profile/reference";
import {
  aboutSchema,
  backgroundSchema,
  educationSchema,
  experienceSchema,
  goalsSchema,
  type AboutInput,
  type BackgroundInput,
  type EducationInput,
  type ExperienceInput,
  type GoalsInput,
} from "@/lib/profile/schemas";

export type FormMode = "onboarding" | "profile";
type SaveAction = (input: unknown, mode: FormMode) => Promise<ActionResult>;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
const err = (e: unknown) => (e as FieldError | undefined)?.message;

/** After a successful onboarding step, go to the next one. */
function useAfterSave(mode: FormMode, step: number) {
  const router = useRouter();
  return () => {
    if (mode === "onboarding") router.push(step >= 4 ? "/onboarding?step=done" : `/onboarding?step=${step + 1}`);
    else router.refresh();
  };
}

function Footer({ mode, step, pending }: { mode: FormMode; step: number; pending: boolean }) {
  if (mode === "profile") {
    return (
      <div>
        <SubmitButton pending={pending}>Save</SubmitButton>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      {step > 1 ? (
        <Link href={`/onboarding?step=${step - 1}`} className={buttonVariants({ variant: "outline" })}>
          Back
        </Link>
      ) : null}
      <SubmitButton pending={pending}>{step >= 4 ? "Finish" : "Next"}</SubmitButton>
    </div>
  );
}

function ListSection({ title, description, children, onAdd, addLabel, canAdd = true }: { title: string; description?: string; children: ReactNode; onAdd: () => void; addLabel: string; canAdd?: boolean }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-medium">{title}</legend>
      {description ? <p className="-mt-2 text-xs text-muted-foreground">{description}</p> : null}
      {children}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={onAdd} disabled={!canAdd}>
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      </div>
    </fieldset>
  );
}

function ItemCard({ children, onRemove, label }: { children: ReactNode; onRemove: () => void; label: string }) {
  return (
    <div className="relative grid gap-3 rounded-lg border p-3 pr-11">
      {children}
      <Button type="button" variant="ghost" size="icon-sm" className="absolute top-2 right-2" onClick={onRemove} aria-label={`Remove ${label}`}>
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );
}

// --- Step 1: About you ----------------------------------------------------------

export function AboutForm({ defaults, mode, action, detectTimezone }: { defaults: AboutInput; mode: FormMode; action: SaveAction; detectTimezone: boolean }) {
  const after = useAfterSave(mode, 1);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: aboutSchema,
    action: (v) => action(v, mode),
    defaultValues: defaults,
    onSuccess: after,
  });
  const { setValue } = form;
  useEffect(() => {
    if (!detectTimezone) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) setValue("timezone", tz);
  }, [detectTimezone, setValue]);
  const languages = useFieldArray({ control: form.control, name: "languages" });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert error={serverError} message={mode === "profile" ? message : null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="preferredName" label="Preferred name (optional)" error={e.preferredName?.message} description="Used in greetings and email drafts.">
          <Input {...fieldAria("preferredName", e.preferredName?.message, true)} {...form.register("preferredName")} />
        </Field>
        <Field id="dateOfBirth" label="Date of birth (optional)" error={e.dateOfBirth?.message} description="Only used for age-limited scholarships.">
          <Input type="date" {...fieldAria("dateOfBirth", e.dateOfBirth?.message, true)} {...form.register("dateOfBirth")} />
        </Field>
      </div>
      <Field id="citizenships" label="Citizenship" error={err(e.citizenships)} description="Up to 3, if you hold more than one.">
        <Controller
          control={form.control}
          name="citizenships"
          render={({ field }) => (
            <TagInput id="citizenships" value={field.value ?? []} onChange={field.onChange} options={COUNTRY_OPTIONS} max={3} placeholder="Type a country" invalid={Boolean(e.citizenships)} />
          )}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="residenceCountry" label="Country of residence" error={e.residenceCountry?.message}>
          <NativeSelect {...fieldAria("residenceCountry", e.residenceCountry?.message)} {...form.register("residenceCountry")}>
            <option value="">Choose…</option>
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="city" label="City (optional)" error={e.city?.message}>
          <Input {...fieldAria("city", e.city?.message)} {...form.register("city")} />
        </Field>
      </div>
      <Field id="timezone" label="Time zone" error={e.timezone?.message} description="Deadlines and reminders use this time zone.">
        <NativeSelect {...fieldAria("timezone", e.timezone?.message, true)} {...form.register("timezone")}>
          {timeZones().map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace(/_/g, " ")}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <ListSection title="Languages you speak (optional)" onAdd={() => languages.append({ language: "", level: "fluent" })} addLabel="Add language" canAdd={languages.fields.length < 10}>
        {languages.fields.map((f, i) => (
          <ItemCard key={f.id} onRemove={() => languages.remove(i)} label={`language ${i + 1}`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id={`languages.${i}.language`} label="Language" error={e.languages?.[i]?.language?.message}>
                <Input {...fieldAria(`languages.${i}.language`, e.languages?.[i]?.language?.message)} {...form.register(`languages.${i}.language`)} />
              </Field>
              <Field id={`languages.${i}.level`} label="Level">
                <NativeSelect id={`languages.${i}.level`} {...form.register(`languages.${i}.level`)}>
                  {LANGUAGE_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {cap(l)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
          </ItemCard>
        ))}
      </ListSection>
      <Footer mode={mode} step={1} pending={pending} />
    </form>
  );
}

// --- Step 2: Education ------------------------------------------------------------

const emptyDegree = { level: "master", field: "", institution: "", country: "", start: "", end: "", gpa: "", gpaScale: "4", honours: "", thesisTitle: "", supervisor: "" } as const;

export function EducationForm({ defaults, mode, action }: { defaults: EducationInput; mode: FormMode; action: SaveAction }) {
  const after = useAfterSave(mode, 2);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: educationSchema,
    action: (v) => action(v, mode),
    defaultValues: defaults,
    onSuccess: after,
  });
  const degrees = useFieldArray({ control: form.control, name: "education" });
  const tests = useFieldArray({ control: form.control, name: "testScores" });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={mode === "profile" ? message : null} />
      <Field id="currentStatus" label="Current status" error={e.currentStatus?.message}>
        <NativeSelect {...fieldAria("currentStatus", e.currentStatus?.message)} {...form.register("currentStatus")}>
          <option value="">Choose…</option>
          {CURRENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {CURRENT_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <ListSection title="Degrees" description="Include your current degree if you are still studying." onAdd={() => degrees.append({ ...emptyDegree })} addLabel="Add degree" canAdd={degrees.fields.length < 10}>
        {err(e.education) ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {err(e.education)}
          </p>
        ) : null}
        {degrees.fields.map((f, i) => {
          const de = e.education?.[i];
          const id = (n: string) => `education.${i}.${n}`;
          return (
            <ItemCard key={f.id} onRemove={() => degrees.remove(i)} label={`degree ${i + 1}`}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field id={id("level")} label="Level">
                  <NativeSelect id={id("level")} {...form.register(`education.${i}.level`)}>
                    {DEGREE_LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {DEGREE_LEVEL_LABELS[l]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id={id("field")} label="Field of study" error={de?.field?.message} className="sm:col-span-2">
                  <Input {...fieldAria(id("field"), de?.field?.message)} {...form.register(`education.${i}.field`)} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id={id("institution")} label="Institution" error={de?.institution?.message}>
                  <Input {...fieldAria(id("institution"), de?.institution?.message)} {...form.register(`education.${i}.institution`)} />
                </Field>
                <Field id={id("country")} label="Country" error={de?.country?.message}>
                  <NativeSelect {...fieldAria(id("country"), de?.country?.message)} {...form.register(`education.${i}.country`)}>
                    <option value="">Choose…</option>
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field id={id("start")} label="Start" error={de?.start?.message}>
                  <Input type="month" {...fieldAria(id("start"), de?.start?.message)} {...form.register(`education.${i}.start`)} />
                </Field>
                <Field id={id("end")} label="End (or expected)" error={de?.end?.message}>
                  <Input type="month" {...fieldAria(id("end"), de?.end?.message)} {...form.register(`education.${i}.end`)} />
                </Field>
                <Field id={id("gpa")} label="GPA (optional)" error={de?.gpa?.message}>
                  <Input inputMode="decimal" {...fieldAria(id("gpa"), de?.gpa?.message)} {...form.register(`education.${i}.gpa`)} />
                </Field>
                <Field id={id("gpaScale")} label="Scale">
                  <NativeSelect id={id("gpaScale")} {...form.register(`education.${i}.gpaScale`)}>
                    {GPA_SCALES.map((s) => (
                      <option key={s} value={s}>
                        {GPA_SCALE_LABELS[s]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field id={id("honours")} label="Class / honours (optional)">
                  <Input id={id("honours")} {...form.register(`education.${i}.honours`)} />
                </Field>
                <Field id={id("thesisTitle")} label="Thesis title (optional)">
                  <Input id={id("thesisTitle")} {...form.register(`education.${i}.thesisTitle`)} />
                </Field>
                <Field id={id("supervisor")} label="Supervisor (optional)">
                  <Input id={id("supervisor")} {...form.register(`education.${i}.supervisor`)} />
                </Field>
              </div>
            </ItemCard>
          );
        })}
      </ListSection>
      <ListSection
        title="Test scores (optional)"
        description="Language and admission tests. Scores older than two years are flagged as expired."
        onAdd={() => tests.append({ test: "IELTS", overall: "", sections: "", testDate: "" })}
        addLabel="Add test"
        canAdd={tests.fields.length < 15}
      >
        {tests.fields.map((f, i) => {
          const te = e.testScores?.[i];
          const id = (n: string) => `testScores.${i}.${n}`;
          return (
            <ItemCard key={f.id} onRemove={() => tests.remove(i)} label={`test ${i + 1}`}>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field id={id("test")} label="Test">
                  <NativeSelect id={id("test")} {...form.register(`testScores.${i}.test`)}>
                    {TESTS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id={id("overall")} label="Overall" error={te?.overall?.message}>
                  <Input {...fieldAria(id("overall"), te?.overall?.message)} {...form.register(`testScores.${i}.overall`)} />
                </Field>
                <Field id={id("sections")} label="Sections (optional)">
                  <Input id={id("sections")} placeholder="L 8, R 7.5, W 7, S 7" {...form.register(`testScores.${i}.sections`)} />
                </Field>
                <Field id={id("testDate")} label="Test date" error={te?.testDate?.message}>
                  <Input type="date" {...fieldAria(id("testDate"), te?.testDate?.message)} {...form.register(`testScores.${i}.testDate`)} />
                </Field>
              </div>
            </ItemCard>
          );
        })}
      </ListSection>
      <Footer mode={mode} step={2} pending={pending} />
    </form>
  );
}

// --- Step 3: Goals -------------------------------------------------------------------

export function GoalsForm({ defaults, mode, action }: { defaults: GoalsInput; mode: FormMode; action: SaveAction }) {
  const after = useAfterSave(mode, 3);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: goalsSchema,
    action: (v) => action(v, mode),
    defaultValues: defaults,
    onSuccess: after,
  });
  const e = form.formState.errors;
  const tagField = (name: "topics" | "targetCountries" | "preferredPlaces" | "intakes" | "studyLanguages", props: Partial<Parameters<typeof TagInput>[0]>) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => <TagInput id={name} value={field.value ?? []} onChange={field.onChange} invalid={Boolean(e[name])} {...props} />}
    />
  );
  const year = new Date().getFullYear();
  const intakeSuggestions = [0, 1, 2].flatMap((d) => [`Winter ${year + d}`, `Summer ${year + d}`, `Fall ${year + d}`]);
  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <FormAlert error={serverError} message={mode === "profile" ? message : null} />
      <fieldset className="grid gap-2" aria-describedby={e.degreeTypes ? "degreeTypes-error" : undefined}>
        <legend className="mb-1 text-sm font-medium">What are you looking for?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DEGREE_TYPES.map((t) => (
            <label key={t} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="checkbox" value={t} className="mt-0.5 accent-[var(--primary)]" {...form.register("degreeTypes")} />
              {DEGREE_TYPE_LABELS[t]}
            </label>
          ))}
        </div>
        {err(e.degreeTypes) ? (
          <p id="degreeTypes-error" role="alert" className="text-xs font-medium text-destructive">
            {err(e.degreeTypes)}
          </p>
        ) : null}
      </fieldset>
      <Field id="topics" label="Fields and topics" error={err(e.topics)} description="Press Enter after each, e.g. “IoT security”. Up to 15.">
        {tagField("topics", { max: 15, placeholder: "Add a topic" })}
      </Field>
      <Field id="targetCountries" label="Target countries" error={err(e.targetCountries)}>
        {tagField("targetCountries", { options: COUNTRY_OPTIONS, max: 20, placeholder: "Type a country" })}
      </Field>
      <Field id="preferredPlaces" label="Preferred regions, cities or universities (optional)" error={err(e.preferredPlaces)}>
        {tagField("preferredPlaces", { max: 20, placeholder: "e.g. Québec, University of Toronto" })}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="intakes" label="Intake terms (optional)" error={err(e.intakes)} description="Leave empty for any intake.">
          {tagField("intakes", { max: 6, suggestions: intakeSuggestions, placeholder: "e.g. Fall 2027" })}
        </Field>
        <Field id="studyLanguages" label="Languages of study or supervision" error={err(e.studyLanguages)}>
          {tagField("studyLanguages", { max: 6, suggestions: ["English", "French", "German", "Spanish", "Italian", "Dutch", "Chinese", "Japanese", "Korean"], placeholder: "Add a language" })}
        </Field>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Funding</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {FUNDING_REQUIREMENTS.map((f) => (
            <label key={f} className="flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="radio" value={f} className="accent-[var(--primary)]" {...form.register("fundingRequirement")} />
              {FUNDING_LABELS[f]}
            </label>
          ))}
        </div>
        {e.fundingRequirement ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {e.fundingRequirement.message}
          </p>
        ) : null}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="budgetAmount" label="Yearly budget (optional)" error={e.budgetAmount?.message} description="Tuition and living costs you can cover.">
          <Input type="number" min={0} step="100" {...fieldAria("budgetAmount", e.budgetAmount?.message, true)} {...form.register("budgetAmount")} />
        </Field>
        <Field id="budgetCurrency" label="Currency" error={e.budgetCurrency?.message}>
          <NativeSelect {...fieldAria("budgetCurrency", e.budgetCurrency?.message)} {...form.register("budgetCurrency")}>
            {currencies().map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="thesisPreference" label="Program style">
          <NativeSelect id="thesisPreference" {...form.register("thesisPreference")}>
            {THESIS_PREFERENCES.map((t) => (
              <option key={t} value={t}>
                {THESIS_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Footer mode={mode} step={3} pending={pending} />
    </form>
  );
}

// --- Step 4: Experience and preferences ------------------------------------------------

export function ExperienceForm({ defaults, mode, action, emailAvailable }: { defaults: ExperienceInput; mode: FormMode; action: SaveAction; emailAvailable: boolean }) {
  const after = useAfterSave(mode, 4);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: experienceSchema,
    action: (v) => action(v, mode),
    defaultValues: defaults,
    onSuccess: after,
  });
  const skills = useFieldArray({ control: form.control, name: "skills" });
  const e = form.formState.errors;
  const interests = form.watch("researchInterests") ?? "";
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={mode === "profile" ? message : null} />
      <ListSection title="Skills" onAdd={() => skills.append({ name: "", level: "proficient" })} addLabel="Add skill" canAdd={skills.fields.length < 50}>
        {skills.fields.length ? (
          <div className="grid gap-2">
            {skills.fields.map((f, i) => (
              <div key={f.id} className="grid grid-cols-[1fr_9rem_auto] items-start gap-2">
                <div className="grid gap-1">
                  <label htmlFor={`skills.${i}.name`} className="sr-only">
                    Skill {i + 1}
                  </label>
                  <Input placeholder="e.g. Python" {...fieldAria(`skills.${i}.name`, e.skills?.[i]?.name?.message)} {...form.register(`skills.${i}.name`)} />
                  {e.skills?.[i]?.name ? <p className="text-xs text-destructive">{e.skills[i]?.name?.message}</p> : null}
                </div>
                <label htmlFor={`skills.${i}.level`} className="sr-only">
                  Level of skill {i + 1}
                </label>
                <NativeSelect id={`skills.${i}.level`} {...form.register(`skills.${i}.level`)}>
                  {SKILL_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {cap(l)}
                    </option>
                  ))}
                </NativeSelect>
                <Button type="button" variant="ghost" size="icon" onClick={() => skills.remove(i)} aria-label={`Remove skill ${i + 1}`}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </ListSection>
      <Field
        id="researchInterests"
        label="Research interests (optional)"
        error={e.researchInterests?.message}
        description={`${interests.length} / 1500. Used to match you with professors and to write email drafts.`}
      >
        <Textarea rows={5} maxLength={1500} {...fieldAria("researchInterests", e.researchInterests?.message, true)} {...form.register("researchInterests")} />
      </Field>
      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Links (optional)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LINK_KEYS.map((k) => (
            <Field key={k} id={`links.${k}`} label={LINK_LABELS[k]} error={e.links?.[k]?.message}>
              <Input type="url" placeholder="https://" {...fieldAria(`links.${k}`, e.links?.[k]?.message)} {...form.register(`links.${k}`)} />
            </Field>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Preferences</legend>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 accent-[var(--primary)]" {...form.register("autoRecommendations")} />
          <span>
            <span className="block text-sm font-medium">Automatic recommendations</span>
            <span className="block text-sm text-muted-foreground">
              Look for new matches up to twice a day. Runs only when the feature is available, within a daily credit limit you set in Settings.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 accent-[var(--primary)]" disabled={!emailAvailable} {...form.register("emailNotifications")} />
          <span>
            <span className="block text-sm font-medium">Email me reminders and updates</span>
            <span className="block text-sm text-muted-foreground">
              {emailAvailable ? "In-app notifications are always on." : "Email isn't configured on this site, so notifications are in-app only."}
            </span>
          </span>
        </label>
      </fieldset>
      <Footer mode={mode} step={4} pending={pending} />
    </form>
  );
}

// --- Profile page only: experience, publications, awards ----------------------------

export function BackgroundForm({ defaults, action }: { defaults: BackgroundInput; action: (input: unknown) => Promise<ActionResult> }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: backgroundSchema,
    action,
    defaultValues: defaults,
    onSuccess: () => router.refresh(),
  });
  const work = useFieldArray({ control: form.control, name: "experiences" });
  const pubs = useFieldArray({ control: form.control, name: "publications" });
  const awards = useFieldArray({ control: form.control, name: "awards" });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert error={serverError} message={message} />
      <ListSection
        title="Work and research experience"
        onAdd={() => work.append({ title: "", organisation: "", location: "", start: "", end: "", current: false, description: "" })}
        addLabel="Add experience"
        canAdd={work.fields.length < 30}
      >
        {work.fields.map((f, i) => {
          const we = e.experiences?.[i];
          const id = (n: string) => `experiences.${i}.${n}`;
          return (
            <ItemCard key={f.id} onRemove={() => work.remove(i)} label={`experience ${i + 1}`}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field id={id("title")} label="Title" error={we?.title?.message}>
                  <Input {...fieldAria(id("title"), we?.title?.message)} {...form.register(`experiences.${i}.title`)} />
                </Field>
                <Field id={id("organisation")} label="Organisation" error={we?.organisation?.message}>
                  <Input {...fieldAria(id("organisation"), we?.organisation?.message)} {...form.register(`experiences.${i}.organisation`)} />
                </Field>
                <Field id={id("location")} label="Location">
                  <Input id={id("location")} {...form.register(`experiences.${i}.location`)} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                <Field id={id("start")} label="Start" error={we?.start?.message}>
                  <Input type="month" {...fieldAria(id("start"), we?.start?.message)} {...form.register(`experiences.${i}.start`)} />
                </Field>
                <Field id={id("end")} label="End" error={we?.end?.message}>
                  <Input type="month" {...fieldAria(id("end"), we?.end?.message)} {...form.register(`experiences.${i}.end`)} />
                </Field>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" className="accent-[var(--primary)]" {...form.register(`experiences.${i}.current`)} />I work here now
                </label>
              </div>
              <Field id={id("description")} label="What you did (one point per line)">
                <Textarea id={id("description")} rows={3} {...form.register(`experiences.${i}.description`)} />
              </Field>
            </ItemCard>
          );
        })}
      </ListSection>
      <PublicationLookup
        existing={(form.watch("publications") ?? []).map((p) => (p.title ?? "").toLowerCase())}
        onAdd={(list) => list.forEach((p) => pubs.append({ type: p.type as never, title: p.title, authors: p.authors, venue: p.venue, year: p.year, url: p.url, status: p.status as never }))}
      />
      <ListSection
        title="Publications"
        onAdd={() => pubs.append({ type: "conference", title: "", authors: "", venue: "", year: "", url: "", status: "published" })}
        addLabel="Add publication"
        canAdd={pubs.fields.length < 100}
      >
        {pubs.fields.map((f, i) => {
          const pe = e.publications?.[i];
          const id = (n: string) => `publications.${i}.${n}`;
          return (
            <ItemCard key={f.id} onRemove={() => pubs.remove(i)} label={`publication ${i + 1}`}>
              <Field id={id("title")} label="Title" error={pe?.title?.message}>
                <Input {...fieldAria(id("title"), pe?.title?.message)} {...form.register(`publications.${i}.title`)} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id={id("authors")} label="Authors">
                  <Input id={id("authors")} placeholder="A. Author, B. Author" {...form.register(`publications.${i}.authors`)} />
                </Field>
                <Field id={id("venue")} label="Venue">
                  <Input id={id("venue")} {...form.register(`publications.${i}.venue`)} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field id={id("type")} label="Type">
                  <NativeSelect id={id("type")} {...form.register(`publications.${i}.type`)}>
                    {PUBLICATION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {cap(t)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id={id("status")} label="Status">
                  <NativeSelect id={id("status")} {...form.register(`publications.${i}.status`)}>
                    {PUBLICATION_STATUSES.map((t) => (
                      <option key={t} value={t}>
                        {cap(t)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id={id("year")} label="Year" error={pe?.year?.message}>
                  <Input inputMode="numeric" {...fieldAria(id("year"), pe?.year?.message)} {...form.register(`publications.${i}.year`)} />
                </Field>
                <Field id={id("url")} label="DOI or link" error={pe?.url?.message}>
                  <Input type="url" {...fieldAria(id("url"), pe?.url?.message)} {...form.register(`publications.${i}.url`)} />
                </Field>
              </div>
            </ItemCard>
          );
        })}
      </ListSection>
      <ListSection title="Awards" onAdd={() => awards.append({ name: "", issuer: "", year: "", amount: "" })} addLabel="Add award" canAdd={awards.fields.length < 30}>
        {awards.fields.map((f, i) => {
          const ae = e.awards?.[i];
          const id = (n: string) => `awards.${i}.${n}`;
          return (
            <ItemCard key={f.id} onRemove={() => awards.remove(i)} label={`award ${i + 1}`}>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field id={id("name")} label="Award" error={ae?.name?.message} className="sm:col-span-2">
                  <Input {...fieldAria(id("name"), ae?.name?.message)} {...form.register(`awards.${i}.name`)} />
                </Field>
                <Field id={id("issuer")} label="Issuer">
                  <Input id={id("issuer")} {...form.register(`awards.${i}.issuer`)} />
                </Field>
                <Field id={id("year")} label="Year" error={ae?.year?.message}>
                  <Input inputMode="numeric" {...fieldAria(id("year"), ae?.year?.message)} {...form.register(`awards.${i}.year`)} />
                </Field>
              </div>
            </ItemCard>
          );
        })}
      </ListSection>
      <div>
        <SubmitButton pending={pending}>Save</SubmitButton>
      </div>
    </form>
  );
}

/** Import publications from ORCID or a DOI; the user picks which to add, then saves the form (SPEC §D.2). */
function PublicationLookup({ existing, onAdd }: { existing: string[]; onAdd: (list: { type: string; title: string; authors: string; venue: string; year: string; url: string; status: string }[]) => void }) {
  const [value, setValue] = useState("");
  const [found, setFound] = useState<{ type: string; title: string; authors: string; venue: string; year: string; url: string; status: string }[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const look = (source: "orcid" | "doi") =>
    start(async () => {
      setError(null);
      const r = await lookupPublicationsAction(source, value);
      if (!r.ok) {
        setFound(null);
        return setError(r.error);
      }
      const fresh = r.data.filter((p) => !existing.includes(p.title.toLowerCase()));
      setFound(fresh);
      setPicked(new Set(fresh.map((_, i) => i)));
      if (!fresh.length) setError("Everything found is already in your list.");
    });
  return (
    <div className="grid gap-2 rounded-lg border p-3 text-sm">
      <label htmlFor="pub-lookup" className="font-medium">
        Import publications
      </label>
      <div className="flex flex-wrap gap-2">
        <Input id="pub-lookup" value={value} onChange={(e) => setValue(e.target.value)} placeholder="ORCID iD or DOI" className="max-w-xs" />
        <Button type="button" variant="outline" disabled={pending || !value.trim()} onClick={() => look("orcid")}>
          From ORCID
        </Button>
        <Button type="button" variant="outline" disabled={pending || !value.trim()} onClick={() => look("doi")}>
          From DOI
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {found?.length ? (
        <div className="grid gap-1">
          {found.map((p, i) => (
            <label key={i} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 accent-[var(--primary)]"
                checked={picked.has(i)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(i);
                  else next.delete(i);
                  setPicked(next);
                }}
              />
              <span>
                {p.title}
                <span className="block text-xs text-muted-foreground">{[p.venue, p.year].filter(Boolean).join(" · ")}</span>
              </span>
            </label>
          ))}
          <div>
            <Button
              type="button"
              size="sm"
              disabled={!picked.size}
              onClick={() => {
                onAdd(found.filter((_, i) => picked.has(i)));
                setFound(null);
                setValue("");
              }}
            >
              Add {picked.size} to the list below
            </Button>
            <span className="ml-2 text-xs text-muted-foreground">Then save the form.</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
