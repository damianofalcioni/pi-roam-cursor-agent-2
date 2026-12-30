import assert from "node:assert/strict";
import { test } from "node:test";
import { createCursorContextTracker, cursorContextTokens, estimateCursorContext, isCursorContextCount } from "../cursor/provider/context-usage.ts";

type Message = Parameters<typeof estimateCursorContext>[0][number];
type AssistantMessage = Parameters<typeof estimateCursorContext>[3];

function reply(content: AssistantMessage["content"], output = 0): AssistantMessage {
  return {
    role: "assistant", provider: "cursor-agent", api: "cursor-agent", model: "test", content,
    timestamp: 0, stopReason: "stop",
    usage: { input: 0, output, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
}

test("uses the checkpoint even when the server compacted below the local estimate", () => {
  assert.equal(cursorContextTokens(5_000, () => { throw new Error("must not estimate"); }), 5_000);
});

test("tool steps keep the latest measured context until a new checkpoint arrives", () => {
  const tracker = createCursorContextTracker(65_400);
  const localEstimate = () => 46_000;
  assert.equal(cursorContextTokens(tracker.getTokens(true), localEstimate), 65_400);
  assert.equal(cursorContextTokens(tracker.getTokens(false), localEstimate), 46_000);
  tracker.update(67_400);
  assert.equal(cursorContextTokens(tracker.getTokens(true), localEstimate), 67_400);
  tracker.update(undefined);
  assert.equal(cursorContextTokens(tracker.getTokens(true), localEstimate), 67_400);
  tracker.update(58_200);
  assert.equal(cursorContextTokens(tracker.getTokens(true), localEstimate), 58_200);
  assert.equal(cursorContextTokens(tracker.getTokens(false), localEstimate), 58_200);
  assert.equal(createCursorContextTracker(undefined).getTokens(true), undefined);
});

test("missing and invalid checkpoint counts use the fallback", () => {
  for (const count of [undefined, 0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(isCursorContextCount(count), false);
    assert.equal(cursorContextTokens(count, () => 42), 42);
  }
  assert.equal(isCursorContextCount("42"), false);
});

test("fallback includes prior tool calls and results without changing output or cost", () => {
  const call = { type: "toolCall", id: "t1", name: "read", arguments: { path: "test.txt" } } as const;
  const messages: Message[] = [
    { role: "system", content: "old prompt ignored", timestamp: 0 },
    { role: "user", content: "Please read test.txt", timestamp: 0 },
    { ...reply([call]), stopReason: "toolUse" },
    { role: "toolResult", toolCallId: "t1", toolName: "read", content: [{ type: "text", text: "f".repeat(350) }], isError: false, timestamp: 0 },
    { ...reply([{ type: "text", text: "ignored".repeat(100) }]), stopReason: "aborted" },
  ];
  const next = reply([{ type: "text", text: "not used to estimate measured output" }], 2);
  const tools = [{ name: "read", parameters: { type: "object" } }];
  const input = "current prompt".length + "Please read test.txt".length + JSON.stringify(tools).length + call.name.length + JSON.stringify(call.arguments).length + 350;
  const original = structuredClone(next.usage);
  assert.equal(estimateCursorContext(messages, "current prompt", tools, next), Math.ceil(input / 3.5) + 2);
  assert.deepEqual(next.usage, original);
  assert.equal(estimateCursorContext([], "", [], reply([call])), Math.ceil((call.name.length + JSON.stringify(call.arguments).length) / 3.5));
});

test("fallback does not count image base64 as text", () => {
  const estimate = (data: string) => estimateCursorContext([{ role: "user", timestamp: 0,
    content: [{ type: "image", mimeType: "image/png", data }] }], "", [], reply([]));
  assert.ok(estimate("AA==") > 0);
  assert.equal(estimate("AA=="), estimate("AAAA".repeat(100_000)));
});
