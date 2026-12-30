import { test } from "node:test";
import assert from "node:assert/strict";
import { protectForWindowsUser } from "../windows-secrets.ts";

const skip = process.platform !== "win32";

test("Cursor credentials can be opened by the same Windows account", { skip }, async () => {
  const sample = JSON.stringify({ access: "synthetic-access", refresh: "synthetic-refresh", device: "Pi – Windows" });
  const sealed = await protectForWindowsUser(sample, "Protect");
  assert.notEqual(sealed, Buffer.from(sample).toString("base64"));
  assert.equal(await protectForWindowsUser(sealed, "Unprotect"), sample);
});

test("invalid protected data fails without returning a credential", { skip }, async () => {
  await assert.rejects(protectForWindowsUser("invalid", "Unprotect"), /Windows could not protect or open/);
});
