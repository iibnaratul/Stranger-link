import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bookmark,
  BookmarkCheck,
  Flag,
  Flame,
  HeartHandshake,
  Image as ImageIcon,
  MessageCircle,
  Moon,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { getDailyQuestion, getDhakaAddaStatus } from '../core/adda';
import type { UiLocale } from '../core/i18n';
import {
  FEED_POST_MAX_LEN,
  formatRelativeTimeBn,
  formatRemainingTtlBn,
  stripImageExifAndCompress,
  validateFeedPostText,
  type PublicFeedPost,
} from '../core/feed';
import {
  readFeedDraft,
  saveFeedDraft,
  toBanglaDigits,
  type DailyIdentity,
  type NightAddaStatus,
} from '../core/identity';

interface FeedWorkspaceProps {
  locale: UiLocale;
  identity: DailyIdentity;
  age18Accepted: boolean;
  onConfirmAge18: () => void;
  nightAdda: NightAddaStatus;
  posts: PublicFeedPost[];
  loading: boolean;
  serverWakingUp: boolean;
  error: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  savedIds: string[];
  blockedRefs: string[];
  dataSaver: boolean;
  onRefresh: () => void;
  onCreatePost: (input: {
    text: string;
    imageDataUrl?: string;
    isDailyAnswer: boolean;
    dailyQuestionText?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onToggleShunlam: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onBlockAuthor: (authorRef: string) => void;
  onOpenReportPost: (post: PublicFeedPost) => void;
  onOpenAuthorCard: (post: PublicFeedPost) => void;
  onOpenRules: () => void;
}

type FeedFilter = 'all' | 'daily' | 'saved';

export const FeedWorkspace: React.FC<FeedWorkspaceProps> = ({
  locale,
  identity,
  age18Accepted,
  onConfirmAge18,
  nightAdda,
  posts,
  loading,
  serverWakingUp,
  error,
  searchQuery,
  onSearchChange,
  savedIds,
  blockedRefs,
  dataSaver,
  onRefresh,
  onCreatePost,
  onToggleShunlam,
  onToggleSave,
  onBlockAuthor,
  onOpenReportPost,
  onOpenAuthorCard,
  onOpenRules,
}) => {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [draft, setDraft] = useState(() => readFeedDraft());
  const [isDailyAnswer, setIsDailyAnswer] = useState(false);
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ageGateChecked, setAgeGateChecked] = useState(age18Accepted);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dailyQuestion = getDailyQuestion();
  const addaStatus = getDhakaAddaStatus();

  useEffect(() => {
    setAgeGateChecked(age18Accepted);
  }, [age18Accepted]);

  useEffect(() => {
    saveFeedDraft(draft);
  }, [draft]);

  const draftValidation = useMemo(() => {
    if (!draft.trim()) return { ok: true };
    return validateFeedPostText(draft);
  }, [draft]);

  const visiblePosts = useMemo(() => {
    const blockedSet = new Set(blockedRefs);
    const savedSet = new Set(savedIds);
    return posts.filter((p) => {
      if (blockedSet.has(p.authorRef)) return false;
      if (filter === 'daily' && !p.isDailyAnswer) return false;
      if (filter === 'saved' && !savedSet.has(p.id)) return false;
      return true;
    });
  }, [posts, blockedRefs, savedIds, filter]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageNote('EXIF মুছে ছোট করা হচ্ছে…');
    try {
      const res = await stripImageExifAndCompress(file, dataSaver);
      if (!res.ok || !res.dataUrl) {
        setImageNote(res.error || 'ছবি যোগ করা যায়নি।');
        return;
      }
      setImageDataUrl(res.dataUrl);
      const kb = Math.round((res.sizeBytes || 0) / 1024);
      setImageNote(`ছবি প্রস্তুত (${toBanglaDigits(kb)} KB, EXIF মুছে ফেলা হয়েছে)`);
    } catch {
      setImageNote('ছবি প্রক্রিয়া করা যায়নি।');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!age18Accepted && !ageGateChecked) {
      setSubmitError('পোস্ট করতে ১৮+ নিশ্চিতকরণ বক্সে টিক দাও।');
      return;
    }
    const validation = validateFeedPostText(draft);
    if (!validation.ok) {
      setSubmitError(locale === 'en' ? validation.errorEn || null : validation.errorBn || null);
      return;
    }
    if (!age18Accepted && ageGateChecked) {
      onConfirmAge18();
    }
    setSubmitting(true);
    const res = await onCreatePost({
      text: draft.trim(),
      imageDataUrl,
      isDailyAnswer,
      dailyQuestionText: isDailyAnswer ? dailyQuestion.question : undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setSubmitError(res.error || 'পোস্ট করা যায়নি।');
      return;
    }
    setDraft('');
    saveFeedDraft('');
    setImageDataUrl(undefined);
    setImageNote(null);
    setIsDailyAnswer(false);
  };

  return (
    <main
      className={`mx-auto max-w-2xl px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 space-y-4 min-h-[calc(100vh-3.5rem)] ${
        nightAdda.isNightAdda ? 'night-adda-surface' : ''
      }`}
      data-testid="feed-workspace"
    >
      {/* Night Mode 22:00–02:00 "রাতজাগাদের আসর" banner */}
      {nightAdda.isNightAdda && (
        <div
          data-testid="night-adda-banner"
          className="rounded-2xl border border-[#F5B544]/50 bg-gradient-to-r from-[#2A1E0E] via-[#211A14] to-[#1A1614] p-4 flex items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#F5B544]">
              <Moon className="h-4 w-4" aria-hidden="true" />
              <span>{nightAdda.labelBn}</span>
            </p>
            <p className="text-xs text-[#F5F1EB]/80">
              {addaStatus.isActive
                ? 'রাত ১০টার আড্ডা চলছে 🔥 — মনের কথা লিখে ফেলো।'
                : 'রাত ১০টা থেকে ২টা পর্যন্ত বিশেষ রাতজাগা থিম চালু আছে।'}
            </p>
          </div>
          {addaStatus.isActive && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#F5B544] px-2.5 py-1 text-[11px] font-semibold text-[#12100E] shrink-0">
              <Flame className="h-3 w-3" aria-hidden="true" />
              আড্ডা
            </span>
          )}
        </div>
      )}

      {/* Header + Honest Storage Banner */}
      <header className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold text-[#F5F1EB]">
            ছায়া ফিড
          </h1>
          <p className="text-xs text-[#ABA397] leading-relaxed">
            সময়ক্রম অনুযায়ী · কোনো লাইক সংখ্যা নেই · ২৪ ঘণ্টায় বা সার্ভার রিস্টার্টে সব মুছে যায়।
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="ফিড রিফ্রেশ করো"
          className="inline-flex items-center justify-center rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] h-11 w-11 text-[#ABA397] hover:text-[#F5F1EB] shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-[#F5B544]' : ''}`} aria-hidden="true" />
        </button>
      </header>

      {/* Cold-start honest wake state */}
      {serverWakingUp && (
        <div
          role="status"
          data-testid="feed-waking-skeleton"
          className="rounded-2xl border border-[#F5B544]/35 bg-[#1B1815] p-4 flex items-center gap-3"
        >
          <span className="h-3 w-3 rounded-full bg-[#F5B544] animate-pulse shrink-0" aria-hidden="true" />
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-[#F5F1EB]">সার্ভার জাগছে…</p>
            <p className="text-[#ABA397]">রেন্ডার ফ্রি সার্ভার ঘুম থেকে উঠছে, ১০–২৫ সেকেন্ডে পোস্ট দেখা যাবে।</p>
          </div>
        </div>
      )}

      {/* Pinned Daily Question */}
      <section
        data-testid="feed-daily-question"
        className="rounded-2xl border border-[#F5B544]/30 bg-[#1B1815] p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5B544]">
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>আজকের প্রশ্ন (পিন করা)</span>
          </span>
          <button
            type="button"
            onClick={onOpenRules}
            className="text-[11px] text-[#ABA397] underline hover:text-[#F5F1EB] cursor-pointer"
          >
            নিয়মাবলি
          </button>
        </div>
        <p className="text-sm font-medium text-[#F5F1EB] leading-relaxed">
          “{dailyQuestion.question}”
        </p>
        <button
          type="button"
          data-testid="answer-daily-question-btn"
          onClick={() => {
            setIsDailyAnswer(true);
            const el = document.getElementById('chhaya-composer');
            el?.focus();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B544]/15 border border-[#F5B544]/40 px-3 py-2 text-xs font-semibold text-[#F5B544] hover:bg-[#F5B544]/25 min-h-[42px] cursor-pointer"
        >
          এই প্রশ্নের উত্তর লেখো
        </button>
      </section>

      {/* Post Composer */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#F5F1EB]/12 bg-[#1B1815] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#ABA397]">
            পোস্ট করছো হিসেবে:{' '}
            <strong className="text-[#F5B544]" data-testid="composer-alias">
              {identity.alias}
            </strong>
          </span>
          {isDailyAnswer && (
            <button
              type="button"
              onClick={() => setIsDailyAnswer(false)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#F5B544]/15 px-2 py-0.5 text-[11px] text-[#F5B544] cursor-pointer"
            >
              আজকের প্রশ্নের উত্তর <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <textarea
          id="chhaya-composer"
          data-testid="feed-composer-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={FEED_POST_MAX_LEN}
          rows={3}
          placeholder="মন হালকা করতে কিছু লেখো… (ফোন নম্বর, বিকাশ বা লিংক দেওয়া যাবে না)"
          className="w-full resize-none rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] p-3 text-sm text-[#F5F1EB] placeholder:text-[#787066] focus:outline-none focus:ring-2 focus:ring-[#F5B544]/60"
        />

        {imageDataUrl && (
          <div className="relative w-fit">
            <img
              src={imageDataUrl}
              alt="সংযুক্ত ছবির প্রিভিউ"
              className="max-h-40 rounded-xl border border-[#F5F1EB]/15 object-cover"
            />
            <button
              type="button"
              onClick={() => {
                setImageDataUrl(undefined);
                setImageNote(null);
              }}
              aria-label="ছবি সরিয়ে ফেলো"
              className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {imageNote && <p className="text-[11px] text-[#ABA397]">{imageNote}</p>}

        {!draftValidation.ok && (
          <p
            role="alert"
            data-testid="composer-pii-error"
            className="flex items-start gap-1.5 rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/12 px-3 py-2 text-xs text-[#F5F1EB]"
          >
            <ShieldAlert className="h-4 w-4 text-[#E5484D] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{locale === 'en' ? draftValidation.errorEn : draftValidation.errorBn}</span>
          </p>
        )}

        {submitError && (
          <p role="alert" className="text-xs text-[#E5484D]" data-testid="composer-submit-error">
            {submitError}
          </p>
        )}

        {!age18Accepted && (
          <label className="flex items-start gap-2 text-xs text-[#ABA397] cursor-pointer">
            <input
              type="checkbox"
              checked={ageGateChecked}
              onChange={(e) => setAgeGateChecked(e.target.checked)}
              data-testid="feed-age18-checkbox"
              className="mt-0.5 h-4 w-4 accent-[#F5B544]"
            />
            <span>আমার বয়স ১৮+ এবং আমি নিয়ম মেনে ভদ্রভাবে পোস্ট করব।</span>
          </label>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleImagePick(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="ছবি যোগ করো (EXIF মুছে ≤১MB)"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5F1EB]/12 bg-[#24201C] px-3 py-2 text-xs text-[#ABA397] hover:text-[#F5F1EB] min-h-[44px] cursor-pointer"
            >
              <ImageIcon className="h-4 w-4 text-[#F5B544]" aria-hidden="true" />
              <span>ছবি</span>
            </button>
            <span className="text-[11px] font-mono-tabular text-[#ABA397]">
              {toBanglaDigits(draft.length)}/{toBanglaDigits(FEED_POST_MAX_LEN)}
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || !draft.trim() || !draftValidation.ok}
            data-testid="feed-submit-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B544] px-4 py-2 text-xs font-semibold text-[#12100E] hover:bg-[#F8C464] disabled:opacity-50 min-h-[44px] cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{submitting ? 'পোস্ট হচ্ছে…' : 'পোস্ট করো'}</span>
          </button>
        </div>

        <p className="text-[10px] text-[#787066]">
          খসড়া স্বয়ংক্রিয়ভাবে এই ফোনেই সেভ থাকে · সীমা: ঘণ্টায় ৫টি, দিনে ৩০টি · ২৪ ঘণ্টায় মুছে যায়।
        </p>
      </form>

      {/* Search (today's posts by keyword only — no people search) + Filters */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="h-4 w-4 text-[#787066] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            data-testid="feed-search-input"
            placeholder="আজকের পোস্ট খুঁজো (শুধু শব্দ দিয়ে)…"
            aria-label="আজকের পোস্ট খুঁজো"
            className="w-full rounded-xl border border-[#F5F1EB]/12 bg-[#1B1815] pl-9 pr-3 py-2.5 text-xs text-[#F5F1EB] placeholder:text-[#787066] min-h-[44px]"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {([
            ['all', 'সব পোস্ট'],
            ['daily', 'আজকের প্রশ্ন'],
            ['saved', `সংরক্ষিত (${toBanglaDigits(savedIds.length)})`],
          ] as Array<[FeedFilter, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              data-testid={`feed-filter-${id}`}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap min-h-[38px] cursor-pointer ${
                filter === id
                  ? 'border-[#F5B544] bg-[#F5B544]/15 text-[#F5B544]'
                  : 'border-[#F5F1EB]/10 bg-[#1B1815] text-[#ABA397] hover:text-[#F5F1EB]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5484D]/35 bg-[#E5484D]/10 px-4 py-3 text-xs text-[#F5F1EB]">
          {error}
        </div>
      )}

      {/* Feed Stream (strictly chronological) */}
      <section className="space-y-3" aria-label="ছায়া পোস্ট তালিকা">
        {visiblePosts.length === 0 ? (
          <div className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-8 text-center space-y-2">
            <p className="text-sm font-medium text-[#F5F1EB]">
              {loading
                ? 'পোস্ট লোড হচ্ছে…'
                : filter === 'saved'
                  ? 'এখনো কোনো পোস্ট সংরক্ষণ করা হয়নি।'
                  : 'আজকে এখনো কোনো পোস্ট নেই — তুমিই প্রথম শুরু করো!'}
            </p>
            <p className="text-xs text-[#ABA397]">
              পোস্টগুলো ২৪ ঘণ্টা থাকে। কোনো অ্যাকাউন্ট বা ফলোয়ার নেই।
            </p>
          </div>
        ) : (
          visiblePosts.map((post) => {
            const isSaved = savedIds.includes(post.id);
            return (
              <article
                key={post.id}
                data-testid={`feed-post-${post.id}`}
                className="rounded-2xl border border-[#F5F1EB]/10 bg-[#1B1815] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuthorCard(post)}
                    data-testid={`post-author-${post.id}`}
                    className="text-left group cursor-pointer"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#F5B544] group-hover:underline">
                        {post.alias}
                      </span>
                      {post.authorOnline && post.allowDirectChat && !post.isMine && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                          আড্ডায় রাজি
                        </span>
                      )}
                      {post.isMine && (
                        <span className="text-[10px] text-[#ABA397] rounded bg-[#24201C] px-1.5 py-0.5">
                          তুমি
                        </span>
                      )}
                    </div>
                    {post.mood && (
                      <p className="text-[11px] text-[#ABA397] mt-0.5">“{post.mood}”</p>
                    )}
                  </button>
                  <div className="text-right text-[10px] text-[#787066] shrink-0">
                    <p>{formatRelativeTimeBn(post.createdAt)}</p>
                    <p>{formatRemainingTtlBn(post.expiresAt)}</p>
                  </div>
                </div>

                {post.isDailyAnswer && post.dailyQuestionText && (
                  <p className="rounded-xl border border-[#F5B544]/20 bg-[#24201C] px-3 py-2 text-[11px] text-[#F5B544]">
                    আজকের প্রশ্ন: {post.dailyQuestionText}
                  </p>
                )}

                <p className="text-sm text-[#F5F1EB] leading-relaxed whitespace-pre-wrap break-words">
                  {post.text}
                </p>

                {post.imageDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLightboxImage(post.imageDataUrl || null)}
                    className="block w-full overflow-hidden rounded-xl border border-[#F5F1EB]/10 cursor-pointer"
                  >
                    <img
                      src={post.imageDataUrl}
                      alt="পোস্টের ছবি"
                      className="max-h-72 w-full object-cover"
                    />
                  </button>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F5F1EB]/8">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleShunlam(post.id)}
                      data-testid={`shunlam-btn-${post.id}`}
                      aria-pressed={post.hasShunlamByMe}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium min-h-[40px] cursor-pointer ${
                        post.hasShunlamByMe
                          ? 'border-[#F5B544]/60 bg-[#F5B544]/15 text-[#F5B544]'
                          : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB]'
                      }`}
                    >
                      <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>শুনলাম</span>
                      {/* Private count shown ONLY to the author */}
                      {post.isMine && typeof post.shunlamCount === 'number' && (
                        <span
                          className="font-mono-tabular text-[11px] text-[#F5B544]"
                          data-testid={`shunlam-private-count-${post.id}`}
                        >
                          ({toBanglaDigits(post.shunlamCount)})
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSave(post.id)}
                      aria-label={isSaved ? 'সংরক্ষণ থেকে সরাও' : 'সংরক্ষণ করো'}
                      data-testid={`save-btn-${post.id}`}
                      className={`inline-flex items-center justify-center rounded-xl border h-10 w-10 cursor-pointer ${
                        isSaved
                          ? 'border-[#F5B544]/60 bg-[#F5B544]/15 text-[#F5B544]'
                          : 'border-[#F5F1EB]/10 bg-[#24201C] text-[#ABA397] hover:text-[#F5F1EB]'
                      }`}
                    >
                      {isSaved ? <BookmarkCheck className="h-4 w-4" aria-hidden="true" /> : <Bookmark className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!post.isMine && post.authorOnline && post.allowDirectChat && (
                      <button
                        type="button"
                        onClick={() => onOpenAuthorCard(post)}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 min-h-[40px] cursor-pointer"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>আড্ডা দাও</span>
                      </button>
                    )}
                    {!post.isMine && (
                      <>
                        <button
                          type="button"
                          onClick={() => onBlockAuthor(post.authorRef)}
                          aria-label="এই নাম আজকের জন্য ব্লক করো"
                          className="inline-flex items-center justify-center rounded-xl border border-[#F5F1EB]/10 bg-[#24201C] h-10 w-10 text-[#ABA397] hover:text-[#E5484D] cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenReportPost(post)}
                          data-testid={`report-post-btn-${post.id}`}
                          aria-label="পোস্ট রিপোর্ট করো"
                          className="inline-flex items-center justify-center rounded-xl border border-[#E5484D]/25 bg-[#24201C] h-10 w-10 text-[#E5484D] hover:bg-[#E5484D]/12 cursor-pointer"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
        >
          <img
            src={lightboxImage}
            alt="বড় ছবি"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}
    </main>
  );
};
