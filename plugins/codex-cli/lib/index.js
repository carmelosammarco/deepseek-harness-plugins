// src/chat-mode.ts
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { join as join2 } from "node:path";
import { randomUUID } from "node:crypto";
import { LlmAdapter } from "@deepseek-ai/dsh-llm";

// src/chat-wire.ts
import { JsonRpcLineTransport } from "@deepseek-ai/dsh-sdk-protocol";

// src/executable.ts
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
function resolveCodexExecutable(configuredPath) {
  if (configuredPath !== void 0) return codexAppServerArgv(configuredPath)[0];
  const executable = process.platform === "win32" ? "codex.exe" : "codex";
  const directories = [
    join(homedir(), ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(process.env.PATH ?? "").split(delimiter)
  ];
  for (const directory of new Set(directories)) {
    if (!isAbsolute(directory)) continue;
    try {
      return codexAppServerArgv(join(directory, executable))[0];
    } catch {
    }
  }
  throw new Error("subagent-codex: Codex CLI non trovata. Installa Codex o configura executablePath nel profilo Harness.");
}
function codexAppServerArgv(executablePath) {
  if (typeof executablePath !== "string" || executablePath.length === 0) {
    throw new Error("subagent-codex: executablePath is required; select your Codex CLI");
  }
  const executable = executablePath.startsWith("~/") ? resolve(homedir(), executablePath.slice(2)) : executablePath;
  if (!isAbsolute(executable)) {
    throw new Error("subagent-codex: executablePath must be absolute or start with ~/");
  }
  try {
    if (!statSync(executable).isFile()) throw new Error("not a file");
    accessSync(executable, constants.X_OK);
  } catch {
    throw new Error("subagent-codex: executablePath is not an accessible executable file");
  }
  return [executable, "app-server", "--stdio"];
}

// src/chat-wire.ts
async function withCodex(ctx, config, cwd, signal, work, onRequest) {
  await config.runtime?.ready;
  signal.throwIfAborted();
  const child = ctx.subprocess.spawn({
    argv: codexAppServerArgv(config.runtime?.path ?? config.executablePath),
    cwd,
    env: config.env,
    graceMs: config.disposeGraceMs,
    stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" }
  });
  child.stderr?.on("error", () => {
  });
  child.stderr?.resume();
  const wire = new JsonRpcLineTransport(child.stdout, child.stdin);
  const failed = Promise.withResolvers();
  void failed.promise.catch(() => {
  });
  const processFailed = () => failed.reject(new Error("Codex App Server chiuso prima di completare la richiesta."));
  void child.done.then(processFailed, processFailed);
  child.stdout.on("error", processFailed);
  child.stdin.on("error", processFailed);
  wire.onRequest((method, params) => onRequest ? onRequest(method, params) : Promise.reject(new Error("Richiesta Codex inattesa durante la lettura delle impostazioni.")));
  wire.start();
  const rpc = (method, params = {}, requestSignal = signal) => Promise.race([
    wire.request(method, params, requestSignal),
    failed.promise
  ]);
  try {
    await rpc("initialize", {
      clientInfo: { name: "dsh-personal-codex", title: "Codex CLI personale", version: "1.0.1" },
      capabilities: { experimentalApi: false }
    });
    wire.notify("initialized");
    await wire.flush();
    return await work(wire, rpc, failed.promise);
  } finally {
    wire.close();
    child.stdin.end();
    child.terminate();
    await child.waitForExit();
  }
}
async function readCatalog(rpc, cwd, includeHidden = false) {
  const { config } = await rpc("config/read", { cwd });
  const models = [];
  const hidden = [];
  const seen = /* @__PURE__ */ new Set();
  let cursor;
  do {
    const page = await rpc("model/list", { limit: 100, includeHidden, ...cursor ? { cursor } : {} });
    if (includeHidden) hidden.push(...page.data.filter((model) => model.hidden));
    models.push(...page.data.filter((model) => !model.hidden));
    cursor = page.nextCursor;
    if (seen.has(cursor)) throw new Error("Codex ha ripetuto una pagina del catalogo.");
    seen.add(cursor);
  } while (cursor);
  return {
    config: { model: config.model, model_reasoning_effort: config.model_reasoning_effort },
    models,
    hidden
  };
}

// src/chat-mode.ts
var MODE = "codex-cli-personale";
var LEGACY_DEFAULT = "codex-cli-default";
var pendingSelection = { provider: MODE, model: LEGACY_DEFAULT };
var catalogLifetime = 3e4;
var title = "Codex CLI";
var timeout = () => AbortSignal.timeout(15e3);
function assertMode(ctx, agent) {
  if (!agent || ctx.agentPresets.composedPreset(agent.ctx) !== MODE) {
    throw new Error("Per usare Codex CLI apri una nuova chat e seleziona la modalit\xE0 Codex.");
  }
}
function catalogModel(model) {
  return {
    provider: MODE,
    id: model.model,
    name: model.displayName ?? model.model,
    description: model.description,
    inputModalities: ["text"]
  };
}
function modelEntry(catalog, id) {
  return catalog.models.find((model) => model.model === id);
}
function reasoning(model, configured) {
  const options = model?.supportedReasoningEfforts ?? [];
  if (!options.length) return void 0;
  const supported = (value) => options.some((option) => option.reasoningEffort === value);
  const defaultEffort = supported(configured) ? configured : supported(model.defaultReasoningEffort) ? model.defaultReasoningEffort : void 0;
  return {
    efforts: options.map((option) => ({
      id: option.reasoningEffort,
      name: option.reasoningEffort.charAt(0).toUpperCase() + option.reasoningEffort.slice(1),
      description: option.description
    })),
    ...defaultEffort === void 0 ? {} : { defaultEffort }
  };
}
function needsSelection(selection) {
  return selection?.provider !== MODE || selection.model === LEGACY_DEFAULT || selection.reasoningEffort === LEGACY_DEFAULT;
}
function recordedSelection(agent) {
  if (!agent.session.requestHeader() && !agent.session.snapshotEvents().some((event) => event.type === "model/selection")) return void 0;
  return agent.model.current();
}
function sameSelection(a, b) {
  return a?.provider === b?.provider && a?.model === b?.model && a?.reasoningEffort === b?.reasoningEffort;
}
function resolveChatSelection(catalog, selection) {
  const current = selection?.provider === MODE ? selection : void 0;
  const explicitModel = current?.model && current.model !== LEGACY_DEFAULT ? current.model : void 0;
  const model = explicitModel ?? catalog.config.model ?? catalog.models.find((option) => option.isDefault)?.model;
  if (!model) throw new Error("Codex non indica un modello predefinito. Scegli un modello dal menu Codex CLI.");
  const entry = modelEntry(catalog, model);
  const explicitEffort = current?.reasoningEffort === LEGACY_DEFAULT ? void 0 : current?.reasoningEffort;
  const metadata = reasoning(entry, model === catalog.config.model || !catalog.config.model ? catalog.config.model_reasoning_effort : void 0);
  const effort = explicitEffort ?? metadata?.defaultEffort;
  return { provider: MODE, model, ...effort === void 0 ? {} : { reasoningEffort: effort } };
}
function validateChatSelection(catalog, selection) {
  const entry = modelEntry(catalog, selection.model);
  if (!entry) throw new Error(`Il modello Codex "${selection.model}" non \xE8 pi\xF9 nel catalogo. Scegli un altro modello nel menu Codex CLI.`);
  const options = entry.supportedReasoningEfforts ?? [];
  if (selection.reasoningEffort && !options.some((option) => option.reasoningEffort === selection.reasoningEffort)) {
    throw new Error(`"${selection.model}" non offre pi\xF9 il ragionamento "${selection.reasoningEffort}". Scegli un livello disponibile nel menu.`);
  }
}
async function threadStateFile(session) {
  const dir = join2(process.env.DSH_HOME || join2(homedir2(), ".dsh"), "codex-cli-personale", "threads");
  await mkdir(dir, { recursive: true, mode: 448 });
  return join2(dir, createHash("sha256").update(session).digest("hex") + ".json");
}
async function lookupThread(file) {
  try {
    const { threadId, cwd } = JSON.parse(await readFile(file, "utf8"));
    if (typeof threadId !== "string" || !threadId || typeof cwd !== "string") {
      throw new Error("Collegamento alla conversazione Codex non valido.");
    }
    return { threadId, cwd };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
async function saveThread(path, threadId, cwd) {
  const tmp = path + "." + randomUUID();
  try {
    await writeFile(tmp, JSON.stringify({ threadId, cwd }), { flag: "wx", mode: 384 });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
async function approval(ctx, agent, method, p, threadId, signal) {
  const command = method === "item/commandExecution/requestApproval";
  const fileChange = method === "item/fileChange/requestApproval";
  if (command || fileChange) {
    const choices = Array.isArray(p.availableDecisions) ? p.availableDecisions : null;
    if (!threadId || p.threadId !== threadId || signal.aborted) return { decision: "decline" };
    const action = command ? p.command : p.grantRoot;
    if (typeof action !== "string" || !action.trim() || choices && !choices.includes("accept")) {
      return { decision: choices?.includes("cancel") ? "cancel" : "decline" };
    }
    const reason = [
      command ? "Esegui comando" : "Consenti scrittura in",
      JSON.stringify(action),
      command && p.cwd ? "Directory: " + JSON.stringify(p.cwd) : ""
    ].filter(Boolean).join("\n");
    const outcome = await ctx.approval?.request({
      agent,
      toolName: command ? "Codex \xB7 comando" : "Codex \xB7 scrittura",
      reason,
      signal
    });
    return { decision: outcome === "allowed-once" && !signal.aborted ? "accept" : choices?.includes("decline") || !choices ? "decline" : "cancel" };
  }
  if (method === "item/permissions/requestApproval") return { permissions: {}, scope: "turn" };
  if (method === "item/tool/requestUserInput") return { answers: {} };
  if (method === "mcpServer/elicitation/request") return { action: "decline", content: null, _meta: null };
  throw new Error("Richiesta Codex non supportata: " + method);
}
function cwdOf(ctx, agent) {
  return (agent && (ctx.workingDirectory?.get(agent.session) ?? agent.session.header.cwd)) ?? process.cwd();
}
var CodexChatAdapter = class extends LlmAdapter {
  constructor(ctx, config, inputs) {
    super();
    this.ctx = ctx;
    this.config = config;
    this.inputs = inputs;
  }
  cache = /* @__PURE__ */ new Map();
  pending = /* @__PURE__ */ new Set();
  providerInfo(provider) {
    return { id: provider, name: title };
  }
  invalidate() {
    this.cache.clear();
  }
  async catalog(cwd, refresh = false) {
    const runtime = this.config.runtime;
    if (runtime) {
      await runtime.ready;
      if (cwd === process.cwd() && runtime.last) return runtime.last;
    }
    const cached = this.cache.get(cwd);
    if (cached && (!cached.resolved || !refresh && cached.until > Date.now())) return cached.promise;
    const record = { until: Date.now() + catalogLifetime, resolved: void 0, promise: void 0 };
    record.promise = withCodex(this.ctx, this.config, cwd, timeout(), (_wire, rpc) => readCatalog(rpc, cwd)).then((result) => {
      record.resolved = result;
      return result;
    }).catch((error) => {
      if (this.cache.get(cwd) === record) {
        this.cache.delete(cwd);
        if (cached?.resolved) this.cache.set(cwd, cached);
      }
      if (cached?.resolved) return cached.resolved;
      throw error;
    });
    if (this.cache.size >= 20) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(cwd, record);
    return record.promise;
  }
  currentCatalog(cwd) {
    const record = this.cache.get(cwd);
    return record?.until > Date.now() ? record.resolved : void 0;
  }
  async listModels() {
    const catalog = await this.catalog(process.cwd());
    return catalog.models.map(catalogModel);
  }
  async resolveModel(provider, id, signal) {
    const cwd = cwdOf(this.ctx, this.ctx.agents.currentInitiator());
    let catalog;
    try {
      const loading = this.catalog(cwd);
      catalog = signal ? await abortable(loading, signal) : await loading;
    } catch (error) {
      if (signal?.aborted) throw error;
    }
    const entry = catalog && modelEntry(catalog, id);
    const configured = catalog?.config.model;
    const metadata = reasoning(entry, id === configured || !configured ? catalog?.config.model_reasoning_effort : void 0);
    return {
      provider,
      id,
      name: entry?.displayName ?? (id === LEGACY_DEFAULT ? "Codex" : id),
      inputModalities: ["text"],
      ...metadata ? { reasoning: metadata } : {}
    };
  }
  async *stream(request) {
    const agent = this.ctx.agents.currentInitiator();
    assertMode(this.ctx, agent);
    if (request.purpose || !request.sessionId || request.sessionId !== agent.id) {
      throw new Error("Questa richiesta non appartiene a un turno della chat Codex.");
    }
    const signal = request.signal ?? new AbortController().signal;
    const messages = this.inputs.get(agent);
    if (!messages?.length) throw new Error("Codex attende un messaggio di testo dell\u2019utente.");
    if (messages.some((message) => message.content.some((block) => block.type !== "text"))) {
      throw new Error("La modalit\xE0 Codex accetta messaggi di testo in questa versione.");
    }
    const input = messages.flatMap((message) => message.content).map((block) => ({
      type: "text",
      text: block.text,
      text_elements: []
    }));
    if (!input.some((block) => block.text.trim())) throw new Error("Scrivi un messaggio per Codex.");
    if (this.pending.has(agent.id)) throw new Error("Un turno Codex \xE8 gi\xE0 in corso.");
    this.pending.add(agent.id);
    this.inputs.delete(agent);
    const cwd = cwdOf(this.ctx, agent);
    const queue = [];
    let changed = Promise.withResolvers();
    let ended = false;
    let failure;
    const publish = (chunk) => {
      queue.push(chunk);
      changed.resolve();
    };
    const running = this.runTurn(agent, cwd, request, input, signal, publish).catch(
      (error) => {
        failure = error;
      }
    ).finally(() => {
      ended = true;
      changed.resolve();
    });
    try {
      while (!ended || queue.length) {
        if (!queue.length) {
          await changed.promise;
          changed = Promise.withResolvers();
        }
        for (const chunk of queue.splice(0)) yield chunk;
      }
      if (failure) throw failure;
    } finally {
      await running;
      this.pending.delete(agent.id);
    }
  }
  async runTurn(agent, cwd, request, input, signal, publish) {
    const path = await threadStateFile(agent.id);
    const stored = await lookupThread(path);
    if (stored && stored.cwd !== cwd) throw new Error("La directory della chat Codex \xE8 cambiata. Apri una nuova chat Codex per il nuovo progetto.");
    let threadId = stored?.threadId;
    const setupSignal = AbortSignal.any([timeout(), signal]);
    await withCodex(this.ctx, this.config, cwd, setupSignal, async (wire, rpc, failed) => {
      const catalog = await readCatalog(rpc, cwd);
      const requested = { provider: MODE, model: request.model, reasoningEffort: request.reasoningEffort };
      const selection = resolveChatSelection(catalog, requested);
      validateChatSelection(catalog, selection);
      if (sameSelection(agent.model?.current(), requested) && !sameSelection(requested, selection)) {
        agent.model.select(selection);
      }
      const { model, reasoningEffort: effort } = selection;
      const preferences = this.ctx.permissionPresets;
      const access = preferences?.current(agent.session);
      const accessMode = access && access !== "custom" ? preferences.resolve(access) : void 0;
      const selected = {
        cwd,
        ...model ? { model } : {},
        approvalPolicy: (this.ctx.approval?.overrideOf(agent.session) ?? this.ctx.approval?.config.policy ?? "never") === "ask" ? "on-request" : "never",
        approvalsReviewer: "user",
        sandbox: accessMode?.sandbox === "read-only" || access === "custom" ? "read-only" : "workspace-write"
      };
      const opened = threadId ? await rpc("thread/resume", { ...selected, threadId, excludeTurns: true }) : await rpc("thread/start", { ...selected, ephemeral: false });
      threadId = opened.thread?.id;
      if (!threadId || stored && stored.threadId !== threadId) throw new Error("Codex ha restituito un identificativo di chat inatteso.");
      if (!stored) await saveThread(path, threadId, cwd);
      const completed = Promise.withResolvers();
      const started = Promise.withResolvers();
      const blocks = /* @__PURE__ */ new Map();
      let activeTurn;
      let lastText = "";
      let interruptSent;
      const interrupt = () => {
        if (!activeTurn || interruptSent) return;
        interruptSent = rpc("turn/interrupt", { threadId, turnId: activeTurn }, AbortSignal.timeout(3e3));
        void interruptSent.catch(() => {
        });
      };
      signal.addEventListener("abort", interrupt, { once: true });
      wire.onNotification((method, p) => {
        if (p.threadId !== threadId) return;
        if (method === "turn/started" && typeof p.turn?.id === "string") {
          activeTurn ??= p.turn.id;
          started.resolve(p.turn.id);
        }
        if (method === "turn/completed" && p.turn?.id === activeTurn) completed.resolve(p.turn);
        if (p.turnId !== activeTurn || !activeTurn || signal.aborted) return;
        const text = method === "item/agentMessage/delta" ? p.delta : method === "item/completed" && p.item?.type === "agentMessage" ? p.item.text : void 0;
        const itemId = p.itemId ?? p.item?.id;
        if (typeof text !== "string" || !text || !itemId) return;
        const existing = blocks.get(itemId);
        if (method === "item/completed" && existing !== void 0) return;
        if (blocks.size === 0) publish({ type: "block-start", index: 0, blockType: "text" });
        if (existing === void 0 && blocks.size) {
          lastText += "\n\n";
          publish({ type: "text-delta", index: 0, text: "\n\n" });
        }
        blocks.set(itemId, (existing ?? "") + text);
        lastText += text;
        publish({ type: "text-delta", index: 0, text });
      });
      try {
        signal.throwIfAborted();
        const turnRequest = rpc("turn/start", {
          threadId,
          input,
          cwd,
          ...model ? { model } : {},
          ...effort ? { effort } : {}
        }, AbortSignal.timeout(15e3));
        const first = await Promise.race([started.promise, turnRequest.then((response) => {
          activeTurn ??= response.turn?.id;
          return response.turn?.id;
        })]);
        if (typeof first !== "string") throw new Error("Codex non ha restituito il turno.");
        activeTurn = first;
        if (signal.aborted) interrupt();
        const result = await turnRequest;
        if (result.turn?.id !== activeTurn) throw new Error("Il turno restituito da Codex non corrisponde.");
        const turn = await abortable(Promise.race([completed.promise, failed]), signal);
        if (turn.status !== "completed") {
          throw new Error(turn.error?.message ?? `Turno Codex: ${turn.status}.`);
        }
        if (!lastText.trim()) throw new Error("Codex ha terminato il turno senza una risposta di testo.");
        publish({ type: "block-end", index: 0, block: { type: "text", text: lastText } });
        publish({ type: "finish", reason: { kind: "stop" } });
      } finally {
        signal.removeEventListener("abort", interrupt);
        if (signal.aborted) await interruptSent?.catch(() => {
        });
      }
    }, (method, params) => approval(this.ctx, agent, method, params, threadId, signal));
  }
};
function abortable(promise, signal) {
  signal.throwIfAborted();
  const abort = Promise.withResolvers();
  const listener = () => abort.reject(signal.reason);
  signal.addEventListener("abort", listener, { once: true });
  return Promise.race([promise, abort.promise]).finally(() => signal.removeEventListener("abort", listener));
}
function registerCodexMode(ctx, config) {
  ctx.inject?.(["agentPresets", "agents", "llm", "agentDefaultModel", "workingDirectory", "permissionPresets", "approval"], (scoped) => {
    if (typeof scoped.llm.registerAdapter !== "function" || typeof scoped.agentPresets.composedPreset !== "function" || typeof scoped.agents.currentInitiator !== "function") {
      scoped.logger.warn("Codex: API chat incompatibili. La delega resta disponibile.");
      return;
    }
    const inputs = /* @__PURE__ */ new WeakMap();
    const adapter = new CodexChatAdapter(scoped, config, inputs);
    const disposeAdapter = scoped.llm.registerAdapter([MODE], adapter);
    scoped.effect(() => disposeAdapter);
    const initializing = /* @__PURE__ */ new WeakSet();
    const isCodex = (agent) => scoped.agentPresets.composedPreset(agent.ctx) === MODE;
    const initialize = async (agent, restore = false) => {
      if (!agent) return;
      const before = recordedSelection(agent);
      if (!isCodex(agent)) {
        if (restore && before?.provider === MODE) {
          const fallback = scoped.agentDefaultModel.currentSelection();
          if (fallback.provider !== MODE) agent.model.select(fallback);
        }
        return;
      }
      if (!needsSelection(before)) return;
      initializing.add(agent);
      try {
        const catalog = await adapter.catalog(cwdOf(scoped, agent), true);
        if (!isCodex(agent) || !sameSelection(before, recordedSelection(agent))) return;
        agent.model.select(resolveChatSelection(catalog, before));
      } catch (error) {
        scoped.logger.warn("Codex model selection: " + String(error));
      } finally {
        initializing.delete(agent);
      }
    };
    scoped.on("agent/created", async ({ agent }) => {
      await initialize(agent);
    });
    scoped.on("agent-preset/selected", (id) => {
      queueMicrotask(() => {
        void initialize(scoped.agents.get(id), true).catch((error) => scoped.logger.warn("Codex preset model selection: " + String(error)));
      });
    });
    scoped.on("agent/status", ({ agent, status }) => {
      if (status !== "running" || !isCodex(agent)) return;
      const previous = recordedSelection(agent);
      if (previous && previous.provider !== MODE && !initializing.has(agent)) return;
      if (!needsSelection(previous)) return;
      const catalog = adapter.currentCatalog(cwdOf(scoped, agent));
      if (catalog) {
        try {
          agent.model.select(resolveChatSelection(catalog, previous));
          return;
        } catch {
        }
      }
      if (previous?.provider !== MODE) agent.model.select(pendingSelection);
    });
    scoped.effect(() => {
      config.runtime.onChange(() => {
        adapter.invalidate();
        scoped.emit("llm/models-updated", MODE);
      });
      return () => config.runtime.onChange(() => {
      });
    });
    scoped.on("agent/pre-step", async ({ agent, messages, modelSelection }, next) => {
      if (!isCodex(agent)) return next();
      if (modelSelection.provider !== MODE) {
        throw new Error("Scegli un modello del gruppo Codex CLI prima di inviare il messaggio.");
      }
      inputs.set(agent, messages.filter((message) => message.source.kind === "user"));
      return next();
    });
    scoped.on("agent/request-error", ({ provider }, next) => provider === MODE ? void 0 : next(), true);
  });
}

// src/delegation.ts
function registerCodexDelegation(ctx, provider) {
  ctx.inject?.(["commands", "agentPresets"], (scoped) => {
    if (typeof scoped.commands.register !== "function" || typeof scoped.subagents.startActivation !== "function") {
      scoped.logger.warn("Codex: API di delega non disponibili in questa versione di Harness.");
      return;
    }
    scoped.commands.register({
      name: "codex",
      description: "Delega un incarico a Codex. Aggiungi i file del progetto con @.",
      input: { hint: "<incarico, contesto e riferimenti @file>" },
      async handler({ agent, rawInput, signal }) {
        if (scoped.agentPresets.composedPreset(agent.ctx) === MODE) {
          return { kind: "error", text: "Questa chat usa gi\xE0 Codex. Usa /codex in una chat Standard o PTC." };
        }
        const task = rawInput.trim();
        if (!task) {
          return { kind: "error", text: "Scrivi un incarico dopo /codex. Puoi aggiungere dettagli e scegliere file con @." };
        }
        const activation = await scoped.subagents.startActivation({
          parent: agent,
          provider,
          label: task.replace(/\s+/g, " ").slice(0, 100),
          prompt: [{
            type: "text",
            text: "Incarico esplicito dall\u2019utente. I riferimenti @file indicano file del progetto da consultare quando pertinenti.\n\n" + task
          }],
          signal,
          delivery: "parent"
        });
        return { kind: "success", text: `Incarico inviato a Codex (${activation.name}).` };
      }
    });
  });
}

// src/runtime.ts
import { createHash as createHash2, randomUUID as randomUUID2 } from "node:crypto";
import { mkdir as mkdir2, readFile as readFile2, rename as rename2, rm as rm2, writeFile as writeFile2 } from "node:fs/promises";
import { homedir as homedir3 } from "node:os";
import { join as join3 } from "node:path";
async function versionOf(ctx, path) {
  const child = ctx.subprocess.spawn({
    argv: [path, "--version"],
    cwd: process.cwd(),
    env: {},
    graceMs: 500,
    stdio: { stdin: "ignore", stdout: "pipe", stderr: "ignore" }
  });
  const timer = setTimeout(() => child.terminate(), 3500);
  try {
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (output.length < 8192) output += chunk;
    });
    child.stdout.on("error", () => {
    });
    await child.done;
    return output.match(stableVersion)?.[1] ?? "";
  } finally {
    clearTimeout(timer);
  }
}
var root = join3(process.env.DSH_HOME || join3(homedir3(), ".dsh"), "codex-cli-personale");
var settings = join3(root, "preferences.json");
var history = join3(root, "model-ids.json");
var desktop = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
var stableVersion = /codex(?:-cli)?\s+(\d+\.\d+\.\d+)\b/i;
var idFor = (path) => createHash2("sha256").update(path).digest("hex").slice(0, 20);
async function discover(ctx, configured) {
  const paths = /* @__PURE__ */ new Map();
  const add = (path, label) => {
    try {
      const file = codexAppServerArgv(path)[0];
      if (!paths.has(file)) paths.set(file, label);
    } catch {
    }
  };
  if (process.platform === "darwin") add(desktop, "ChatGPT Desktop");
  add(join3(homedir3(), ".local", "bin", process.platform === "win32" ? "codex.exe" : "codex"), "Codex locale");
  if (process.platform !== "win32") {
    add("/opt/homebrew/bin/codex", "Homebrew");
    add("/usr/local/bin/codex", "Sistema");
  }
  if (configured) add(configured, "Profilo Harness");
  if (!paths.size && !configured) {
    try {
      add(resolveCodexExecutable(), "PATH");
    } catch {
    }
  }
  const options = await Promise.all([...paths].map(async ([path, label]) => {
    let version = "";
    try {
      version = await versionOf(ctx, path);
    } catch {
    }
    return { id: idFor(path), label, version, path };
  }));
  return options.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }));
}
function createRuntime(ctx, config) {
  let host = "Versione sconosciuta";
  let options = [];
  let active;
  let prefs = { selection: "auto", automatic: true };
  let last;
  let problem = "";
  let account = "Da verificare";
  let previousIds;
  let newIds = /* @__PURE__ */ new Set();
  let updated = 0;
  let queue = Promise.resolve();
  let disposed = false;
  let notify = () => {
  };
  const configured = config.executablePath;
  const runtime = {
    get path() {
      if (!active) throw new Error(problem || "Codex CLI non disponibile. Apri Plugin \u2192 Codex CLI.");
      return active.path;
    },
    get last() {
      return last;
    },
    get ready() {
      return startup;
    },
    onChange(callback) {
      notify = callback;
    },
    refresh(action = {}) {
      const task = queue.then(() => update(action));
      queue = task.catch(() => {
      });
      return task;
    }
  };
  async function save(next, destination = settings) {
    await mkdir2(root, { recursive: true, mode: 448 });
    const tmp = destination + "." + randomUUID2();
    try {
      await writeFile2(tmp, JSON.stringify(next), { mode: 384 });
      await rename2(tmp, destination);
    } finally {
      await rm2(tmp, { force: true });
    }
  }
  async function update(action) {
    if (disposed || action.picker && (!prefs.automatic || Date.now() - updated < 3e4)) return;
    const next = { ...prefs };
    if (typeof action.automatic === "boolean") next.automatic = action.automatic;
    if (typeof action.selection === "string") next.selection = action.selection;
    if (typeof action.automatic === "boolean" && action.selection === void 0) {
      await save(next);
      prefs = next;
      if (!next.automatic) return;
    }
    options = await discover(ctx, configured);
    if (disposed) return;
    const candidates = options.filter((item) => next.selection === "auto" || item.id === next.selection);
    for (const candidate of candidates) {
      let result;
      try {
        result = await withCodex(
          ctx,
          { ...config, executablePath: candidate.path },
          process.cwd(),
          AbortSignal.timeout(12e3),
          async (_wire, rpc) => {
            const catalog = await readCatalog(rpc, process.cwd(), true);
            if (!catalog.models.length) throw new Error("Empty catalog");
            let status = "Da verificare";
            try {
              const data = await rpc("account/read", { refreshToken: false }, AbortSignal.timeout(3e3));
              if (data.account?.type === "chatgpt") status = "ChatGPT";
              else if (data.account?.type === "apiKey") status = "Chiave API";
              else if (data.account === null) status = "Accesso richiesto";
            } catch {
            }
            return { catalog, status };
          }
        );
      } catch {
        continue;
      }
      if (disposed) return;
      if (JSON.stringify(next) !== JSON.stringify(prefs)) await save(next);
      prefs = next;
      const previous = last?.models.map((m) => m.model) ?? previousIds;
      const changed = active?.path !== candidate.path || active?.version !== candidate.version || JSON.stringify(last?.models) !== JSON.stringify(result.catalog.models) || last?.config.model !== result.catalog.config.model || last?.config.model_reasoning_effort !== result.catalog.config.model_reasoning_effort;
      if (changed) {
        const ids = result.catalog.models.map((m) => m.model);
        newIds = new Set(ids.filter((id) => previous && !previous.includes(id)));
        if (JSON.stringify(ids) !== JSON.stringify(previous)) await save(ids, history).catch(() => {
        });
        if (disposed) return;
      }
      active = candidate;
      last = result.catalog;
      account = result.status;
      updated = Date.now();
      problem = candidate !== candidates[0] ? "La CLI pi\xF9 recente non risponde. \xC8 in uso la successiva disponibile." : "";
      if (changed) notify();
      return;
    }
    problem = candidates.length ? "Catalogo non raggiungibile. Verifica la CLI e riprova." : "CLI non trovata. Seleziona Automatica o verifica il percorso configurato.";
    if (action.selection !== void 0) throw new Error(problem);
    account = "Da verificare";
  }
  async function initialize() {
    try {
      host = (await import("@deepseek-ai/dsh-llm/package.json", { with: { type: "json" } })).default.version;
    } catch {
    }
    try {
      const ids = JSON.parse(await readFile2(history, "utf8"));
      if (Array.isArray(ids)) previousIds = ids;
    } catch {
    }
    try {
      const saved = JSON.parse(await readFile2(settings, "utf8"));
      if (typeof saved.selection === "string") prefs.selection = saved.selection;
      prefs.automatic = saved.automatic !== false;
    } catch {
      if (configured) {
        try {
          const file = codexAppServerArgv(configured)[0];
          if (![desktop, join3(homedir3(), ".local/bin/codex"), "/usr/local/bin/codex", "/opt/homebrew/bin/codex"].includes(file)) {
            prefs.selection = idFor(file);
          }
        } catch {
        }
      }
    }
    await update({});
  }
  const startup = initialize().catch(() => {
    problem = "Impossibile inizializzare Codex.";
  });
  queue = startup;
  function view() {
    const models = [...last?.models ?? [], ...last?.hidden ?? []];
    return {
      ...prefs,
      host,
      active,
      options,
      updated,
      problem,
      account,
      models: models.map((m) => ({
        id: m.model,
        name: m.displayName || m.model,
        hidden: !!m.hidden,
        fresh: newIds.has(m.model),
        default: last.config.model ? last.config.model === m.model : !!m.isDefault,
        efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort)
      }))
    };
  }
  ctx.effect?.(() => {
    const timer = setInterval(() => {
      if (prefs.automatic && Date.now() - updated >= 285e3) void runtime.refresh().catch(() => {
      });
    }, 3e5);
    timer.unref?.();
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  });
  ctx.inject?.(["connection"], (scope) => {
    if (!scope.connection?.fetch?.register) return;
    scope.effect(() => scope.connection.fetch.register({
      path: "/api/codex-personale/catalog",
      methods: ["GET", "POST"],
      requestBody: "buffered",
      async fetch(request) {
        const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
        await startup;
        if (request.method === "POST") {
          if (request.headers.get("x-codex-panel") !== "1" || ["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site"))) return json({}, 403);
          const action = await request.json().catch(() => null);
          if (!action || action.selection !== void 0 && action.selection !== "auto" && !options.some((o) => o.id === action.selection)) return json({}, 400);
          try {
            await runtime.refresh(action);
          } catch {
            return json({ error: "Modifica non applicata. Controlla la CLI e riprova." }, 409);
          }
        }
        return json(view());
      }
    }));
  });
  return runtime;
}

// src/index.ts
import z from "@deepseek-ai/schemastery";
import { MAX_TIMER_DELAY_MS } from "@deepseek-ai/dsh-timeout";
import {
  assertPositiveFinite,
  NO_START_CAPABILITIES,
  assertUsableCwd
} from "@deepseek-ai/dsh-subagent";

// src/run.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { writeFileSync } from "node:fs";
import { brandString } from "@deepseek-ai/dsh-brand";
import {
  settleRunResult,
  subprocessRunHandle
} from "@deepseek-ai/dsh-subagent";

// src/wire.ts
import { JsonRpcLineTransport as JsonRpcLineTransport2 } from "@deepseek-ai/dsh-sdk-protocol";
var THREAD_PERMISSION_PARAMS = {
  never: { approvalPolicy: "never" },
  "approve-for-me": {
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    sandbox: "workspace-write"
  },
  "dangerously-bypass-approvals-and-sandbox": {
    approvalPolicy: "never",
    sandbox: "danger-full-access"
  }
};
function object(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`subagent-codex: app-server returned invalid ${label}`);
  }
  return value;
}
function string(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`subagent-codex: app-server returned invalid ${label}`);
  }
  return value;
}
function unattendedDecision(params) {
  const available = params.availableDecisions;
  if (available === void 0 || available === null) return "decline";
  if (Array.isArray(available)) {
    if (available.includes("cancel")) return "cancel";
    if (available.includes("decline")) return "decline";
  }
  throw new Error("subagent-codex: app-server offered no unattended approval decision");
}
function numericHttpStatus(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 65535 ? value : void 0;
}
function objectFailureInfo(value) {
  const keys = Object.keys(value);
  const category = keys[0];
  if (keys.length !== 1 || category === void 0) {
    return { category: "unknown" };
  }
  const detail = value[category];
  if (detail === null || typeof detail !== "object" || Array.isArray(detail)) {
    return { category: "unknown" };
  }
  const fields = detail;
  switch (category) {
    case "httpConnectionFailed":
    case "responseStreamConnectionFailed":
    case "responseStreamDisconnected":
    case "responseTooManyFailedAttempts": {
      const httpStatus = numericHttpStatus(fields.httpStatusCode);
      return httpStatus === void 0 ? { category: "transport" } : { category: "transport", httpStatus };
    }
    case "activeTurnNotSteerable":
      return { category: "product-error" };
    default:
      return { category: "unknown" };
  }
}
function failureInfo(turn) {
  if (turn.status !== "failed") return { category: "unknown" };
  const error = turn.error;
  if (error === null || typeof error !== "object" || Array.isArray(error)) {
    return { category: "unknown" };
  }
  const info = error.codexErrorInfo;
  if (typeof info === "string") {
    switch (info) {
      case "contextWindowExceeded":
        return { category: "limit", maxTokens: true };
      case "sessionBudgetExceeded":
      case "usageLimitExceeded":
        return { category: "limit" };
      case "serverOverloaded":
      case "internalServerError":
        return { category: "service" };
      case "cyberPolicy":
      case "misalignmentPolicyViolation":
      case "unauthorized":
        return { category: "access-policy" };
      case "badRequest":
      case "threadRollbackFailed":
      case "other":
        return { category: "product-error" };
      case "sandboxError":
        return { category: "access-policy", sandboxFailure: true };
      default:
        return { category: "unknown" };
    }
  }
  return info !== null && typeof info === "object" && !Array.isArray(info) ? objectFailureInfo(info) : { category: "unknown" };
}
function unattendedDiagnostic(mode, request, decision, reason) {
  return `Codex unattended decision (mode: ${mode}; request: ${request}; decision: ${decision}): ${reason}`;
}
function thrown(value) {
  return value instanceof Error ? value : new Error(String(value));
}
function abortError(signal) {
  return signal.reason instanceof Error ? signal.reason : new Error(`subagent-codex: app-server request aborted: ${String(signal.reason)}`);
}
async function raceAbort(pending, signal) {
  if (signal.aborted) {
    void pending.catch(() => {
    });
    throw abortError(signal);
  }
  let rejectAbort;
  const aborted = new Promise((_resolve, reject) => {
    rejectAbort = reject;
  });
  const onAbort = () => {
    rejectAbort(abortError(signal));
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([pending, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
var CodexAppServerWire = class {
  constructor(input, output, permissionMode, model) {
    this.input = input;
    this.permissionMode = permissionMode;
    this.model = model;
    this.transport = new JsonRpcLineTransport2(input, output);
    void this.fatal.promise.catch(() => {
    });
    this.transport.onRequest((method, params) => this.handleServerRequest(method, params));
    this.transport.onNotification((method, params) => {
      try {
        this.handleNotification(method, params);
      } catch (error) {
        this.fail(thrown(error));
      }
    });
    this.input.on("error", this.onInputError);
    this.input.on("end", this.onInputEnd);
    output.on("error", this.onOutputError);
  }
  transport;
  fatal = Promise.withResolvers();
  threadId;
  turnId;
  pendingTurnId;
  turnCompleted;
  earlyTurnNotifications = [];
  lastFinalAnswer;
  lastPartialAnswer;
  lastUnphasedAnswer;
  diagnostic;
  failure;
  diagnosticOrder = 0;
  observationOrder = 0;
  pendingDiagnostic;
  inputEnded = false;
  terminalObserved = false;
  closed = false;
  /** Start reading app-server frames. */
  start() {
    this.transport.start();
  }
  /**
   * Whether protocol output ended before a terminal turn notification.
   * @returns `true` only for an early protocol close without a terminal turn.
   */
  endedBeforeTerminal() {
    return this.inputEnded && !this.terminalObserved;
  }
  /**
   * Perform the required app-server initialize/initialized handshake.
   * @param signal - unpublished-start cancellation.
   */
  async initialize(signal) {
    object(await this.guarded(this.transport.request("initialize", {
      clientInfo: {
        name: "deepseek-harness",
        title: "DeepSeek Harness",
        version: "0.0.1"
      },
      capabilities: {
        experimentalApi: false,
        requestAttestation: false
      }
    }, signal), signal), "initialize response");
    this.transport.notify("initialized");
    await this.guarded(this.transport.flush(), signal);
  }
  /**
   * Create the run's private ephemeral thread and retain its identity.
   * @param cwd - selected child working directory.
   * @param signal - unpublished-start cancellation.
   */
  async startThread(cwd, signal) {
    const response = object(await this.guarded(this.transport.request("thread/start", {
      cwd,
      ephemeral: true,
      ...this.model === void 0 ? {} : { model: this.model },
      ...THREAD_PERMISSION_PARAMS[this.permissionMode]
    }, signal), signal), "thread/start response");
    const thread = object(response.thread, "thread/start thread");
    const id = string(thread.id, "thread/start thread id");
    if (thread.ephemeral !== true) {
      throw new Error("subagent-codex: app-server did not create an ephemeral thread");
    }
    this.threadId = id;
  }
  /**
   * Submit the one text-only task and wait for this thread/turn's authoritative
   * terminal notification.
   * @param texts - already validated task text blocks.
   * @param signal - local cancellation for the published run.
   * @returns the shared subagent result.
   */
  async runTurn(texts, signal) {
    const completion = Promise.withResolvers();
    this.turnCompleted = completion;
    const threadId = this.threadId;
    try {
      const response = object(await this.guarded(this.transport.request("turn/start", {
        threadId,
        input: texts.map((text) => ({ type: "text", text, text_elements: [] }))
      }, signal), signal), "turn/start response");
      const turn = object(response.turn, "turn/start turn");
      this.commitTurnId(string(turn.id, "turn/start turn id"));
    } catch (error) {
      this.recordFailure({ stage: "turn-start", category: "unknown" });
      throw error;
    }
    let completed;
    let terminal;
    try {
      completed = await this.guarded(completion.promise, signal);
      terminal = object(completed.params.turn, "turn/completed turn");
    } catch (error) {
      this.recordFailure({ stage: "turn", category: "unknown" });
      throw error;
    }
    const status = terminal.status;
    if (status !== "completed") {
      const parsed = failureInfo(terminal);
      this.recordFailure(parsed.httpStatus === void 0 ? { stage: "turn", category: parsed.category } : {
        stage: "turn",
        category: parsed.category,
        httpStatus: parsed.httpStatus
      });
      if (parsed.sandboxFailure) {
        this.recordDiagnostic(
          "sandbox execution",
          "failed",
          "Codex reported a sandbox failure",
          completed.order
        );
      }
      if (parsed.maxTokens) {
        return { output: this.collectOutput(), stopReason: "max-tokens" };
      }
      const detail = status === "failed" ? `: ${parsed.category}` : "";
      throw new Error(`subagent-codex: Codex turn ended with status ${String(status)}${detail}`);
    }
    const output = this.collectOutput();
    if (output.length === 0) {
      this.recordFailure({ stage: "turn", category: "invalid-result" });
      throw new Error("subagent-codex: Codex completed without an answer");
    }
    return { output, stopReason: "completed" };
  }
  /**
   * Best-effort remote cancellation. Local settlement and process teardown
   * remain authoritative when the child no longer accepts protocol requests.
   */
  interrupt() {
    if (this.threadId === void 0 || this.turnId === void 0 || this.closed) return;
    void this.transport.request("turn/interrupt", {
      threadId: this.threadId,
      turnId: this.turnId
    }).catch(() => {
    });
  }
  /**
   * The best non-commentary answer observed so far, preserving exact bytes:
   * the latest `final_answer`, else the latest `partial_answer`, else the
   * latest nullable-phase message.
   * @returns the selected text block, if any.
   */
  collectOutput() {
    const selected = this.lastFinalAnswer ?? this.lastPartialAnswer ?? this.lastUnphasedAnswer;
    return selected !== void 0 && selected.trim().length > 0 ? [{ type: "text", text: selected }] : [];
  }
  /**
   * The latest safe unattended permission fact observed for this run.
   * @returns provider-authored diagnostic text, when one was observed.
   */
  collectDiagnostic() {
    return this.diagnostic;
  }
  /**
   * The structured failure fact observed for this published turn.
   * Call only after a non-completed return or rejection from {@link runTurn}.
   * @returns the fixed stage/category pair and optional HTTP status.
   */
  collectFailure() {
    return this.failure;
  }
  /** Detach JSON-RPC listeners and reject outstanding requests. Idempotent. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.input.off("end", this.onInputEnd);
    this.transport.close();
  }
  async guarded(pending, signal) {
    const withFatal = Promise.race([this.fatal.promise, pending]);
    return raceAbort(withFatal, signal);
  }
  fail(error) {
    this.fatal.reject(error);
  }
  onInputError = (error) => {
    this.fail(error);
  };
  onOutputError = (error) => {
    this.fail(error);
  };
  onInputEnd = () => {
    this.inputEnded = true;
    this.fail(new Error("subagent-codex: app-server protocol stream closed"));
  };
  observePendingTurnId(id) {
    if (this.turnCompleted === void 0) {
      throw new Error("subagent-codex: app-server referenced a turn before turn/start");
    }
    if (this.pendingTurnId !== void 0 && this.pendingTurnId !== id) {
      throw new Error("subagent-codex: app-server referenced conflicting turns");
    }
    this.pendingTurnId = id;
  }
  commitTurnId(id) {
    if (this.pendingTurnId !== void 0 && this.pendingTurnId !== id) {
      throw new Error("subagent-codex: turn/start response did not match the active turn");
    }
    this.turnId = id;
    const pendingDiagnostic = this.pendingDiagnostic;
    this.pendingDiagnostic = void 0;
    if (pendingDiagnostic !== void 0) {
      this.recordDiagnostic(
        pendingDiagnostic.request,
        pendingDiagnostic.decision,
        pendingDiagnostic.reason,
        pendingDiagnostic.order
      );
    }
    const notifications = this.earlyTurnNotifications.splice(0);
    for (const notification of notifications) {
      this.handleNotification(
        notification.method,
        notification.params,
        notification.order
      );
    }
  }
  /**
   * Validate the request's thread and turn association.
   * @returns `true` when the matching turn is still provisional, so the caller
   * defers its diagnostic until `commitTurnId()`.
   */
  validateRunIds(params, nullableTurn = false) {
    if (params.threadId !== this.threadId) {
      throw new Error("subagent-codex: app-server request referenced another thread");
    }
    if (nullableTurn && params.turnId === null) return false;
    const id = string(params.turnId, "server request turn id");
    if (this.turnId === void 0) {
      this.observePendingTurnId(id);
      return true;
    }
    if (id !== this.turnId) {
      throw new Error("subagent-codex: app-server request referenced another turn");
    }
    return false;
  }
  recordRequestDiagnostic(provisional, request, decision, reason) {
    const order = this.nextObservationOrder();
    if (provisional) {
      this.pendingDiagnostic = {
        order,
        request,
        decision,
        reason
      };
      return;
    }
    this.recordDiagnostic(request, decision, reason, order);
  }
  recordDiagnostic(request, decision, reason, order = this.nextObservationOrder()) {
    if (order < this.diagnosticOrder) return;
    this.diagnosticOrder = order;
    this.diagnostic = unattendedDiagnostic(
      this.permissionMode,
      request,
      decision,
      reason
    );
  }
  recordFailure(facts) {
    this.failure = facts;
  }
  nextObservationOrder() {
    this.observationOrder += 1;
    return this.observationOrder;
  }
  recordDeclinedItem(item, order) {
    if (item.type === "commandExecution" && item.status === "declined") {
      this.recordDiagnostic(
        "command execution",
        "declined",
        "Codex declined the command under the selected permission mode",
        order
      );
      return true;
    }
    if (item.type === "fileChange" && item.status === "declined") {
      this.recordDiagnostic(
        "file change",
        "declined",
        "Codex declined the file change under the selected permission mode",
        order
      );
      return true;
    }
    return false;
  }
  handleServerRequest(method, params) {
    try {
      switch (method) {
        case "item/commandExecution/requestApproval": {
          const provisional = this.validateRunIds(params);
          const decision = unattendedDecision(params);
          this.recordRequestDiagnostic(
            provisional,
            "command approval",
            decision === "cancel" ? "cancelled" : "declined",
            "the provider does not grant interactive approval"
          );
          return Promise.resolve({ decision });
        }
        case "item/fileChange/requestApproval": {
          const provisional = this.validateRunIds(params);
          const decision = unattendedDecision(params);
          this.recordRequestDiagnostic(
            provisional,
            "file approval",
            decision === "cancel" ? "cancelled" : "declined",
            "the provider does not grant interactive approval"
          );
          return Promise.resolve({ decision });
        }
        case "item/permissions/requestApproval":
          this.recordRequestDiagnostic(
            this.validateRunIds(params),
            "permission grant",
            "denied",
            "the provider grants no additional turn permissions"
          );
          return Promise.resolve({ permissions: {}, scope: "turn" });
        case "item/tool/requestUserInput":
          this.recordRequestDiagnostic(
            this.validateRunIds(params),
            "user input",
            "empty response",
            "the provider does not collect interactive answers"
          );
          return Promise.resolve({ answers: {} });
        case "mcpServer/elicitation/request":
          this.recordRequestDiagnostic(
            this.validateRunIds(params, true),
            "MCP elicitation",
            "declined",
            "the provider does not collect interactive MCP input"
          );
          return Promise.resolve({ action: "decline", content: null, _meta: null });
        default:
          throw new Error(`subagent-codex: unsupported app-server request ${JSON.stringify(method)}`);
      }
    } catch (error) {
      const normalized = thrown(error);
      this.fail(normalized);
      return Promise.reject(normalized);
    }
  }
  handleNotification(method, params, order) {
    if (method === "turn/started") {
      const threadId2 = string(params.threadId, "turn/started thread id");
      if (threadId2 !== this.threadId) return;
      const turn2 = object(params.turn, "turn/started turn");
      if (this.turnCompleted !== void 0 && this.turnId === void 0) {
        this.observePendingTurnId(string(turn2.id, "turn/started turn id"));
      }
      return;
    }
    if (method === "item/completed") {
      const threadId2 = string(params.threadId, "item/completed thread id");
      if (threadId2 !== this.threadId) return;
      const id2 = string(params.turnId, "item/completed turn id");
      if (this.turnId === void 0) {
        if (this.turnCompleted !== void 0) {
          this.observePendingTurnId(id2);
          this.earlyTurnNotifications.push({
            method,
            params,
            order: this.nextObservationOrder()
          });
        }
        return;
      }
      if (id2 !== this.turnId) return;
      const item = object(params.item, "item/completed item");
      if (this.recordDeclinedItem(item, order)) return;
      if (item.type !== "agentMessage") return;
      const text = typeof item.text === "string" ? item.text : (() => {
        throw new Error("subagent-codex: app-server returned an invalid agent message");
      })();
      if (item.phase === "final_answer") {
        this.lastFinalAnswer = text;
      } else if (item.phase === "partial_answer") {
        this.lastPartialAnswer = text;
      } else if (item.phase === null) {
        this.lastUnphasedAnswer = text;
      } else if (item.phase !== "commentary") {
        throw new Error(`subagent-codex: app-server returned an unknown agent message phase ${JSON.stringify(item.phase)}`);
      }
      return;
    }
    if (method !== "turn/completed") return;
    const threadId = string(params.threadId, "turn/completed thread id");
    if (threadId !== this.threadId) return;
    const turn = object(params.turn, "turn/completed turn");
    const id = string(turn.id, "turn/completed turn id");
    const turnCompleted = this.turnCompleted;
    if (turnCompleted === void 0) return;
    if (this.turnId === void 0) {
      this.observePendingTurnId(id);
      this.earlyTurnNotifications.push({
        method,
        params,
        order: this.nextObservationOrder()
      });
      return;
    }
    if (id !== this.turnId) return;
    this.terminalObserved = true;
    if (!["completed", "interrupted", "failed"].includes(String(turn.status))) {
      throw new Error(`subagent-codex: app-server returned invalid terminal turn status ${String(turn.status)}`);
    }
    turnCompleted.resolve({
      params,
      order: order ?? this.nextObservationOrder()
    });
  }
};

// src/run.ts
var DEFAULT_DISPOSE_GRACE_MS = 3e3;
var CODEX_PERMISSION_MODES = [
  "never",
  "approve-for-me",
  "dangerously-bypass-approvals-and-sandbox"
];
var DEFAULT_CODEX_PERMISSION_MODE = "never";
function failureDiagnostic(facts) {
  const fields = [
    "product: Codex",
    `stage: ${facts.stage}`,
    `category: ${facts.category}`
  ];
  if (facts.httpStatus !== void 0) {
    fields.push(`HTTP status: ${facts.httpStatus}`);
  }
  const processFields = [
    ["exit code", facts.outcome?.exitCode],
    ["signal", facts.outcome?.signal]
  ];
  for (const [label, value] of processFields) {
    if (value !== null && value !== void 0) fields.push(`${label}: ${value}`);
  }
  return `Product subagent failure (${fields.join("; ")})`;
}
var CodexRunFailure = class extends Error {
  constructor(facts, cause) {
    super(
      `subagent-codex: ${failureDiagnostic(facts)}`,
      cause === void 0 ? void 0 : { cause }
    );
    this.facts = facts;
    this.name = "CodexRunFailure";
  }
};
function codexStartupFailure(cause) {
  return new CodexRunFailure({
    stage: "initialize",
    category: "unknown"
  }, cause);
}
function thrown2(value) {
  return value instanceof Error ? value : new Error(String(value));
}
function textTask(prompt) {
  if (prompt.length === 0) {
    throw new Error("subagent-codex: the one-shot task must contain only text blocks");
  }
  const texts = [];
  for (const block of prompt) {
    if (block.type !== "text") {
      throw new Error("subagent-codex: the one-shot task must contain only text blocks");
    }
    texts.push(block.text);
  }
  if (texts.every((text) => text.trim().length === 0)) {
    throw new Error("subagent-codex: the one-shot task must not be empty");
  }
  return texts;
}
async function disposeCodexChild(wire, child) {
  wire.close();
  let outcome;
  void child.done.then(
    (value) => {
      outcome = value;
    },
    () => {
    }
  );
  try {
    child.stdin?.end();
  } catch {
  }
  child.terminate();
  try {
    await child.waitForExit();
  } catch (error) {
    throw new CodexRunFailure({
      stage: "teardown",
      category: "unknown",
      outcome
    }, thrown2(error));
  }
  await child.done.catch(() => {
  });
}
async function startCodexRun(request, spec) {
  const texts = textTask(request.prompt);
  if (request.signal.aborted) {
    throw new Error("subagent-codex: request was aborted before app-server startup");
  }
  let child;
  try {
    child = spec.spawn({
      argv: codexAppServerArgv(spec.executablePath),
      cwd: spec.cwd,
      stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
      graceMs: spec.disposeGraceMs,
      env: spec.env
    });
  } catch (error) {
    throw new CodexRunFailure({
      stage: "initialize",
      category: "unknown"
    }, thrown2(error));
  }
  const wire = new CodexAppServerWire(
    child.stdout,
    child.stdin,
    spec.permissionMode,
    spec.model
  );
  const onStderr = (chunk) => {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    try {
      writeFileSync(process.stderr.fd, bytes);
    } catch {
    }
  };
  const onStderrError = () => {
  };
  child.stderr?.on("data", onStderr);
  child.stderr?.on("error", onStderrError);
  const disposeProcess = async () => {
    try {
      await disposeCodexChild(wire, child);
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
    } finally {
      child.stderr?.off("data", onStderr);
      child.stderr?.off("error", onStderrError);
    }
  };
  let processFailureFacts;
  const processFailure = child.done.then(
    (outcome) => {
      processFailureFacts = {
        stage: "process",
        category: "process",
        outcome
      };
      throw new CodexRunFailure(processFailureFacts);
    },
    (error) => {
      processFailureFacts = {
        stage: "process",
        category: "unknown"
      };
      throw new CodexRunFailure(processFailureFacts, thrown2(error));
    }
  );
  processFailure.catch(() => {
  });
  const runAbort = new AbortController();
  const requestCancel = () => {
    if (runAbort.signal.aborted) return;
    runAbort.abort(new Error("subagent-codex: run cancelled locally"));
    wire.interrupt();
  };
  const onAbort = () => {
    requestCancel();
  };
  request.signal.addEventListener("abort", onAbort, { once: true });
  let startupStage = "initialize";
  try {
    wire.start();
    await Promise.race([wire.initialize(request.signal), processFailure]);
    startupStage = "thread-start";
    await Promise.race([wire.startThread(spec.cwd, request.signal), processFailure]);
  } catch (error) {
    request.signal.removeEventListener("abort", onAbort);
    const cancelledBeforeCleanup = runAbort.signal.aborted;
    if (!(error instanceof CodexRunFailure) && !cancelledBeforeCleanup) {
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
    }
    const failure = new CodexRunFailure({
      stage: startupStage,
      category: "unknown",
      outcome: error instanceof CodexRunFailure ? error.facts.outcome : processFailureFacts?.outcome
    }, thrown2(error));
    try {
      await disposeProcess();
    } catch (disposeError) {
      const cleanupFailure = thrown2(disposeError);
      throw new AggregateError(
        [failure, cleanupFailure],
        `${failure.message}; ${cleanupFailure.message}`
      );
    }
    if (cancelledBeforeCleanup) {
      throw new Error("subagent-codex: request was aborted before run publication");
    }
    try {
      request.signal.throwIfAborted();
    } catch {
      throw new Error("subagent-codex: request was aborted before run publication");
    }
    throw failure;
  }
  const collectOutput = () => wire.collectOutput();
  let diagnostic;
  const recordFailureDiagnostic = (facts) => {
    const failure = failureDiagnostic(facts);
    const permission = wire.collectDiagnostic();
    diagnostic = permission === void 0 ? failure : `${failure}
${permission}`;
    return diagnostic;
  };
  const withProcessOutcome = (facts) => {
    const outcome = processFailureFacts?.outcome;
    return outcome === void 0 ? facts : { ...facts, outcome };
  };
  const publishedProcessFailure = processFailure.catch(
    async (error) => {
      await new Promise((resolve2) => {
        setImmediate(resolve2);
      });
      throw error;
    }
  );
  const result = settleRunResult({
    attempt: async () => {
      try {
        const terminal = await Promise.race([
          wire.runTurn(texts, runAbort.signal),
          publishedProcessFailure
        ]);
        if (terminal.stopReason === "completed") return terminal;
        await new Promise((resolve2) => {
          setImmediate(resolve2);
        });
        const facts = withProcessOutcome(wire.collectFailure());
        return { ...terminal, diagnostic: recordFailureDiagnostic(facts) };
      } catch (error) {
        await new Promise((resolve2) => {
          setImmediate(resolve2);
        });
        const endedBeforeTerminal = wire.endedBeforeTerminal();
        if (endedBeforeTerminal && processFailureFacts === void 0 && !runAbort.signal.aborted) {
          try {
            const exited = await child.waitForExit(
              AbortSignal.timeout(Math.ceil(spec.disposeGraceMs))
            );
            if (exited) await child.done;
          } catch {
          }
        }
        const facts = error instanceof CodexRunFailure ? error.facts : endedBeforeTerminal && processFailureFacts !== void 0 ? processFailureFacts : withProcessOutcome(wire.collectFailure());
        recordFailureDiagnostic(facts);
        throw error instanceof CodexRunFailure ? error : new CodexRunFailure(facts, thrown2(error));
      }
    },
    collectOutput,
    collectDiagnostic: () => diagnostic,
    cancelled: () => runAbort.signal.aborted,
    onError: spec.onError,
    signal: request.signal,
    onAbort
  });
  return subprocessRunHandle({
    id: brandString(randomUUID3()),
    result,
    signal: request.signal,
    onAbort,
    requestCancel,
    teardown: disposeProcess
  });
}

// src/index.ts
var name = "subagent-codex";
var inject = ["subagents", "subprocess"];
var DEFAULT_PROVIDER_NAME = "codex";
var Config = z.object({
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  model: z.string().min(1),
  executablePath: z.string().min(1),
  env: z.dict(z.string()).default({}),
  permissionMode: z.union([...CODEX_PERMISSION_MODES]).default(DEFAULT_CODEX_PERMISSION_MODE),
  disposeGraceMs: z.number().default(DEFAULT_DISPOSE_GRACE_MS)
});
var CodexProvider = class {
  constructor(name2, ctx, config) {
    this.name = name2;
    this.ctx = ctx;
    this.config = config;
  }
  capabilities = NO_START_CAPABILITIES;
  inheritsParentContext = false;
  async start(request) {
    await this.config.runtime.ready;
    let cwd;
    try {
      cwd = assertUsableCwd("subagent-codex", "child cwd", request.cwd);
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error(
          "subagent-codex: request was aborted before app-server startup"
        );
      }
      throw codexStartupFailure(error);
    }
    const spec = {
      cwd,
      ...this.config.model === void 0 ? {} : { model: this.config.model },
      executablePath: this.config.runtime.path,
      permissionMode: this.config.permissionMode,
      env: this.config.env,
      disposeGraceMs: this.config.disposeGraceMs,
      spawn: (spawnSpec) => this.ctx.subprocess.spawn(spawnSpec),
      onError: (error, stopReason) => {
        this.ctx.logger.warn(
          `subagent-codex "${this.name}": child run failed (${stopReason}): ${error.message}`
        );
      }
    };
    return startCodexRun(request, spec);
  }
};
function apply(ctx, config) {
  const resolved = {
    providerName: config.providerName ?? DEFAULT_PROVIDER_NAME,
    runtime: createRuntime(ctx, config),
    ...config.model === void 0 ? {} : { model: config.model },
    env: config.env,
    permissionMode: config.permissionMode ?? DEFAULT_CODEX_PERMISSION_MODE,
    disposeGraceMs: config.disposeGraceMs
  };
  assertPositiveFinite(
    "subagent-codex",
    "disposeGraceMs",
    resolved.disposeGraceMs
  );
  if (resolved.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `subagent-codex: disposeGraceMs must be no greater than ${MAX_TIMER_DELAY_MS}`
    );
  }
  if (typeof ctx.subagents.registerProvider !== "function" || typeof ctx.subprocess.spawn !== "function") {
    throw new Error("Harness non espone i servizi necessari per avviare Codex.");
  }
  ctx.subagents.registerProvider(new CodexProvider(
    resolved.providerName,
    ctx,
    resolved
  ));
  registerCodexMode(ctx, resolved);
  registerCodexDelegation(ctx, resolved.providerName);
}
export {
  Config,
  apply,
  inject,
  name
};
//# sourceMappingURL=index.js.map
