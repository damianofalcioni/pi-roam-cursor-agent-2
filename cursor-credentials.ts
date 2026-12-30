import { protectForWindowsUser } from "./windows-secrets.ts";

export interface CursorCredential {
  type: "oauth";
  access: string;
  refresh: string;
  expires: number;
}

export function parseCursorCredential(value: unknown): CursorCredential {
  if (!value || typeof value !== "object") throw new Error("No saved Cursor OAuth credential was found");
  const { type, access, refresh, expires } = value as Record<string, unknown>;
  if (type !== "oauth" || typeof access !== "string" || !access || typeof refresh !== "string" || !refresh ||
    typeof expires !== "number" || !Number.isSafeInteger(expires) || expires <= 0) {
    throw new Error("The saved Cursor OAuth credential is incomplete");
  }
  return { type, access, refresh, expires };
}

export function createCursorCredentialCodec(
  platform: NodeJS.Platform = process.platform,
  windowsProtect: typeof protectForWindowsUser = protectForWindowsUser,
) {
  return {
    async forVault(value: unknown): Promise<CursorCredential & { windowsProtected?: string }> {
      const credential = parseCursorCredential(value);
      // Every platform stores the result in Roam's vault. Windows keeps the extra
      // per-user DPAPI layer and the credential format used by the portable adapter.
      if (platform !== "win32") return credential;
      const windowsProtected = await windowsProtect(JSON.stringify(credential), "Protect");
      return { type: "oauth", access: "", refresh: "", expires: credential.expires, windowsProtected };
    },
    async fromVault(value: unknown): Promise<CursorCredential> {
      const stored = value && typeof value === "object" ? value as Record<string, unknown> : undefined;
      if (platform !== "win32") {
        if (stored && "windowsProtected" in stored) {
          throw new Error("Sign in again to use this Windows-protected Cursor credential on another platform");
        }
        return parseCursorCredential(value);
      }
      if (typeof stored?.windowsProtected !== "string" || !stored.windowsProtected) {
        throw new Error("Sign in again to protect the Cursor credential for this Windows account");
      }
      const opened = await windowsProtect(stored.windowsProtected, "Unprotect");
      let decoded: unknown;
      try { decoded = JSON.parse(opened); }
      catch { throw new Error("The saved Cursor OAuth credential is incomplete"); }
      return parseCursorCredential(decoded);
    },
  };
}
