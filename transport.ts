import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import {
  createAssistantMessageEventStream, getCurrentTools, type Api, type AssistantMessage,
  type Model, type Provider, type SimpleStreamOptions, type TranscriptContext,
} from "@earendil-works/pi-roam/v1/worker";
import { resolveToolResult } from "./cursor/bridge/cursor-to-pi/tool-bridge.ts";
import { CURSOR_API_URL } from "./cursor/lib/env.ts";
import { useCursorCache } from "./cursor/provider/env.ts";
import { terminateSession } from "./cursor/provider/session-lifecycle.ts";
import { createStateStore } from "./cursor/provider/state.ts";
import { streamCursorAgent } from "./cursor/provider/stream.ts";

const IDLE_MS = 15 * 60_000;

export function cursorTransport(dir: string) {
  const cache = join(dir, "cursor-agent");
  useCursorCache(cache);
  type Run = {
    id: string;
    model: string;
    session?: string;
    tools: Set<string>;
    calls: Map<string, string>;
    state: ReturnType<typeof createStateStore>;
    timer?: NodeJS.Timeout;
    controller: AbortController;
  };
  const active = new Set<Run>();
  async function release(run: Run) {
    if (!active.delete(run)) return;
    clearTimeout(run.timer);
    run.controller.abort();
    await terminateSession(run.id, "Cursor tool continuation ended");
    await rm(join(cache, "chats", run.id), { recursive: true, force: true }).catch(() => undefined);
  }

  function stream(model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) {
    const output = createAssistantMessageEventStream();
    const advertised = new Set(getCurrentTools(context.messages)?.map(({ name }) => name));
    const results = [];
    for (let i = context.messages.length - 1; i >= 0; i--) {
      const msg = context.messages[i];
      if (msg.role !== "toolResult") break;
      results.push(msg);
    }
    const prior = context.messages[context.messages.length - 1 - results.length];
    const priorCalls = prior?.role === "assistant"
      ? prior.content.filter((block) => block.type === "toolCall") : [];
    let run = [...active].find((item) =>
      results.length > 0 && item.timer && item.model === model.id && item.session === options?.sessionId &&
      item.calls.size === results.length && item.calls.size === priorCalls.length &&
      priorCalls.every((call) => item.calls.get(call.id) === call.name && advertised.has(call.name)) &&
      results.every((msg) => item.calls.get(msg.toolCallId) === msg.toolName));
    const lostContinuation = !run && results.length > 0;
    if (!run) {
      if (options?.sessionId) {
        for (const old of active) {
          if (old.timer && old.session === options.sessionId) void release(old);
        }
      }
      run = { id: randomUUID(), model: model.id, session: options?.sessionId, tools: advertised,
        calls: new Map(), state: createStateStore(() => {}), controller: new AbortController() };
      active.add(run);
    } else {
      clearTimeout(run.timer);
      run.timer = undefined;
      run.tools = advertised;
      for (const result of results) resolveToolResult(result, run.id);
    }
    const current = run;
    current.calls.clear();
    // Durable cancels each request signal after consuming its terminal event, even when it
    // is about to execute tools. Only cancel the shared Cursor run while a step is streaming.
    const requestSignal = options?.signal;
    const signal = current.controller.signal;
    const abort = () => current.controller.abort(requestSignal?.reason);
    // Cursor requests are dispatched by Roam's own tool harness; the adapter never runs them on the host.
    const shim = { getActiveTools: () => [...current.tools], appendEntry: () => {} };
    void (async () => {
      let waiting = false;
      if (requestSignal?.aborted) abort();
      else requestSignal?.addEventListener("abort", abort, { once: true });
      try {
        signal.throwIfAborted();
        if (lostContinuation || !options?.apiKey) throw new Error("Cursor request cannot start");
        const events = streamCursorAgent(shim, () => null, current.state, { ...model, baseUrl: CURSOR_API_URL },
          context, { ...options, signal, sessionId: current.id });
        for await (const event of events) {
          if (event.type === "done" && event.reason === "toolUse" && !signal.aborted) {
            for (const block of event.message.content) {
              if (block.type !== "toolCall") continue;
              if (!advertised.has(block.name)) throw new Error("Cursor requested an unavailable Roam tool");
              current.calls.set(block.id, block.name);
            }
            waiting = current.calls.size > 0;
            if (waiting) {
              requestSignal?.removeEventListener("abort", abort);
              current.timer = setTimeout(() => void release(current), IDLE_MS).unref();
            }
          }
          output.push(event);
        }
      } catch {
        const stopReason = signal.aborted ? "aborted" : "error";
        const failure: AssistantMessage = {
          role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason, timestamp: Date.now(),
          errorMessage: signal.aborted ? "Cursor request cancelled" : lostContinuation
            ? "Cursor lost the tool continuation. Send a new message to continue with the recorded tool results."
            : options?.apiKey ? "Cursor request could not be completed" : "Cursor Agent needs a sign-in",
        };
        output.push({ type: "error", reason: stopReason, error: failure });
      } finally {
        requestSignal?.removeEventListener("abort", abort);
        if (!waiting) await release(current);
        output.end();
      }
    })();
    return output;
  }

  const provider: Provider = {
    id: "cursor-agent", name: "Cursor Agent", baseUrl: CURSOR_API_URL, chatApis: ["cursor-agent"],
    auth: { apiKey: { name: "Cursor Agent", resolve: async () => undefined } },
    getModels: () => [], stream, streamSimple: stream,
  };
  return { provider, close: async () => { await Promise.all([...active].map(release)); } };
}
