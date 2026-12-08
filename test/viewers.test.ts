import assert from "node:assert/strict";
import test from "node:test";
import { createViewers, sanitizeMatchRoom, sanitizeViewerId } from "../src/server/viewers";

test("sanitizes viewer and match identifiers", () => {
  assert.equal(sanitizeMatchRoom("1796488500-arsenal-chelsea"), "1796488500-arsenal-chelsea");
  assert.equal(sanitizeMatchRoom("../bad/path"), "badpath");
  assert.equal(sanitizeViewerId("viewer_123456"), "viewer_123456");
  assert.equal(sanitizeViewerId("short"), null);
});

test("deduplicates heartbeats and removes expired viewers", async () => {
  let clock = 1_000_000;
  const viewers = createViewers({ now: () => clock });

  assert.equal((await viewers.heartbeat("match-1", "viewer-123456")).count, 1);
  assert.equal((await viewers.heartbeat("match-1", "viewer-123456")).count, 1);
  assert.equal((await viewers.heartbeat("match-1", "viewer-abcdef")).count, 2);

  clock += 46_000;
  assert.equal((await viewers.getCount("match-1")).count, 0);
});

test("leaves one viewer without affecting another match", async () => {
  const viewers = createViewers();
  await viewers.heartbeat("match-1", "viewer-123456");
  await viewers.heartbeat("match-1", "viewer-abcdef");
  await viewers.heartbeat("match-2", "viewer-123456");

  assert.equal((await viewers.leave("match-1", "viewer-123456")).count, 1);
  assert.equal((await viewers.getCount("match-1")).count, 1);
  assert.equal((await viewers.getCount("match-2")).count, 1);
});
