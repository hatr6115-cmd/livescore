import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { containsChatLink } from "../shared/chat";
import type { ChatMessage } from "../shared/types";
import { deleteChatMessage, fetchChatMessages, postChatMessage } from "./api";
import { formatTime } from "./format";

const NAME_STORAGE_KEY = "eddysports:chat-name";
const CHAT_POLL_MS = 3_000;
const MODERATION_TRIGGER = "carnetty";
const QUICK_CHANTS = ["⚽ GOAL!", "🔥 Great save!", "🟨 Foul!", "👏 What a play"];
const EMOJI_PALETTE = [
  "⚽", "🥅", "🏆", "🥇", "🔥", "⚡",
  "👏", "🙌", "🎉", "🥳", "❤️", "💚",
  "💙", "💛", "🖤", "🤍", "😂", "😅",
  "😱", "🤯", "😭", "😡", "🟨", "🟥",
  "🧤", "👀", "💯", "👍", "🙏", "💪",
];

function readDefaultName(): string {
  try {
    const saved = window.localStorage.getItem(NAME_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 24);
  } catch {
    // Ignore storage errors
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  const generated = `Fan-${suffix}`;
  try {
    window.localStorage.setItem(NAME_STORAGE_KEY, generated);
  } catch {
    // Ignore storage errors
  }
  return generated;
}

function readLocalRoomMessages(room: string): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(`eddysports:chat:${room}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((m): m is ChatMessage => Boolean(m?.id && m?.text && m?.author))
      : [];
  } catch {
    return [];
  }
}

function mergeChatLists(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of a) byId.set(m.id, m);
  for (const m of b) byId.set(m.id, m);
  return Array.from(byId.values())
    .sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt))
    .slice(-80);
}

function authorInitials(name: string): string {
  return name
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "F";
}

export function MatchChat({
  room,
  matchLabel,
}: {
  room: string;
  matchLabel: string;
}) {
  const safeRoom = useMemo(
    () => room.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "general",
    [room],
  );
  const [author, setAuthor] = useState(readDefaultName);
  const [editingName, setEditingName] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    readLocalRoomMessages(safeRoom),
  );
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);
  const [moderationKey, setModerationKey] = useState("");
  const [moderationMode, setModerationMode] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState("");
  const deletedMessageIdsRef = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, author.trim() || "Fan");
    } catch {
      // Ignore storage errors
    }
  }, [author]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `eddysports:chat:${safeRoom}`,
        JSON.stringify(messages.slice(-80)),
      );
    } catch {
      // Ignore storage errors
    }
  }, [safeRoom, messages]);

  useEffect(() => {
    setMessages(readLocalRoomMessages(safeRoom));
    setModerationKey("");
    setModerationMode(false);
    setDeletingId(null);
    setChatNotice("");
    deletedMessageIdsRef.current.clear();
    const controller = new AbortController();

    const sync = () => {
      fetchChatMessages(safeRoom, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted && res) {
            const serverMessages = res.messages.filter((message) =>
              !deletedMessageIdsRef.current.has(message.id),
            );
            setMessages((prev) => {
              const pendingLocal = prev.filter((message) => message.id.startsWith("local-"));
              return mergeChatLists(serverMessages, pendingLocal);
            });
          }
        })
        .catch(() => {});
    };

    sync();
    const timer = setInterval(sync, CHAT_POLL_MS);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(`eddysports-chat-${safeRoom}`);
      channel.onmessage = (event: MessageEvent<ChatMessage>) => {
        if (event.data?.id && !deletedMessageIdsRef.current.has(event.data.id)) {
          setMessages((prev) => mergeChatLists(prev, [event.data]));
        }
      };
    }

    return () => {
      controller.abort();
      clearInterval(timer);
      channel?.close();
    };
  }, [safeRoom]);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const sendText = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    if (clean.toLowerCase() === MODERATION_TRIGGER) {
      setModerationKey(MODERATION_TRIGGER);
      setModerationMode(true);
      setChatNotice("Moderator controls are on for this chat session.");
      setDraft("");
      setShowEmojis(false);
      return;
    }
    if (containsChatLink(clean)) {
      setDraft("");
      setShowEmojis(false);
      setChatNotice("");
      return;
    }

    const senderName = author.trim().slice(0, 24) || "Fan";
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      room: safeRoom,
      author: senderName,
      text: clean,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => mergeChatLists(prev, [optimistic]));
    setDraft("");
    setShowEmojis(false);
    setSending(true);

    if (typeof BroadcastChannel !== "undefined") {
      try {
        const ch = new BroadcastChannel(`eddysports-chat-${safeRoom}`);
        ch.postMessage(optimistic);
        ch.close();
      } catch {
        // Ignore broadcast channel errors
      }
    }

    const serverRes = await postChatMessage(safeRoom, senderName, clean);
    if (serverRes) {
      setMessages(serverRes.messages.filter((message) =>
        !deletedMessageIdsRef.current.has(message.id),
      ));
    }
    setSending(false);
  };

  const removeComment = async (messageId: string) => {
    if (!moderationKey || deletingId) return;
    const removedMessage = messages.find((message) => message.id === messageId);
    deletedMessageIdsRef.current.add(messageId);
    setMessages((prev) => prev.filter((message) => message.id !== messageId));
    setDeletingId(messageId);
    setChatNotice("");
    const result = await deleteChatMessage(safeRoom, messageId, moderationKey);
    if ("error" in result) {
      deletedMessageIdsRef.current.delete(messageId);
      if (removedMessage) {
        setMessages((prev) => mergeChatLists(prev, [removedMessage]));
      }
      setChatNotice(result.error);
    } else {
      setMessages(result.payload.messages.filter((message) =>
        !deletedMessageIdsRef.current.has(message.id),
      ));
      setChatNotice("Comment deleted.");
    }
    setDeletingId(null);
  };

  const exitModerationMode = () => {
    setModerationMode(false);
    setModerationKey("");
    setChatNotice("");
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendText(draft);
  };

  const insertEmoji = (emoji: string) => {
    setDraft((prev) => {
      const next = `${prev}${emoji}`;
      return next.slice(0, 280);
    });
    inputRef.current?.focus();
  };

  return (
    <aside className="chat-panel" aria-label={`Live chat for ${matchLabel}`}>
      <div className="chat-panel__head">
        <div className="chat-panel__identity">
          <div className="chat-panel__title">
            <span className="chat-panel__icon" aria-hidden="true">⚽</span>
            <span>
              <strong>Match chat</strong>
              <span className="chat-panel__subtitle">{matchLabel}</span>
            </span>
          </div>
          <span className="chat-count" aria-label={`${messages.length} messages`}>
            {messages.length}
          </span>
        </div>
        <div className="chat-panel__tools">
          {editingName ? (
            <input
              type="text"
              className="chat-name-input"
              value={author}
              maxLength={24}
              aria-label="Your chat display name"
              autoFocus
              onChange={(e) => setAuthor(e.target.value)}
              onBlur={() => setEditingName(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") setEditingName(false);
              }}
            />
          ) : (
            <button
              type="button"
              className="chat-name-btn"
              onClick={() => setEditingName(true)}
              title="Change your display name"
            >
              {author || "Fan"} <span aria-hidden="true">✎</span>
            </button>
          )}
        </div>
      </div>

      <div className="chat-messages" ref={listRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-empty__icon" aria-hidden="true">✦</span>
            <strong>Start the conversation</strong>
            <p>Send the first reaction to {matchLabel}.</p>
          </div>
        ) : (
          messages.map((m) => {
            const isSelf = m.author.toLowerCase() === (author || "Fan").trim().toLowerCase();
            return (
              <div key={m.id} className={`chat-msg${isSelf ? " chat-msg--self" : ""}`}>
                <span className="chat-msg__avatar" aria-hidden="true">
                  {authorInitials(m.author)}
                </span>
                <div className="chat-msg__body">
                  <div className="chat-msg__meta">
                    <strong>{m.author}</strong>
                    <span>{formatTime(m.createdAt)}</span>
                  </div>
                  <p className="chat-msg__text">{m.text}</p>
                </div>
                {moderationMode && (
                  <button
                    type="button"
                    className="chat-msg__delete"
                    aria-label={`Delete comment from ${m.author}`}
                    title="Delete this comment"
                    disabled={deletingId !== null}
                    onClick={() => void removeComment(m.id)}
                  >
                    {deletingId === m.id ? "Deleting…" : "Delete"}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="chat-chants" role="group" aria-label="Quick reactions">
        {QUICK_CHANTS.map((chant) => (
          <button
            key={chant}
            type="button"
            className="chat-chant-btn"
            onClick={() => void sendText(chant)}
          >
            {chant}
          </button>
        ))}
      </div>

      {showEmojis && (
        <div className="chat-emoji-tray" role="group" aria-label="Emoji picker">
          {EMOJI_PALETTE.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="chat-emoji-btn"
              onClick={() => insertEmoji(emoji)}
              aria-label={`Insert ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {moderationMode && (
        <div className="chat-moderation-bar">
          <span>Moderator mode is on</span>
          <button type="button" onClick={exitModerationMode}>Exit</button>
        </div>
      )}
      {chatNotice && <p className="chat-notice" role="status">{chatNotice}</p>}

      <form className="chat-form" onSubmit={onSubmit}>
        <button
          type="button"
          className={`chat-emoji-toggle${showEmojis ? " is-active" : ""}`}
          aria-expanded={showEmojis}
          aria-label="Toggle emoji picker"
          title="Emojis"
          onClick={() => setShowEmojis((v) => !v)}
        >
          😊
        </button>
        <label className="sr-only" htmlFor={`chat-input-${safeRoom}`}>
          Send a chat message
        </label>
        <input
          ref={inputRef}
          id={`chat-input-${safeRoom}`}
          type="text"
          className="chat-input"
          placeholder="Write a message…"
          maxLength={280}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (chatNotice) setChatNotice("");
          }}
        />
        <button
          type="submit"
          className="btn btn--sm"
          disabled={!draft.trim() || sending}
        >
          Send
        </button>
      </form>
    </aside>
  );
}
