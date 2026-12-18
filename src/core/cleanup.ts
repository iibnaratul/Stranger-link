import { destroySessionCrypto, type SessionCryptoContext } from './crypto';
import type { EphemeralObjectUrlRegistry, MediaChunkAssembler } from './media';
import type { SpamTracker } from './moderation';

export interface CleanupTargets {
  crypto: SessionCryptoContext | null;
  urlRegistry: EphemeralObjectUrlRegistry;
  chunkAssembler: MediaChunkAssembler;
  spamTracker: SpamTracker;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  closePeerConnection: () => void;
  clearVolatileState: () => void;
}

export class PrivacyCleanupManager {
  executeDeterministicCleanup(targets: CleanupTargets): void {
    try {
      targets.closePeerConnection();
    } catch {
      // ignore teardown errors
    }

    stopMediaStream(targets.localStream);
    stopMediaStream(targets.remoteStream);

    targets.chunkAssembler.clearAll();
    targets.urlRegistry.revokeAll();
    targets.spamTracker.clear();
    destroySessionCrypto(targets.crypto);
    targets.clearVolatileState();
  }
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}
