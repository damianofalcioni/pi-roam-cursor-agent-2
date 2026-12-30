import {
  arr, BACKGROUND_CONTEXT, bool, contribute, defineFacet, epochNow, EpochMs, invalid, method,
  NO_TIME, obj, oneOf, PersonId, query, reportError, str, ThingId, unknown, type Api,
  type Context, type Ctx, type JsonValue, type Model, type PiRoamPrincipal, type Provider,
} from "@earendil-works/pi-roam/v1";
import { AttemptId, type FlowName } from "@earendil-works/pi-roam/v1/auth";
import { DEFAULT_PROMPT_CACHE, ModelId, ModelsRefreshedAt, PromptCache, RequestAuth,
  type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import {
  authorizeStored, CredentialChange, type CredentialRow, ModelDefinitions, modelDefinition,
  ModelRows, modelInfo, modelRows, piAiFlow, setPromptCache, settleStored,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { cursorPlugin, CursorProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { CURSOR_API_URL, cursorOAuth, fetchCursorModels } from "./cursor/roam-oauth.ts";
import { createCatalogRefresh } from "./cursor/provider/catalog-refresh.ts";
import { createCursorCredentialCodec, parseCursorCredential } from "./cursor-credentials.ts";

const TYPE = "cursor-agent" as ProviderTypeId;
const FLOW = CursorProvider.name as unknown as FlowName;
const NAME = "Cursor Agent";
const Credentials = cursorPlugin.table("credentials", {
  version: 1,
  columns: { thing: ThingId, token: str(), failedAt: EpochMs, holder: str() },
  key: ["thing"],
});
const State = cursorPlugin.document("state", {
  version: 1, schema: obj({ imported: str(), models: arr(unknown()), refreshed: EpochMs }),
  initial: () => ({ imported: "", models: [], refreshed: NO_TIME }), persist: true,
  checkpointWhen: () => true,
});
const Store = cursorPlugin.local("store", {
  version: 1, params: {}, members: {
    rows: ModelRows, status: oneOf("signedIn", "signInAgain"), refreshedAt: ModelsRefreshedAt,
    definition: method(obj({ id: ModelId }), unknown()),
    isImported: method(obj({}), bool()), markImported: method(obj({})),
    settle: method(obj({ thing: ThingId, token: str(), change: CredentialChange }), bool()),
    remove: method(obj({ thing: ThingId })),
    authorize: method(obj({ thing: ThingId }), RequestAuth),
    replace: method(obj({ thing: ThingId, attempt: AttemptId, person: PersonId })),
    refresh: method(obj({ thing: ThingId })),
  },
});
const Cache = cursorPlugin.thingValue(CursorProvider, "prompt-cache", {
  version: 1, schema: PromptCache, empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

function normalize(models: Model<Api>[]): Model<Api>[] {
  return [...new Map(models.map((model) => [model.id, model])).values()];
}
const credentials = createCursorCredentialCodec();
const oauthProvider: Provider = {
  id: TYPE, name: NAME, baseUrl: CURSOR_API_URL,
  getModels: () => [],
  auth: { oauth: {
    name: NAME, isSubscription: true,
    login: async (interaction) => parseCursorCredential({
      ...await cursorOAuth.login({
        signal: interaction.signal,
        onAuth: ({ url, instructions }: { url: string; instructions: string }) =>
          interaction.notify({ type: "auth_url", url, instructions }),
      }), type: "oauth",
    }),
    refresh: async (current) => credentials.forVault({
      ...await cursorOAuth.refresh(await credentials.fromVault(current)), type: "oauth",
    }),
    toAuth: async (current) => ({ apiKey: (await credentials.fromVault(current)).access }),
  } },
  stream: () => { throw new Error("Cursor requests are sent by the session worker"); },
  streamSimple: () => { throw new Error("Cursor requests are sent by the session worker"); },
};

export default defineFacet((host, self) => {
  self.contribute(CredentialFlows, [piAiFlow(FLOW, { oauth: messages.message("oauth") }, async () => oauthProvider)]);
  host.serve(Store, (_params, object) => {
    const table = object.table(Credentials);
    const secrets = object.get(Secrets, {});
    const runtime = object.registry(ServerRuntime);
    const state = object.document(State);
    const selected = object.query(table, query(Credentials), 1);
    const refresh = createCatalogRefresh();
    const models = object.derive([state], ([stored]) => stored.models as Model<Api>[]);
    const rows = modelRows(object, object.derive([models], ([list]) => list.map(modelInfo)));

    function rowFor(thing: ThingId): CredentialRow {
      const { host: server } = runtime.value;
      return {
        host: server, secrets, models: async () => models.value,
        step: (decide, context) => object.tx(async (tx) => {
          const found = await tx.get(table, { thing });
          const { change, answer } = decide(found && { ...found, method: "oauth" });
          if (change) {
            const { holder, failedAt } = change;
            tx.update(table, { thing }, { ...(holder === undefined ? {} : { holder }),
              ...(failedAt === undefined ? {} : { failedAt }) });
          }
          return answer;
        }, context),
        settleLater: (token, change) => server.root(async (ctx) =>
          (await ctx.get(Store, {})).settle({ thing, token, change }, ctx), BACKGROUND_CONTEXT),
      };
    }
    async function select(thing: ThingId, token: string, context: Context) {
      const previous = await object.tx(async (tx) => {
        const found = await tx.get(table, { thing });
        tx.put(table, { thing, token, failedAt: NO_TIME, holder: "" });
        if (found?.token !== token) {
          const draft = await tx.draft(state);
          draft.models = [];
          draft.refreshed = NO_TIME;
        }
        return found;
      }, context);
      if (previous && previous.token !== token) {
        refresh.forget(previous.token);
        await secrets.remove({ thing, token: previous.token }, context).catch(() => undefined);
      }
    }
    async function authorize(thing: ThingId, ctx: Ctx<PiRoamPrincipal>) {
      const found = await object.tx((tx) => tx.get(table, { thing }), ctx);
      if (!found?.token) throw invalid("args", "Sign in to Cursor Agent again in Roam settings");
      return authorizeStored({ ...found, method: "oauth" }, oauthProvider, rowFor(thing), ctx, ctx.abortSignal);
    }
    async function refreshCatalog(thing: ThingId, ctx: Ctx<PiRoamPrincipal>, force = false): Promise<void> {
      const found = await object.tx((tx) => tx.get(table, { thing }), ctx);
      if (!found?.token) {
        if (force) throw invalid("args", "Sign in to Cursor Agent again in Roam settings");
        return;
      }
      await refresh.run(found.token, state.value.refreshed, force, async () => {
        const { auth } = await authorizeStored(
          { ...found, method: "oauth" }, oauthProvider, rowFor(thing), ctx, ctx.abortSignal,
        );
        if (!auth.apiKey) throw invalid("args", "Sign in to Cursor Agent again in Roam settings");
        let next;
        try { next = normalize(await fetchCursorModels(auth.apiKey, ctx.abortSignal)); }
        catch { throw invalid("args", "Could not refresh the Cursor model catalog"); }
        await object.tx(async (tx) => {
          // Discard a response from credentials replaced while the request was in flight.
          if ((await tx.get(table, { thing }))?.token !== found.token) return;
          const draft = await tx.draft(state);
          draft.models = next.map(modelDefinition);
          draft.refreshed = epochNow();
        }, ctx);
      });
    }
    function refreshInBackground(thing: ThingId): void {
      const { host: server } = runtime.value;
      void server.root((background) => refreshCatalog(thing, background), BACKGROUND_CONTEXT).catch(() => undefined);
    }
    object.on(selected, async (_change, ctx) => {
      const current = selected.value[0];
      if (current?.token && current.failedAt === NO_TIME) {
        await refreshCatalog(current.thing, ctx).catch(() => undefined);
      }
    });
    return {
      rows, status: object.derive([selected], ([entries]) =>
        entries[0]?.token && entries[0].failedAt === 0 ? "signedIn" as const : "signInAgain" as const),
      definition: async ({ id }) => {
        const model = models.value.find((entry) => entry.id === id);
        return model ? modelDefinition(model) : null;
      },
      refreshedAt: object.derive([state], ([{ refreshed }]): ModelsRefreshedAt =>
        refreshed > 0 ? { kind: "refreshed", at: refreshed } : { kind: "never" }),
      isImported: async () => state.value.imported !== "",
      markImported: async (_args, ctx) => {
        await object.tx(async (tx) => { (await tx.draft(state)).imported = "yes"; }, ctx);
        return null;
      },
      settle: ({ thing, token, change }, ctx) => settleStored(rowFor(thing), token, change, ctx),
      remove: async ({ thing }, ctx) => {
        const token = await object.tx(async (tx) => {
          const found = await tx.get(table, { thing });
          tx.delete(table, { thing });
          if (found) {
            const draft = await tx.draft(state);
            draft.models = [];
            draft.refreshed = NO_TIME;
          }
          return found?.token;
        }, ctx);
        if (token) refresh.forget(token);
        return null;
      },
      authorize: async ({ thing }, ctx) => {
        const result = await authorize(thing, ctx);
        if (refresh.isStale(state.value.refreshed)) refreshInBackground(thing);
        return result;
      },
      replace: async ({ thing, attempt, person }, ctx) => {
        const { token } = await saveSignInCredential({ thing, attempt, person, flow: FLOW, binding: "unbound" },
          async (value) => ({ value: await credentials.forVault(value), metadata: null }), ctx);
        await select(thing, token, ctx);
        refreshInBackground(thing);
        return null;
      },
      refresh: async ({ thing }, ctx) => {
        await refreshCatalog(thing, ctx, true);
        return null;
      },
    };
  }, { untraced: true });

  thingServer(host, CursorProvider, {
    values: [Cache], policy: { restrict: {} },
    implement: ({ thing, caller, self: object }) => {
      const store = object.get(Store, {});
      const cache = Cache.at(object, thing);
      return {
        info: object.derive([store.status], ([status]) => ({
          providerType: TYPE, providerName: NAME, method: "oauth" as const, status,
          catalog: { kind: "listed" as const },
        })),
        models: object.list("models", store.rows).value,
        authorize: (_args, ctx) => store.authorize({ thing }, ctx),
        signInAgain: async ({ attempt }, ctx) => {
          if (caller.kind !== "person" || !caller.person) throw invalid("args", "A person must sign in to Cursor");
          return store.replace({ thing, attempt, person: caller.person }, ctx);
        },
        modelsRefreshedAt: store.refreshedAt,
        refreshModels: (_args, ctx) => store.refresh({ thing }, ctx),
        promptCache: cache.value,
        setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
      };
    },
    deleted: async (thing, ctx) => { await (await ctx.get(Store, {})).remove({ thing }, ctx); },
  });
  self.contribute(ModelDefinitions, [{ kind: CursorProvider.name, definition: async (_provider, id, ctx) =>
    (await (await ctx.get(Store, {})).definition({ id }, ctx) ?? undefined) as JsonValue | undefined }]);

  contribute(host, cursorPlugin.id("setup"), (object) => {
    const runtime = object.registry(ServerRuntime);
    const things = object.get(Things, {});
    const store = object.get(Store, {});
    object.on(runtime, async (_change, ctx) => {
      try {
        if (await store.isImported({}, ctx)) return;
        const workspace = await things.pi({}, ctx);
        // Keep the existing provider key and setup marker so portable installs can retain their Roam sign-in.
        await makeThing(things, CursorProvider, { workspace, key: "imported-cursor", name: NAME,
          by: { kind: "plugin", plugin: cursorPlugin.name }, input: {} }, ctx);
        await store.markImported({}, ctx);
      } catch (error) {
        if (!ctx.abortSignal?.aborted) reportError("Cursor Agent: could not create the provider settings", error, ctx);
      }
    });
  });
});
