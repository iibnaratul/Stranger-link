/**
 * Coordinates a volatile, memory-only ephemeral tab-group token across same-origin
 * browser tabs using BroadcastChannel.
 *
 * Privacy guarantees:
 * - Zero cookies.
 * - Zero localStorage / sessionStorage / IndexedDB.
 * - Zero IP or device fingerprinting.
 * - Token exists solely in browser RAM and vanishes once all tabs close.
 */

const CHANNEL_NAME = 'strangerlink_ephemeral_presence_v1';

function generateVolatileToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class VolatileTabPresenceCoordinator {
  private token: string;
  private channel: BroadcastChannel | null = null;
  private disposed = false;
  private onTokenChange?: (token: string) => void;

  constructor(onTokenChange?: (token: string) => void) {
    this.token = generateVolatileToken();
    this.onTokenChange = onTokenChange;
  }

  private adoptToken(candidate: string): void {
    if (candidate.length >= 16 && candidate < this.token) {
      this.token = candidate;
      this.onTokenChange?.(this.token);
    }
  }

  /**
   * Queries any already-open tab in the same browser context over BroadcastChannel
   * so multiple tabs converge deterministically on one volatile presence token
   * without using persistent storage.
   */
  async resolveToken(): Promise<string> {
    if (typeof BroadcastChannel === 'undefined') {
      return this.token;
    }

    if (!this.channel) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (ev) => {
        const msg = ev.data as { type?: string; token?: string } | null;
        if (!msg || this.disposed) return;

        if (msg.type === 'who_has_token') {
          if (typeof msg.token === 'string' && msg.token.length >= 16) {
            if (msg.token < this.token) {
              this.adoptToken(msg.token);
            }
          }
          // Always reply with our current (converged) token so the requester adopts it if smaller.
          this.channel?.postMessage({ type: 'active_token', token: this.token });
        } else if (msg.type === 'active_token' && typeof msg.token === 'string' && msg.token.length >= 16) {
          if (msg.token < this.token) {
            this.adoptToken(msg.token);
          } else if (msg.token > this.token) {
            // Inform the other tab of our smaller token so both converge identically.
            this.channel?.postMessage({ type: 'active_token', token: this.token });
          }
        }
      };
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(this.token);
        }
      };

      const timer = setTimeout(finish, 120);

      const handleReply = (ev: MessageEvent) => {
        const msg = ev.data as { type?: string; token?: string } | null;
        if (msg?.type === 'active_token' && typeof msg.token === 'string' && msg.token.length >= 16) {
          if (msg.token < this.token) {
            this.adoptToken(msg.token);
          }
          finish();
        }
      };

      this.channel?.addEventListener('message', handleReply, { once: true });
      this.channel?.postMessage({ type: 'who_has_token', token: this.token });
    });
  }

  getToken(): string {
    return this.token;
  }

  /**
   * Rotates to a fresh volatile token (used on Panic Exit to unlink from prior session context).
   */
  rotateToken(): string {
    this.token = generateVolatileToken();
    return this.token;
  }

  dispose(): void {
    this.disposed = true;
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}
