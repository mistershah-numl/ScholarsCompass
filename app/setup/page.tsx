import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HealthRow } from "@/components/status/health-row";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { prepareEnrollment } from "@/lib/auth/enrollment";
import { checkDatabase } from "@/lib/db/health";
import { isEmailConfigured } from "@/lib/email";
import { checkLatexWorker } from "@/lib/latex/health";
import { readSettingsFresh } from "@/lib/settings";
import { resolveSetupStep, SETUP_GRANT_COOKIE, verifySetupGrant } from "@/lib/setup";
import { checkStorage, isStorageConfigured, type ServiceHealth } from "@/lib/storage";
import { AI_PROVIDERS, SEED_DEFAULT_MODELS, type AiProvider } from "@/lib/ai/constants";
import { listKeys } from "@/lib/ai/keys";
import { getModelConfig } from "@/lib/ai/models";
import { parseAiSettings } from "@/lib/ai/settings";
import { AiKeysStep, AiModelsStep, AiPolicyStep } from "./ai-steps";
import { AccessStep, FinishStep, IdentityStep, OwnerStep, OwnerTwoFactorStep, TokenStep } from "./steps";

const STEPS = [
  { key: "owner", label: "Owner account" },
  { key: "owner_2fa", label: "Two-factor" },
  { key: "identity", label: "Site identity" },
  { key: "access", label: "Access mode" },
  { key: "ai_keys", label: "AI keys" },
  { key: "ai_policy", label: "Key policy" },
  { key: "ai_models", label: "Models" },
  { key: "health", label: "Health check" },
] as const;

function Progress({ current }: { current: string }) {
  const index = STEPS.findIndex((s) => s.key === current);
  return (
    <ol className="mb-6 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Setup progress">
      {STEPS.map((s, i) => (
        <li key={s.key} aria-current={i === index ? "step" : undefined} className={i === index ? "font-semibold text-foreground" : i < index ? "text-foreground/70" : undefined}>
          {i + 1}. {s.label}
        </li>
      ))}
    </ol>
  );
}

function StepCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>
          <h1 className="font-heading text-xl font-semibold tracking-tight">{title}</h1>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export default async function SetupPage() {
  const settings = await readSettingsFresh();
  // The wizard locks permanently once finished (BP §2.1).
  if (settings.setupCompletedAt) notFound();
  const { step } = await resolveSetupStep(settings);
  const current = await getCurrentSession();
  const isOwnerSession = current?.user.role === "owner";
  const granted = verifySetupGrant((await cookies()).get(SETUP_GRANT_COOKIE)?.value);

  let body: React.ReactNode;
  if (step === "owner") {
    body = granted ? (
      <StepCard title="Create the owner account" description="The owner has every admin power and cannot be removed by other admins.">
        <OwnerStep />
      </StepCard>
    ) : (
      <StepCard title="Welcome. Let's set up your instance." description="First, prove you control this server.">
        <TokenStep />
      </StepCard>
    );
  } else if (!isOwnerSession || (current && isMfaPending(current))) {
    body = (
      <StepCard title="Sign in to continue setup" description="The owner account exists. Sign in as the owner to finish setting up.">
        <Link href="/login?next=/setup" className="text-sm font-medium underline underline-offset-4">
          Sign in as the owner
        </Link>
      </StepCard>
    );
  } else if (step === "owner_2fa") {
    const { secret, qrDataUrl } = await prepareEnrollment(current!.user, settings.siteName);
    body = (
      <StepCard title="Turn on two-factor authentication" description="Required for the owner. You'll enter a code from your phone when you sign in.">
        <OwnerTwoFactorStep qrDataUrl={qrDataUrl} secret={secret} />
      </StepCard>
    );
  } else if (step === "identity") {
    body = (
      <StepCard title="Site identity" description="How your platform presents itself. You can change this later.">
        <IdentityStep
          defaults={{ siteName: settings.siteName, supportEmail: settings.supportEmail ?? "", defaultCurrency: settings.defaultCurrency }}
          storageReady={isStorageConfigured()}
          hasLogo={Boolean(settings.logoKey)}
        />
      </StepCard>
    );
  } else if (step === "access") {
    body = (
      <StepCard title="Access mode">
        <AccessStep current={settings.accessMode} />
      </StepCard>
    );
  } else if (step === "ai_keys") {
    const keys = await listKeys({ type: "platform" });
    body = (
      <StepCard
        title="AI provider keys"
        description="Your own keys pay for AI for users without a key. Add one AI provider (Anthropic is the default) and, optionally, a search provider. Keys are encrypted and only the last 4 characters are shown again."
      >
        <AiKeysStep keys={keys.map((k) => ({ id: k.id, provider: k.provider, label: k.label, last4: k.last4, status: k.status, statusMessage: k.statusMessage }))} />
      </StepCard>
    );
  } else if (step === "ai_policy") {
    const ai = parseAiSettings(settings.ai);
    body = (
      <StepCard title="Key policy" description="Decide whose keys pay for AI. You can change this any time.">
        <AiPolicyStep defaults={{ defaultPolicy: ai.defaultPolicy, platformMonthlyBudgetUsd: ai.platformMonthlyBudgetUsd }} />
      </StepCard>
    );
  } else if (step === "ai_models") {
    const [config, keys] = await Promise.all([getModelConfig("coach"), listKeys({ type: "platform" })]);
    const keyProviders = [...new Set(keys.filter((k) => k.status === "active").map((k) => k.provider))].filter((p): p is AiProvider =>
      (AI_PROVIDERS as readonly string[]).includes(p),
    );
    body = (
      <StepCard title="Default model">
        <AiModelsStep
          defaults={{ provider: config?.provider ?? "anthropic", model: config?.model ?? SEED_DEFAULT_MODELS.anthropic ?? "" }}
          keyProviders={keyProviders}
        />
      </StepCard>
    );
  } else {
    const [db, storage, latex] = await Promise.all([checkDatabase(), checkStorage(), checkLatexWorker()]);
    const database: ServiceHealth = db.ok
      ? { status: "ok", message: "Connected.", latencyMs: db.latencyMs }
      : { status: "error", message: db.error };
    const email: ServiceHealth = isEmailConfigured(settings.email)
      ? { status: "ok", message: `Using ${settings.email.provider}.` }
      : { status: "not_configured", message: "No email provider. You can add Resend or SMTP later in Admin settings." };
    body = (
      <StepCard title="Health check" description="Optional services can be configured later; the app tells users honestly when something is unavailable.">
        <ul className="mb-4 divide-y">
          <HealthRow name="Database" health={database} />
          <HealthRow name="File storage" health={storage} impact="Uploads (logo, documents, payment proofs) stay unavailable until storage works." />
          <HealthRow name="LaTeX worker" health={latex} impact="CV compilation stays unavailable until the worker is reachable." />
          <HealthRow name="Email" health={email} impact="Password reset emails cannot be sent until email is configured." />
        </ul>
        <FinishStep />
      </StepCard>
    );
  }

  return (
    <div className="w-full max-w-lg">
      <p className="mb-2 font-heading text-sm font-semibold text-muted-foreground">{settings.siteName} setup</p>
      <Progress current={step} />
      {body}
    </div>
  );
}
