import crypto from 'node:crypto';
import { getDhakaDateKey, sanitizeAlias, sanitizeMoodLine } from '../src/core/identity';
import {
  FEED_AUTO_HIDE_REPORTS,
  FEED_MAX_IMAGE_BYTES,
  FEED_POST_TTL_MS,
  FEED_RATE_LIMIT_PER_DAY,
  FEED_RATE_LIMIT_PER_HOUR,
  validateFeedPostText,
  type PublicAliasCard,
  type PublicFeedPost,
} from '../src/core/feed';
import {
  FEED_MAX_PAGE_SIZE,
  safeEqualConstantTime,
  validateAdminTokenStrength,
} from './durgo';
import {
  IsolatedMediaStore,
  sanitizeUploadedImageDataUrl,
  type StoredMediaEntry,
} from './mediaSanitizer';

export interface StoredFeedPost {
  id: string;
  authorRef: string;
  alias: string;
  mood: string;
  text: string;
  imageDataUrl?: string;
  mediaFilename?: string;
  createdAt: number;
  expiresAt: number;
  dhakaDateKey: string;
  isDailyAnswer: boolean;
  dailyQuestionText?: string;
  allowDirectChat: boolean;
  shunlamBy: Set<string>; // opaque daily hashes of reactors
  reportHashes: Set<string>; // opaque reporter ipHash (deduped)
  reports: Array<{ id: string; reason: string; details: string; createdAt: number }>;
  hidden: boolean;
}

export interface FeedAggregateStats {
  postsToday: number;
  reportsToday: number;
  hidesToday: number;
  feedVisitorsToday: number;
}

export interface AdminModerationPostView {
  id: string;
  alias: string;
  text: string;
  hasImage: boolean;
  createdAt: number;
  expiresAt: number;
  hidden: boolean;
  reportCount: number;
  reports: Array<{ id: string; reason: string; details: string; createdAt: number }>;
}

/**
 * Storage interface allowing seamless future migration from InMemoryFeedStore
 * to a persistent backend (e.g., Neon Postgres or Cloudflare D1) without changing
 * route handlers or frontend code.
 */
export interface FeedStore {
  deriveAuthorRef(authorKey: string): string;
  recordVisitor(visitorHash: string, now?: number): void;
  createPost(input: {
    authorKey: string;
    ipHash: string;
    alias: string;
    mood: string;
    text: string;
    imageDataUrl?: string;
    isDailyAnswer?: boolean;
    dailyQuestionText?: string;
    allowDirectChat?: boolean;
    now?: number;
  }): { ok: boolean; status: number; post?: PublicFeedPost; error?: string };
  listPosts(options: {
    viewerAuthorRef?: string;
    query?: string;
    filter?: 'all' | 'daily' | 'mine';
    onlineRefs?: Set<string>;
    beforeTs?: number;
    limit?: number;
    now?: number;
  }): PublicFeedPost[];
  getMediaEntry(filename: string, now?: number): StoredMediaEntry | null;
  toggleShunlam(
    postId: string,
    reactorRef: string,
    now?: number,
  ): { ok: boolean; status: number; active?: boolean; error?: string };
  reportPost(
    postId: string,
    reporterIpHash: string,
    reason: string,
    details?: string,
    now?: number,
  ): { ok: boolean; status: number; reportId?: string; autoHidden?: boolean; error?: string };
  getPublicAliasCard(
    authorRef: string,
    onlineInfo?: { online: boolean; alias?: string; mood?: string; allowDirectChat?: boolean },
    now?: number,
  ): PublicAliasCard | null;
  listForAdmin(now?: number): AdminModerationPostView[];
  applyAdminAction(
    postId: string,
    action: 'hide' | 'restore' | 'delete',
    now?: number,
  ): { ok: boolean; status: number; error?: string };
  getAggregateStats(now?: number): FeedAggregateStats;
  getMyShunlamTotal(authorRef: string, now?: number): number;
  pruneExpired(now?: number): number;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Strictly validates an uploaded base64 image data URI:
 * - Allowlist MIME (never SVG/HTML)
 * - Decoded size <= 1 MB
 * - Magic byte header verification
 */
export function validateImageDataUrl(raw: unknown): { ok: boolean; dataUrl?: string; error?: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true };
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid image payload.' };
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: 'Only JPG, PNG, or WebP images are accepted.' };
  }
  const mime = match[1];
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    return { ok: false, error: 'Unsupported image format.' };
  }
  const b64 = match[2];
  let buf: Buffer;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    return { ok: false, error: 'Corrupted image encoding.' };
  }
  if (buf.length < 12 || buf.length > FEED_MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image must be 1 MB or smaller.' };
  }

  let validMagic = false;
  if (mime === 'image/jpeg') {
    validMagic = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  } else if (mime === 'image/png') {
    validMagic =
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a;
  } else if (mime === 'image/webp') {
    validMagic =
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (!validMagic) {
    return { ok: false, error: 'Image file header did not match its format.' };
  }

  return { ok: true, dataUrl: `data:${mime};base64,${b64}` };
}

export class InMemoryFeedStore implements FeedStore {
  private readonly salt: Buffer;
  private readonly mediaStore = new IsolatedMediaStore();
  private posts = new Map<string, StoredFeedPost>();
  private postRateBuckets = new Map<string, number[]>(); // ipHash/authorRef -> timestamps
  private currentDayKey: string;
  private postsToday = 0;
  private reportsToday = 0;
  private hidesToday = 0;
  private visitorHashesToday = new Set<string>();

  constructor(salt?: Buffer, now = Date.now()) {
    this.salt = salt ?? crypto.randomBytes(32);
    this.currentDayKey = getDhakaDateKey(now);
  }

  private rollDayIfNeeded(now: number): void {
    const today = getDhakaDateKey(now);
    if (today !== this.currentDayKey) {
      this.currentDayKey = today;
      this.postsToday = 0;
      this.reportsToday = 0;
      this.hidesToday = 0;
      this.visitorHashesToday.clear();
    }
  }

  deriveAuthorRef(authorKey: string): string {
    const clean = (authorKey || '').trim();
    if (!clean) return 'anon';
    return crypto
      .createHmac('sha256', this.salt)
      .update(`author:${clean}`)
      .digest('hex')
      .slice(0, 20);
  }

  recordVisitor(visitorHash: string, now = Date.now()): void {
    this.rollDayIfNeeded(now);
    if (visitorHash) {
      this.visitorHashesToday.add(visitorHash);
    }
  }

  private checkPostRate(key: string, now: number): { allowed: boolean; error?: string } {
    const dayAgo = now - FEED_POST_TTL_MS;
    const hourAgo = now - 3_600_000;
    const arr = (this.postRateBuckets.get(key) || []).filter((ts) => ts > dayAgo);
    this.postRateBuckets.set(key, arr);
    const inHour = arr.filter((ts) => ts > hourAgo).length;
    if (inHour >= FEED_RATE_LIMIT_PER_HOUR) {
      return {
        allowed: false,
        error: `প্রতি ঘণ্টায় সর্বোচ্চ ${FEED_RATE_LIMIT_PER_HOUR}টি পোস্ট করা যাবে। একটু পরে আবার চেষ্টা করো।`,
      };
    }
    if (arr.length >= FEED_RATE_LIMIT_PER_DAY) {
      return {
        allowed: false,
        error: `আজকের সর্বোচ্চ ${FEED_RATE_LIMIT_PER_DAY}টি পোস্টের সীমা শেষ হয়েছে।`,
      };
    }
    return { allowed: true };
  }

  private recordPostRate(key: string, now: number): void {
    const dayAgo = now - FEED_POST_TTL_MS;
    const arr = (this.postRateBuckets.get(key) || []).filter((ts) => ts > dayAgo);
    arr.push(now);
    this.postRateBuckets.set(key, arr);
  }

  createPost(input: {
    authorKey: string;
    ipHash: string;
    alias: string;
    mood: string;
    text: string;
    imageDataUrl?: string;
    isDailyAnswer?: boolean;
    dailyQuestionText?: string;
    allowDirectChat?: boolean;
    now?: number;
  }): { ok: boolean; status: number; post?: PublicFeedPost; error?: string } {
    const now = input.now ?? Date.now();
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);

    const validation = validateFeedPostText(input.text);
    if (!validation.ok) {
      return { ok: false, status: 400, error: validation.errorBn || validation.errorEn };
    }

    const imageCheck = sanitizeUploadedImageDataUrl(input.imageDataUrl);
    if (!imageCheck.ok) {
      return { ok: false, status: 400, error: imageCheck.error };
    }

    const authorRef = this.deriveAuthorRef(input.authorKey);
    const ipRate = this.checkPostRate(`ip:${input.ipHash}`, now);
    if (!ipRate.allowed) return { ok: false, status: 429, error: ipRate.error };
    const authRate = this.checkPostRate(`au:${authorRef}`, now);
    if (!authRate.allowed) return { ok: false, status: 429, error: authRate.error };

    this.recordPostRate(`ip:${input.ipHash}`, now);
    this.recordPostRate(`au:${authorRef}`, now);

    let mediaFilename: string | undefined;
    let publicMediaUrl: string | undefined;
    if (imageCheck.buffer && imageCheck.mime && imageCheck.ext) {
      mediaFilename = this.mediaStore.store(
        imageCheck.mime,
        imageCheck.ext,
        imageCheck.buffer,
        FEED_POST_TTL_MS,
        now,
      );
      publicMediaUrl = `/api/media/${mediaFilename}`;
    }

    const id = `pst_${crypto.randomBytes(6).toString('hex')}`;
    const stored: StoredFeedPost = {
      id,
      authorRef,
      alias: sanitizeAlias(input.alias),
      mood: sanitizeMoodLine(input.mood || ''),
      text: input.text.trim(),
      imageDataUrl: publicMediaUrl,
      mediaFilename,
      createdAt: now,
      expiresAt: now + FEED_POST_TTL_MS,
      dhakaDateKey: getDhakaDateKey(now),
      isDailyAnswer: input.isDailyAnswer === true,
      dailyQuestionText:
        input.isDailyAnswer && typeof input.dailyQuestionText === 'string'
          ? input.dailyQuestionText.trim().slice(0, 180)
          : undefined,
      allowDirectChat: input.allowDirectChat !== false,
      shunlamBy: new Set(),
      reportHashes: new Set(),
      reports: [],
      hidden: false,
    };

    this.posts.set(id, stored);
    this.postsToday += 1;

    return {
      ok: true,
      status: 201,
      post: this.toPublicPost(stored, authorRef, new Set([authorRef])),
    };
  }

  private toPublicPost(
    post: StoredFeedPost,
    viewerAuthorRef: string | undefined,
    onlineRefs: Set<string>,
  ): PublicFeedPost {
    const isMine = Boolean(viewerAuthorRef && viewerAuthorRef === post.authorRef);
    return {
      id: post.id,
      authorRef: post.authorRef,
      alias: post.alias,
      mood: post.mood,
      text: post.text,
      imageDataUrl: post.imageDataUrl,
      createdAt: post.createdAt,
      expiresAt: post.expiresAt,
      isDailyAnswer: post.isDailyAnswer,
      dailyQuestionText: post.dailyQuestionText,
      allowDirectChat: post.allowDirectChat,
      authorOnline: onlineRefs.has(post.authorRef),
      isMine,
      hasShunlamByMe: Boolean(viewerAuthorRef && post.shunlamBy.has(viewerAuthorRef)),
      // Private "শুনলাম" count is strictly visible ONLY to the post author
      ...(isMine ? { shunlamCount: post.shunlamBy.size } : {}),
    };
  }

  listPosts(options: {
    viewerAuthorRef?: string;
    query?: string;
    filter?: 'all' | 'daily' | 'mine';
    onlineRefs?: Set<string>;
    beforeTs?: number;
    limit?: number;
    now?: number;
  }): PublicFeedPost[] {
    const now = options.now ?? Date.now();
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);

    const q = (options.query || '').trim().toLowerCase().slice(0, 80);
    const onlineRefs = options.onlineRefs ?? new Set<string>();
    const results: StoredFeedPost[] = [];

    for (const post of this.posts.values()) {
      if (post.hidden) continue;
      if (typeof options.beforeTs === 'number' && post.createdAt >= options.beforeTs) continue;
      if (options.filter === 'daily' && !post.isDailyAnswer) continue;
      if (options.filter === 'mine' && post.authorRef !== options.viewerAuthorRef) continue;
      if (q && !post.text.toLowerCase().includes(q) && !(post.dailyQuestionText || '').toLowerCase().includes(q)) {
        continue;
      }
      results.push(post);
    }

    // Strictly chronological (newest first), zero algorithmic ranking
    results.sort((a, b) => b.createdAt - a.createdAt);
    const maxItems = Math.min(
      FEED_MAX_PAGE_SIZE,
      Math.max(1, options.limit ?? FEED_MAX_PAGE_SIZE),
    );
    return results
      .slice(0, maxItems)
      .map((p) => this.toPublicPost(p, options.viewerAuthorRef, onlineRefs));
  }

  getMediaEntry(filename: string, now = Date.now()): StoredMediaEntry | null {
    this.pruneExpired(now);
    return this.mediaStore.get(filename, now);
  }

  toggleShunlam(
    postId: string,
    reactorRef: string,
    now = Date.now(),
  ): { ok: boolean; status: number; active?: boolean; error?: string } {
    this.pruneExpired(now);
    const post = this.posts.get(postId);
    if (!post || post.hidden) {
      return { ok: false, status: 404, error: 'পোস্টটি পাওয়া যায়নি বা মুছে গেছে।' };
    }
    if (!reactorRef || reactorRef === 'anon') {
      return { ok: false, status: 400, error: 'Valid session key required.' };
    }
    if (post.shunlamBy.has(reactorRef)) {
      post.shunlamBy.delete(reactorRef);
      return { ok: true, status: 200, active: false };
    }
    post.shunlamBy.add(reactorRef);
    return { ok: true, status: 200, active: true };
  }

  reportPost(
    postId: string,
    reporterIpHash: string,
    reason: string,
    details = '',
    now = Date.now(),
  ): { ok: boolean; status: number; reportId?: string; autoHidden?: boolean; error?: string } {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    const post = this.posts.get(postId);
    if (!post) {
      return { ok: false, status: 404, error: 'পোস্টটি পাওয়া যায়নি।' };
    }
    const cleanReason = (reason || '').trim().slice(0, 80);
    if (!cleanReason) {
      return { ok: false, status: 400, error: 'Report reason is required.' };
    }

    const alreadyReportedBySameIp = post.reportHashes.has(reporterIpHash);
    const reportId = `FRPT-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    if (!alreadyReportedBySameIp) {
      post.reportHashes.add(reporterIpHash);
      post.reports.push({
        id: reportId,
        reason: cleanReason,
        details: (details || '').trim().slice(0, 400),
        createdAt: now,
      });
      this.reportsToday += 1;
    }

    let autoHidden = false;
    if (!post.hidden && post.reportHashes.size >= FEED_AUTO_HIDE_REPORTS) {
      post.hidden = true;
      this.hidesToday += 1;
      autoHidden = true;
    }

    return { ok: true, status: 201, reportId, autoHidden };
  }

  getPublicAliasCard(
    authorRef: string,
    onlineInfo?: { online: boolean; alias?: string; mood?: string; allowDirectChat?: boolean },
    now = Date.now(),
  ): PublicAliasCard | null {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    let postsToday = 0;
    let latestPost: StoredFeedPost | null = null;
    for (const post of this.posts.values()) {
      if (post.hidden) continue;
      if (post.authorRef === authorRef) {
        postsToday += 1;
        if (!latestPost || post.createdAt > latestPost.createdAt) {
          latestPost = post;
        }
      }
    }

    if (!latestPost && !onlineInfo?.online) return null;

    return {
      authorRef,
      alias: onlineInfo?.alias || latestPost?.alias || 'বেনামী',
      mood: onlineInfo?.mood ?? latestPost?.mood ?? '',
      postsToday,
      allowDirectChat: onlineInfo ? Boolean(onlineInfo.allowDirectChat) : Boolean(latestPost?.allowDirectChat),
      online: Boolean(onlineInfo?.online),
    };
  }

  listForAdmin(now = Date.now()): AdminModerationPostView[] {
    this.pruneExpired(now);
    const rows: AdminModerationPostView[] = [];
    for (const post of this.posts.values()) {
      rows.push({
        id: post.id,
        alias: post.alias,
        text: post.text,
        hasImage: Boolean(post.imageDataUrl),
        createdAt: post.createdAt,
        expiresAt: post.expiresAt,
        hidden: post.hidden,
        reportCount: post.reportHashes.size,
        reports: [...post.reports],
      });
    }
    rows.sort((a, b) => {
      if (b.reportCount !== a.reportCount) return b.reportCount - a.reportCount;
      return b.createdAt - a.createdAt;
    });
    return rows;
  }

  applyAdminAction(
    postId: string,
    action: 'hide' | 'restore' | 'delete',
    now = Date.now(),
  ): { ok: boolean; status: number; error?: string } {
    this.rollDayIfNeeded(now);
    const post = this.posts.get(postId);
    if (!post) return { ok: false, status: 404, error: 'Post not found.' };
    if (action === 'delete') {
      if (post.mediaFilename) this.mediaStore.delete(post.mediaFilename);
      this.posts.delete(postId);
      return { ok: true, status: 200 };
    }
    if (action === 'hide') {
      if (!post.hidden) {
        post.hidden = true;
        this.hidesToday += 1;
      }
      return { ok: true, status: 200 };
    }
    if (action === 'restore') {
      post.hidden = false;
      post.reportHashes.clear();
      return { ok: true, status: 200 };
    }
    return { ok: false, status: 400, error: 'Unknown action.' };
  }

  getMyShunlamTotal(authorRef: string, now = Date.now()): number {
    this.pruneExpired(now);
    let total = 0;
    for (const post of this.posts.values()) {
      if (post.authorRef === authorRef) {
        total += post.shunlamBy.size;
      }
    }
    return total;
  }

  getAggregateStats(now = Date.now()): FeedAggregateStats {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    return {
      postsToday: this.postsToday,
      reportsToday: this.reportsToday,
      hidesToday: this.hidesToday,
      feedVisitorsToday: this.visitorHashesToday.size,
    };
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [id, post] of this.posts.entries()) {
      if (now >= post.expiresAt) {
        if (post.mediaFilename) this.mediaStore.delete(post.mediaFilename);
        this.posts.delete(id);
        removed += 1;
      }
    }
    this.mediaStore.pruneExpired(now);
    const dayAgo = now - FEED_POST_TTL_MS;
    for (const [key, timestamps] of this.postRateBuckets.entries()) {
      const kept = timestamps.filter((t) => t > dayAgo);
      if (kept.length === 0) this.postRateBuckets.delete(key);
      else this.postRateBuckets.set(key, kept);
    }
    return removed;
  }
}

export function verifyAdminBearerToken(
  authHeader: string | undefined,
  configuredToken: string | undefined,
): { ok: boolean; status: number; error?: string } {
  const expected = (configuredToken || '').trim();
  const strength = validateAdminTokenStrength(expected);
  if (!strength.ok) {
    return { ok: false, status: 404, error: 'Not found.' };
  }
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 404, error: 'Not found.' };
  }
  const supplied = authHeader.slice(7).trim();
  if (!safeEqualConstantTime(supplied, expected)) {
    return { ok: false, status: 404, error: 'Not found.' };
  }
  return { ok: true, status: 200 };
}
