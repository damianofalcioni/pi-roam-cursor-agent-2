import { obj, plugin } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";

export const cursorPlugin = plugin("local.cursor-agent");
export const CursorProvider = cursorPlugin.thing("models", {
  version: 2,
  implements: ModelProvider,
  ticks: {},
  input: obj({}),
});
