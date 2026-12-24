"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { FleetJob, FleetSettings, PublicProvider } from "@/lib/keyfleet/types";

type Preset = {
  id: string;
  label: string;
  kind: "openai" | "anthropic" | "google";
  baseUrl: string;
  model: string;
  needsKey: boolean;
  hint: string;
};

type Status = {
  home: string;
  workspace: string;
  settings: FleetSettings;
  priority: string[];
  providers: PublicProvider[];
  readyCount: number;
  nextProvider: PublicProvider | null;
  presets: Preset[];
  usage: { calls: number; inputTokens: number; outputTokens: number; byProvider: Record<string, number> };
  install: { cursor: string; codex: string; rule: string };
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export function KeyfleetDashboard({ initialStatus }: { initialStatus: Status }) {
  const fable = initialStatus.presets.find((preset) => preset.id === "fable");
  const [status, setStatus] = useState<Status | null>(initialStatus);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [presetId, setPresetId] = useState("fable");
  const [customId, setCustomId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(fable?.model ?? "");
  const [baseUrl, setBaseUrl] = useState(fable?.baseUrl ?? "");
  const [kind, setKind] = useState<"openai" | "anthropic" | "google">("openai");
  const [models, setModels] = useState<string[]>([]);
  const [tasks, setTasks] = useState("Summarize what this workspace is for.\nList the main entry points.\nNote any obvious missing setup.");
  const [goal, setGoal] = useState("Explain what this workspace does and name the files a new contributor should read first.");
  const [brief, setBrief] = useState("");
  const [job, setJob] = useState<FleetJob | null>(null);

  const selectedPreset = status?.presets.find((preset) => preset.id === presetId);

  async function refresh() {
    const next = await api<Status>("/api/status");
    setStatus(next);
    setLoadError("");
  }

  const readyProviders = useMemo(() => status?.providers.filter((provider) => provider.ready) ?? [], [status]);

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setNotice("");
    try {
      await work();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Something failed.");
    } finally {
      setBusy("");
    }
  }

  async function saveProvider() {
    const id = presetId === "custom" ? customId.trim() : presetId;
    await run("save", async () => {
      const next = await api<Status>("/api/providers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id,
          kind,
          model,
          baseUrl,
          apiKey: apiKey.trim() ? apiKey.trim() : undefined,
          label: presetId === "custom" ? id : selectedPreset?.label,
        }),
      });
      setStatus(next);
      setApiKey("");
      setNotice(`${id} saved. The raw key stays on this machine.`);
    });
  }

  async function movePriority(id: string, direction: -1 | 1) {
    if (!status) return;
    const order = status.providers.map((provider) => provider.id);
    const index = order.indexOf(id);
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= order.length) return;
    [order[index], order[swap]] = [order[swap]!, order[index]!];
    await run("priority", async () => {
      setStatus(await api<Status>("/api/priority", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ priority: order }),
      }));
    });
  }

  async function pollJob(jobId: string) {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const next = await api<FleetJob>(`/api/jobs/${jobId}`);
      setJob(next);
      if (next.status !== "running") return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("Still running. Refresh the job from the CLI or MCP with this id.");
  }

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-16">
        <h1 className="text-3xl font-medium tracking-tight">Keyfleet could not load</h1>
        <p className="mt-3 text-muted-foreground">{loadError}</p>
        <Button className="mt-6 w-fit" onClick={() => refresh().catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Could not load Keyfleet."))}>
          Try again
        </Button>
      </main>
    );
  }

  if (!status) {
    return (
      <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-16">
        <p className="font-heading text-2xl font-bold tracking-tight">CarterWare</p>
        <h1 className="mt-3 text-3xl font-medium tracking-tight">Loading your key vault</h1>
        <p className="mt-3 text-muted-foreground">Reading local providers, priority, and workspace.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <Image src="/carterware-mark.svg" alt="" width={44} height={44} className="size-11" />
            <span className="font-heading text-2xl font-bold tracking-tight">CarterWare</span>
          </div>
          <h1 className="mt-4 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">Keyfleet runs on your keys.</h1>
          <p className="mt-3 max-w-2xl text-base text-muted-foreground">
            Save the tokens here. In Codex, say the work goes through Keyfleet. Up to 20 sub-agents bill these keys.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={status.readyCount ? "default" : "outline"}>{status.readyCount} ready</Badge>
          <Badge variant="secondary">{status.nextProvider ? `Next: ${status.nextProvider.label}` : "No provider yet"}</Badge>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Workspace</CardDescription>
            <CardTitle className="break-all font-mono text-sm">{status.workspace}</CardTitle>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Vault</CardDescription>
            <CardTitle className="break-all font-mono text-sm">{status.home}</CardTitle>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Delegated usage</CardDescription>
            <CardTitle>{status.usage.calls} agent runs</CardTitle>
          </CardHeader>
        </Card>
      </section>

      {notice ? <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm">{notice}</p> : null}

      <Tabs defaultValue="keys">
        <TabsList className="w-full max-w-full flex-wrap sm:w-fit">
          <TabsTrigger value="keys">Keys</TabsTrigger>
          <TabsTrigger value="fleet">Fleet</TabsTrigger>
          <TabsTrigger value="connect">Connect</TabsTrigger>
        </TabsList>

        <TabsContent value="keys" className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card>
            <CardHeader>
              <CardTitle>Priority</CardTitle>
              <CardDescription>The first ready provider is billed first. If it fails, Keyfleet tries the next key you saved.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {status.providers.length === 0 ? <p className="text-muted-foreground">No providers loaded.</p> : null}
              {status.providers.map((provider, index) => (
                <div key={provider.id} className="flex flex-col gap-3 rounded-lg border border-border px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{index + 1}. {provider.label}</span>
                      <Badge variant={provider.ready ? "default" : "outline"}>{provider.ready ? "Ready" : "Needs a key"}</Badge>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                      {provider.model} · {provider.keyHint || provider.keySource}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" disabled={busy !== "" || index === 0} onClick={() => movePriority(provider.id, -1)}>Up</Button>
                    <Button variant="outline" size="sm" disabled={busy !== "" || index === status.providers.length - 1} onClick={() => movePriority(provider.id, 1)}>Down</Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy !== "" || !provider.ready}
                      onClick={() => run(`test-${provider.id}`, async () => {
                        const result = await api<{ reply: string; model: string }>("/api/test", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ id: provider.id }),
                        });
                        setNotice(`${provider.label} answered on ${result.model}: ${result.reply || "ok"}`);
                      })}
                    >
                      {busy === `test-${provider.id}` ? "Testing" : "Test"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy !== "" || !provider.saved}
                      onClick={() => run(`remove-${provider.id}`, async () => {
                        setStatus(await api<Status>(`/api/providers/${provider.id}`, { method: "DELETE" }));
                        setNotice(`Removed the saved key for ${provider.label}.`);
                      })}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Add a token</CardTitle>
                <CardDescription>Any OpenAI-compatible, Anthropic, or Gemini endpoint. Keys are never shown again in full.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="preset">Provider</Label>
                  <select
                    id="preset"
                    className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm"
                    value={presetId}
                    onChange={(event) => {
                      const nextId = event.target.value;
                      setPresetId(nextId);
                      const preset = status.presets.find((item) => item.id === nextId);
                      if (!preset) return;
                      setModel(preset.model);
                      setBaseUrl(preset.baseUrl);
                      setKind(preset.kind);
                    }}
                  >
                    {status.presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>{preset.label}</option>
                    ))}
                    <option value="custom">Custom provider</option>
                  </select>
                </div>
                {presetId === "custom" ? (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="custom-id">Id</Label>
                      <Input id="custom-id" value={customId} onChange={(event) => setCustomId(event.target.value)} placeholder="my-gateway" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="kind">API shape</Label>
                      <select id="kind" className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
                        <option value="openai">OpenAI-compatible</option>
                        <option value="anthropic">Anthropic</option>
                        <option value="google">Google Gemini</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{selectedPreset?.hint}</p>
                )}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="base-url">Base URL</Label>
                  <Input id="base-url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="model">Model</Label>
                  <Input id="model" value={model} onChange={(event) => setModel(event.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="api-key">API token</Label>
                  <Input
                    id="api-key"
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(event) => {
                      const next = event.target.value;
                      setApiKey(next);
                      if (next.startsWith("sk-ant-fai-")) {
                        const preset = status.presets.find((item) => item.id === "fable");
                        setPresetId("fable");
                        if (preset) {
                          setModel(preset.model);
                          setBaseUrl(preset.baseUrl);
                          setKind(preset.kind);
                        }
                      }
                    }}
                    placeholder={selectedPreset?.needsKey === false ? "Optional for local models" : "Paste any provider token"}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy !== "" || (presetId === "custom" && !customId.trim())} onClick={saveProvider}>
                    {busy === "save" ? "Saving" : "Save provider"}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy !== "" || !status.providers.find((provider) => provider.id === (presetId === "custom" ? customId.trim() : presetId))?.ready}
                    onClick={() => run("models", async () => {
                      const id = presetId === "custom" ? customId.trim() : presetId;
                      const result = await api<{ models: string[] }>("/api/models", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ id }),
                      });
                      setModels(result.models);
                      setNotice(result.models.length ? `Loaded ${result.models.length} models from ${id}.` : `${id} returned no model list.`);
                    })}
                  >
                    {busy === "models" ? "Loading models" : "Load models"}
                  </Button>
                </div>
                {models.length ? (
                  <select
                    className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm"
                    value={models.includes(model) ? model : ""}
                    onChange={(event) => setModel(event.target.value)}
                  >
                    <option value="">Pick a listed model</option>
                    {models.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Fleet limits</CardTitle>
                <CardDescription>Sub-agents stay inside the workspace. Turn writes or shell off if you want read-only runs.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <label className="flex items-center justify-between gap-3 text-sm">
                  Fail over to the next saved key
                  <Switch checked={status.settings.failover} onCheckedChange={(checked) => run("settings", async () => {
                    setStatus(await api<Status>("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ failover: checked }) }));
                  })} />
                </label>
                <label className="flex items-center justify-between gap-3 text-sm">
                  Allow file writes
                  <Switch checked={status.settings.allowWrite} onCheckedChange={(checked) => run("settings", async () => {
                    setStatus(await api<Status>("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ allowWrite: checked }) }));
                  })} />
                </label>
                <label className="flex items-center justify-between gap-3 text-sm">
                  Allow shell commands
                  <Switch checked={status.settings.allowShell} onCheckedChange={(checked) => run("settings", async () => {
                    setStatus(await api<Status>("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ allowShell: checked }) }));
                  })} />
                </label>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="workspace">Pinned workspace path</Label>
                  <p className="text-sm text-muted-foreground">Leave this blank to use the folder Codex or Cursor has open. Set a path only if every run should stay in one folder.</p>
                  <Input
                    id="workspace"
                    defaultValue={status.settings.workspace}
                    placeholder={status.workspace}
                    onBlur={(event) => {
                      const workspace = event.target.value.trim();
                      if (workspace === status.settings.workspace) return;
                      void run("settings", async () => {
                        setStatus(await api<Status>("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace }) }));
                      });
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="fleet" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Hand off the goal</CardTitle>
              <CardDescription>Keyfleet plans the work, runs it on your keys, and returns a short brief the parent agent can answer from.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Textarea value={goal} onChange={(event) => setGoal(event.target.value)} className="min-h-24" />
              <Button
                className="w-fit"
                disabled={busy !== "" || readyProviders.length === 0 || !goal.trim()}
                onClick={() => run("handoff", async () => {
                  const result = await api<{ brief: string; taskCount: number; providerId: string; usage: { inputTokens: number; outputTokens: number } }>("/api/handoff", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ goal }),
                  });
                  setBrief(result.brief);
                  setNotice(`Handoff used ${result.taskCount} agents on ${result.providerId}. Your key billed about ${result.usage.inputTokens + result.usage.outputTokens} tokens.`);
                  await refresh();
                })}
              >
                {busy === "handoff" ? "Handing off" : "Hand off on my keys"}
              </Button>
              {brief ? <p className="whitespace-pre-wrap rounded-lg border border-border px-3 py-3 text-sm">{brief}</p> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Run a fleet</CardTitle>
              <CardDescription>One task per line, up to 20. Each line becomes its own sub-agent on your keys.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {readyProviders.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
                  Add a provider token before running agents. Ollama can run locally with no cloud key if it is listening on this machine.
                </p>
              ) : null}
              <Textarea value={tasks} onChange={(event) => setTasks(event.target.value)} className="min-h-36" />
              <Button
                className="w-fit"
                disabled={busy !== "" || readyProviders.length === 0}
                onClick={() => run("fleet", async () => {
                  const lines = tasks.split("\n").map((line) => line.trim()).filter(Boolean);
                  if (lines.length > 20) throw new Error("Keyfleet runs at most 20 agents at once.");
                  const started = await api<{ jobId: string }>("/api/fanout", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ tasks: lines }),
                  });
                  setJob({ id: started.jobId, status: "running", createdAt: new Date().toISOString(), results: [] });
                  await pollJob(started.jobId);
                  await refresh();
                })}
              >
                {busy === "fleet" ? "Fleet running" : `Run ${Math.min(20, tasks.split("\n").filter((line) => line.trim()).length)} agents`}
              </Button>
              {job ? (
                <div className="flex flex-col gap-2">
                  <p className="font-mono text-xs text-muted-foreground">{job.id} · {job.status}</p>
                  {job.error ? <p className="text-sm text-destructive">{job.error}</p> : null}
                  {job.results.length === 0 && job.status === "running" ? <p className="text-sm text-muted-foreground">Agents are starting on your keys.</p> : null}
                  {job.results.map((result) => (
                    <article key={result.id} className="rounded-lg border border-border px-3 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{result.title}</h3>
                        <Badge variant={result.ok ? "default" : "destructive"}>{result.ok ? "Done" : "Failed"}</Badge>
                        {result.providerId ? <Badge variant="secondary">{result.providerId}</Badge> : null}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{result.ok ? result.text : result.error}</p>
                    </article>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="connect" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Cursor</CardTitle>
              <CardDescription>Put this in `.cursor/mcp.json` for the project, or in your user MCP config. Restart Cursor after saving.</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs">{status.install.cursor}</pre>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Codex</CardTitle>
              <CardDescription>Add this to `~/.codex/config.toml`. The longer tool timeout lets a 20-agent run finish.</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs">{status.install.codex}</pre>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Tell the host to prefer these keys</CardTitle>
              <CardDescription>
                An MCP cannot replace the tokens Cursor or Codex use for the parent chat. It can take every delegated sub-agent. Paste this rule so the host hands that work to Keyfleet.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs">{status.install.rule}</pre>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </main>
  );
}
