import assert from "node:assert/strict";
import test from "node:test";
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
