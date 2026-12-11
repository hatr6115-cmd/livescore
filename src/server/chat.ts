import type { ChatMessage, ChatPayload } from "../shared/types";
import { containsChatLink } from "../shared/chat";

const MAX_MESSAGES_PER_ROOM = 80;
const MAX_AUTHOR_LEN = 24;
const MAX_TEXT_LEN = 280;

export function sanitizeRoomId(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (cleaned.length === 0 || cleaned.length > 80) return null;
  return cleaned;
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export interface ChatDependencies {
  now?: () => number;
  kvUrl?: string;
  kvToken?: string;
  fetchImpl?: typeof fetch;
}

export function createChat(deps: ChatDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const kvUrl = (deps.kvUrl ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const kvToken = (deps.kvToken ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  const useKv = Boolean(kvUrl && kvToken);

  const memoryRooms = new Map<string, ChatMessage[]>();

  async function kvCommand(args: Array<string | number>): Promise<unknown> {
    if (!kvUrl || !kvToken) return null;
    const res = await fetchImpl(kvUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kvToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown };
    return body?.result ?? null;
  }

  async function getMessages(room: string): Promise<ChatPayload> {
    if (useKv) {
      try {
        const key = `eddysports:chat:${room}`;
        const rawList = (await kvCommand(["LRANGE", key, 0, MAX_MESSAGES_PER_ROOM - 1])) as unknown;
        if (Array.isArray(rawList)) {
          const parsed = rawList
            .map((item) => {
              try {
                return typeof item === "string" ? (JSON.parse(item) as ChatMessage) : null;
              } catch {
                return null;
              }
            })
            .filter((m): m is ChatMessage => Boolean(m?.id && m?.text && m?.author))
            .reverse();
          return { room, messages: parsed, persistence: "kv" };
        }
      } catch {
        // Fall back to in-memory messages on transient KV errors
      }
    }

    return {
      room,
      messages: memoryRooms.get(room) ?? [],
      persistence: "memory",
    };
  }

  async function postMessage(input: {
    room: string;
    author: unknown;
    text: unknown;
  }): Promise<{ message: ChatMessage; payload: ChatPayload } | { error: string }> {
    const text = sanitizeText(input.text, MAX_TEXT_LEN);
    if (!text) {
      return { error: "Message cannot be empty." };
    }
    if (containsChatLink(text)) {
      return { error: "Links aren't allowed in match chat." };
    }

    const author = sanitizeText(input.author, MAX_AUTHOR_LEN) || "Fan";
    const createdAt = new Date(now()).toISOString();
    const message: ChatMessage = {
      id: `${now()}-${Math.random().toString(36).slice(2, 8)}`,
      room: input.room,
      author,
      text,
      createdAt,
    };

    const existing = memoryRooms.get(input.room) ?? [];
    const nextMemory = [...existing, message].slice(-MAX_MESSAGES_PER_ROOM);
    memoryRooms.set(input.room, nextMemory);

    if (useKv) {
      try {
        const key = `eddysports:chat:${input.room}`;
        await kvCommand(["LPUSH", key, JSON.stringify(message)]);
        await kvCommand(["LTRIM", key, 0, MAX_MESSAGES_PER_ROOM - 1]);
        await kvCommand(["EXPIRE", key, 86_400]);
      } catch {
        // Keep in-memory copy if KV fails
      }
    }

    const payload = await getMessages(input.room);
    return { message, payload };
  }

  async function deleteMessage(
    room: string,
    messageId: string,
  ): Promise<{ payload: ChatPayload } | { error: string }> {
    if (useKv) {
      try {
        const key = `eddysports:chat:${room}`;
        const rawList = (await kvCommand(["LRANGE", key, 0, MAX_MESSAGES_PER_ROOM - 1])) as unknown;
        if (!Array.isArray(rawList)) return { error: "Chat storage is unavailable." };

        const rawMessage = rawList.find((item) => {
          if (typeof item !== "string") return false;
          try {
            return (JSON.parse(item) as Partial<ChatMessage>)?.id === messageId;
          } catch {
            return false;
          }
        });
        if (typeof rawMessage !== "string") return { error: "Comment not found." };

        const removed = await kvCommand(["LREM", key, 1, rawMessage]);
        if (Number(removed) < 1) return { error: "Comment was already removed." };
      } catch {
        return { error: "Chat storage is unavailable. Try again." };
      }
    } else {
      const existing = memoryRooms.get(room) ?? [];
      if (!existing.some((message) => message.id === messageId)) {
        return { error: "Comment not found." };
      }
      memoryRooms.set(room, existing.filter((message) => message.id !== messageId));
    }

    const existingMemory = memoryRooms.get(room) ?? [];
    memoryRooms.set(room, existingMemory.filter((message) => message.id !== messageId));
    return { payload: await getMessages(room) };
  }

  return { getMessages, postMessage, deleteMessage };
}
