import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MediaChunkAssembler,
  detectFileSignature,
  splitIntoChunks,
  validateMediaBytes,
} from './media';

test('validateMediaBytes accepts valid PNG/JPEG/MP4 magic bytes and rejects disguised HTML/SVG/EXE', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const okPng = validateMediaBytes('photo.png', 'image/png', pngBytes, 'photo');
  assert.equal(okPng.valid, true);
  assert.equal(okPng.detectedMime, 'image/png');

  const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
  const badSvg = validateMediaBytes('evil.png', 'image/png', svgBytes, 'photo');
  assert.equal(badSvg.valid, false);

  const exeFake = validateMediaBytes('payload.exe', 'image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), 'photo');
  assert.equal(exeFake.valid, false);

  const mp4Bytes = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
  assert.equal(detectFileSignature(mp4Bytes)?.mime, 'video/mp4');
});

test('splitIntoChunks and MediaChunkAssembler reassemble payload deterministically', () => {
  const original = new Uint8Array(40_000);
  for (let i = 0; i < original.length; i++) original[i] = i % 251;

  const chunks = splitIntoChunks(original, 16_384);
  assert.equal(chunks.length, 3);

  const assembler = new MediaChunkAssembler();
  assembler.init('t1', chunks.length);
  const r1 = assembler.push('t1', 0, chunks[0]);
  assert.equal(r1.complete, false);
  const r2 = assembler.push('t1', 1, chunks[1]);
  assert.equal(r2.complete, false);
  const r3 = assembler.push('t1', 2, chunks[2]);
  assert.equal(r3.complete, true);
  assert.deepEqual(r3.bytes, original);
});
