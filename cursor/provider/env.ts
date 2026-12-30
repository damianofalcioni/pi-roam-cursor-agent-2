// Set by the Roam worker before any Cursor requests. Never use a Pi TUI profile path.
export let PI_CURSOR_AGENT_CACHE_DIR: string;

export function useCursorCache(dir: string): void {
  PI_CURSOR_AGENT_CACHE_DIR = dir;
}
