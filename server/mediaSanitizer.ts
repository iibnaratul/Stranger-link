import crypto from 'node:crypto';
import { FEED_MAX_IMAGE_BYTES } from '../src/core/feed';

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const MIME_EXT: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const POLYGLOT_MARKERS = [
  Buffer.from('<?php', 'ascii'),
  Buffer.from('<script', 'ascii'),
  Buffer.from('<svg', 'ascii'),
  Buffer.from('#!/bin/', 'ascii'),
  Buffer.from('<html>', 'ascii'),
];

function containsPolyglotSignature(buf: Buffer): boolean {
  const lower = Buffer.from(buf.toString('latin1').toLowerCase(), 'latin1');
  return POLYGLOT_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Strips JPEG metadata segments (APP1-APP15 including EXIF/XMP/IPTC/ICC and COM)
 * and rejects files with trailing polyglot bytes past EOI (FF D9).
 */
function sanitizeJpeg(buf: Buffer): Buffer | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let pos = 2;
  let sawSos = false;

  while (pos < buf.length - 1) {
    if (buf[pos] !== 0xff) return null;
    // Skip padding 0xFF fill bytes
    while (pos < buf.length && buf[pos] === 0xff) pos += 1;
    if (pos >= buf.length) return null;
    const marker = buf[pos];
    pos += 1;

    // Standalone EOI
    if (marker === 0xd9) {
      parts.push(Buffer.from([0xff, 0xd9]));
      // Reject trailing polyglot payloads after EOI
      if (pos !== buf.length) return null;
      return sawSos ? Buffer.concat(parts) : null;
    }

    // Start of Scan: copy entropy-coded data up to EOI
    if (marker === 0xda) {
      if (pos + 2 > buf.length) return null;
      const segLen = buf.readUInt16BE(pos);
      if (segLen < 2 || pos + segLen > buf.length) return null;
      sawSos = true;
      const eoiIdx = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (eoiIdx === -1 || eoiIdx < pos + segLen) return null;
      // Reject trailing data appended after EOI
      if (eoiIdx + 2 !== buf.length) return null;
      parts.push(Buffer.from([0xff, 0xda]));
      parts.push(buf.subarray(pos, buf.length));
      return Buffer.concat(parts);
    }

    // Markers without length payload (TEM / RST0-RST7)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (pos + 2 > buf.length) return null;
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) return null;

    // Drop APP1-APP15 (0xE1..0xEF) and COM (0xFE) metadata segments
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      parts.push(Buffer.from([0xff, marker]));
      parts.push(buf.subarray(pos, pos + segLen));
    }
    pos += segLen;
  }

  return null;
}

const PNG_CRITICAL_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS']);

/**
 * Strips all non-essential PNG metadata chunks (tEXt, zTXt, iTXt, eXIf, tIME, pHYs, iCCP, etc.)
 * and rejects trailing polyglot payloads after IEND.
 */
function sanitizePng(buf: Buffer): Buffer | null {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) return null;

  const parts: Buffer[] = [buf.subarray(0, 8)];
  let pos = 8;
  let sawIhdr = false;
  let sawIend = false;

  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const chunkEnd = pos + 12 + length;
    if (chunkEnd > buf.length) return null;

    if (type === 'IHDR') {
      if (pos !== 8 || length !== 13) return null;
      sawIhdr = true;
    }
    if (PNG_CRITICAL_KEEP.has(type)) {
      parts.push(buf.subarray(pos, chunkEnd));
    }
    pos = chunkEnd;
    if (type === 'IEND') {
      if (length !== 0) return null;
      sawIend = true;
      break;
    }
  }

  // Reject truncated files or trailing polyglot bytes after IEND
  if (!sawIhdr || !sawIend || pos !== buf.length) return null;
  return Buffer.concat(parts);
}

/**
 * Strips EXIF / XMP metadata chunks from WebP RIFF container and updates file size header.
 * Rejects mismatched lengths or trailing polyglot bytes.
 */
function sanitizeWebp(buf: Buffer): Buffer | null {
  if (
    buf.length < 20 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return null;
  }
  const declaredSize = buf.readUInt32LE(4) + 8;
  if (declaredSize !== buf.length) return null;

  const keptChunks: Buffer[] = [];
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const fourCc = buf.subarray(pos, pos + 4).toString('ascii');
    const chunkLen = buf.readUInt32LE(pos + 4);
    const paddedLen = chunkLen + (chunkLen % 2);
    const chunkEnd = pos + 8 + paddedLen;
    if (chunkEnd > buf.length) return null;

    if (fourCc !== 'EXIF' && fourCc !== 'XMP ' && fourCc !== 'ICCP') {
      keptChunks.push(buf.subarray(pos, chunkEnd));
    }
    pos = chunkEnd;
  }
  if (pos !== buf.length || keptChunks.length === 0) return null;

  const payload = Buffer.concat(keptChunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + payload.length, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, payload]);
}

export interface SanitizedImageResult {
  ok: boolean;
  mime?: AllowedImageMime;
  ext?: string;
  buffer?: Buffer;
  error?: string;
}

/**
 * Validates MIME allowlist, size <= 1 MB, binary magic bytes, rejects polyglots,
 * and strips container metadata server-side.
 */
export function sanitizeUploadedImageDataUrl(raw: unknown): SanitizedImageResult {
  if (raw === undefined || raw === null || raw === '') return { ok: true };
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid image payload.' };
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: 'Only JPG, PNG, or WebP images are accepted.' };
  }
  const mime = match[1] as AllowedImageMime;
  let buf: Buffer;
  try {
    buf = Buffer.from(match[2], 'base64');
  } catch {
    return { ok: false, error: 'Corrupted image encoding.' };
  }
  if (buf.length < 12 || buf.length > FEED_MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image must be 1 MB or smaller.' };
  }

  let clean: Buffer | null = null;
  if (mime === 'image/jpeg') {
    clean = sanitizeJpeg(buf);
  } else if (mime === 'image/png') {
    clean = sanitizePng(buf);
  } else if (mime === 'image/webp') {
    clean = sanitizeWebp(buf);
  }

  if (!clean) {
    return { ok: false, error: 'Image structure invalid or metadata/polyglot rejected.' };
  }
  if (containsPolyglotSignature(clean)) {
    return { ok: false, error: 'Suspicious embedded content rejected.' };
  }

  return {
    ok: true,
    mime,
    ext: MIME_EXT[mime],
    buffer: clean,
  };
}

export interface StoredMediaEntry {
  filename: string;
  mime: AllowedImageMime;
  buffer: Buffer;
  expiresAt: number;
}

/**
 * Isolated ephemeral in-memory media store.
 * Assigns unguessable random filenames and serves strictly from /api/media/:filename
 * with nosniff + sandbox CSP headers.
 */
export class IsolatedMediaStore {
  private entries = new Map<string, StoredMediaEntry>();

  store(mime: AllowedImageMime, ext: string, buffer: Buffer, ttlMs: number, now = Date.now()): string {
    const filename = `m_${crypto.randomBytes(16).toString('hex')}.${ext}`;
    this.entries.set(filename, {
      filename,
      mime,
      buffer,
      expiresAt: now + ttlMs,
    });
    return filename;
  }

  get(filename: string, now = Date.now()): StoredMediaEntry | null {
    if (!/^m_[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(filename)) return null;
    const entry = this.entries.get(filename);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      this.entries.delete(filename);
      return null;
    }
    return entry;
  }

  delete(filename: string): void {
    this.entries.delete(filename);
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [k, v] of this.entries.entries()) {
      if (now >= v.expiresAt) {
        this.entries.delete(k);
        removed += 1;
      }
    }
    return removed;
  }
}
