import type { AssistantMessage, Message } from "@earendil-works/pi-ai";

// Match Pi's fallback scale. Count image placeholders, not their base64.
const CHARS_PER_TOKEN = 3.5;
const IMAGE_CHARS = 4_800;

function jsonLength(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

function assistantChars(message: AssistantMessage): number {
  return message.content.reduce((chars, block) => chars + (
    block.type === "text" ? block.text.length :
    block.type === "thinking" ? block.thinking.length :
    block.name.length + jsonLength(block.arguments)
  ), 0);
}

export function estimateCursorContext(
  messages: readonly Message[],
  systemPrompt: string,
  tools: readonly unknown[],
  reply: AssistantMessage,
): number {
  // Count the effective system prompt and tool definitions once. The normalized
  // transcript can have multiple system messages with updates to those values.
  let inputChars = systemPrompt.length + (tools.length ? jsonLength(tools) : 0);
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "assistant") {
      if (message.stopReason !== "aborted" && message.stopReason !== "error") {
        inputChars += assistantChars(message);
      }
    } else if (typeof message.content === "string") {
      inputChars += message.content.length;
    } else {
      for (const block of message.content) {
        inputChars += block.type === "text" ? block.text.length : IMAGE_CHARS;
      }
    }
  }
  return Math.ceil(inputChars / CHARS_PER_TOKEN) +
    (reply.usage.output || Math.ceil(assistantChars(reply) / CHARS_PER_TOKEN));
}

export function isCursorContextCount(tokens: unknown): tokens is number {
  return typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens > 0;
}

export function createCursorContextTracker(previous: number | undefined) {
  let latest: number | undefined;
  return {
    update(tokens: unknown): void {
      if (isCursorContextCount(tokens)) latest = tokens;
    },
    getTokens(toolUse: boolean): number | undefined {
      // A tool request can arrive before its checkpoint. Use the last measurement
      // rather than jumping to a differently scaled local estimate in the meantime.
      return latest ?? (toolUse && isCursorContextCount(previous) ? previous : undefined);
    },
  };
}

export function cursorContextTokens(
  checkpointTokens: number | undefined,
  estimate: () => number,
): number {
  return isCursorContextCount(checkpointTokens) ? checkpointTokens : estimate();
}
