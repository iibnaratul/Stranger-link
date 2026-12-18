import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  createDefaultPreferences,
  createDefaultSafetySettings,
  prepareQuickStartPreferences,
  readAge18Accepted,
  saveAge18Accepted,
} from './core/preferences';
import { readUiLocale, saveUiLocale, type UiLocale } from './core/i18n';
import { detectNetworkProfile } from './core/recovery';
import { SessionManager, type SessionSnapshot } from './core/session';
import type { SafetySettings, UserPreferences } from './core/types';
import { ChatWorkspace, ConnectionErrorScreen } from './components/ChatWorkspace';
import { LandingWorkspace } from './components/LandingWorkspace';
import { MatchmakingScreen } from './components/MatchmakingScreen';
import { OfflineBanner } from './components/PWAInstallButton';
import { TopBar } from './components/TopBar';

const PrivacySettingsDrawer = lazy(() =>
  import('./components/SafetyModals').then((m) => ({ default: m.PrivacySettingsDrawer })),
);
const ReportModal = lazy(() =>
  import('./components/SafetyModals').then((m) => ({ default: m.ReportModal })),
);
const SafetyVerifyModal = lazy(() =>
  import('./components/SafetyModals').then((m) => ({ default: m.SafetyVerifyModal })),
);
const SecurityModelModal = lazy(() =>
  import('./components/SafetyModals').then((m) => ({ default: m.SecurityModelModal })),
);

export default function App() {
  const [locale, setLocale] = useState<UiLocale>(() => readUiLocale());
  const [age18Accepted, setAge18Accepted] = useState<boolean>(() => readAge18Accepted());
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    createDefaultPreferences(readAge18Accepted()),
  );
  const [safetySettings, setSafetySettings] = useState<SafetySettings>(() => {
    const base = createDefaultSafetySettings();
    const net = detectNetworkProfile();
    return net.recommendLowBandwidth ? { ...base, lowBandwidthMode: true } : base;
  });

  const sessionManager = useMemo(() => new SessionManager(safetySettings), []);
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => sessionManager.getSnapshot());

  const [showSettings, setShowSettings] = useState(false);
  const [showArchitecture, setShowArchitecture] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [showReport, setShowReport] = useState(false);

  useEffect(() => {
    const unsub = sessionManager.subscribe(setSnapshot);
    void sessionManager.connectPresence();
    const onUnload = () => {
      sessionManager.panicExit();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      unsub();
      window.removeEventListener('beforeunload', onUnload);
      sessionManager.dispose();
    };
  }, [sessionManager]);

  const handleLocaleChange = (next: UiLocale) => {
    setLocale(next);
    saveUiLocale(next);
  };

  const handleSafetyChange = (next: SafetySettings) => {
    setSafetySettings(next);
    sessionManager.updateSafetySettings(next);
  };

  const handleStartChatting = () => {
    const readyPrefs = prepareQuickStartPreferences(preferences);
    if (!age18Accepted) {
      saveAge18Accepted();
      setAge18Accepted(true);
    }
    setPreferences(readyPrefs);
    void sessionManager.startMatchmaking(readyPrefs);
  };

  const handlePanicExit = () => {
    setShowVerify(false);
    setShowReport(false);
    sessionManager.panicExit();
  };

  const isQueueOrHandshake =
    snapshot.lifecycle === 'WAITING' ||
    snapshot.lifecycle === 'MATCH_FOUND' ||
    snapshot.lifecycle === 'NEGOTIATING' ||
    snapshot.lifecycle === 'ENCRYPTION_READY';

  const isChatActive =
    snapshot.lifecycle === 'ACTIVE' || snapshot.lifecycle === 'RECONNECTING';

  return (
    <div className="min-h-screen bg-[#12100E] text-[#F5F1EB]">
      <TopBar
        lifecycle={snapshot.lifecycle}
        locale={locale}
        onLocaleChange={handleLocaleChange}
        onOpenSettings={() => setShowSettings(true)}
        onOpenArchitecture={() => setShowArchitecture(true)}
        onPanicExit={handlePanicExit}
        onPrimaryStart={handleStartChatting}
      />

      {(snapshot.lifecycle === 'IDLE' || snapshot.lifecycle === 'TERMINATED') && (
        <LandingWorkspace
          locale={locale}
          preferences={preferences}
          age18Accepted={age18Accepted}
          onChange={setPreferences}
          onStartChatting={handleStartChatting}
          onRequestRematch={() => sessionManager.requestRematch()}
          onOpenSettings={() => setShowSettings(true)}
          onOpenArchitecture={() => setShowArchitecture(true)}
          onOpenReport={() => setShowReport(true)}
          lowBandwidthMode={safetySettings.lowBandwidthMode}
          endedReason={snapshot.endedReason}
          rematch={snapshot.rematch}
          completedChatsCount={snapshot.completedChatsCount}
          serverWakingUp={snapshot.serverWakingUp}
          skipCooldownSec={snapshot.skipCooldownSec}
          globalStats={snapshot.globalStats}
          presenceStatus={snapshot.presenceStatus}
          networkHealth={snapshot.networkHealth}
        />
      )}

      {isQueueOrHandshake && (
        <MatchmakingScreen
          locale={locale}
          lifecycle={snapshot.lifecycle}
          globalStats={snapshot.globalStats}
          queueStatus={snapshot.queueStatus}
          currentMode={preferences.matchingMode}
          peerSummary={snapshot.peerSummary}
          compatibilityScore={snapshot.compatibilityScore}
          compatibilityReasons={snapshot.compatibilityReasons}
          networkHealth={snapshot.networkHealth}
          onSwitchMode={(mode) => {
            setPreferences((prev) => ({ ...prev, matchingMode: mode }));
            sessionManager.switchQueueMode(mode);
          }}
          onCancel={() => sessionManager.cancelMatchmaking()}
        />
      )}

      {isChatActive && (
        <ChatWorkspace
          locale={locale}
          snapshot={snapshot}
          safetySettings={safetySettings}
          onSendText={(text, exp, replyTo) => void sessionManager.sendChatMessage(text, exp, replyTo)}
          onTyping={(t) => void sessionManager.sendTyping(t)}
          onReact={(id, emoji) => void sessionManager.sendReaction(id, emoji)}
          onMarkRead={() => sessionManager.markMessagesRead()}
          onMarkMediaOpened={(id) => sessionManager.markMediaOpened(id)}
          onConsumeViewOnce={(id) => sessionManager.consumeViewOnceMedia(id)}
          onSendMedia={(params) => sessionManager.sendEphemeralMedia(params)}
          onStartCall={(mode) => sessionManager.startCall(mode)}
          onAcceptCall={() => void sessionManager.acceptIncomingCall()}
          onDeclineCall={() => void sessionManager.declineIncomingCall()}
          onEndCall={() => void sessionManager.endCall()}
          onToggleMute={() => sessionManager.toggleMute()}
          onToggleCamera={() => sessionManager.toggleCamera()}
          onSwitchCamera={() => void sessionManager.switchCameraFacing()}
          onSelectGame={(id) => sessionManager.setActiveGame(id)}
          onGameAction={(g, a, d) => void sessionManager.sendGameAction(g, a, d)}
          onNextStranger={() => void sessionManager.nextStranger()}
          onBlockAndLeave={() => sessionManager.blockAndLeave()}
          onLeaveSession={() => sessionManager.leaveSession()}
          onPanicExit={handlePanicExit}
          onOpenVerify={() => setShowVerify(true)}
          onOpenReport={() => setShowReport(true)}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {snapshot.lifecycle === 'ERROR' && (
        <ConnectionErrorScreen
          message={snapshot.errorMessage || 'An unexpected signaling error occurred.'}
          onRetry={() => void sessionManager.startMatchmaking(preferences)}
          onBackHome={handlePanicExit}
        />
      )}

      <Suspense fallback={null}>
        {showSettings && (
          <PrivacySettingsDrawer
            settings={safetySettings}
            onChange={handleSafetyChange}
            onClose={() => setShowSettings(false)}
          />
        )}

        {showArchitecture && <SecurityModelModal onClose={() => setShowArchitecture(false)} />}

        {showVerify && (
          <SafetyVerifyModal
            safetyNumber={snapshot.safetyNumber}
            fingerprint={snapshot.fingerprint}
            keyEpoch={snapshot.keyEpoch}
            sasConfirmed={snapshot.sasConfirmed}
            onConfirm={() => sessionManager.confirmSafetyNumber()}
            onRotateKeys={() => void sessionManager.rotateKeysNow()}
            onClose={() => setShowVerify(false)}
          />
        )}

        {showReport && (
          <ReportModal
            messages={snapshot.messages}
            onSubmit={(reason, details, ids) => sessionManager.submitReport(reason, details, ids)}
            onBlockAndLeave={() => {
              setShowReport(false);
              sessionManager.blockAndLeave();
            }}
            onClose={() => setShowReport(false)}
          />
        )}
      </Suspense>

      <OfflineBanner />
    </div>
  );
}
