import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalogRefresh } from "../cursor/provider/catalog-refresh.ts";

const DAY = 24 * 60 * 60 * 1000;

test("refreshes a fresh profile and an expired catalog but leaves a recent catalog alone", async () => {
  let now = DAY * 2;
  const refresh = createCatalogRefresh(() => now);
  let requests = 0;
  const load = async () => { requests++; };
  await refresh.run("credential", 0, false, load);
  const lastRefresh = now;
  await refresh.run("credential", lastRefresh, false, load);
  assert.equal(requests, 1);
  now += DAY;
  await refresh.run("credential", lastRefresh, false, load);
  assert.equal(requests, 2);
});

test("combines the sign-in watcher and simultaneous manual catalog refresh", async () => {
  const refresh = createCatalogRefresh();
  let requests = 0;
  const load = async () => { requests++; };
  const automatic = refresh.run("credential", 0, false, load);
  const manual = refresh.run("credential", 0, true, load);
  assert.equal(automatic, manual);
  await automatic;
  assert.equal(requests, 1);
});

test("backs off after an automatic failure without blocking a manual retry", async () => {
  let now = DAY;
  const refresh = createCatalogRefresh(() => now);
  let requests = 0;
  const load = async () => { requests++; throw Error("unavailable"); };
  await assert.rejects(refresh.run("credential", 0, false, load), /unavailable/);
  await refresh.run("credential", 0, false, load);
  assert.equal(requests, 1);
  await assert.rejects(refresh.run("credential", 0, true, load), /unavailable/);
  assert.equal(requests, 2);
  now += 60_000;
  await assert.rejects(refresh.run("credential", 0, false, load), /unavailable/);
  assert.equal(requests, 3);
});
