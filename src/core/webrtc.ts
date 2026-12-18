import type { IceServerConfig, TransportKind } from './types';

export interface WebRTCCallbacks {
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onOffer: (sdp: RTCSessionDescriptionInit) => void;
  onAnswer: (sdp: RTCSessionDescriptionInit) => void;
  onDataChannelOpen: () => void;
  onDataChannelClose: () => void;
  onDataChannelMessage: (raw: string) => void;
  onRemoteTrack: (stream: MediaStream) => void;
  onConnectionStateChange: (state: RTCPeerConnectionState) => void;
  onTransportKindDetected: (kind: TransportKind) => void;
}

export type QualityTier = 'good' | 'fair' | 'poor' | 'unknown';

export function hasConfiguredTurnServer(iceServers: IceServerConfig[]): boolean {
  for (const entry of iceServers) {
    const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    if (urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u.trim()))) {
      return true;
    }
  }
  return false;
}

export class WebRTCTransport {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private readonly callbacks: WebRTCCallbacks;
  private remoteStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private makingOffer = false;
  private isInitiator = false;
  private relayOnly = false;
  private iceServers: IceServerConfig[] = [];
  private statsTimer: ReturnType<typeof setInterval> | null = null;

  constructor(callbacks: WebRTCCallbacks) {
    this.callbacks = callbacks;
  }

  init(iceServers: IceServerConfig[], isInitiator: boolean, relayOnly: boolean): void {
    this.close();
    this.iceServers = iceServers;
    this.isInitiator = isInitiator;
    this.relayOnly = relayOnly && hasConfiguredTurnServer(this.iceServers);
    this.pendingCandidates = [];

    if (typeof RTCPeerConnection === 'undefined') {
      return;
    }

    this.pc = new RTCPeerConnection({
      iceServers: this.iceServers as RTCIceServer[],
      iceTransportPolicy: this.relayOnly ? 'relay' : 'all',
      bundlePolicy: 'max-bundle',
    });

    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.callbacks.onIceCandidate(event.candidate.toJSON());
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (!this.pc) return;
      this.callbacks.onConnectionStateChange(this.pc.connectionState);
      if (this.pc.connectionState === 'connected') {
        void this.inspectSelectedCandidatePair();
      }
    };

    this.pc.ontrack = (event) => {
      if (!this.remoteStream) {
        this.remoteStream = new MediaStream();
      }
      if (event.streams && event.streams[0]) {
        for (const t of event.streams[0].getTracks()) {
          if (!this.remoteStream.getTracks().some((x) => x.id === t.id)) {
            this.remoteStream.addTrack(t);
          }
        }
      } else {
        this.remoteStream.addTrack(event.track);
      }
      this.callbacks.onRemoteTrack(this.remoteStream);
    };

    this.pc.onnegotiationneeded = async () => {
      if (!this.pc || !this.isInitiator) return;
      await this.createAndSendOffer();
    };

    if (this.isInitiator) {
      const channel = this.pc.createDataChannel('chat-e2ee', { ordered: true });
      this.bindDataChannel(channel);
      void this.createAndSendOffer();
    } else {
      this.pc.ondatachannel = (event) => {
        this.bindDataChannel(event.channel);
      };
    }

    this.statsTimer = setInterval(() => {
      void this.inspectSelectedCandidatePair();
    }, 4000);
  }

  private bindDataChannel(channel: RTCDataChannel): void {
    this.dc = channel;
    channel.bufferedAmountLowThreshold = 64 * 1024;
    channel.onopen = () => {
      this.callbacks.onDataChannelOpen();
      void this.inspectSelectedCandidatePair();
    };
    channel.onclose = () => {
      this.callbacks.onDataChannelClose();
    };
    channel.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        this.callbacks.onDataChannelMessage(ev.data);
      }
    };
  }

  async createAndSendOffer(iceRestart = false): Promise<void> {
    if (!this.pc || this.makingOffer) return;
    try {
      this.makingOffer = true;
      const offer = await this.pc.createOffer({ iceRestart });
      if (this.pc.signalingState !== 'stable') return;
      await this.pc.setLocalDescription(offer);
      if (this.pc.localDescription) {
        this.callbacks.onOffer(this.pc.localDescription.toJSON());
      }
    } finally {
      this.makingOffer = false;
    }
  }

  async handleRemoteOffer(sdp: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc) return;
    if (this.pc.signalingState !== 'stable') {
      await Promise.all([
        this.pc.setLocalDescription({ type: 'rollback' }),
        this.pc.setRemoteDescription(sdp),
      ]);
    } else {
      await this.pc.setRemoteDescription(sdp);
    }
    await this.flushCandidates();
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    if (this.pc.localDescription) {
      this.callbacks.onAnswer(this.pc.localDescription.toJSON());
    }
  }

  async handleRemoteAnswer(sdp: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc) return;
    if (this.pc.signalingState === 'have-local-offer') {
      await this.pc.setRemoteDescription(sdp);
      await this.flushCandidates();
    }
  }

  async handleRemoteIce(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.pc) return;
    if (!this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      // ignore stale ICE candidates during renegotiation
    }
  }

  private async flushCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queue = this.pendingCandidates.splice(0, this.pendingCandidates.length);
    for (const c of queue) {
      try {
        await this.pc.addIceCandidate(c);
      } catch {
        // ignore
      }
    }
  }

  isDataChannelOpen(): boolean {
    return this.dc?.readyState === 'open';
  }

  async sendData(payload: string): Promise<boolean> {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    if (this.dc.bufferedAmount > 512 * 1024) {
      await new Promise<void>((resolve) => {
        if (!this.dc) return resolve();
        const handler = () => {
          this.dc?.removeEventListener('bufferedamountlow', handler);
          resolve();
        };
        this.dc.addEventListener('bufferedamountlow', handler);
        setTimeout(resolve, 1000);
      });
    }
    if (this.dc.readyState !== 'open') return false;
    this.dc.send(payload);
    return true;
  }

  async attachLocalMediaStream(stream: MediaStream, lowBandwidthMode: boolean): Promise<void> {
    if (!this.pc) return;
    const senders = this.pc.getSenders();
    for (const track of stream.getTracks()) {
      const existing = senders.find((s) => s.track?.kind === track.kind);
      if (existing) {
        await existing.replaceTrack(track);
      } else {
        const sender = this.pc.addTrack(track, stream);
        if (track.kind === 'video' && lowBandwidthMode) {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = 250_000;
            params.encodings[0].maxFramerate = 15;
            await sender.setParameters(params);
          } catch {
            // browser may restrict dynamic bitrate parameters
          }
        }
      }
    }
    await this.createAndSendOffer();
  }

  async detachLocalMediaTracks(): Promise<void> {
    if (!this.pc) return;
    for (const sender of this.pc.getSenders()) {
      if (sender.track) {
        try {
          this.pc.removeTrack(sender);
        } catch {
          // ignore
        }
      }
    }
    await this.createAndSendOffer();
  }

  async triggerIceRestart(): Promise<void> {
    await this.createAndSendOffer(true);
  }

  async getQualityMetrics(): Promise<{ tier: QualityTier; rttMs: number | null }> {
    if (!this.pc) return { tier: 'unknown', rttMs: null };
    try {
      const stats = await this.pc.getStats();
      for (const report of stats.values()) {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          const rttMs =
            typeof report.currentRoundTripTime === 'number'
              ? Math.round(report.currentRoundTripTime * 1000)
              : null;
          if (rttMs === null) return { tier: 'good', rttMs: null };
          const tier: QualityTier = rttMs < 150 ? 'good' : rttMs < 350 ? 'fair' : 'poor';
          return { tier, rttMs };
        }
      }
    } catch {
      // ignore stats failures
    }
    return { tier: 'unknown', rttMs: null };
  }

  private async inspectSelectedCandidatePair(): Promise<void> {
    if (!this.pc) return;
    try {
      const stats = await this.pc.getStats();
      let selectedPair: Record<string, unknown> | null = null;
      const localCandidates = new Map<string, Record<string, unknown>>();
      for (const report of stats.values()) {
        if (report.type === 'local-candidate') {
          localCandidates.set(report.id, report as unknown as Record<string, unknown>);
        }
        if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
          selectedPair = report as unknown as Record<string, unknown>;
        }
      }
      if (selectedPair) {
        const local = localCandidates.get(String(selectedPair.localCandidateId || ''));
        if (local?.candidateType === 'relay') {
          this.callbacks.onTransportKindDetected('webrtc_relay');
        } else {
          this.callbacks.onTransportKindDetected('webrtc_p2p');
        }
      }
    } catch {
      // ignore
    }
  }

  getRemoteStream(): MediaStream | null {
    return this.remoteStream;
  }

  close(): void {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.remoteStream = null;
    this.pendingCandidates = [];
  }
}
