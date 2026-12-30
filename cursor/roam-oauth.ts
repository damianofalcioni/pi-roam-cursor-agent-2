import AiService from "./api/ai-service";
import Auth from "./api/auth";
import AuthManager from "./lib/auth";
import { CURSOR_API_URL, CURSOR_CLIENT_VERSION, CURSOR_WEBSITE_URL } from "./lib/env";
import { modelsFromCursor } from "./provider/models";

export { CURSOR_API_URL };
export const cursorOAuth = new AuthManager(new Auth(CURSOR_API_URL), CURSOR_WEBSITE_URL);

export async function fetchCursorModels(accessToken: string, signal?: AbortSignal) {
  const service = new AiService(CURSOR_API_URL, { accessToken, clientVersion: CURSOR_CLIENT_VERSION, clientType: "cli" });
  return modelsFromCursor((await service.getUsableModels(signal)).models);
}
