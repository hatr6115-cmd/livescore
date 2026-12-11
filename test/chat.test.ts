import assert from "node:assert/strict";
import test from "node:test";
import { containsChatLink } from "../src/shared/chat";
import { app } from "../src/server/app";
import { createChat, sanitizeRoomId } from "../src/server/chat";

test("sanitizes chat room ids safely", () => {
  assert.equal(sanitizeRoomId("1796488500-arsenal-chelsea"), "1796488500-arsenal-chelsea");
  assert.equal(sanitizeRoomId("../bad/path"), "badpath");
  assert.equal(sanitizeRoomId(""), null);
});

test("stores and returns chat messages in memory and validates empty input", async () => {
  const chat = createChat({ now: () => Date.UTC(2026, 11, 6, 19, 0, 0) });

  const invalid = await chat.postMessage({
    room: "match-1",
    author: "Eddy",
    text: "   ",
  });
  assert.ok("error" in invalid);

  const posted = await chat.postMessage({
    room: "match-1",
    author: "Eddy",
    text: "What a goal!",
  });
  assert.ok(!("error" in posted));
  assert.equal(posted.payload.messages.length, 1);
  assert.equal(posted.payload.messages[0].author, "Eddy");
  assert.equal(posted.payload.messages[0].text, "What a goal!");

  const fetched = await chat.getMessages("match-1");
  assert.equal(fetched.messages.length, 1);
});

test("blocks links in match chat", async () => {
  assert.equal(containsChatLink("Join at https://example.com/room"), true);
  assert.equal(containsChatLink("Visit example.com for details"), true);
  assert.equal(containsChatLink("What a goal!"), false);

  const chat = createChat();
  const result = await chat.postMessage({
    room: "match-links",
    author: "Eddy",
    text: "Check out example.com",
  });
  assert.ok("error" in result);
  if ("error" in result) assert.match(result.error, /Links aren't allowed/);
});

test("deletes a selected comment from match chat", async () => {
  const chat = createChat();
  const posted = await chat.postMessage({
    room: "match-delete",
    author: "Eddy",
    text: "Please remove this one",
  });
  assert.ok(!("error" in posted));
  if ("error" in posted) return;

  const deleted = await chat.deleteMessage("match-delete", posted.message.id);
  assert.ok(!("error" in deleted));
  if (!("error" in deleted)) assert.equal(deleted.payload.messages.length, 0);

  const missing = await chat.deleteMessage("match-delete", posted.message.id);
  assert.ok("error" in missing);
});

test("chat delete route stays fail-closed when no moderator key is configured", async () => {
  const previousKey = process.env.CHAT_MODERATION_KEY;
  delete process.env.CHAT_MODERATION_KEY;

  try {
    const response = await app.request(
      "http://localhost/api/chat?room=missing-key-test&id=message-1",
      { method: "DELETE" },
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "Comment deletion is not configured on the server.",
    });
  } finally {
    if (previousKey === undefined) delete process.env.CHAT_MODERATION_KEY;
    else process.env.CHAT_MODERATION_KEY = previousKey;
  }
});

test("chat delete route requires the configured moderator key", async () => {
  const previousKey = process.env.CHAT_MODERATION_KEY;
  process.env.CHAT_MODERATION_KEY = "carnetty";
  const room = `route-test-${Date.now()}`;

  try {
    const posted = await app.request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, author: "Fan", text: "Moderation route check" }),
    });
    assert.equal(posted.status, 201);
    const payload = (await posted.json()) as { messages: Array<{ id: string }> };
    const id = payload.messages[0]?.id;
    assert.ok(id);

    const denied = await app.request(
      `http://localhost/api/chat?room=${room}&id=${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    assert.equal(denied.status, 403);

    const deleted = await app.request(
      `http://localhost/api/chat?room=${room}&id=${encodeURIComponent(id)}`,
      { method: "DELETE", headers: { "X-Chat-Moderation-Key": "carnetty" } },
    );
    assert.equal(deleted.status, 200);
  } finally {
    if (previousKey === undefined) delete process.env.CHAT_MODERATION_KEY;
    else process.env.CHAT_MODERATION_KEY = previousKey;
  }
});
