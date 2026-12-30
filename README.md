# pi-roam-cursor-agent-2

An unofficial plugin that ports `pi-cursor-agent-2` to Pi Roam. It signs in through Cursor, routes tool calls through Roam, and uses Cursor’s reported context count when available.

## Install

Requires Node.js 26.15.1 or later and Pi Roam 1.12.0. Windows, macOS, and Linux use the same plugin package. Start Roam, then install from a checkout:

```sh
pi-roam plugin install <path-to-this-folder>
```

Open the **Cursor Agent** provider settings in Roam and select **Sign in to Cursor**. Roam fetches the models available to your Cursor account after sign-in and caches the result. It refreshes a stale catalog when the provider is used, and you can also refresh it from the provider settings. Choose a Cursor model in Coding once the list loads. The plugin does not read or import another Pi installation’s credentials or chat history. 

## Credential storage

The Cursor sign-in is stored in Roam’s secrets vault on all platforms. On Windows, the plugin also protects it for your Windows account using DPAPI and can read credentials saved by the portable adapter. A Windows-protected sign-in requires signing in again if you move it to another platform, machine, or Windows account.

If you already installed the portable adapter, this project uses the same plugin ID, `local.cursor-agent`. Replace the old copy instead of enabling both; your existing Roam sign-in can stay in the same Roam profile.

## Development

```sh
npm ci
npm test
```

Roam builds this plugin directly from the checked-in TypeScript sources. No separate build step, upstream package download, patch application, or adjacent Pi checkout is needed. The Cursor transport lives in `cursor/`. It was forked from `pi-cursor-agent-2`, which is based on [sudosubin’s pi-cursor-agent](https://github.com/sudosubin/pi-frontier/tree/main/pi-cursor-agent). See [the upstream MIT notice](cursor/LICENSE).

The context percentage is separate from the cumulative output count. There is no separate reported input-token count in the Cursor stream this adapter uses.
