import type {
  EphemeralMessage,
  PrivacyIndicatorsState,
  TransportKind,
} from './types';

export class SafetyManager {
  private blockedTokens = new Set<string>();

  blockPeerToken(token: string): void {
    if (token) {
      this.blockedTokens.add(token);
    }
  }

  getBlockedTokens(): string[] {
    return Array.from(this.blockedTokens);
  }

  isBlocked(token: string): boolean {
    return this.blockedTokens.has(token);
  }

  clearAllBlocks(): void {
    this.blockedTokens.clear();
  }

  evaluatePrivacyIndicators(params: {
    e2eeReady: boolean;
    sasConfirmed: boolean;
    transportKind: TransportKind;
    relayOnlyEnabled: boolean;
    expiringModeActive: boolean;
    cameraActive: boolean;
    microphoneActive: boolean;
  }): PrivacyIndicatorsState {
    return {
      e2eeVerified: params.e2eeReady,
      sasConfirmed: params.e2eeReady && params.sasConfirmed,
      transportKind: params.transportKind,
      relayOnlyEnabled: params.relayOnlyEnabled,
      ephemeralMemoryOnly: true,
      expiringModeActive: params.expiringModeActive,
      cameraActive: params.cameraActive,
      microphoneActive: params.microphoneActive,
    };
  }

  buildReportPayload(params: {
    reason: string;
    details: string;
    roomId: string;
    selectedMessages: EphemeralMessage[];
  }) {
    return {
      reason: params.reason.trim(),
      details: params.details.trim(),
      roomId: params.roomId,
      selectedEvidence: params.selectedMessages.slice(0, 10).map((m) => ({
        sender: m.sender,
        text: m.text || `[${m.kind}]`,
        createdAt: m.createdAt,
      })),
    };
  }
}
