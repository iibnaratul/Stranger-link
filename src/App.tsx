import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDefaultPreferences,
  createDefaultSafetySettings,
  prepareQuickStartPreferences,
  readAge18Accepted,
  saveAge18Accepted,
} from './core/preferences';
import { readUiLocale, saveUiLocale, type UiLocale } from './core/i18n';
import { fetchWithOptionalPow } from './core/pow';
import {
  clearAllLocalData,
  createDefaultAppSettings,
  createFreshDailyIdentity,
  dismissFirstVisitSafety,
  getNightAddaStatus,
  isFirstVisitSafetyDismissed,
  loadOrRotateDailyIdentity,
  parseMockHourFromSearch,
  pruneSavedPostIds,
  readAppSettings,
  readBlockedAuthors,
  readFeedPersonalStats,
  readLastShunlamSeen,
  readSavedPostIds,
  rerollDailyAlias,
  sanitizeMoodLine,
  saveAppSettings,
  saveBlockedAuthors,
  saveDailyIdentity,
  saveFeedPersonalStats,
  saveLastShunlamSeen,
  saveSavedPostIds,
  type AppTab,
  type DailyIdentity,
  type FeedPersonalStats,
  type LocalAppSettings,
} from './core/identity';
import type { PublicAliasCard, PublicFeedPost } from './core/feed';
import {
  clearChatBackup,
  restoreChatBackup,
  type EphemeralChatBackup,
} from './core/ephemeralBackup';
import {
  dismissReportThankYou,
  promoteReportThankYouOnVisit,
} from './core/safetyPolicy';
import { detectNetworkProfile } from './core/recovery';
import { SessionManager, type SessionSnapshot } from './core/session';
import type { SafetySettings, UserPreferences } from './core/types';
import { HeartHandshake, MessageCircle, Shield, X } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { ChatWorkspace, ConnectionErrorScreen } from './components/ChatWorkspace';
import { FeedWorkspace } from './components/FeedWorkspace';
import { LandingWorkspace } from './components/LandingWorkspace';
import { MatchmakingScreen } from './components/MatchmakingScreen';
import { OfflineBanner } from './components/PWAInstallButton';
import { ProfileWorkspace } from './components/ProfileWorkspace';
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
const PublicAliasModal = lazy(() =>
  import('./components/PublicAliasModal').then((m) => ({ default: m.PublicAliasModal })),
);
const RulesModal = lazy(() =>
  import('./components/RulesModal').then((m) => ({ default: m.RulesModal })),
);
const AdminModerationModal = lazy(() =>
  import('./components/AdminModerationModal').then((m) => ({ default: m.AdminModerationModal })),
);
const WhatsNewModal = lazy(() =>
  import('./components/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })),
);

function maybeNotifyLocal(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;
  try {
    new window.Notification(title, { body });
  } catch {
    // ignore browser notification restrictions
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('chat');
  const [locale, setLocale] = useState<UiLocale>(() => readUiLocale());
  const [age18Accepted, setAge18Accepted] = useState<boolean>(() => readAge18Accepted());
  const [identity, setIdentity] = useState<DailyIdentity>(() => loadOrRotateDailyIdentity());
  const [appSettings, setAppSettings] = useState<LocalAppSettings>(() => readAppSettings());
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    createDefaultPreferences(readAge18Accepted()),
  );
  const [safetySettings, setSafetySettings] = useState<SafetySettings>(() => {
    const base = createDefaultSafetySettings();
    const net = detectNetworkProfile();
    const savedApp = readAppSettings();
    return {
      ...base,
      lowBandwidthMode: net.recommendLowBandwidth || savedApp.dataSaver,
    };
  });

  // Feed state
  const [feedPosts, setFeedPosts] = useState<PublicFeedPost[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedSearch, setFeedSearch] = useState('');
  const [myShunlamTotal, setMyShunlamTotal] = useState(0);
  const [savedPostIds, setSavedPostIds] = useState<string[]>(() => readSavedPostIds());
  const [blockedAuthorRefs, setBlockedAuthorRefs] = useState<string[]>(() => readBlockedAuthors());
  const [feedStats, setFeedStats] = useState<FeedPersonalStats>(() => readFeedPersonalStats());
  const [firstVisitSafetySeen, setFirstVisitSafetySeen] = useState(() =>
    isFirstVisitSafetyDismissed(),
  );

  // Night mode (22:00–02:00 Asia/Dhaka, supports ?mockHour=<0-23> for testing)
  const mockHour = useMemo(
    () => (typeof window !== 'undefined' ? parseMockHourFromSearch(window.location.search) : null),
    [],
  );
  const [nightAdda, setNightAdda] = useState(() => getNightAddaStatus(Date.now(), mockHour));

  const sessionManager = useMemo(() => new SessionManager(safetySettings), []);
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => sessionManager.getSnapshot());
  const prevLifecycleRef = useRef<SessionSnapshot['lifecycle']>('IDLE');

  // Modals
  const [showSettings, setShowSettings] = useState(false);
  const [showArchitecture, setShowArchitecture] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showReportThanks, setShowReportThanks] = useState(() => promoteReportThankYouOnVisit());
  const [restoredBackup, setRestoredBackup] = useState<EphemeralChatBackup | null>(() =>
    restoreChatBackup(),
  );
  const [reportTargetPost, setReportTargetPost] = useState<PublicFeedPost | null>(null);
  const [activeAuthorCard, setActiveAuthorCard] = useState<{
    card: PublicAliasCard;
    isMine: boolean;
  } | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNightAdda(getNightAddaStatus(Date.now(), mockHour));
    }, 30_000);
    return () => clearInterval(id);
  }, [mockHour]);

  useEffect(() => {
    sessionManager.syncIdentity({
      authorKey: identity.authorKey,
      alias: identity.alias,
      mood: identity.mood,
      allowDirectChat: identity.allowDirectChat,
    });
  }, [sessionManager, identity]);

  useEffect(() => {
    const unsub = sessionManager.subscribe((next) => {
      setSnapshot(next);
      // Local opt-in match-found notification
      if (
        appSettings.notifyMatch &&
        prevLifecycleRef.current !== 'MATCH_FOUND' &&
        next.lifecycle === 'MATCH_FOUND'
      ) {
        maybeNotifyLocal('ম্যাচ পাওয়া গেছে! — STRANGER//LINK', 'তোমার নতুন আড্ডা সঙ্গী তৈরি।');
      }
      // Automatically switch to chat tab when a match or direct handoff starts
      if (
        prevLifecycleRef.current !== 'MATCH_FOUND' &&
        next.lifecycle === 'MATCH_FOUND'
      ) {
        setActiveTab('chat');
      }
      prevLifecycleRef.current = next.lifecycle;
    });
    void sessionManager.connectPresence();
    const onUnload = () => {
      // Save text-only snapshot for 2 minutes in tab-scoped sessionStorage (wiped on End/Next/Block/Panic)
      sessionManager.saveBackupForRefresh();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      unsub();
      window.removeEventListener('beforeunload', onUnload);
      sessionManager.dispose();
    };
  }, [sessionManager, appSettings.notifyMatch]);

  const fetchFeed = useCallback(
    async (query = feedSearch) => {
      setFeedLoading(true);
      setFeedError(null);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        const res = await fetch(`/api/feed/posts?${params.toString()}`, {
          headers: { 'x-author-key': identity.authorKey },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          posts: PublicFeedPost[];
          myShunlamTotal?: number;
        };
        const incoming = data.posts || [];
        setFeedPosts(incoming);

        // Saved posts die with the post — prune bookmarked IDs no longer alive
        const activeIds = new Set(incoming.map((p) => p.id));
        if (!query.trim()) {
          setSavedPostIds((prev) => {
            const pruned = pruneSavedPostIds(prev, activeIds);
            if (pruned.length !== prev.length) saveSavedPostIds(pruned);
            return pruned;
          });
        }

        const totalShunlam = data.myShunlamTotal || 0;
        setMyShunlamTotal(totalShunlam);
        const lastSeen = readLastShunlamSeen();
        if (totalShunlam > lastSeen) {
          saveLastShunlamSeen(totalShunlam);
          setFeedStats((prev) => {
            const next = { ...prev, shunlamReceived: Math.max(prev.shunlamReceived, totalShunlam) };
            saveFeedPersonalStats(next);
            return next;
          });
          if (appSettings.notifyShunlam) {
            maybeNotifyLocal('কেউ একজন শুনলো — ছায়া', 'তোমার পোস্টে একজন “শুনলাম” জানিয়েছে।');
          }
        }
      } catch {
        setFeedError('ছায়া ফিড লোড করা যায়নি। সার্ভার জাগছে কিনা দেখো।');
      } finally {
        setFeedLoading(false);
      }
    },
    [identity.authorKey, feedSearch, appSettings.notifyShunlam],
  );

  useEffect(() => {
    if (activeTab === 'feed' || activeTab === 'profile') {
      void fetchFeed(feedSearch);
    }
  }, [activeTab, feedSearch, fetchFeed]);

  const handleLocaleChange = (next: UiLocale) => {
    setLocale(next);
    saveUiLocale(next);
  };

  const handleAppSettingsChange = (next: LocalAppSettings) => {
    setAppSettings(next);
    saveAppSettings(next);
    if (next.dataSaver !== safetySettings.lowBandwidthMode) {
      const updatedSafety = { ...safetySettings, lowBandwidthMode: next.dataSaver };
      setSafetySettings(updatedSafety);
      sessionManager.updateSafetySettings(updatedSafety);
    }
  };

  const handleSafetyChange = (next: SafetySettings) => {
    setSafetySettings(next);
    sessionManager.updateSafetySettings(next);
  };

  const handleConfirmAge18 = () => {
    if (!age18Accepted) {
      saveAge18Accepted();
      setAge18Accepted(true);
      setPreferences((prev) => ({ ...prev, ageConfirmed18Plus: true }));
    }
  };

  const handleStartChatting = () => {
    const readyPrefs = prepareQuickStartPreferences(preferences);
    handleConfirmAge18();
    setPreferences(readyPrefs);
    setActiveTab('chat');
    void sessionManager.startMatchmaking(readyPrefs);
  };

  const handlePanicExit = () => {
    setShowVerify(false);
    setShowReport(false);
    setReportTargetPost(null);
    setRestoredBackup(null);
    clearChatBackup();
    sessionManager.panicExit();
  };

  const handleCreatePost = async (input: {
    text: string;
    imageDataUrl?: string;
    isDailyAnswer: boolean;
    dailyQuestionText?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetchWithOptionalPow(
        '/api/feed/posts',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-strangerlink-client': '1',
            'x-author-key': identity.authorKey,
          },
        },
        {
          alias: identity.alias,
          mood: identity.mood,
          text: input.text,
          imageDataUrl: input.imageDataUrl,
          isDailyAnswer: input.isDailyAnswer,
          dailyQuestionText: input.dailyQuestionText,
          allowDirectChat: identity.allowDirectChat,
          ageConfirmed18Plus: true,
        },
      );
      const data = (await res.json()) as { post?: PublicFeedPost; error?: string };
      if (!res.ok || !data.post) {
        return { ok: false, error: data.error || 'পোস্ট করা যায়নি।' };
      }
      setFeedPosts((prev) => [data.post!, ...prev]);
      setFeedStats((prev) => {
        const next = { ...prev, posts: prev.posts + 1 };
        saveFeedPersonalStats(next);
        return next;
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
    }
  };

  const handleToggleShunlam = async (postId: string) => {
    try {
      const res = await fetch(`/api/feed/posts/${encodeURIComponent(postId)}/shunlam`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-strangerlink-client': '1',
          'x-author-key': identity.authorKey,
        },
        body: '{}',
      });
      if (!res.ok) return;
      await fetchFeed(feedSearch);
    } catch {
      // ignore transient error
    }
  };

  const handleToggleSave = (postId: string) => {
    setSavedPostIds((prev) => {
      const next = prev.includes(postId) ? prev.filter((id) => id !== postId) : [...prev, postId];
      saveSavedPostIds(next);
      return next;
    });
  };

  const handleBlockAuthor = (authorRef: string) => {
    setBlockedAuthorRefs((prev) => {
      const next = Array.from(new Set([...prev, authorRef]));
      saveBlockedAuthors(next);
      return next;
    });
  };

  const handleOpenAuthorCard = async (post: PublicFeedPost) => {
    const fallbackCard: PublicAliasCard = {
      authorRef: post.authorRef,
      alias: post.alias,
      mood: post.mood,
      postsToday: feedPosts.filter((p) => p.authorRef === post.authorRef).length || 1,
      allowDirectChat: post.allowDirectChat,
      online: post.authorOnline,
    };
    setActiveAuthorCard({ card: fallbackCard, isMine: post.isMine });
    try {
      const res = await fetch(`/api/feed/authors/${encodeURIComponent(post.authorRef)}`);
      if (res.ok) {
        const data = (await res.json()) as { card?: PublicAliasCard };
        if (data.card) {
          setActiveAuthorCard({ card: data.card, isMine: post.isMine });
        }
      }
    } catch {
      // keep optimistic card
    }
  };

  const handleRequestHandoff = (targetAuthorRef: string) => {
    const readyPrefs = prepareQuickStartPreferences(preferences);
    handleConfirmAge18();
    setActiveAuthorCard(null);
    sessionManager.requestChatHandoff(targetAuthorRef, readyPrefs);
  };

  const handleUpdateMood = (mood: string) => {
    const clean = sanitizeMoodLine(mood);
    setIdentity((prev) => {
      const next = { ...prev, mood: clean };
      saveDailyIdentity(next);
      return next;
    });
  };

  const handleToggleAllowDirectChat = (allowed: boolean) => {
    setIdentity((prev) => {
      const next = { ...prev, allowDirectChat: allowed };
      saveDailyIdentity(next);
      return next;
    });
  };

  const handleRerollAlias = () => {
    const res = rerollDailyAlias(identity);
    if (res.ok) {
      setIdentity(res.identity);
    }
    return { ok: res.ok, remaining: res.remaining };
  };

  const handleRequestBrowserNotification = async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    try {
      let perm = window.Notification.permission;
      if (perm === 'default') perm = await window.Notification.requestPermission();
      return perm === 'granted';
    } catch {
      return false;
    }
  };

  const handleClearLocalData = () => {
    clearAllLocalData();
    const freshId = createFreshDailyIdentity();
    saveDailyIdentity(freshId);
    setIdentity(freshId);
    setLocale('bn');
    setAge18Accepted(false);
    setPreferences(createDefaultPreferences(false));
    setAppSettings(createDefaultAppSettings());
    setSavedPostIds([]);
    setBlockedAuthorRefs([]);
    setFeedStats({ posts: 0, shunlamReceived: 0 });
    setMyShunlamTotal(0);
    setFirstVisitSafetySeen(false);
    setFeedSearch('');
  };

  const handleUnifiedReportSubmit = async (
    reason: string,
    details: string,
    selectedMessageIds: string[],
  ): Promise<{ ok: boolean; reportId?: string; expiresAt?: number; error?: string }> => {
    if (reportTargetPost) {
      try {
        const res = await fetchWithOptionalPow(
          `/api/feed/posts/${encodeURIComponent(reportTargetPost.id)}/report`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-strangerlink-client': '1',
            },
          },
          { reason, details },
        );
        const data = (await res.json()) as {
          reportId?: string;
          expiresAt?: number;
          autoHidden?: boolean;
          error?: string;
        };
        if (!res.ok) return { ok: false, error: data.error || 'রিপোর্ট পাঠানো যায়নি।' };
        if (data.autoHidden) {
          setFeedPosts((prev) => prev.filter((p) => p.id !== reportTargetPost.id));
        }
        return { ok: true, reportId: data.reportId, expiresAt: data.expiresAt };
      } catch {
        return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
      }
    }
    return sessionManager.submitReport(reason, details, selectedMessageIds);
  };

  const isQueueOrHandshake =
    snapshot.lifecycle === 'WAITING' ||
    snapshot.lifecycle === 'MATCH_FOUND' ||
    snapshot.lifecycle === 'NEGOTIATING' ||
    snapshot.lifecycle === 'ENCRYPTION_READY';

  const isChatActive =
    snapshot.lifecycle === 'ACTIVE' || snapshot.lifecycle === 'RECONNECTING';

  const myPostsToday = useMemo(() => feedPosts.filter((p) => p.isMine), [feedPosts]);

  return (
    <div
      data-theme-intensity={appSettings.themeIntensity}
      data-night-adda={nightAdda.isNightAdda ? 'true' : 'false'}
      className={`min-h-screen bg-[var(--bg)] text-[var(--text-primary)] ${
        appSettings.reducedMotion ? 'reduce-motion-ui' : ''
      } ${nightAdda.isNightAdda ? 'night-adda-root' : ''}`}
    >
      <TopBar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        lifecycle={snapshot.lifecycle}
        locale={locale}
        onLocaleChange={handleLocaleChange}
        onOpenSettings={() => setShowSettings(true)}
        onOpenArchitecture={() => setShowArchitecture(true)}
        onPanicExit={handlePanicExit}
        onPrimaryStart={handleStartChatting}
      />

      {/* Next-visit report thank-you note (shown ONLY on the visit after submitting a report) */}
      {showReportThanks && (
        <div
          data-testid="report-thank-you-banner"
          role="status"
          className="mx-auto max-w-2xl px-3.5 pt-3 anim-fade-slide"
        >
          <div className="glass-panel rounded-2xl border border-[var(--status-safe)]/35 px-4 py-3 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <HeartHandshake className="h-4 w-4 text-[var(--status-safe)] shrink-0" aria-hidden="true" />
              <p className="text-[var(--text-primary)] leading-relaxed">
                {locale === 'en'
                  ? 'Thank you for your previous report — you helped keep this space safe.'
                  : 'তোমার আগের রিপোর্টের জন্য ধন্যবাদ — প্ল্যাটফর্ম নিরাপদ রাখতে তুমি সাহায্য করেছো।'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                dismissReportThankYou();
                setShowReportThanks(false);
              }}
              aria-label="ধন্যবাদ বার্তা বন্ধ করো"
              className="rounded-lg bg-[var(--status-safe)]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--status-safe)] shrink-0 cursor-pointer"
            >
              {locale === 'en' ? 'OK' : 'ঠিক আছে'}
            </button>
          </div>
        </div>
      )}

      {/* 2-minute accidental refresh backup card (tab-scoped, text-only, auto-expires) */}
      {restoredBackup && (snapshot.lifecycle === 'IDLE' || snapshot.lifecycle === 'TERMINATED') && (
        <div
          data-testid="restored-backup-banner"
          role="region"
          aria-label="সাম্প্রতিক চ্যাট ব্যাকআপ"
          className="mx-auto max-w-2xl px-3.5 pt-3 anim-fade-slide"
        >
          <div className="glass-panel rounded-2xl border border-[var(--accent-connection)]/35 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[var(--text-primary)]">
                {locale === 'en'
                  ? 'Recent chat kept for 2 min after refresh'
                  : 'রিফ্রেশের পর শেষ ২ মিনিটের চ্যাট রাখা হয়েছে'}
                {restoredBackup.peerAlias ? ` · ${restoredBackup.peerAlias}` : ''}
              </p>
              <button
                type="button"
                onClick={() => {
                  clearChatBackup();
                  setRestoredBackup(null);
                }}
                aria-label="ব্যাকআপ মুছে ফেলো"
                className="rounded-lg bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {locale === 'en' ? 'Clear' : 'মুছো'}
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-xl bg-black/20 p-2.5">
              {restoredBackup.messages.slice(-8).map((m) => (
                <p key={m.id} className="text-[11px] text-[var(--text-primary)]/90 break-words">
                  <span className="font-semibold text-[var(--accent-connection)] mr-1.5">
                    {m.sender === 'self' ? (locale === 'en' ? 'You:' : 'তুমি:') : `${restoredBackup.peerAlias || 'সঙ্গী'}:`}
                  </span>
                  {m.text}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* First-visit safety card (shared across chat & feed) */}
      {!firstVisitSafetySeen && (
        <div
          data-testid="first-visit-safety-card"
          role="region"
          aria-label="প্রথমবারের নিরাপত্তা টিপস"
          className="mx-auto max-w-2xl px-3.5 pt-3"
        >
          <div className="glass-panel rounded-2xl border border-[var(--accent-connection)]/35 px-4 py-3 flex items-start justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <Shield className="h-4 w-4 text-[var(--accent-connection)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[var(--text-primary)]">নিরাপদে আড্ডা দাও ({identity.alias})</p>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  ফোন নম্বর, বিকাশ/নগদ বা সোশ্যাল লিংক শেয়ার করো না। অস্বস্তিকর কিছু দেখলেই রিপোর্ট বা ব্লক করো।
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                dismissFirstVisitSafety();
                setFirstVisitSafetySeen(true);
              }}
              data-testid="dismiss-first-visit-safety"
              className="rounded-lg bg-[var(--accent-connection)]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-connection)] shrink-0 cursor-pointer"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}

      {/* Incoming opt-in direct chat handoff prompt */}
      {snapshot.incomingHandoff && (
        <div
          role="alertdialog"
          data-testid="incoming-handoff-banner"
          className="fixed top-16 inset-x-3 z-40 mx-auto max-w-md rounded-2xl border border-emerald-500/50 bg-[var(--surface)] p-4 shadow-2xl space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <MessageCircle className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[var(--text-primary)]">
                {snapshot.incomingHandoff.fromAlias} তোমার সাথে আড্ডা দিতে চায়
              </p>
              {snapshot.incomingHandoff.fromMood && (
                <p className="text-[var(--text-muted)] italic">“{snapshot.incomingHandoff.fromMood}”</p>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="accept-handoff-btn"
              onClick={() => {
                const readyPrefs = prepareQuickStartPreferences(preferences);
                handleConfirmAge18();
                sessionManager.respondToChatHandoff(
                  snapshot.incomingHandoff!.handoffId,
                  true,
                  readyPrefs,
                );
              }}
              className="flex-1 rounded-xl bg-[var(--accent-connection)] px-3 py-2.5 text-xs font-semibold text-[var(--text-on-accent)] min-h-[44px] cursor-pointer"
            >
              আড্ডা শুরু করো
            </button>
            <button
              type="button"
              onClick={() =>
                sessionManager.respondToChatHandoff(snapshot.incomingHandoff!.handoffId, false)
              }
              className="flex-1 rounded-xl border border-[var(--text-primary)]/15 px-3 py-2.5 text-xs text-[var(--text-primary)] min-h-[44px] cursor-pointer"
            >
              এখন না
            </button>
          </div>
        </div>
      )}

      {snapshot.handoffNotice && (
        <div
          role="status"
          className="mx-auto max-w-md px-3.5 pt-2"
        >
          <div className="rounded-xl border border-[var(--accent-connection)]/35 bg-[var(--accent-connection)]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)] flex items-center justify-between gap-2">
            <span>{snapshot.handoffNotice}</span>
            <button
              type="button"
              onClick={() => sessionManager.clearHandoffNotice()}
              aria-label="বার্তা বন্ধ করো"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: আড্ডা (Chat / Landing / Matchmaking) */}
      {activeTab === 'chat' && (
        <>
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
              onOpenReport={() => {
                setReportTargetPost(null);
                setShowReport(true);
              }}
              onOpenWhatsNew={() => setShowWhatsNew(true)}
              lowBandwidthMode={safetySettings.lowBandwidthMode}
              endedReason={snapshot.endedReason}
              rematch={snapshot.rematch}
              completedChatsCount={snapshot.completedChatsCount}
              serverWakingUp={snapshot.serverWakingUp}
              serverRestartBanner={snapshot.serverRestartBanner}
              skipCooldownSec={snapshot.skipCooldownSec}
              personalStats={snapshot.personalStats}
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
              feedPreviewPosts={feedPosts.slice(0, 2)}
              onOpenFeedTab={() => setActiveTab('feed')}
            />
          )}

          {isChatActive && (
            <ChatWorkspace
              locale={locale}
              snapshot={snapshot}
              safetySettings={safetySettings}
              onSendText={(text, exp, replyTo) =>
                void sessionManager.sendChatMessage(text, exp, replyTo)
              }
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
              onShareSameSky={(cityId) => void sessionManager.shareSameSky(cityId)}
              onNextStranger={() => void sessionManager.nextStranger()}
              onBlockAndLeave={() => sessionManager.blockAndLeave()}
              onLeaveSession={() => sessionManager.leaveSession()}
              onPanicExit={handlePanicExit}
              onOpenVerify={() => setShowVerify(true)}
              onOpenReport={() => {
                setReportTargetPost(null);
                setShowReport(true);
              }}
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
        </>
      )}

      {/* TAB 2: ছায়া (Anonymous Daily Feed) */}
      {activeTab === 'feed' && (
        <FeedWorkspace
          locale={locale}
          identity={identity}
          age18Accepted={age18Accepted}
          onConfirmAge18={handleConfirmAge18}
          nightAdda={nightAdda}
          posts={feedPosts}
          loading={feedLoading}
          serverWakingUp={snapshot.serverWakingUp}
          error={feedError}
          searchQuery={feedSearch}
          onSearchChange={setFeedSearch}
          savedIds={savedPostIds}
          blockedRefs={blockedAuthorRefs}
          dataSaver={appSettings.dataSaver}
          onRefresh={() => void fetchFeed(feedSearch)}
          onCreatePost={handleCreatePost}
          onToggleShunlam={(id) => void handleToggleShunlam(id)}
          onToggleSave={handleToggleSave}
          onBlockAuthor={handleBlockAuthor}
          onOpenReportPost={(post) => {
            setReportTargetPost(post);
            setShowReport(true);
          }}
          onOpenAuthorCard={(post) => void handleOpenAuthorCard(post)}
          onOpenRules={() => setShowRules(true)}
        />
      )}

      {/* TAB 3: আমি (Profile & Unified Settings) */}
      {activeTab === 'profile' && (
        <ProfileWorkspace
          locale={locale}
          onLocaleChange={handleLocaleChange}
          identity={identity}
          onUpdateMood={handleUpdateMood}
          onToggleAllowDirectChat={handleToggleAllowDirectChat}
          onRerollAlias={handleRerollAlias}
          personalStats={snapshot.personalStats}
          feedStats={feedStats}
          myPostsToday={myPostsToday}
          myShunlamTotal={myShunlamTotal}
          settings={appSettings}
          onSettingsChange={handleAppSettingsChange}
          onRequestBrowserNotification={handleRequestBrowserNotification}
          onClearLocalData={handleClearLocalData}
          onOpenRules={() => setShowRules(true)}
          onOpenArchitecture={() => setShowArchitecture(true)}
          onOpenAdmin={() => setShowAdmin(true)}
          onOpenWhatsNew={() => setShowWhatsNew(true)}
        />
      )}

      {/* Mobile bottom nav hidden only during active full-screen call/chat to maximize chat space */}
      {!isChatActive && (
        <BottomNav
          activeTab={activeTab}
          locale={locale}
          onChangeTab={setActiveTab}
          hasIncomingHandoff={Boolean(snapshot.incomingHandoff)}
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
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
        {showAdmin && <AdminModerationModal onClose={() => setShowAdmin(false)} />}
        {showWhatsNew && <WhatsNewModal locale={locale} onClose={() => setShowWhatsNew(false)} />}

        {activeAuthorCard && (
          <PublicAliasModal
            card={activeAuthorCard.card}
            isMine={activeAuthorCard.isMine}
            onRequestChat={handleRequestHandoff}
            onClose={() => setActiveAuthorCard(null)}
          />
        )}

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
            messages={reportTargetPost ? [] : snapshot.messages}
            onSubmit={handleUnifiedReportSubmit}
            onBlockAndLeave={() => {
              setShowReport(false);
              if (reportTargetPost) {
                handleBlockAuthor(reportTargetPost.authorRef);
                setReportTargetPost(null);
              } else {
                sessionManager.blockAndLeave();
              }
            }}
            onClose={() => {
              setShowReport(false);
              setReportTargetPost(null);
            }}
          />
        )}
      </Suspense>

      <OfflineBanner />
    </div>
  );
}
