import { spawn } from "node:child_process";
import { join } from "node:path";

// The portable Windows vault key may inherit access from an external drive. Protect Cursor's
// own OAuth values to this Windows user as well. The child receives only a private stdin pipe.
export function protectForWindowsUser(input: string, operation: "Protect" | "Unprotect"): Promise<string> {
  const systemRoot = process.env.SystemRoot;
  if (process.platform !== "win32" || !systemRoot) throw new Error("Cursor credential protection requires Windows");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())",
    `$protected = [Security.Cryptography.ProtectedData]::${operation}($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($protected))",
  ].join("; ");
  return new Promise((resolve, reject) => {
    const child = spawn(join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
      { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout: 15_000 });
    const chunks: Buffer[] = [];
    let size = 0;
    const fail = () => reject(new Error("Windows could not protect or open the Cursor sign-in for this user"));
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 128_000) { child.kill(); fail(); return; }
      chunks.push(chunk);
    });
    child.on("close", (code) => {
      if (code !== 0 || !chunks.length) { fail(); return; }
      const output = Buffer.concat(chunks).toString("ascii");
      if (operation === "Protect") resolve(output);
      else {
        const bytes = Buffer.from(output, "base64");
        try { resolve(bytes.toString("utf8")); }
        finally { bytes.fill(0); }
      }
      for (const chunk of chunks) chunk.fill(0);
    });
    const bytes = Buffer.from(input, "utf8");
    try { child.stdin.end(operation === "Protect" ? bytes.toString("base64") : input); }
    finally { bytes.fill(0); }
  });
}
