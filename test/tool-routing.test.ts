import { test } from "node:test";
import assert from "node:assert/strict";
import { LiveEventChannel } from "../cursor/provider/agent-stream-hook.ts";
import { requestToolExecution, resolveToolResult } from "../cursor/bridge/cursor-to-pi/tool-bridge.ts";

test("two Cursor runs can reuse a tool ID without mixing their results", async () => {
  const request = { toolCallId: "same-id", cursorExecType: "read", piToolName: "read", piToolArgs: {} };
  const result = (text: string) => ({
    role: "toolResult" as const, toolCallId: request.toolCallId, toolName: request.piToolName,
    content: [{ type: "text" as const, text }], isError: false, timestamp: 0,
  });
  const a = requestToolExecution(new LiveEventChannel("a"), request);
  const b = requestToolExecution(new LiveEventChannel("b"), request);
  assert.equal(resolveToolResult(result("wrong-run"), "unknown"), false);
  assert.equal(resolveToolResult(result("second"), "b"), true);
  assert.equal(resolveToolResult(result("first"), "a"), true);
  assert.deepEqual(await a, result("first"));
  assert.deepEqual(await b, result("second"));
});
