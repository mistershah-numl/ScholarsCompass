import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { EmbeddingModel, LanguageModel } from "ai";
import type { AiProvider } from "./constants";

/**
 * The only place provider SDKs are instantiated (ESLint forbids them elsewhere).
 * A fresh client per call keeps each key isolated to its own request.
 */
export type ModelFactory = {
  language(provider: AiProvider, apiKey: string, model: string): LanguageModel;
  embedding(provider: AiProvider, apiKey: string, model: string): EmbeddingModel;
};

const realFactory: ModelFactory = {
  language(provider, apiKey, model) {
    switch (provider) {
      case "anthropic":
        return createAnthropic({ apiKey })(model);
      case "openai":
        return createOpenAI({ apiKey })(model);
      case "google":
        return createGoogle({ apiKey })(model);
      case "groq":
        return createGroq({ apiKey })(model);
      case "openrouter":
        return createOpenRouter({ apiKey })(model);
    }
  },
  embedding(provider, apiKey, model) {
    switch (provider) {
      case "openai":
        return createOpenAI({ apiKey }).embeddingModel(model);
      case "google":
        return createGoogle({ apiKey }).embeddingModel(model);
      default:
        throw new Error(`${provider} does not provide embedding models.`);
    }
  },
};

let factoryOverride: ModelFactory | undefined;

export function modelFactory(): ModelFactory {
  return factoryOverride ?? realFactory;
}

/** Test hook: swap in mock models. */
export function setModelFactoryForTests(factory: ModelFactory | undefined): void {
  factoryOverride = factory;
}
