import React, { useState } from 'react';
import { Eye, EyeOff, LogOut, ShieldAlert, Trash2, X } from 'lucide-react';

interface AdminPostRow {
  id: string;
  alias: string;
  text: string;
  hasImage: boolean;
  createdAt: number;
  hidden: boolean;
  reportCount: number;
  reports: Array<{ id: string; reason: string; details: string; createdAt: number }>;
}

interface AdminSecurityStats {
  authFailures: number;
  honeypotHits: number;
  throttledSessions: number;
  blockedPayloads: number;
  canaryTriggers?: number;
  scrapePatterns?: number;
}

interface AdminModerationModalProps {
  onClose: () => void;
}

/**
 * Operator moderation view protected by a short-lived (15 min) IP-bound
 * HttpOnly SameSite=Strict session cookie exchanged from server env ADMIN_TOKEN.
 * Plaintext token is cleared from React memory immediately after session exchange
 * and never written to localStorage or sessionStorage.
 */
export const AdminModerationModal: React.FC<AdminModerationModalProps> = ({ onClose }) => {
  const [token, setToken] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posts, setPosts] = useState<AdminPostRow[]>([]);
  const [aggregates, setAggregates] = useState<{
    postsToday: number;
    reportsToday: number;
    hidesToday: number;
    feedVisitorsToday: number;
  } | null>(null);
  const [security, setSecurity] = useState<AdminSecurityStats | null>(null);

  const loadQueue = async (): Promise<boolean> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/moderation', {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setError('অ্যাক্সেস পাওয়া যায়নি। টোকেন যাচাই করো বা একটু পরে চেষ্টা করো।');
        setUnlocked(false);
        return false;
      }
      const data = (await res.json()) as {
        posts?: AdminPostRow[];
        aggregates?: {
          postsToday: number;
          reportsToday: number;
          hidesToday: number;
          feedVisitorsToday: number;
        };
        security?: AdminSecurityStats;
      };
      setPosts(data.posts || []);
      setAggregates(data.aggregates || null);
      setSecurity(data.security || null);
      setUnlocked(true);
      return true;
    } catch {
      setError('সার্ভারের সাথে সংযোগ করা যায়নি।');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const submitted = token.trim();
    if (!submitted) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-strangerlink-client': '1',
        },
        body: JSON.stringify({ token: submitted }),
      });
      if (!res.ok) {
        setError('অ্যাক্সেস পাওয়া যায়নি।');
        setUnlocked(false);
        setLoading(false);
        return;
      }
      // Clear plaintext secret from React memory as soon as cookie session is established
      setToken('');
      await loadQueue();
    } catch {
      setError('সার্ভারের সাথে সংযোগ করা যায়নি।');
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-strangerlink-client': '1',
        },
        body: '{}',
      });
    } finally {
      setUnlocked(false);
      setPosts([]);
      setAggregates(null);
      setSecurity(null);
      setToken('');
    }
  };

  const performAction = async (postId: string, action: 'hide' | 'restore' | 'delete') => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/posts/${encodeURIComponent(postId)}/action`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-strangerlink-client': '1',
        },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        setError('অ্যাকশন সম্পন্ন করা যায়নি।');
        return;
      }
      await loadQueue();
    } catch {
      setError('অ্যাকশন সম্পন্ন করা যায়নি।');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="অ্যাডমিন মডারেশন প্যানেল"
      data-testid="admin-moderation-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--text-primary)]/12 bg-[var(--surface)] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[var(--text-primary)]/10 pb-3">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[var(--accent-connection)]" aria-hidden="true" />
            <span>অ্যাডমিন মডারেশন</span>
          </h2>
          <div className="flex items-center gap-1">
            {unlocked && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                aria-label="সেশন শেষ করো"
                className="inline-flex h-10 items-center gap-1 rounded-xl px-2.5 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>লগআউট</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করো"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {!unlocked ? (
          <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
            <p className="text-xs text-[var(--text-muted)]">
              সার্ভারের গোপন অপারেটর টোকেন (ন্যূনতম ৩২ অক্ষর) দিয়ে
              ১৫ মিনিটের সুরক্ষিত সেশন শুরু করো। টোকেন ব্রাউজারে সেভ করা হয় না।
            </p>
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="অপারেটর টোকেন"
              data-testid="admin-token-input"
              className="w-full rounded-xl border border-[var(--text-primary)]/15 bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] min-h-[44px]"
            />
            {error && (
              <p role="alert" className="text-xs text-[var(--danger)]" data-testid="admin-error">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={loading || !token.trim()}
              data-testid="admin-login-btn"
              className="w-full rounded-xl bg-[var(--accent-connection)] px-4 py-2.5 text-xs font-semibold text-[var(--text-on-accent)] disabled:opacity-50 min-h-[46px] cursor-pointer"
            >
              {loading ? 'যাচাই হচ্ছে…' : 'প্রবেশ করো'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {aggregates && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                <div className="rounded-xl bg-[var(--surface-elevated)] p-2.5">
                  <p className="font-mono-tabular text-base font-semibold text-[var(--accent-connection)]">
                    {aggregates.postsToday}
                  </p>
                  <p className="text-[var(--text-muted)]">Posts Today</p>
                </div>
                <div className="rounded-xl bg-[var(--surface-elevated)] p-2.5">
                  <p className="font-mono-tabular text-base font-semibold text-[var(--danger)]">
                    {aggregates.reportsToday}
                  </p>
                  <p className="text-[var(--text-muted)]">Reports Today</p>
                </div>
                <div className="rounded-xl bg-[var(--surface-elevated)] p-2.5">
                  <p className="font-mono-tabular text-base font-semibold text-[var(--text-primary)]">
                    {aggregates.hidesToday}
                  </p>
                  <p className="text-[var(--text-muted)]">Hides Today</p>
                </div>
                <div className="rounded-xl bg-[var(--surface-elevated)] p-2.5">
                  <p className="font-mono-tabular text-base font-semibold text-emerald-400">
                    {aggregates.feedVisitorsToday}
                  </p>
                  <p className="text-[var(--text-muted)]">Feed Visitors</p>
                </div>
              </div>
            )}

            {security && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[11px]">
                <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--bg)] p-2">
                  <p className="font-mono-tabular text-sm font-semibold text-[var(--danger)]">
                    {security.authFailures}
                  </p>
                  <p className="text-[var(--text-muted)]">Auth Failures</p>
                </div>
                <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--bg)] p-2">
                  <p className="font-mono-tabular text-sm font-semibold text-[var(--accent-connection)]">
                    {security.honeypotHits}
                  </p>
                  <p className="text-[var(--text-muted)]">Honeypot Hits</p>
                </div>
                <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--bg)] p-2">
                  <p className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                    {security.throttledSessions}
                  </p>
                  <p className="text-[var(--text-muted)]">Throttled</p>
                </div>
                <div className="rounded-xl border border-[var(--text-primary)]/10 bg-[var(--bg)] p-2">
                  <p className="font-mono-tabular text-sm font-semibold text-emerald-400">
                    {security.blockedPayloads}
                  </p>
                  <p className="text-[var(--text-muted)]">Blocked Payloads</p>
                </div>
              </div>
            )}

            {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

            <div className="space-y-2.5">
              {posts.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">কোনো পোস্ট নেই।</p>
              ) : (
                posts.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                      p.hidden
                        ? 'border-[var(--danger)]/40 bg-[var(--danger)]/8'
                        : 'border-[var(--text-primary)]/10 bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--accent-connection)]">{p.alias}</span>
                      <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                        Reports: {p.reportCount} · {p.hidden ? 'HIDDEN' : 'VISIBLE'}
                      </span>
                    </div>
                    <p className="text-[var(--text-primary)] break-words">{p.text}</p>
                    {p.hasImage && <p className="text-[11px] text-[var(--text-muted)]">[সংযুক্ত ছবি আছে]</p>}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {p.hidden ? (
                        <button
                          type="button"
                          onClick={() => void performAction(p.id, 'restore')}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 text-emerald-300 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Restore
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void performAction(p.id, 'hide')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-connection)]/40 bg-[var(--accent-connection)]/12 px-2.5 py-1.5 text-[var(--accent-connection)] cursor-pointer"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> Hide
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void performAction(p.id, 'delete')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger)]/12 px-2.5 py-1.5 text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
