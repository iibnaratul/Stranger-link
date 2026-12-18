export type ValidatedMediaKind = 'photo' | 'video' | 'voice';

export interface FileValidationResult {
  valid: boolean;
  detectedMime?: string;
  kind?: ValidatedMediaKind;
  error?: string;
}

const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB compressed ceiling
const MAX_VIDEO_BYTES = 6 * 1024 * 1024; // 6 MB short clip ceiling
const MAX_VOICE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB voice note ceiling

export const CHUNK_SIZE_BYTES = 16 * 1024; // 16 KB DataChannel-safe chunk

const DANGEROUS_EXTENSIONS = [
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.php',
  '.apk',
  '.jar',
  '.msi',
  '.dll',
];

export function detectFileSignature(bytes: Uint8Array): { mime: string; kind: ValidatedMediaKind } | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mime: 'image/png', kind: 'photo' };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', kind: 'photo' };
  }

  // GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { mime: 'image/gif', kind: 'photo' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', kind: 'photo' };
  }

  // WAV: RIFF....WAVE
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return { mime: 'audio/wav', kind: 'voice' };
  }

  // OGG: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { mime: 'audio/ogg', kind: 'voice' };
  }

  // WebM / Matroska: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mime: 'video/webm', kind: 'video' };
  }

  // MP4 / QuickTime ftyp box at offset 4
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return { mime: 'video/mp4', kind: 'video' };
  }

  return null;
}

export function validateMediaBytes(
  fileName: string,
  claimedMime: string,
  bytes: Uint8Array,
  expectedKind?: ValidatedMediaKind,
): FileValidationResult {
  const lowerName = (fileName || '').toLowerCase();
  if (DANGEROUS_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return { valid: false, error: 'Dangerous file extension rejected.' };
  }

  // Block SVG/HTML text payloads masquerading as media
  const headText = new TextDecoder().decode(bytes.slice(0, 128)).trim().toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<!doctype') || headText.startsWith('<html') || headText.startsWith('<script')) {
    return { valid: false, error: 'Executable or markup payload rejected.' };
  }

  const sig = detectFileSignature(bytes);
  if (!sig) {
    return { valid: false, error: 'Unsupported or unrecognized file signature.' };
  }

  // Allow audio/webm recorded by MediaRecorder (WebM container) as voice when expectedKind === 'voice'
  const effectiveKind: ValidatedMediaKind =
    expectedKind === 'voice' && (sig.mime === 'video/webm' || sig.mime === 'video/mp4')
      ? 'voice'
      : sig.kind;

  if (expectedKind && effectiveKind !== expectedKind) {
    return { valid: false, error: `Expected ${expectedKind} content, got ${effectiveKind}.` };
  }

  const effectiveMime =
    effectiveKind === 'voice' && sig.mime === 'video/webm'
      ? 'audio/webm'
      : effectiveKind === 'voice' && sig.mime === 'video/mp4'
        ? 'audio/mp4'
        : claimedMime && claimedMime.startsWith(effectiveKind === 'photo' ? 'image/' : effectiveKind === 'video' ? 'video/' : 'audio/')
          ? claimedMime
          : sig.mime;

  const limit =
    effectiveKind === 'photo'
      ? MAX_PHOTO_BYTES
      : effectiveKind === 'video'
        ? MAX_VIDEO_BYTES
        : MAX_VOICE_BYTES;

  if (bytes.byteLength > limit) {
    return {
      valid: false,
      error: `File exceeds temporary transfer limit (${Math.round(limit / (1024 * 1024) * 10) / 10} MB).`,
    };
  }

  return { valid: true, detectedMime: effectiveMime, kind: effectiveKind };
}

export function splitIntoChunks(bytes: Uint8Array, chunkSize = CHUNK_SIZE_BYTES): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(bytes.slice(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return chunks;
}

export class MediaChunkAssembler {
  private buffers = new Map<string, { chunks: Array<Uint8Array | undefined>; received: number; total: number }>();

  init(transferId: string, totalChunks: number): void {
    this.buffers.set(transferId, {
      chunks: new Array(totalChunks),
      received: 0,
      total: totalChunks,
    });
  }

  push(transferId: string, index: number, chunk: Uint8Array): { progress: number; complete: boolean; bytes?: Uint8Array } {
    const entry = this.buffers.get(transferId);
    if (!entry || index < 0 || index >= entry.total) {
      return { progress: 0, complete: false };
    }
    if (!entry.chunks[index]) {
      entry.chunks[index] = chunk;
      entry.received += 1;
    }
    const progress = entry.total > 0 ? entry.received / entry.total : 1;
    if (entry.received < entry.total) {
      return { progress, complete: false };
    }

    let totalLen = 0;
    for (const c of entry.chunks) {
      if (c) totalLen += c.byteLength;
    }
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of entry.chunks) {
      if (c) {
        out.set(c, offset);
        offset += c.byteLength;
        c.fill(0);
      }
    }
    this.buffers.delete(transferId);
    return { progress: 1, complete: true, bytes: out };
  }

  cancel(transferId: string): void {
    const entry = this.buffers.get(transferId);
    if (entry) {
      for (const c of entry.chunks) {
        c?.fill(0);
      }
      this.buffers.delete(transferId);
    }
  }

  clearAll(): void {
    for (const id of this.buffers.keys()) {
      this.cancel(id);
    }
  }
}

export class EphemeralObjectUrlRegistry {
  private urls = new Set<string>();

  createUrl(bytes: Uint8Array, mimeType: string): string {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    this.urls.add(url);
    return url;
  }

  revoke(url?: string): void {
    if (!url) return;
    if (this.urls.has(url)) {
      URL.revokeObjectURL(url);
      this.urls.delete(url);
    }
  }

  revokeAll(): void {
    for (const url of this.urls) {
      URL.revokeObjectURL(url);
    }
    this.urls.clear();
  }
}

export async function compressImageFile(
  file: File,
  lowBandwidthMode: boolean,
): Promise<{ bytes: Uint8Array; mimeType: string; width: number; height: number }> {
  const maxDim = lowBandwidthMode ? 720 : 1280;
  const quality = lowBandwidthMode ? 0.62 : 0.82;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D unavailable for image compression');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const outMime = 'image/webp';
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else {
          canvas.toBlob(
            (jb) => (jb ? resolve(jb) : reject(new Error('Image compression failed'))),
            'image/jpeg',
            quality,
          );
        }
      },
      outMime,
      quality,
    );
  });

  const buf = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(buf),
    mimeType: blob.type || 'image/jpeg',
    width,
    height,
  };
}

export function detectSupportedAudioMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

export function detectSupportedVideoMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}
