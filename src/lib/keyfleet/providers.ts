import { redactSecrets } from "./redact";
import type { ResolvedProvider } from "./config";
import type { ChatMessage, Completion, ToolCall, Usage } from "./types";

export class ProviderError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

export type ToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

const EMPTY_USAGE: Usage = { inputTokens: 0, outputTokens: 0 };

function retryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500 || status === 401 || status === 403 || status === 404;
}

async function readError(response: Response, apiKey: string): Promise<ProviderError> {
  const body = redactSecrets(await response.text().catch(() => ""), [apiKey]).slice(0, 500);
  const message = body ? `HTTP ${response.status}: ${body}` : `HTTP ${response.status}`;
  return new ProviderError(message, response.status, retryableStatus(response.status));
}

function joinUrl(baseUrl: string, suffix: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${suffix}`;
}

function usageFrom(input: unknown, output: unknown): Usage {
  return {
    inputTokens: typeof input === "number" ? input : 0,
    outputTokens: typeof output === "number" ? output : 0,
  };
}

function parseArgs(raw: string): string {
  return raw && raw.trim() ? raw : "{}";
}

async function completeOpenAI(
  provider: ResolvedProvider,
  model: string,
  messages: ChatMessage[],
  tools: ToolSpec[],
  signal: AbortSignal,
): Promise<Completion> {
  const payloadMessages = messages.map((message) => {
    if (message.role === "assistant") {
      return {
        role: "assistant",
        content: message.content || null,
        ...(message.toolCalls?.length
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: call.arguments },
              })),
            }
          : {}),
      };
    }
    if (message.role === "tool") {
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    }
    return { role: message.role, content: message.content };
  });

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
  if (provider.id === "openrouter") {
    headers["HTTP-Referer"] = "https://keyfleet.local";
    headers["X-Title"] = "Keyfleet";
  }

  const body: Record<string, unknown> = { model, messages: payloadMessages };
  if (tools.length) {
    body.tools = tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }

  let response: Response;
  try {
    response = await fetch(joinUrl(provider.baseUrl, "/chat/completions"), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : "Network error", 0, true);
  }
  if (!response.ok) throw await readError(response, provider.apiKey);
  const json = (await response.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const message = json.choices?.[0]?.message;
  const toolCalls: ToolCall[] = (message?.tool_calls ?? [])
    .filter((call) => call.function?.name)
    .map((call, index) => ({
      id: call.id || `call_${index + 1}`,
      name: call.function?.name || "unknown",
      arguments: parseArgs(call.function?.arguments || "{}"),
    }));
  return {
    text: typeof message?.content === "string" ? message.content : "",
    toolCalls,
    usage: usageFrom(json.usage?.prompt_tokens, json.usage?.completion_tokens),
  };
}

async function completeAnthropic(
  provider: ResolvedProvider,
  model: string,
  messages: ChatMessage[],
  tools: ToolSpec[],
  signal: AbortSignal,
): Promise<Completion> {
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const converted: { role: "user" | "assistant"; content: unknown }[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "user") {
      converted.push({ role: "user", content: message.content });
      continue;
    }
    if (message.role === "assistant") {
      const content: unknown[] = [];
      if (message.content) content.push({ type: "text", text: message.content });
      for (const call of message.toolCalls ?? []) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.arguments);
        } catch {
          input = { raw: call.arguments };
        }
        content.push({ type: "tool_use", id: call.id, name: call.name, input });
      }
      converted.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "" }] });
      continue;
    }
    const last = converted[converted.length - 1];
    const block = { type: "tool_result", tool_use_id: message.toolCallId, content: message.content };
    if (last?.role === "user" && Array.isArray(last.content)) {
      (last.content as unknown[]).push(block);
    } else {
      converted.push({ role: "user", content: [block] });
    }
  }

  let response: Response;
  try {
    response = await fetch(joinUrl(provider.baseUrl, "/v1/messages"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": provider.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: system || undefined,
        messages: converted,
        ...(tools.length
          ? {
              tools: tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                input_schema: tool.parameters,
              })),
            }
          : {}),
      }),
      signal,
    });
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : "Network error", 0, true);
  }
  if (!response.ok) throw await readError(response, provider.apiKey);
  const json = (await response.json()) as {
    content?: { type?: string; text?: string; id?: string; name?: string; input?: unknown }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = (json.content ?? [])
    .filter((block) => block.type === "text" && block.text)
    .map((block) => block.text)
    .join("\n");
  const toolCalls: ToolCall[] = (json.content ?? [])
    .filter((block) => block.type === "tool_use" && block.name)
    .map((block, index) => ({
      id: block.id || `call_${index + 1}`,
      name: block.name || "unknown",
      arguments: JSON.stringify(block.input ?? {}),
    }));
  return {
    text,
    toolCalls,
    usage: usageFrom(json.usage?.input_tokens, json.usage?.output_tokens),
  };
}

async function completeGoogle(
  provider: ResolvedProvider,
  model: string,
  messages: ChatMessage[],
  tools: ToolSpec[],
  signal: AbortSignal,
): Promise<Completion> {
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const contents: { role: "user" | "model"; parts: unknown[] }[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "user") {
      contents.push({ role: "user", parts: [{ text: message.content }] });
      continue;
    }
    if (message.role === "assistant") {
      const parts: unknown[] = [];
      if (message.content) parts.push({ text: message.content });
      for (const call of message.toolCalls ?? []) {
        let args: unknown = {};
        try {
          args = JSON.parse(call.arguments);
        } catch {
          args = {};
        }
        parts.push({ functionCall: { name: call.name, args } });
      }
      contents.push({ role: "model", parts: parts.length ? parts : [{ text: "" }] });
      continue;
    }
    const last = contents[contents.length - 1];
    const part = { functionResponse: { name: message.name, response: { result: message.content } } };
    if (last?.role === "user") last.parts.push(part);
    else contents.push({ role: "user", parts: [part] });
  }

  const modelPath = model.startsWith("models/") ? model : `models/${model}`;
  let response: Response;
  try {
    response = await fetch(joinUrl(provider.baseUrl, `/${modelPath}:generateContent`), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": provider.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents,
        ...(tools.length
          ? {
              tools: [
                {
                  functionDeclarations: tools.map((tool) => ({
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.parameters,
                  })),
                },
              ],
            }
          : {}),
      }),
      signal,
    });
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : "Network error", 0, true);
  }
  if (!response.ok) throw await readError(response, provider.apiKey);
  const json = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string; functionCall?: { name?: string; args?: unknown } }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((part) => part.text).filter(Boolean).join("\n");
  const toolCalls: ToolCall[] = parts
    .filter((part) => part.functionCall?.name)
    .map((part, index) => ({
      id: `call_${index + 1}`,
      name: part.functionCall?.name || "unknown",
      arguments: JSON.stringify(part.functionCall?.args ?? {}),
    }));
  return {
    text,
    toolCalls,
    usage: usageFrom(json.usageMetadata?.promptTokenCount, json.usageMetadata?.candidatesTokenCount),
  };
}

export async function complete(
  provider: ResolvedProvider,
  model: string,
  messages: ChatMessage[],
  tools: ToolSpec[],
  signal: AbortSignal,
): Promise<Completion> {
  try {
    if (provider.kind === "anthropic") return await completeAnthropic(provider, model, messages, tools, signal);
    if (provider.kind === "google") return await completeGoogle(provider, model, messages, tools, signal);
    return await completeOpenAI(provider, model, messages, tools, signal);
  } catch (error) {
    if (tools.length && error instanceof ProviderError && error.status === 400 && /tool/i.test(error.message)) {
      return complete(provider, model, messages, [], signal);
    }
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(error instanceof Error ? error.message : "Provider call failed", 0, true);
  }
}

export function emptyUsage(): Usage {
  return { ...EMPTY_USAGE };
}
