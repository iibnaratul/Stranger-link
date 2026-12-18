const subtle = globalThis.crypto.subtle;

export interface SessionCryptoContext {
  roomId: string;
  epoch: number;
  localKeyPair: CryptoKeyPair;
  localPublicJwk: JsonWebKey;
  peerPublicJwk: JsonWebKey | null;
  sharedSecretBits: ArrayBuffer | null;
  textKey: CryptoKey | null;
  mediaKey: CryptoKey | null;
  gameKey: CryptoKey | null;
  safetyNumber: string;
  fingerprint: string;
  destroyed: boolean;
}

export interface EncryptedEnvelope {
  iv: string; // base64 12-byte nonce
  ciphertext: string; // base64 AES-256-GCM ciphertext + tag
  epoch: number;
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(str: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(str, 'base64'));
  }
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function createEphemeralSessionCrypto(roomId: string): Promise<SessionCryptoContext> {
  const keyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const localPublicJwk = await subtle.exportKey('jwk', keyPair.publicKey);
  return {
    roomId,
    epoch: 1,
    localKeyPair: keyPair,
    localPublicJwk,
    peerPublicJwk: null,
    sharedSecretBits: null,
    textKey: null,
    mediaKey: null,
    gameKey: null,
    safetyNumber: '',
    fingerprint: '',
    destroyed: false,
  };
}

async function deriveAesKeyFromSecret(
  hkdfBaseKey: CryptoKey,
  salt: Uint8Array,
  infoLabel: string,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(enc.encode(infoLabel)),
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function deriveSessionKeys(
  ctx: SessionCryptoContext,
  peerPublicJwk: JsonWebKey,
  epoch = 1,
): Promise<SessionCryptoContext> {
  if (ctx.destroyed) {
    throw new Error('Cannot derive keys on destroyed crypto context');
  }
  const peerKey = await subtle.importKey(
    'jwk',
    peerPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );

  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: peerKey },
    ctx.localKeyPair.privateKey,
    256,
  );

  const hkdfBaseKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey', 'deriveBits']);

  // Canonical transcript salt ensures both peers compute identical SAS & derived keys
  const keyA = JSON.stringify({ x: ctx.localPublicJwk.x, y: ctx.localPublicJwk.y });
  const keyB = JSON.stringify({ x: peerPublicJwk.x, y: peerPublicJwk.y });
  const sortedKeys = [keyA, keyB].sort().join('|');
  const enc = new TextEncoder();
  const transcriptBytes = enc.encode(`${ctx.roomId}|${sortedKeys}`);
  const saltDigest = new Uint8Array(await subtle.digest('SHA-256', toArrayBuffer(transcriptBytes)));

  const [textKey, mediaKey, gameKey, sasBits] = await Promise.all([
    deriveAesKeyFromSecret(hkdfBaseKey, saltDigest, `strangerlink:text:v1:epoch:${epoch}`),
    deriveAesKeyFromSecret(hkdfBaseKey, saltDigest, `strangerlink:media:v1:epoch:${epoch}`),
    deriveAesKeyFromSecret(hkdfBaseKey, saltDigest, `strangerlink:game:v1:epoch:${epoch}`),
    subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(saltDigest),
        info: toArrayBuffer(enc.encode('strangerlink:sas:v1')),
      },
      hkdfBaseKey,
      128,
    ),
  ]);

  const sasBytes = new Uint8Array(sasBits);
  const digits: string[] = [];
  for (let i = 0; i < 6; i++) {
    const val = ((sasBytes[i * 2] << 8) | sasBytes[i * 2 + 1]) % 10000;
    digits.push(String(val).padStart(4, '0'));
  }
  const safetyNumber = digits.join(' ');
  const fingerprint = Array.from(sasBytes.slice(0, 8), (b) => b.toString(16).padStart(2, '0'))
    .join(':')
    .toUpperCase();

  ctx.peerPublicJwk = peerPublicJwk;
  ctx.sharedSecretBits = sharedBits;
  ctx.epoch = epoch;
  ctx.textKey = textKey;
  ctx.mediaKey = mediaKey;
  ctx.gameKey = gameKey;
  ctx.safetyNumber = safetyNumber;
  ctx.fingerprint = fingerprint;
  return ctx;
}

export async function rotateSessionKeys(ctx: SessionCryptoContext): Promise<SessionCryptoContext> {
  if (!ctx.peerPublicJwk || ctx.destroyed) {
    throw new Error('Peer key missing or context destroyed');
  }
  return deriveSessionKeys(ctx, ctx.peerPublicJwk, ctx.epoch + 1);
}

function getChannelKey(ctx: SessionCryptoContext, channel: 'text' | 'media' | 'game'): CryptoKey {
  if (ctx.destroyed) throw new Error('Session crypto context has been destroyed');
  const key = channel === 'text' ? ctx.textKey : channel === 'media' ? ctx.mediaKey : ctx.gameKey;
  if (!key) throw new Error(`Key not ready for channel: ${channel}`);
  return key;
}

export async function encryptBytes(
  ctx: SessionCryptoContext,
  channel: 'text' | 'media' | 'game',
  plaintext: Uint8Array,
): Promise<EncryptedEnvelope> {
  const key = getChannelKey(ctx, channel);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const aad = new TextEncoder().encode(`${ctx.roomId}:${channel}:${ctx.epoch}`);

  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    key,
    toArrayBuffer(plaintext),
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipherBuffer)),
    epoch: ctx.epoch,
  };
}

export async function decryptBytes(
  ctx: SessionCryptoContext,
  channel: 'text' | 'media' | 'game',
  envelope: EncryptedEnvelope,
): Promise<Uint8Array> {
  const key = getChannelKey(ctx, channel);
  if (
    !envelope ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.ciphertext !== 'string' ||
    typeof envelope.epoch !== 'number' ||
    !Number.isInteger(envelope.epoch) ||
    envelope.epoch < 1
  ) {
    throw new Error('Malformed encrypted envelope');
  }
  const iv = fromBase64(envelope.iv);
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM nonce length');
  }
  const cipherBytes = fromBase64(envelope.ciphertext);
  if (cipherBytes.byteLength < 16) {
    throw new Error('Ciphertext shorter than authentication tag');
  }
  const aad = new TextEncoder().encode(`${ctx.roomId}:${channel}:${envelope.epoch}`);

  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    key,
    toArrayBuffer(cipherBytes),
  );

  return new Uint8Array(plainBuffer);
}

export async function encryptText(
  ctx: SessionCryptoContext,
  channel: 'text' | 'game',
  plaintext: string,
): Promise<EncryptedEnvelope> {
  const bytes = new TextEncoder().encode(plaintext);
  return encryptBytes(ctx, channel, bytes);
}

export async function decryptText(
  ctx: SessionCryptoContext,
  channel: 'text' | 'game',
  envelope: EncryptedEnvelope,
): Promise<string> {
  const bytes = await decryptBytes(ctx, channel, envelope);
  return new TextDecoder().decode(bytes);
}

export function destroySessionCrypto(ctx: SessionCryptoContext | null): void {
  if (!ctx) return;
  if (ctx.sharedSecretBits) {
    new Uint8Array(ctx.sharedSecretBits).fill(0);
    ctx.sharedSecretBits = null;
  }
  ctx.textKey = null;
  ctx.mediaKey = null;
  ctx.gameKey = null;
  ctx.peerPublicJwk = null;
  ctx.safetyNumber = '';
  ctx.fingerprint = '';
  ctx.destroyed = true;
}
