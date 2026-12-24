export type ProviderKind = "openai" | "anthropic" | "google";

export type ProviderRecord = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  apiKey: string;
  enabled: boolean;
};

export type FleetSettings = {
  maxAgents: number;
  concurrency: number;
  maxSteps: number;
  allowWrite: boolean;
  allowShell: boolean;
  failover: boolean;
  workspace: string;
};

export type FleetConfig = {
  priority: string[];
  providers: Record<string, ProviderRecord>;
  settings: FleetSettings;
};

export type PublicProvider = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  enabled: boolean;
  ready: boolean;
  keyHint: string;
  keySource: "saved" | "environment" | "none" | "local";
  preset: boolean;
  saved: boolean;
};

export type Usage = {
  inputTokens: number;
  outputTokens: number;
};

export type ToolCall = {
  id: string;
  name: string;
  arguments: string;
};

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type Completion = {
  text: string;
  toolCalls: ToolCall[];
  usage: Usage;
};

export type AgentStep = {
  tool: string;
  detail: string;
};

export type AgentResult = {
  id: string;
  title: string;
  ok: boolean;
  text: string;
  error?: string;
  providerId?: string;
  model?: string;
  attempts: { providerId: string; error: string }[];
  steps: AgentStep[];
  usage: Usage;
  durationMs: number;
};

export type FleetJob = {
  id: string;
  status: "running" | "done" | "error";
  createdAt: string;
  finishedAt?: string;
  error?: string;
  results: AgentResult[];
};

export type FanoutTask = {
  id?: string;
  title?: string;
  prompt: string;
  providerId?: string;
  model?: string;
};
