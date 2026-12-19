import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Flag, Lock, Shield, X } from 'lucide-react';
import type { EphemeralMessage, ExpirationPreset, SafetySettings } from '../core/types';

export const SafetyVerifyModal: React.FC<{
  safetyNumber: string;
  fingerprint: string;
  keyEpoch: number;
  sasConfirmed: boolean;
  onConfirm: () => void;
  onRotateKeys: () => void;
  onClose: () => void;
}> = ({
  safetyNumber,
  fingerprint,
  keyEpoch,
  sasConfirmed,
  onConfirm,
  onRotateKeys,
  onClose,
}) => {
  const qrPayload = JSON.stringify({
    v: 1,
    sas: safetyNumber,
    fp: fingerprint,
    epoch: keyEpoch,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Safety Number Verification"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[var(--surface)] p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-base font-semibold text-white">
            Verify Encryption Safety Number
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety verification"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Compare these 24 digits or QR code with your peer over a trusted channel to verify no
          signaling server tampered with your ECDH key exchange.
        </p>

        <div className="flex flex-col items-center gap-4 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-4">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={qrPayload} size={140} />
          </div>
          <p className="font-mono-tabular text-center text-sm font-semibold tracking-wider text-[var(--accent-connection-hover)]">
            {safetyNumber || 'Key exchange pending...'}
          </p>
          <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
            Fingerprint: {fingerprint} · Key Epoch #{keyEpoch}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onRotateKeys}
            className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 min-h-[44px]"
          >
            Rotate Session Keys
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] min-h-[44px]"
          >
            <CheckCircle2 className="h-4 w-4" />
            {sasConfirmed ? 'Verified' : 'Mark Verified'}
          </button>
        </div>
      </div>
    </div>
  );
};

const QUICK_REPORT_REASONS: Array<{ value: string; labelBn: string; labelEn: string }> = [
  { value: 'Harassment or Threats', labelBn: 'হুমকি বা হয়রানি', labelEn: 'Harassment or threats' },
  { value: 'Non-consensual Sexual Content', labelBn: 'অশ্লীল বা আপত্তিকর কথা', labelEn: 'Unwanted sexual content' },
  { value: 'Underage Participant Suspected', labelBn: 'অপ্রাপ্তবয়স্ক সন্দেহ', labelEn: 'Underage suspected' },
  { value: 'Spam / Phishing / Malware', labelBn: 'স্প্যাম বা প্রতারণা', labelEn: 'Spam / phishing / scam' },
  { value: 'Other Safety Issue', labelBn: 'অন্যান্য সমস্যা', labelEn: 'Other safety issue' },
];

export const ReportModal: React.FC<{
  messages: EphemeralMessage[];
  onSubmit: (
    reason: string,
    details: string,
    selectedMessageIds: string[],
  ) => Promise<{ ok: boolean; reportId?: string; expiresAt?: number; error?: string }>;
  onBlockAndLeave: () => void;
  onClose: () => void;
}> = ({ messages, onSubmit, onBlockAndLeave, onClose }) => {
  const [details, setDetails] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showOptional, setShowOptional] = useState(false);
  const [submittingReason, setSubmittingReason] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ reportId: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Tap 1 opens this modal; Tap 2 on any quick reason submits immediately!
  const submitQuickReason = async (reasonValue: string) => {
    setSubmittingReason(reasonValue);
    setError(null);
    const res = await onSubmit(reasonValue, details, selectedIds);
    setSubmittingReason(null);
    if (!res.ok || !res.reportId) {
      setError(res.error || 'Could not submit report.');
      return;
    }
    setReceipt({ reportId: res.reportId, expiresAt: res.expiresAt || Date.now() + 86400_000 });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="রিপোর্ট ও ব্লক"
      data-testid="report-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[var(--text-primary)]/10 pb-3">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Flag className="h-4 w-4 text-[var(--danger)]" aria-hidden="true" />
            <span>রিপোর্ট ও ব্লক করো</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="রিপোর্ট বন্ধ করো"
            className="flex h-12 w-12 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {receipt ? (
          <div className="space-y-4" data-testid="report-receipt">
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-emerald-200 space-y-1.5">
              <p className="font-semibold text-sm">রিপোর্ট জমা হয়েছে ({receipt.reportId})</p>
              <p>
                সাধারণ চ্যাট কখনোই জমা রাখা হয় না। এই রিপোর্টটি ২৪ ঘণ্টার মধ্যে স্বয়ংক্রিয়ভাবে মুছে যাবে।
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[var(--text-primary)]/15 px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] min-h-[48px] cursor-pointer"
              >
                বন্ধ করো
              </button>
              <button
                type="button"
                onClick={onBlockAndLeave}
                aria-label="ব্লক করে এখনই বের হয়ে যাও"
                className="rounded-xl bg-[var(--danger)] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[var(--danger-hover)] min-h-[48px] cursor-pointer"
              >
                ব্লক ও ডিসকানেক্ট করো
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              যেকোনো একটা কারণে ট্যাপ করলেই রিপোর্ট সাথে সাথে জমা হয়ে যাবে (সর্বোচ্চ ২ ট্যাপ)।
            </p>

            <div className="grid grid-cols-1 gap-2">
              {QUICK_REPORT_REASONS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  data-testid={`quick-report-${item.value.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  disabled={submittingReason !== null}
                  onClick={() => void submitQuickReason(item.value)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger)]/30 bg-[var(--surface-elevated)] px-4 py-3 text-left hover:border-[var(--danger)] hover:bg-[var(--danger)]/12 disabled:opacity-50 min-h-[50px] cursor-pointer transition-colors"
                >
                  <span className="text-sm font-medium text-[var(--text-primary)]">{item.labelBn}</span>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                    {submittingReason === item.value ? 'পাঠানো হচ্ছে…' : item.labelEn}
                  </span>
                </button>
              ))}
            </div>

            {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

            {/* Optional details / evidence collapsible */}
            <button
              type="button"
              onClick={() => setShowOptional((v) => !v)}
              className="text-xs text-[var(--text-muted)] underline hover:text-[var(--text-primary)] min-h-[40px] cursor-pointer"
            >
              {showOptional ? 'বিস্তারিত লুকাও' : '+ বিস্তারিত বা মেসেজ যোগ করো (ঐচ্ছিক)'}
            </button>

            {showOptional && (
              <div className="space-y-3 rounded-xl border border-[var(--text-primary)]/10 bg-[var(--surface-overlay)] p-3.5">
                {messages.filter((m) => m.kind === 'text').length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      ঐচ্ছিক: প্রমাণ হিসেবে নির্দিষ্ট মেসেজ বেছে নাও
                    </p>
                    <div className="max-h-28 overflow-y-auto space-y-1">
                      {messages
                        .filter((m) => m.kind === 'text' && m.text)
                        .slice(-10)
                        .map((m) => (
                          <label key={m.id} className="flex items-start gap-2 text-xs text-[var(--text-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(m.id)}
                              onChange={() => toggleId(m.id)}
                              className="mt-0.5 h-4 w-4"
                            />
                            <span className="truncate">
                              [{m.sender === 'peer' ? 'Stranger' : 'You'}] {m.text}
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}

                <textarea
                  aria-label="অতিরিক্ত তথ্য"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  rows={2}
                  maxLength={800}
                  placeholder="অতিরিক্ত কিছু লিখতে চাইলে..."
                  className="w-full rounded-xl border border-[var(--text-primary)]/12 bg-[var(--surface-elevated)] p-3 text-xs text-[var(--text-primary)]"
                />
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-[var(--text-primary)]/8">
              <button
                type="button"
                onClick={onBlockAndLeave}
                aria-label="রিপোর্ট ছাড়াই ব্লক করো"
                className="rounded-xl border border-[var(--danger)]/40 px-4 py-2.5 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger)]/12 min-h-[48px] cursor-pointer"
              >
                রিপোর্ট ছাড়াই ব্লক করো
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[var(--text-primary)]/12 px-4 py-2.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] min-h-[48px] cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const PrivacySettingsDrawer: React.FC<{
  settings: SafetySettings;
  onChange: (next: SafetySettings) => void;
  onClose: () => void;
}> = ({ settings, onChange, onClose }) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Safety and Privacy Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[var(--surface)] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Lock className="h-4 w-4 text-[var(--accent-connection)]" />
            Safety & Privacy Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy settings"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs">
          <label className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3.5 cursor-pointer">
            <div>
              <span className="block font-semibold text-white">Relay-only ICE Networking</span>
              <span className="block text-[var(--text-muted)] mt-0.5">
                Forces WebRTC through TURN relays only when a TURN server is configured on the host.
                In STUN-only deployments, connections stay direct P2P or fall back to E2EE WebSocket
                relay — peer IP hiding is not claimed without TURN.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.relayOnlyIce}
              onChange={(e) => onChange({ ...settings, relayOnlyIce: e.target.checked })}
              className="mt-1 h-4 w-4"
            />
          </label>

          <label className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3.5 cursor-pointer">
            <div>
              <span className="block font-semibold text-white">Low-Bandwidth Mode (2G/3G)</span>
              <span className="block text-[var(--text-muted)] mt-0.5">
                Reduces photo resolution, video bitrate, and animation overhead for slower mobile networks.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.lowBandwidthMode}
              onChange={(e) => onChange({ ...settings, lowBandwidthMode: e.target.checked })}
              className="mt-1 h-4 w-4"
            />
          </label>

          <label className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3.5 cursor-pointer">
            <div>
              <span className="block font-semibold text-white">Blur Incoming Photos & Videos</span>
              <span className="block text-[var(--text-muted)] mt-0.5">
                Keeps received visual media blurred until you explicitly tap to reveal.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.blurIncomingMedia}
              onChange={(e) => onChange({ ...settings, blurIncomingMedia: e.target.checked })}
              className="mt-1 h-4 w-4"
            />
          </label>

          <label className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3.5 cursor-pointer">
            <div>
              <span className="block font-semibold text-white">Allow Explicit Opt-In Cloud Translation</span>
              <span className="block text-[var(--text-muted)] mt-0.5">
                Disabled by default. Even when enabled, messages are never sent externally unless you
                explicitly check consent per translation.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.allowCloudTranslation}
              onChange={(e) => onChange({ ...settings, allowCloudTranslation: e.target.checked })}
              className="mt-1 h-4 w-4"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="default-exp" className="block font-medium text-[var(--text-secondary)]">
                Default message expiration
              </label>
              <select
                id="default-exp"
                value={settings.defaultExpiration}
                onChange={(e) =>
                  onChange({ ...settings, defaultExpiration: e.target.value as ExpirationPreset })
                }
                className="w-full rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-white min-h-[40px]"
              >
                <option value="view_once">Immediately after viewing</option>
                <option value="10s">10 seconds</option>
                <option value="30s">30 seconds</option>
                <option value="1m">1 minute</option>
                <option value="5m">5 minutes</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mod-level" className="block font-medium text-[var(--text-secondary)]">
                Live moderation sensitivity
              </label>
              <select
                id="mod-level"
                value={settings.moderationLevel}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    moderationLevel: e.target.value as SafetySettings['moderationLevel'],
                  })
                }
                className="w-full rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-white min-h-[40px]"
              >
                <option value="standard">Standard (threats, abuse, phones)</option>
                <option value="strict">Strict (also flags external links)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[var(--surface-overlay)] p-3.5 text-xs space-y-2">
          <p className="font-semibold text-white">Privacy Dashboard — Active Protections</p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[var(--text-muted)]">
            <li>• Registration &amp; profiles: None</li>
            <li>• Chat &amp; media history: Ephemeral (RAM only)</li>
            <li>• Matchmaking data: Temporary per queue</li>
            <li>• P2P media: Direct IP unless TURN relay</li>
            <li>• Abuse reports: Explicit opt-in, 24h TTL</li>
            <li>• Teardown: Panic Exit wipes session state</li>
          </ul>
          <p className="text-[11px] text-[var(--text-muted)] pt-1">
            No web platform can block OS screenshots, external cameras, or ISP/relay timing metadata.
          </p>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[var(--accent-connection)] px-5 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-connection)]"
          >
            Save Preferences
          </button>
        </div>
      </div>
    </div>
  );
};

export const SecurityModelModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label="Security Architecture and Privacy Limitations"
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
  >
    <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[var(--surface)] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
          <Shield className="h-4 w-4 text-blue-400" />
          Security Architecture & Honest Limitations
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close security architecture modal"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
        <p>
          <strong className="text-white">End-to-End Encrypted Channels:</strong> Text messages,
          ephemeral photos, short videos, voice notes, and mini-game events are encrypted in the
          browser using ECDH (P-256) key exchange, HKDF-SHA256 key derivation with separate keys per
          channel (`text`, `media`, `game`), and AES-256-GCM with fresh 96-bit random IVs and room/epoch
          associated data.
        </p>
        <p>
          <strong className="text-white">Transport-Encrypted Live Audio/Video:</strong> Live voice and
          video streams are protected by WebRTC DTLS-SRTP. When browsers support Encoded Media
          Transforms (Insertable Streams), frame-level E2EE can layer over SRTP; otherwise WebRTC
          provides hop-to-peer DTLS-SRTP transport security and is labeled honestly.
        </p>
        <p>
          <strong className="text-white">Explicit Limitations:</strong>
        </p>
        <ul className="list-disc pl-5 space-y-1 text-[var(--text-muted)]">
          <li>
            No web platform can block operating-system screenshots, screen recording, or an external
            camera pointed at the screen.
          </li>
          <li>
            JavaScript garbage collection cannot guarantee immediate physical RAM zeroing of decoded
            strings or rendered media frames.
          </li>
          <li>
            Network infrastructure (CDNs, load balancers, ISPs, and TURN relay servers) can observe
            connection timing and IP metadata even without reading encrypted payloads.
          </li>
        </ul>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl bg-[var(--accent-connection)] px-5 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[44px]"
        >
          Understood
        </button>
      </div>
    </div>
  </div>
);
