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
export {
  CodexChatAdapter,
  MODE,
  registerCodexMode,
  resolveChatSelection,
  validateChatSelection
};
//# sourceMappingURL=chat-mode.js.map
