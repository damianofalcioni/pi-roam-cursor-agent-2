import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { cursorPlugin, CursorProvider } from "./contract.ts";
import { cursorTransport } from "./transport.ts";

export default defineFacet((host, self) => {
  thingHarness(self, CursorProvider);
  contribute(host, cursorPlugin.id("worker"), (object) => {
    const runtime = object.registry(WorkerRuntime);
    const transport = object.open(async () => cursorTransport(runtime.value.dir), (opened) => opened.close());
    object.contribute(ModelProviderCode, [{
      kind: CursorProvider.name,
      load: async () => transport.value.provider,
    }]);
  });
});
