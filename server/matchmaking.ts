import type {
  AgeBracket,
  MoodOption,
  PeerPublicSummary,
  UserPreferences,
} from '../src/core/types';

export interface QueuedParticipant {
  connectionId: string;
  clientToken: string;
  preferences: UserPreferences;
  blockedTokens: Set<string>;
  joinedAt: number;
}

export interface MatchResult {
  initiator: QueuedParticipant;
  responder: QueuedParticipant;
  score: number;
  reasons: string[];
}

const AGE_INDEX: Record<AgeBracket, number> = {
  '18-24': 0,
  '25-34': 1,
  '35-44': 2,
  '45+': 3,
};

const MOOD_AFFINITY: Record<MoodOption, MoodOption[]> = {
  Happy: ['Happy', 'Excited', 'Curious', 'Relaxed'],
  Sad: ['Thoughtful', 'Lonely', 'Relaxed', 'Sad'],
  Bored: ['Curious', 'Excited', 'Bored', 'Happy'],
  Curious: ['Curious', 'Thoughtful', 'Excited', 'Happy'],
  Relaxed: ['Relaxed', 'Thoughtful', 'Happy', 'Curious'],
  Excited: ['Excited', 'Happy', 'Curious', 'Bored'],
  Thoughtful: ['Thoughtful', 'Curious', 'Relaxed', 'Sad'],
  Lonely: ['Lonely', 'Thoughtful', 'Relaxed', 'Sad'],
};

export function getRelaxationStage(waitMs: number): 0 | 1 | 2 | 3 {
  if (waitMs >= 20_000) return 3;
  if (waitMs >= 12_000) return 2;
  if (waitMs >= 8_000) return 1;
  return 0;
}

export function sanitizePreferences(raw: UserPreferences): UserPreferences | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.ageConfirmed18Plus !== true) return null;
  const validAges: AgeBracket[] = ['18-24', '25-34', '35-44', '45+'];
  if (!validAges.includes(raw.ageBracket)) return null;

  const interests = Array.isArray(raw.interests)
    ? raw.interests
        .filter((i): i is string => typeof i === 'string')
        .map((i) => i.trim().toLowerCase().slice(0, 24))
        .filter((i) => i.length > 0)
        .slice(0, 6)
    : [];

  return {
    ...raw,
    countryCode: typeof raw.countryCode === 'string' ? raw.countryCode.trim().toUpperCase().slice(0, 4) : '',
    region: typeof raw.region === 'string' ? raw.region.trim().slice(0, 32) : '',
    interests,
  };
}

export function computeCompatibility(
  a: QueuedParticipant,
  b: QueuedParticipant,
  now = Date.now(),
): { compatible: boolean; score: number; reasons: string[] } {
  if (a.connectionId === b.connectionId) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.clientToken === b.clientToken) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.blockedTokens.has(b.clientToken) || b.blockedTokens.has(a.clientToken)) {
    return { compatible: false, score: 0, reasons: [] };
  }

  const maxWaitMs = Math.max(now - a.joinedAt, now - b.joinedAt);
  const stage = getRelaxationStage(maxWaitMs);
  const reasons: string[] = [];
  let score = 0;

  // 1. Age compatibility (max 25 pts)
  const ageDiff = Math.abs(AGE_INDEX[a.preferences.ageBracket] - AGE_INDEX[b.preferences.ageBracket]);
  if (ageDiff === 0) {
    score += 25;
    reasons.push('Same age bracket');
  } else if (ageDiff === 1) {
    score += 17;
    reasons.push('Adjacent age bracket');
  } else if (stage >= 2 || a.preferences.matchingMode === 'random_global' || b.preferences.matchingMode === 'random_global') {
    score += 6;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }

  // 2. Shared language (max 25 pts)
  const langA = a.preferences.language;
  const langB = b.preferences.language;
  if (langA === langB) {
    score += 25;
    if (langA !== 'Any language') reasons.push(`Shared language: ${langA}`);
  } else if (langA === 'Any language' || langB === 'Any language') {
    score += 18;
    reasons.push('Flexible language preference');
  } else if (
    (langA === 'বাংলা' && langB === 'Banglish') ||
    (langA === 'Banglish' && langB === 'বাংলা')
  ) {
    score += 20;
    reasons.push('Compatible Bangla/Banglish');
  } else if (stage >= 2) {
    score += 5;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }

  // 3. Compatible mood (max 18 pts)
  if (a.preferences.mood === b.preferences.mood) {
    score += 18;
    reasons.push(`Matching mood: ${a.preferences.mood}`);
  } else if (
    MOOD_AFFINITY[a.preferences.mood]?.includes(b.preferences.mood) ||
    MOOD_AFFINITY[b.preferences.mood]?.includes(a.preferences.mood)
  ) {
    score += 12;
    reasons.push('Complementary mood');
  } else if (stage >= 1) {
    score += 5;
  }

  // 4. Conversation intention (max 16 pts)
  if (a.preferences.intention === b.preferences.intention) {
    score += 16;
    reasons.push(`Aligned goal: ${a.preferences.intention}`);
  } else if (
    (a.preferences.intention === 'Just listen' && b.preferences.intention === 'Share experiences') ||
    (b.preferences.intention === 'Just listen' && a.preferences.intention === 'Share experiences')
  ) {
    score += 16;
    reasons.push('Listener & sharer match');
  } else if (a.preferences.matchingMode === b.preferences.matchingMode) {
    score += 10;
  }

  // 5. Location preference (max 8 pts)
  const locMatch = checkLocationPreference(a.preferences, b.preferences, stage);
  if (!locMatch.ok) {
    return { compatible: false, score: 0, reasons: [] };
  }
  score += locMatch.points;
  if (locMatch.reason) reasons.push(locMatch.reason);

  // 6. Interests (strong priority: same-interest first, 8s fallback random)
  const sharedInterests = a.preferences.interests.filter((item) =>
    b.preferences.interests.includes(item),
  );
  if (sharedInterests.length > 0) {
    score += Math.min(24, sharedInterests.length * 8);
    reasons.push(`Shared interest: ${sharedInterests.slice(0, 3).join(', ')}`);
  }

  // Prefer same-interest first for 8 seconds before falling back to random
  if (
    a.preferences.matchingMode === 'same_interest' &&
    sharedInterests.length === 0 &&
    stage < 1
  ) {
    return { compatible: false, score: 0, reasons: [] };
  }

  const minThreshold = stage === 0 ? 45 : stage === 1 ? 30 : stage === 2 ? 10 : 1;
  if (score < minThreshold) {
    return { compatible: false, score, reasons };
  }

  return { compatible: true, score: Math.min(100, score), reasons };
}

function checkLocationPreference(
  a: UserPreferences,
  b: UserPreferences,
  stage: 0 | 1 | 2 | 3,
): { ok: boolean; points: number; reason?: string } {
  const needsCountry = (p: UserPreferences) =>
    (p.locationMode === 'same_country' || p.locationMode === 'manual_country') && p.countryCode;
  const needsRegion = (p: UserPreferences) => p.locationMode === 'same_region' && p.region;

  if (needsCountry(a) || needsCountry(b)) {
    const codeA = a.countryCode;
    const codeB = b.countryCode;
    if (codeA && codeB && codeA === codeB) {
      return { ok: true, points: 8, reason: `Country match (${codeA})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }

  if (needsRegion(a) || needsRegion(b)) {
    if (a.region && b.region && a.region === b.region) {
      return { ok: true, points: 7, reason: `Region match (${a.region})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }

  return { ok: true, points: 6 };
}

export function buildPeerSummary(prefs: UserPreferences): PeerPublicSummary {
  const regionLabel =
    prefs.locationMode === 'anywhere'
      ? 'Global'
      : prefs.countryCode
        ? prefs.countryCode
        : prefs.region || 'Global';
  return {
    ageBracket: prefs.ageBracket,
    mood: prefs.mood,
    feeling: prefs.feeling,
    intention: prefs.intention,
    language: prefs.language,
    interests: prefs.interests.slice(0, 6),
    regionLabel,
  };
}

export class MatchmakingEngine {
  private queue: Map<string, QueuedParticipant> = new Map();
  private sessionBlocks: Map<string, Set<string>> = new Map();

  enqueue(participant: QueuedParticipant): void {
    const existingBlocks = this.sessionBlocks.get(participant.clientToken);
    if (existingBlocks) {
      for (const tok of existingBlocks) {
        participant.blockedTokens.add(tok);
      }
    }
    this.queue.set(participant.connectionId, participant);
  }

  dequeue(connectionId: string): boolean {
    return this.queue.delete(connectionId);
  }

  updateMode(connectionId: string, matchingMode: UserPreferences['matchingMode']): boolean {
    const item = this.queue.get(connectionId);
    if (!item) return false;
    item.preferences = { ...item.preferences, matchingMode };
    return true;
  }

  recordBlock(tokenA: string, tokenB: string): void {
    if (!tokenA || !tokenB || tokenA === tokenB) return;
    if (!this.sessionBlocks.has(tokenA)) this.sessionBlocks.set(tokenA, new Set());
    if (!this.sessionBlocks.has(tokenB)) this.sessionBlocks.set(tokenB, new Set());
    this.sessionBlocks.get(tokenA)!.add(tokenB);
    this.sessionBlocks.get(tokenB)!.add(tokenA);
  }

  getQueueSize(): number {
    return this.queue.size;
  }

  getQueueSnapshot(connectionId: string, now = Date.now()): {
    position: number;
    queueSize: number;
    waitMs: number;
    relaxationStage: 0 | 1 | 2 | 3;
    note: string;
  } | null {
    const item = this.queue.get(connectionId);
    if (!item) return null;
    const waitMs = Math.max(0, now - item.joinedAt);
    const relaxationStage = getRelaxationStage(waitMs);
    let position = 1;
    for (const other of this.queue.values()) {
      if (other.joinedAt < item.joinedAt) position++;
    }
    const notes: Record<0 | 1 | 2 | 3, string> = {
      0: 'Searching for high-compatibility match...',
      1: 'Expanding mood & interest compatibility...',
      2: 'Relaxing regional & language filters...',
      3: 'Matching with any available compatible peer...',
    };
    return {
      position,
      queueSize: this.queue.size,
      waitMs,
      relaxationStage,
      note: notes[relaxationStage],
    };
  }

  findMatches(now = Date.now()): MatchResult[] {
    const participants = Array.from(this.queue.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const matchedIds = new Set<string>();
    const results: MatchResult[] = [];

    for (let i = 0; i < participants.length; i++) {
      const a = participants[i];
      if (matchedIds.has(a.connectionId)) continue;

      let bestPartner: QueuedParticipant | null = null;
      let bestScore = -1;
      let bestReasons: string[] = [];

      for (let j = i + 1; j < participants.length; j++) {
        const b = participants[j];
        if (matchedIds.has(b.connectionId)) continue;
        const evalResult = computeCompatibility(a, b, now);
        if (evalResult.compatible && evalResult.score > bestScore) {
          bestScore = evalResult.score;
          bestPartner = b;
          bestReasons = evalResult.reasons;
        }
      }

      if (bestPartner) {
        matchedIds.add(a.connectionId);
        matchedIds.add(bestPartner.connectionId);
        this.queue.delete(a.connectionId);
        this.queue.delete(bestPartner.connectionId);
        results.push({
          initiator: a,
          responder: bestPartner,
          score: bestScore,
          reasons: bestReasons,
        });
      }
    }

    return results;
  }

  pruneStaleState(activeConnectionIds: Set<string>, maxBlockTokens = 5_000): void {
    for (const connId of this.queue.keys()) {
      if (!activeConnectionIds.has(connId)) {
        this.queue.delete(connId);
      }
    }
    if (this.sessionBlocks.size > maxBlockTokens) {
      const overflow = this.sessionBlocks.size - maxBlockTokens;
      let removed = 0;
      for (const key of this.sessionBlocks.keys()) {
        this.sessionBlocks.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  clear(): void {
    this.queue.clear();
    this.sessionBlocks.clear();
  }
}
