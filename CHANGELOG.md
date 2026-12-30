# Changelog

## [0.1.0]

- Port `pi-cursor-agent-2` to Pi Roam, including Cursor Agent models and OAuth.
- Store credentials in Roam’s vault on all platforms, retaining the existing per-user protection on Windows.
- Fetch the model catalog automatically from Cursor after sign-in instead of bundling a model list.
- Route tool calls through Roam and report Cursor’s context usage.
- Create a provider that users can sign in to from Roam without importing an adjacent Pi profile.
