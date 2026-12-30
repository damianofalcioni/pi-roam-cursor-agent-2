import type { ToolResultMessage } from "@mariozechner/pi-ai";
import type { LiveEventChannel } from "../../provider/agent-stream-hook";

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

export interface ToolExecRequest {
  toolCallId: string;
  cursorExecType: string;
  piToolName: string;
  piToolArgs: Record<string, unknown>;
}

interface PendingResult {
  sessionId: string;
  resolve: (result: ToolResultMessage) => void;
  reject: (error: Error) => void;
}

const pendingResults = new Map<string, PendingResult>();

export function requestToolExecution(
  channel: LiveEventChannel | null,
  request: ToolExecRequest,
): Promise<ToolResultMessage> {
  return new Promise<ToolResultMessage>((resolve, reject) => {
    const sessionId = channel?.sessionId ?? "";
    const key = JSON.stringify([sessionId, request.toolCallId]);
    pendingResults.set(key, { sessionId, resolve, reject });

    if (channel) {
      channel.push({ kind: "tool-exec-request", request });
    } else {
      pendingResults.delete(key);
      reject(new Error("Tool bridge not available — no active stream"));
    }
  });
}

export function resolveToolResult(result: ToolResultMessage, sessionId: string): boolean {
  const key = JSON.stringify([sessionId, result.toolCallId]);
  const pending = pendingResults.get(key);
  if (!pending) return false;
  pendingResults.delete(key);
  pending.resolve(result);
  return true;
}

export function rejectPendingForSession(
  sessionId: string,
  reason: string,
): void {
  for (const [id, pending] of pendingResults) {
    if (pending.sessionId === sessionId) {
      pending.reject(new Error(reason));
      pendingResults.delete(id);
    }
  }
}

export function rejectPendingExceptSession(
  sessionId: string | null,
  reason: string,
): void {
  for (const [id, pending] of pendingResults) {
    if (sessionId === null || pending.sessionId !== sessionId) {
      pending.reject(new Error(reason));
      pendingResults.delete(id);
    }
  }
}
