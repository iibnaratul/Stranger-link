/**
 * Lightweight client-side SHA-256 Proof-of-Work solver.
 * Never invoked for normal users; runs automatically only when the server
 * returns HTTP 428 with a PowChallenge after an abuse threshold trips.
 */
export interface ClientPowChallenge {
  id: string;
  nonce: string;
  difficulty: number;
  expiresAt: number;
  scope: 'post' | 'report';
}

function bufToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function solvePowChallenge(
  challenge: ClientPowChallenge,
  maxIterations = 120_000,
): Promise<string | null> {
  if (!challenge || !challenge.nonce || challenge.difficulty < 1 || challenge.difficulty > 5) {
    return null;
  }
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return null;
  }
  const encoder = new TextEncoder();
  const prefix = '0'.repeat(challenge.difficulty);
  for (let i = 0; i < maxIterations; i += 1) {
    const candidate = i.toString(36);
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      encoder.encode(`${challenge.nonce}:${candidate}`),
    );
    if (bufToHex(digest).startsWith(prefix)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Helper to fetch JSON endpoints with automatic, invisible PoW retry on HTTP 428.
 */
export async function fetchWithOptionalPow(
  url: string,
  init: RequestInit,
  bodyObj: Record<string, unknown>,
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    body: JSON.stringify(bodyObj),
  });
  if (res.status !== 428) return res;

  let payload: { powChallenge?: ClientPowChallenge } = {};
  try {
    payload = (await res.clone().json()) as { powChallenge?: ClientPowChallenge };
  } catch {
    return res;
  }
  if (!payload.powChallenge) return res;

  const solution = await solvePowChallenge(payload.powChallenge);
  if (!solution) return res;

  return fetch(url, {
    ...init,
    body: JSON.stringify({
      ...bodyObj,
      powChallengeId: payload.powChallenge.id,
      powSolution: solution,
    }),
  });
}
