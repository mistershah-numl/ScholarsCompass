import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AI_FEATURES, AI_FEATURE_LABELS, AI_PROVIDERS, providersForFeature } from "@/lib/ai/constants";
import { listModelConfigs } from "@/lib/ai/models";
import { parseAiSettings } from "@/lib/ai/settings";
import { requireAdmin } from "@/lib/auth/guards";
import { ByokModelsForm, ModelConfigForm } from "./model-forms";

export const metadata = { title: "AI models · Admin" };

export default async function AiModelsPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/ai/models" });
  const ai = parseAiSettings(ctx.settings.ai);
  const configs = await listModelConfigs();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Models</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Which model each feature uses with platform keys. “Load models” fetches the current list from the provider with your default
          platform key, so you can pick new models without an update.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Per feature</h2>
          </CardTitle>
          <CardDescription>Features without a saved setting use Claude Opus 5.5. Embeddings need an OpenAI or Google model.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          {AI_FEATURES.map((feature) => (
            <ModelConfigForm
              key={feature}
              feature={feature}
              label={AI_FEATURE_LABELS[feature]}
              providers={providersForFeature(feature)}
              defaults={configs[feature]}
            />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Models users may choose for their own keys</h2>
          </CardTitle>
          <CardDescription>Users with their own key pick from this list. Requests with their key run on the model they chose.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          {AI_PROVIDERS.map((p) => (
            <ByokModelsForm key={p} provider={p} models={ai.byokModels[p] ?? []} />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
