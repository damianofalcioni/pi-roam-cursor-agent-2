import type { CursorRule } from "../../__generated__/agent/v1/cursor_rules_pb";
import { parsePiSystemPrompt } from "./parser";
import { buildCursorRules } from "./rules-builder";

export function buildRulesFromPiPrompt(systemPrompt: string): Promise<CursorRule[]> {
  return buildCursorRules(parsePiSystemPrompt(systemPrompt));
}
