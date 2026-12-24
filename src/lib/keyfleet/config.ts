import { AsyncLocalStorage } from "node:async_hooks";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { envKeyFor, PRESET_BY_ID, PRESETS } from "./presets";
import { configPath, fleetHome } from "./paths";
import { maskSecret } from "./redact";
import type { FleetConfig, FleetSettings, ProviderKind, ProviderRecord, PublicProvider } from "./types";

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const callWorkspace = new AsyncLocalStorage<string>();

let writeChain: Promise<unknown> = Promise.resolve();

export function defaultSettings(): FleetSettings {
  return {
    maxAgents: 20,
    concurrency: 20,
    maxSteps: 8,
    allowWrite: true,
    allowShell: true,
    failover: true,
    workspace: "",
  };
}

export function emptyConfig(): FleetConfig {
  return {
    priority: PRESETS.map((preset) => preset.id),
    providers: {},
    settings: defaultSettings(),
  };
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function asKind(value: unknown, fallback: ProviderKind): ProviderKind {
  if (value === "openai" || value === "anthropic" || value === "google") return value;
  return fallback;
}

function normalizeProvider(id: string, raw: Partial<ProviderRecord> | undefined): ProviderRecord | null {
  if (!ID_PATTERN.test(id)) return null;
  const preset = PRESET_BY_ID.get(id);
  const kind = asKind(raw?.kind, preset?.kind ?? "openai");
  let baseUrl = (raw?.baseUrl || preset?.baseUrl || "").trim().replace(/\/+$/, "");
  if (kind === "anthropic") baseUrl = baseUrl.replace(/\/v1$/, "");
  const model = (raw?.model || preset?.model || "").trim();
  if (!baseUrl || !model) return null;
  return {
    id,
    label: (raw?.label || preset?.label || id).trim() || id,
    kind,
    baseUrl,
    model,
    apiKey: typeof raw?.apiKey === "string" ? raw.apiKey.trim() : "",
    enabled: raw?.enabled !== false,
  };
}

export function normalizeConfig(raw: unknown): FleetConfig {
  const base = emptyConfig();
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Partial<FleetConfig> & { providers?: Record<string, Partial<ProviderRecord>> };
  const providers: Record<string, ProviderRecord> = {};
  for (const [id, record] of Object.entries(input.providers ?? {})) {
    const normalized = normalizeProvider(id, record);
    if (normalized) providers[id] = normalized;
  }
  const priority = Array.isArray(input.priority)
    ? input.priority.filter((id): id is string => typeof id === "string" && ID_PATTERN.test(id))
    : [];
  if (!priority.includes("fable")) priority.unshift("fable");
  const legacyTail = priority.length > 1 && priority[priority.length - 1] === "fable" && !providers.fable;
  if (legacyTail) {
    priority.pop();
    priority.unshift("fable");
  }
  const settingsInput = (input.settings ?? {}) as Partial<FleetSettings>;
  const settings: FleetSettings = {
    maxAgents: clampInt(settingsInput.maxAgents, 20, 1, 20),
    concurrency: clampInt(settingsInput.concurrency, 20, 1, 20),
    maxSteps: clampInt(settingsInput.maxSteps, 8, 1, 16),
    allowWrite: settingsInput.allowWrite !== false,
    allowShell: settingsInput.allowShell !== false,
    failover: settingsInput.failover !== false,
    workspace: typeof settingsInput.workspace === "string" ? settingsInput.workspace.trim() : "",
  };
  const ordered = [...priority];
  for (const id of [...Object.keys(providers), ...PRESETS.map((preset) => preset.id)]) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  return { priority: ordered, providers, settings };
}

async function ensureHome(): Promise<void> {
  await fs.mkdir(fleetHome(), { recursive: true, mode: 0o700 });
}

export async function loadConfig(): Promise<FleetConfig> {
  try {
    const text = await fs.readFile(configPath(), "utf8");
    return normalizeConfig(JSON.parse(text));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return emptyConfig();
    throw new Error(`Could not read Keyfleet config: ${error instanceof Error ? error.message : "unknown error"}`);
  }
}

async function writeConfig(config: FleetConfig): Promise<void> {
  await ensureHome();
  const target = configPath();
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, target);
  await fs.chmod(target, 0o600).catch(() => undefined);
}

async function withConfigLock<T>(run: () => Promise<T>): Promise<T> {
  await ensureHome();
  const lock = `${configPath()}.lock`;
  const started = Date.now();
  while (true) {
    try {
      const handle = await fs.open(lock, "wx", 0o600);
      try {
        await handle.writeFile(`${process.pid}\n`);
        return await run();
      } finally {
        await handle.close().catch(() => undefined);
        await fs.unlink(lock).catch(() => undefined);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const age = await fs.stat(lock).then((stat) => Date.now() - stat.mtimeMs).catch(() => 0);
      if (age > 30_000) {
        await fs.unlink(lock).catch(() => undefined);
        continue;
      }
      if (Date.now() - started > 10_000) throw new Error("Keyfleet config is busy. Try that save again.");
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
}

export function updateConfig(mutator: (config: FleetConfig) => FleetConfig | Promise<FleetConfig>): Promise<FleetConfig> {
  const run = writeChain.then(() => withConfigLock(async () => {
    const current = await loadConfig();
    const next = normalizeConfig(await mutator(current));
    await writeConfig(next);
    return next;
  }));
  writeChain = run.catch(() => undefined);
  return run;
}

export function assertProviderId(id: string): void {
  if (!ID_PATTERN.test(id)) {
    throw new Error("Provider id must be lowercase letters, numbers, hyphens, or underscores.");
  }
}

export type ResolvedProvider = ProviderRecord & {
  keySource: PublicProvider["keySource"];
  ready: boolean;
  preset: boolean;
  saved: boolean;
};

export function resolveProvider(config: FleetConfig, id: string): ResolvedProvider | null {
  const preset = PRESET_BY_ID.get(id);
  const saved = config.providers[id];
  if (!saved && !preset) return null;
  const record = normalizeProvider(id, saved ?? { id });
  if (!record) return null;
  const envKey = envKeyFor(id);
  const apiKey = record.apiKey || envKey;
  const needsKey = preset ? preset.needsKey : record.kind !== "openai" || !isLocalUrl(record.baseUrl);
  const keySource: PublicProvider["keySource"] = record.apiKey
    ? "saved"
    : envKey
      ? "environment"
      : needsKey
        ? "none"
        : "local";
  const ready = record.enabled && (Boolean(apiKey) || (!needsKey && Boolean(saved)));
  return { ...record, apiKey, keySource, ready, preset: Boolean(preset), saved: Boolean(saved) };
}

function isLocalUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
  } catch {
    return false;
  }
}

export function listResolved(config: FleetConfig): ResolvedProvider[] {
  const ids = new Set<string>([...config.priority, ...Object.keys(config.providers), ...PRESETS.map((preset) => preset.id)]);
  const resolved: ResolvedProvider[] = [];
  for (const id of ids) {
    const provider = resolveProvider(config, id);
    if (provider && (provider.preset || config.providers[id])) resolved.push(provider);
  }
  const rank = new Map(config.priority.map((id, index) => [id, index]));
  resolved.sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.label.localeCompare(b.label));
  return resolved;
}

export function toPublicProvider(provider: ResolvedProvider): PublicProvider {
  return {
    id: provider.id,
    label: provider.label,
    kind: provider.kind,
    baseUrl: provider.baseUrl,
    model: provider.model,
    enabled: provider.enabled,
    ready: provider.ready,
    keyHint: provider.apiKey ? maskSecret(provider.apiKey) : "",
    keySource: provider.keySource,
    preset: provider.preset,
    saved: provider.saved,
  };
}

function existingDirectory(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const resolved = path.resolve(trimmed);
  try {
    if (fsSync.statSync(resolved).isDirectory()) return resolved;
  } catch {
    return undefined;
  }
  return undefined;
}

export function requireWorkspace(value: string): string {
  const resolved = path.resolve(value.trim());
  let stat;
  try {
    stat = fsSync.statSync(resolved);
  } catch {
    throw new Error(`Workspace does not exist: ${resolved}`);
  }
  if (!stat.isDirectory()) throw new Error(`Workspace is not a folder: ${resolved}`);
  return resolved;
}

export function withCallWorkspace<T>(workspace: string | undefined, run: () => Promise<T>): Promise<T> {
  if (!workspace?.trim()) return run();
  return callWorkspace.run(requireWorkspace(workspace), run);
}

export function workspaceRoot(config: FleetConfig): string {
  const fromCall = callWorkspace.getStore();
  if (fromCall) return fromCall;
  const fromEnv = existingDirectory(process.env.KEYFLEET_WORKSPACE);
  if (fromEnv) return fromEnv;
  const saved = existingDirectory(config.settings.workspace);
  if (saved) return saved;
  const launched = existingDirectory(process.env.KEYFLEET_LAUNCH_CWD);
  if (launched) return launched;
  return path.resolve(process.cwd());
}

export async function saveProvider(input: {
  id: string;
  label?: string;
  kind?: ProviderKind;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  enabled?: boolean;
}): Promise<FleetConfig> {
  assertProviderId(input.id);
  return updateConfig((config) => {
    const existing = config.providers[input.id];
    const preset = PRESET_BY_ID.get(input.id);
    const next = normalizeProvider(input.id, {
      id: input.id,
      label: input.label ?? existing?.label ?? preset?.label,
      kind: input.kind ?? existing?.kind ?? preset?.kind,
      baseUrl: input.baseUrl ?? existing?.baseUrl ?? preset?.baseUrl,
      model: input.model ?? existing?.model ?? preset?.model,
      apiKey: input.apiKey !== undefined ? input.apiKey : (existing?.apiKey ?? ""),
      enabled: input.enabled ?? existing?.enabled ?? true,
    });
    if (!next) throw new Error("Provider needs a base URL and a model.");
    if (input.apiKey !== undefined && input.apiKey.trim() === "" && !preset?.needsKey && next.kind === "openai") {
      next.apiKey = "";
    }
    config.providers[input.id] = next;
    if (!config.priority.includes(input.id)) config.priority.unshift(input.id);
    return config;
  });
}

export async function removeProvider(id: string): Promise<FleetConfig> {
  assertProviderId(id);
  return updateConfig((config) => {
    delete config.providers[id];
    if (!PRESET_BY_ID.has(id)) config.priority = config.priority.filter((item) => item !== id);
    return config;
  });
}

export async function setPriority(priority: string[]): Promise<FleetConfig> {
  return updateConfig((config) => {
    const cleaned = priority.filter((id) => ID_PATTERN.test(id));
    config.priority = cleaned;
    return config;
  });
}

export async function saveSettings(patch: Partial<FleetSettings>): Promise<FleetConfig> {
  return updateConfig((config) => {
    config.settings = { ...config.settings, ...patch };
    return config;
  });
}
