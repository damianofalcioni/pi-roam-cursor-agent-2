import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import type { FlowName } from "@earendil-works/pi-roam/v1/auth";
import { ErrorLine, RowList, thingPage, useAction, useComponent, type ThingSettingsProps } from "@earendil-works/pi-roam/v1/web";
import { SignInPress } from "@earendil-works/pi-roam/v1/web/auth";
import { ModelsRefreshedRow, ModelsRow, PromptCacheSettings } from "@earendil-works/pi-roam/v1/web/providers";
import { CursorProvider } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["info", "models", "modelsRefreshedAt", "promptCache"] as const;
function Settings({ thing, held, readOnly }: ThingSettingsProps<typeof CursorProvider, typeof READ>) {
  const { info, models, modelsRefreshedAt, promptCache } = held.data;
  const manage = readOnly ? undefined : held.can.manage;
  const refresh = useAction(manage);
  const login = useAction(manage);
  const Press = useComponent(SignInPress);
  return <>
    <RowList>
      <ModelsRow models={models.rows} providerName={info.providerName} />
      <ModelsRefreshedRow refreshedAt={modelsRefreshedAt} refresh={manage ? {
        run: () => void refresh.run((ctx) => manage.refreshModels({}, ctx)), pending: refresh.pending,
      } : undefined} />
    </RowList>
    <ErrorLine text={refresh.error} />
    {manage && Press ? <Press flow={CursorProvider.name as unknown as FlowName} name="Cursor Agent" methods={["oauth"]}
      onDone={(attempt) => void login.run((ctx) => manage.signInAgain({ attempt }, ctx))}>
      {(press) => press.kind === "rest" ?
        <button type="button" disabled={press.pending || login.pending} onClick={press.start}>
          {info.status === "signedIn" ? "Change Cursor sign-in" : "Sign in to Cursor"}
        </button> : press.kind === "waiting" ?
        <button type="button" onClick={press.cancel}>Cancel Cursor sign-in</button> : null}
    </Press> : null}
    <ErrorLine text={login.error} />
    <PromptCacheSettings promptCache={promptCache} provider={thing} set={manage?.setPromptCache} />
  </>;
}

export default defineFacet((_host, self) => {
  thingPage(self, CursorProvider, { title: messages.message("title"), views: [], configuration: true,
    settings: { component: Settings, read: READ } });
  self.contribute(Translations, messages.translations);
});
