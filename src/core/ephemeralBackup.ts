/**
 * Strictly tab-scoped, 2-minute TTL ephemeral chat backup for accidental refreshes.
 * - Stored only in sessionStorage (never localStorage or server).
 * - Automatically expires after 120 seconds.
 * - Immediately wiped on End, Next, Block, or Panic Exit.
 * - Media blobs are never serialized.
 */

import type { EphemeralMessage } from './types';

export const CHAT_BACKUP_KEY = 'strangerlink_chat_backup_v1';
export const CHAT_BACKUP_TTL_MS = 2 * 60 * 1000; // 2 minutes

export interface EphemeralChatBackup {
  savedAt: number;
  expiresAt: number;
  roomId: string;
  peerAlias: string;
  messages: Array<{
    id: string;
    sender: 'self' | 'peer' | 'system';
    kind: 'text' | 'photo' | 'video' | 'voice' | 'game_event';
    text?: string;
    createdAt: number;
    replyPreview?: string;
  }>;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSessionStorage(override?: StorageLike): StorageLike | null {
  if (override) return override;
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveChatBackup(
  roomId: string,
  peerAlias: string,
  messages: EphemeralMessage[],
  now = Date.now(),
  storage?: StorageLike,
): void {
  const s = getSessionStorage(storage);
  if (!s || !roomId || messages.length === 0) return;

  const textOnly = messages
    .filter((m) => m.kind === 'text' && m.text)
    .slice(-40)
    .map((m) => ({
      id: m.id,
      sender: m.sender,
      kind: m.kind,
      text: m.text,
      createdAt: m.createdAt,
      replyPreview: m.replyPreview,
    }));

  if (textOnly.length === 0) return;

  const payload: EphemeralChatBackup = {
    savedAt: now,
    expiresAt: now + CHAT_BACKUP_TTL_MS,
    roomId,
    peerAlias,
    messages: textOnly,
  };
  try {
    s.setItem(CHAT_BACKUP_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues in private browsing
  }
}

export function restoreChatBackup(
  now = Date.now(),
  storage?: StorageLike,
): EphemeralChatBackup | null {
  const s = getSessionStorage(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(CHAT_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EphemeralChatBackup;
    if (!parsed || typeof parsed.expiresAt !== 'number' || now >= parsed.expiresAt) {
      s.removeItem(CHAT_BACKUP_KEY);
      return null;
    }
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      s.removeItem(CHAT_BACKUP_KEY);
      return null;
    }
    return parsed;
  } catch {
    try {
      s.removeItem(CHAT_BACKUP_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearChatBackup(storage?: StorageLike): void {
  const s = getSessionStorage(storage);
  if (!s) return;
  try {
    s.removeItem(CHAT_BACKUP_KEY);
  } catch {
    // ignore
  }
}
