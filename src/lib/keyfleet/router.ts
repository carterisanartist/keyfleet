import { listResolved, loadConfig, type ResolvedProvider } from "./config";
import { complete, ProviderError, type ToolSpec } from "./providers";
import type { ChatMessage, Completion } from "./types";

export type RouteAttempt = { providerId: string; error: string };

export type RoutedCompletion = Completion & {
  providerId: string;
  model: string;
  attempts: RouteAttempt[];
};

function modelFor(provider: ResolvedProvider, index: number, providerId: string | undefined, model: string | undefined): string {
  if (!model) return provider.model;
  if (providerId && provider.id === providerId) return model;
  if (!providerId && index === 0) return model;
  return provider.model;
}

export async function routeCompletion(options: {
  messages: ChatMessage[];
  tools: ToolSpec[];
  providerId?: string;
  model?: string;
  signal: AbortSignal;
}): Promise<RoutedCompletion> {
  const config = await loadConfig();
  const resolved = listResolved(config);
  const ready = resolved.filter((provider) => provider.ready);
  if (ready.length === 0) {
    throw new Error("No Keyfleet provider is ready. Add an API key in the local dashboard or with the keyfleet CLI.");
  }

  let candidates: ResolvedProvider[];
  if (options.providerId) {
    const chosen = resolved.find((provider) => provider.id === options.providerId);
    if (!chosen) throw new Error(`Unknown provider: ${options.providerId}`);
    if (!chosen.ready) throw new Error(`${chosen.label} is not ready. Add its API key or enable it.`);
    candidates = config.settings.failover ? [chosen, ...ready.filter((provider) => provider.id !== chosen.id)] : [chosen];
  } else {
    candidates = ready;
  }

  const attempts: RouteAttempt[] = [];
  for (const [index, provider] of candidates.entries()) {
    const model = modelFor(provider, index, options.providerId, options.model);
    try {
      const result = await complete(provider, model, options.messages, options.tools, options.signal);
      return { ...result, providerId: provider.id, model, attempts };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Provider failed";
      attempts.push({ providerId: provider.id, error: message });
      const retryable = error instanceof ProviderError ? error.retryable : true;
      if (!config.settings.failover || !retryable || options.signal.aborted) break;
    }
  }

  const detail = attempts.map((attempt) => `${attempt.providerId}: ${attempt.error}`).join(" | ");
  throw new Error(`Every ready Keyfleet provider failed. ${detail}`);
}
