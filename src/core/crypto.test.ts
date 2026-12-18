import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEphemeralSessionCrypto,
  decryptBytes,
  decryptText,
  deriveSessionKeys,
  destroySessionCrypto,
  encryptBytes,
  encryptText,
  rotateSessionKeys,
} from './crypto';

test('ECDH key exchange derives matching SAS and encrypts/decrypts across peers', async () => {
  const roomId = 'room-test-1';
  const alice = await createEphemeralSessionCrypto(roomId);
  const bob = await createEphemeralSessionCrypto(roomId);

  await deriveSessionKeys(alice, bob.localPublicJwk);
  await deriveSessionKeys(bob, alice.localPublicJwk);

  assert.equal(alice.safetyNumber, bob.safetyNumber);
  assert.equal(alice.fingerprint, bob.fingerprint);
  assert.ok(alice.safetyNumber.length >= 24);

  const env1 = await encryptText(alice, 'text', 'Hello from Dhaka');
  const env2 = await encryptText(alice, 'text', 'Hello from Dhaka');
  assert.notEqual(env1.iv, env2.iv, 'Unique IV must be generated per encryption');

  const plain = await decryptText(bob, 'text', env1);
  assert.equal(plain, 'Hello from Dhaka');
});

test('Key separation prevents decrypting text ciphertext with media or game keys', async () => {
  const roomId = 'room-test-sep';
  const alice = await createEphemeralSessionCrypto(roomId);
  const bob = await createEphemeralSessionCrypto(roomId);
  await deriveSessionKeys(alice, bob.localPublicJwk);
  await deriveSessionKeys(bob, alice.localPublicJwk);

  const env = await encryptText(alice, 'text', 'Secret message');
  await assert.rejects(async () => {
    await decryptText(bob, 'game', env);
  });

  const mediaEnv = await encryptBytes(alice, 'media', new Uint8Array([1, 2, 3, 4]));
  await assert.rejects(async () => {
    await decryptBytes(bob, 'text', mediaEnv);
  });
});

test('Tampered ciphertext or invalid key is rejected and destruction blocks further use', async () => {
  const roomId = 'room-test-tamper';
  const alice = await createEphemeralSessionCrypto(roomId);
  const bob = await createEphemeralSessionCrypto(roomId);
  const mallory = await createEphemeralSessionCrypto(roomId);

  await deriveSessionKeys(alice, bob.localPublicJwk);
  await deriveSessionKeys(bob, alice.localPublicJwk);
  await deriveSessionKeys(mallory, bob.localPublicJwk);

  const env = await encryptText(alice, 'text', 'Verify integrity');
  await assert.rejects(async () => {
    await decryptText(mallory, 'text', env);
  });

  const tampered = { ...env, ciphertext: env.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(async () => {
    await decryptText(bob, 'text', tampered);
  });

  await rotateSessionKeys(alice);
  await rotateSessionKeys(bob);
  assert.equal(alice.epoch, 2);
  const rotatedEnv = await encryptText(alice, 'text', 'Epoch 2');
  assert.equal(await decryptText(bob, 'text', rotatedEnv), 'Epoch 2');

  destroySessionCrypto(alice);
  assert.equal(alice.destroyed, true);
  await assert.rejects(async () => {
    await encryptText(alice, 'text', 'Should fail');
  });
});
