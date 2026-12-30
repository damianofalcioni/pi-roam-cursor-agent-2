import assert from "node:assert/strict";
import { test } from "node:test";
import { createCursorCredentialCodec } from "../cursor-credentials.ts";
import { protectForWindowsUser } from "../windows-secrets.ts";

const oauth = { type: "oauth", access: "synthetic-access", refresh: "synthetic-refresh", expires: 12345 } as const;
const mustNotUseWindows = async (): Promise<string> => assert.fail("DPAPI must not run on this platform");

for (const platform of ["darwin", "linux"] as const) {
  test(`${platform} uses Roam's vault without Windows protection`, async () => {
    const codec = createCursorCredentialCodec(platform, mustNotUseWindows);
    const stored = await codec.forVault({ ...oauth, unused: "ignored" });
    assert.deepEqual(stored, oauth);
    assert.deepEqual(await codec.fromVault(stored), oauth);
    const renewed = { ...oauth, access: "renewed-access", expires: 23456 };
    assert.deepEqual(await codec.fromVault(await codec.forVault(renewed)), renewed);
    await assert.rejects(codec.fromVault({ ...stored, windowsProtected: "old-windows-blob" }), /Sign in again/);
    await assert.rejects(codec.fromVault({ ...stored, refresh: "" }), /incomplete/);
  });
}

test("the native non-Windows runtime can save and load a Roam vault record", { skip: process.platform === "win32" }, async () => {
  const codec = createCursorCredentialCodec();
  assert.deepEqual(await codec.fromVault(await codec.forVault(oauth)), oauth);
});

test("Windows keeps the DPAPI vault format and rejects an unprotected sign-in", async () => {
  const codec = createCursorCredentialCodec("win32", async (input, operation) => {
    if (operation === "Protect") { assert.deepEqual(JSON.parse(input), oauth); return "sealed-oauth"; }
    assert.equal(input, "sealed-oauth");
    return JSON.stringify(oauth);
  });
  const stored = await codec.forVault(oauth);
  assert.deepEqual(stored, { type: "oauth", access: "", refresh: "", expires: oauth.expires, windowsProtected: "sealed-oauth" });
  assert.deepEqual(await codec.fromVault(stored), oauth);
  await assert.rejects(codec.fromVault(oauth), /Sign in again/);
});

test("Windows reads the previous portable adapter's DPAPI vault record", { skip: process.platform !== "win32" }, async () => {
  const windowsProtected = await protectForWindowsUser(JSON.stringify(oauth), "Protect");
  const old = { type: "oauth", access: "", refresh: "", expires: oauth.expires, windowsProtected };
  assert.deepEqual(await createCursorCredentialCodec().fromVault(old), oauth);
});
