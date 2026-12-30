/** Convert parsed Pi context into CursorRule[] for Cursor's RequestContext.rules. */

import { readFile } from "node:fs/promises";
import {
  CursorRule,
  CursorRuleType,
  CursorRuleTypeAgentFetched,
  CursorRuleTypeGlobal,
} from "../../__generated__/agent/v1/cursor_rules_pb";
import type { ParsedPiContext, PiSkillRef } from "./parser";

function readSkillBody(content: string): string {
  const text = content.replace(/\r\n?/g, "\n");
  const opening = /^\uFEFF?---[ \t]*\n/.exec(text);
  if (!opening) return text;

  // Pi already supplied the skill's metadata; only the Markdown is forwarded.
  const closingFence = /^---[ \t]*(?:\n|$)/gm;
  closingFence.lastIndex = opening[0].length;
  const closing = closingFence.exec(text);
  return closing ? text.slice(closingFence.lastIndex).trim() : text;
}

function globalRule(path: string, content: string): CursorRule {
  return new CursorRule({
    fullPath: path,
    content,
    type: new CursorRuleType({
      type: { case: "global", value: new CursorRuleTypeGlobal() },
    }),
  });
}

function agentFetchedRuleType(description: string): CursorRuleType {
  return new CursorRuleType({
    type: {
      case: "agentFetched",
      value: new CursorRuleTypeAgentFetched({ description }),
    },
  });
}

async function agentFetchedRule(skill: PiSkillRef): Promise<CursorRule> {
  try {
    const raw = await readFile(skill.location, "utf-8");
    return new CursorRule({
      fullPath: skill.location,
      content: readSkillBody(raw) || skill.description,
      type: agentFetchedRuleType(skill.description),
    });
  } catch {
    return new CursorRule({
      fullPath: skill.location,
      content: skill.description,
      type: agentFetchedRuleType(skill.description),
    });
  }
}

export async function buildCursorRules(
  parsed: ParsedPiContext,
): Promise<CursorRule[]> {
  const globals = parsed.contextFiles.map((f) => globalRule(f.path, f.content));
  const skills = await Promise.all(parsed.skills.map(agentFetchedRule));
  return [...globals, ...skills];
}
