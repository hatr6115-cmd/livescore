const CHAT_LINK_PATTERN =
  /\b(?:https?|ftp|mailto|javascript|data):[^\s]*|\bwww\.[^\s]*|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b(?:[/:?#][^\s]*)?/i;

/** Blocks URL schemes, www addresses, and bare domain names in match chat. */
export function containsChatLink(text: string): boolean {
  return CHAT_LINK_PATTERN.test(text);
}
