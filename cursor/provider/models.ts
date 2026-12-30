import type { Api, Model } from "@earendil-works/pi-roam/v1";
import type { ModelDetails } from "../__generated__/agent/v1/agent_pb";
import { CURSOR_API_URL } from "../lib/env";
import { toCanonicalId } from "./model-mapping";
import { findPiModelOverride } from "./model-override";

export function modelsFromCursor(models: readonly Pick<ModelDetails, "modelId" | "displayName">[]): Model<Api>[] {
  return models.flatMap((model) => {
    const id = toCanonicalId(model.modelId);
    if (!id) return [];
    return [{
      id,
      name: `${model.displayName} (Cursor)`,
      api: "cursor-agent",
      provider: "cursor-agent",
      baseUrl: CURSOR_API_URL,
      ...findPiModelOverride(id),
    }];
  });
}
