import type { ProviderKind } from "./types";

export type ProviderPreset = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  envKeys: string[];
  needsKey: boolean;
  hint: string;
};

export const PRESETS: ProviderPreset[] = [
  {
    id: "fable",
    label: "FableAI",
    kind: "openai",
    baseUrl: "https://api.fableaiapi.com/v1",
    model: "claude-sonnet-5-6",
    envKeys: ["FABLEAI_API_KEY", "FABLE_API_KEY"],
    needsKey: true,
    hint: "FableAI key, usually sk-ant-fai-…. OpenAI-compatible at api.fableaiapi.com/v1.",
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1",
    envKeys: ["OPENAI_API_KEY"],
    needsKey: true,
    hint: "Platform API key from platform.openai.com",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-4-5",
    envKeys: ["ANTHROPIC_API_KEY"],
    needsKey: true,
    hint: "Console key from console.anthropic.com",
  },
  {
    id: "google",
    label: "Google Gemini",
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
    envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    needsKey: true,
    hint: "Gemini API key from Google AI Studio",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4.1",
    envKeys: ["OPENROUTER_API_KEY"],
    needsKey: true,
    hint: "One key that can reach many model families",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    envKeys: ["GROQ_API_KEY"],
    needsKey: true,
    hint: "Fast OpenAI-compatible inference",
  },
  {
    id: "xai",
    label: "xAI",
    kind: "openai",
    baseUrl: "https://api.x.ai/v1",
    model: "grok-4",
    envKeys: ["XAI_API_KEY"],
    needsKey: true,
    hint: "xAI API key",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "openai",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    envKeys: ["DEEPSEEK_API_KEY"],
    needsKey: true,
    hint: "DeepSeek platform key",
  },
  {
    id: "mistral",
    label: "Mistral",
    kind: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    model: "mistral-large-latest",
    envKeys: ["MISTRAL_API_KEY"],
    needsKey: true,
    hint: "Mistral API key",
  },
  {
    id: "together",
    label: "Together",
    kind: "openai",
    baseUrl: "https://api.together.xyz/v1",
    model: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    envKeys: ["TOGETHER_API_KEY"],
    needsKey: true,
    hint: "Together AI key",
  },
  {
    id: "fireworks",
    label: "Fireworks",
    kind: "openai",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    model: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    envKeys: ["FIREWORKS_API_KEY"],
    needsKey: true,
    hint: "Fireworks AI key",
  },
  {
    id: "ollama",
    label: "Ollama",
    kind: "openai",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "llama3.2",
    envKeys: [],
    needsKey: false,
    hint: "Local models. No cloud token required.",
  },
];

export const PRESET_BY_ID = new Map(PRESETS.map((preset) => [preset.id, preset]));

export function envKeyFor(id: string, extraEnvKeys: string[] = []): string {
  const preset = PRESET_BY_ID.get(id);
  const names = [...(preset?.envKeys ?? []), ...extraEnvKeys, `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`];
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}
