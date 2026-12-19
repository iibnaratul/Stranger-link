import React, { useEffect, useRef, useState } from 'react';
import { Camera, FileAudio, Film, Image as ImageIcon, Mic, Square, Upload, X } from 'lucide-react';
import {
  compressImageFile,
  detectSupportedAudioMime,
  detectSupportedVideoMime,
  validateMediaBytes,
  type ValidatedMediaKind,
} from '../core/media';
import { stopMediaStream } from '../core/cleanup';

interface MediaComposerModalProps {
  initialTab: 'photo' | 'video' | 'voice';
  lowBandwidthMode: boolean;
  defaultBlur: boolean;
  onClose: () => void;
  onSendMedia: (params: {
    bytes: Uint8Array;
    mimeType: string;
    mediaType: ValidatedMediaKind;
    expiration: 'view_once' | '10s' | '30s';
    blurBeforeOpen: boolean;
    durationSec?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export const MediaComposerModal: React.FC<MediaComposerModalProps> = ({
  initialTab,
  lowBandwidthMode,
  defaultBlur,
  onClose,
  onSendMedia,
}) => {
  const [tab, setTab] = useState<'photo' | 'video' | 'voice'>(initialTab);
  const [expiration, setExpiration] = useState<'view_once' | '10s' | '30s'>('view_once');
  const [blurBeforeOpen, setBlurBeforeOpen] = useState(defaultBlur);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [preparedBytes, setPreparedBytes] = useState<Uint8Array | null>(null);
  const [preparedMime, setPreparedMime] = useState<string>('');
  const [durationSec, setDurationSec] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Camera / Recorder state
  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const resetPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    if (preparedBytes) preparedBytes.fill(0);
    setPreparedBytes(null);
    setPreparedMime('');
    setDurationSec(undefined);
    setError(null);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopMediaStream(streamRef.current);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, []);

  const stopLiveCapture = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    setCameraActive(false);
    setRecording(false);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    stopLiveCapture();
    resetPreview();

    try {
      if (tab === 'photo') {
        const compressed = await compressImageFile(file, lowBandwidthMode);
        const check = validateMediaBytes(file.name, compressed.mimeType, compressed.bytes, 'photo');
        if (!check.valid) {
          setError(check.error || 'Invalid image file.');
          return;
        }
        const blobCopy = new Uint8Array(compressed.bytes);
        const url = URL.createObjectURL(new Blob([blobCopy.buffer], { type: compressed.mimeType }));
        setPreparedBytes(compressed.bytes);
        setPreparedMime(compressed.mimeType);
        setPreviewUrl(url);
      } else {
        const buf = new Uint8Array(await file.arrayBuffer());
        const check = validateMediaBytes(file.name, file.type, buf, tab === 'video' ? 'video' : 'voice');
        if (!check.valid) {
          setError(check.error || 'Invalid media file.');
          return;
        }
        const blobCopy = new Uint8Array(buf);
        const url = URL.createObjectURL(
          new Blob([blobCopy.buffer], { type: check.detectedMime || file.type }),
        );
        setPreparedBytes(buf);
        setPreparedMime(check.detectedMime || file.type);
        setPreviewUrl(url);
      }
    } catch {
      setError('Failed to process selected file.');
    }
  };

  const startCameraPreview = async () => {
    setError(null);
    resetPreview();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: lowBandwidthMode ? 640 : 1280 } },
        audio: tab === 'video',
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setError('Camera permission denied or camera unavailable.');
    }
  };

  const snapPhotoFromCamera = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((res) =>
      canvas.toBlob(res, 'image/jpeg', lowBandwidthMode ? 0.65 : 0.85),
    );
    stopLiveCapture();
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const url = URL.createObjectURL(blob);
    setPreparedBytes(bytes);
    setPreparedMime('image/jpeg');
    setPreviewUrl(url);
  };

  const startRecording = async () => {
    setError(null);
    resetPreview();
    if (tab === 'voice') {
      const mime = detectSupportedAudioMime();
      if (!mime) {
        setError('Voice recording is not supported in this browser. You can upload an audio file instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        chunksRef.current = [];
        const rec = new MediaRecorder(stream, { mimeType: mime });
        recorderRef.current = rec;
        const started = Date.now();
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        rec.onstop = async () => {
          const blob = new Blob(chunksRef.current, { type: mime });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const url = URL.createObjectURL(blob);
          setDurationSec(Math.max(1, Math.round((Date.now() - started) / 1000)));
          setPreparedBytes(bytes);
          setPreparedMime(mime);
          setPreviewUrl(url);
          stopMediaStream(streamRef.current);
          streamRef.current = null;
        };
        rec.start(250);
        setRecording(true);
        setRecordElapsed(0);
        timerRef.current = setInterval(() => setRecordElapsed((s) => s + 1), 1000);
      } catch {
        setError('Microphone permission denied.');
      }
    } else if (tab === 'video') {
      const mime = detectSupportedVideoMime();
      if (!mime) {
        setError('Video recording is not supported in this browser. You can choose a short video file.');
        return;
      }
      if (!streamRef.current) {
        await startCameraPreview();
      }
      if (!streamRef.current) return;
      chunksRef.current = [];
      const rec = new MediaRecorder(streamRef.current, {
        mimeType: mime,
        videoBitsPerSecond: lowBandwidthMode ? 350_000 : 900_000,
      });
      recorderRef.current = rec;
      const started = Date.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: mime });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const url = URL.createObjectURL(blob);
        setDurationSec(Math.max(1, Math.round((Date.now() - started) / 1000)));
        setPreparedBytes(bytes);
        setPreparedMime(mime);
        setPreviewUrl(url);
        stopLiveCapture();
      };
      rec.start(250);
      setRecording(true);
      setRecordElapsed(0);
      timerRef.current = setInterval(() => setRecordElapsed((s) => s + 1), 1000);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleSend = async () => {
    if (!preparedBytes || !preparedMime) return;
    setSending(true);
    setError(null);
    const res = await onSendMedia({
      bytes: preparedBytes,
      mimeType: preparedMime,
      mediaType: tab,
      expiration,
      blurBeforeOpen,
      durationSec,
    });
    setSending(false);
    if (!res.ok) {
      setError(res.error || 'Failed to send encrypted media.');
      return;
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ephemeral Media Composer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[var(--surface)] p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-base font-semibold text-white">
            Send Ephemeral Media
          </h2>
          <button
            type="button"
            onClick={() => {
              stopLiveCapture();
              onClose();
            }}
            aria-label="Close media composer"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-elevated)] p-1">
          {(
            [
              { id: 'photo', label: 'Photo', icon: ImageIcon },
              { id: 'video', label: 'Short Video', icon: Film },
              { id: 'voice', label: 'Voice Note', icon: FileAudio },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  stopLiveCapture();
                  resetPreview();
                  setTab(item.id);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors min-h-[40px] ${
                  active ? 'bg-[var(--accent-connection)] text-[var(--text-on-accent)]' : 'text-[var(--text-muted)] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Capture / Upload Controls */}
        {!previewUrl && (
          <div className="space-y-3">
            {cameraActive && (
              <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black">
                <video ref={videoRef} autoPlay muted playsInline className="w-full max-h-64 object-cover" />
                <div className="flex items-center justify-center gap-3 p-3 bg-[var(--surface)]/90">
                  {tab === 'photo' ? (
                    <button
                      type="button"
                      onClick={() => void snapPhotoFromCamera()}
                      className="rounded-xl bg-[var(--accent-connection)] px-4 py-2 text-xs font-semibold text-[var(--text-on-accent)] min-h-[40px]"
                    >
                      Capture Photo
                    </button>
                  ) : !recording ? (
                    <button
                      type="button"
                      onClick={() => void startRecording()}
                      className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
                    >
                      Record Video Clip
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      Stop ({recordElapsed}s)
                    </button>
                  )}
                </div>
              </div>
            )}

            {!cameraActive && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {tab !== 'voice' ? (
                  <button
                    type="button"
                    onClick={() => void startCameraPreview()}
                    className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-4 py-3 text-xs font-medium text-white hover:bg-white/10 min-h-[48px]"
                  >
                    <Camera className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
                    {tab === 'photo' ? 'Use Camera' : 'Record Short Video'}
                  </button>
                ) : !recording ? (
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-4 py-3 text-xs font-medium text-white hover:bg-white/10 min-h-[48px]"
                  >
                    <Mic className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
                    Record Voice Note
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-xs font-semibold text-white min-h-[48px]"
                  >
                    <Square className="h-4 w-4" aria-hidden="true" />
                    Stop Recording ({recordElapsed}s)
                  </button>
                )}

                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-4 py-3 text-xs font-medium text-white hover:bg-white/10 min-h-[48px]">
                  <Upload className="h-4 w-4 text-blue-400" aria-hidden="true" />
                  <span>
                    {tab === 'photo' ? 'Choose Photo' : tab === 'video' ? 'Choose Video' : 'Choose Audio'}
                  </span>
                  <input
                    type="file"
                    accept={
                      tab === 'photo'
                        ? 'image/png,image/jpeg,image/webp,image/gif'
                        : tab === 'video'
                          ? 'video/mp4,video/webm'
                          : 'audio/*'
                    }
                    onChange={(e) => void handleFileSelect(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {/* Preview */}
        {previewUrl && (
          <div className="space-y-3 rounded-xl border border-white/10 bg-[var(--surface-elevated)] p-3">
            {tab === 'photo' && (
              <img
                src={previewUrl}
                alt="Ephemeral photo preview"
                className="mx-auto max-h-60 rounded-lg object-contain"
              />
            )}
            {tab === 'video' && (
              <video
                src={previewUrl}
                controls
                muted
                playsInline
                className="mx-auto max-h-60 w-full rounded-lg"
              />
            )}
            {tab === 'voice' && <audio src={previewUrl} controls className="w-full" />}
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>
                Compressed size: {preparedBytes ? Math.round(preparedBytes.byteLength / 1024) : 0} KB
              </span>
              <button
                type="button"
                onClick={resetPreview}
                className="text-rose-400 hover:underline"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Expiration & Blur */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="media-exp" className="block text-xs font-medium text-[var(--text-secondary)]">
              Viewing expiration
            </label>
            <select
              id="media-exp"
              value={expiration}
              onChange={(e) => setExpiration(e.target.value as 'view_once' | '10s' | '30s')}
              className="w-full rounded-xl border border-white/15 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-white min-h-[40px]"
            >
              <option value="view_once">View once (delete after closing)</option>
              <option value="10s">10 seconds after opening</option>
              <option value="30s">30 seconds after opening</option>
            </select>
          </div>

          {tab !== 'voice' && (
            <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer min-h-[40px] self-end">
              <input
                type="checkbox"
                checked={blurBeforeOpen}
                onChange={(e) => setBlurBeforeOpen(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-black text-[var(--accent-connection)]"
              />
              <span>Blur preview before opening</span>
            </label>
          )}
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
          Transferred peer-to-peer with AES-256-GCM chunk encryption. Never uploaded to cloud storage.
          Note: recipient OS screenshots cannot be blocked by browsers.
        </p>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              stopLiveCapture();
              onClose();
            }}
            className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-white/5 min-h-[44px]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!preparedBytes || sending}
            onClick={() => void handleSend()}
            className="rounded-xl bg-[var(--accent-connection)] px-5 py-2 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-connection-hover)] disabled:opacity-40 min-h-[44px]"
          >
            {sending ? 'Encrypting & Sending...' : 'Send Encrypted'}
          </button>
        </div>
      </div>
    </div>
  );
};
