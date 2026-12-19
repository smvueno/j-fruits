// Anonymous play counting (see JBRAND docs/privacy.md, Tracking). No ids, no cookies.
// Each signal goes to Supabase (function jfruits_count, see supabase/play-stats.sql) and, for the
// comparison week, the old ones (start, end, kofi, share) also go to the j-play Worker as before.
// Never awaited, never retried: offline or a slow server can't touch the game.
import { offlineManager } from './offlineManager';

const BASE = 'https://j-play.smvueno.workers.dev/p';
const SB_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const RPC = SB_URL && SB_KEY ? `${SB_URL}/rest/v1/rpc/jfruits_count` : '';
const FIRST_KEY = 'jfruits.firstPlayed';
const LAST_KEY = 'jfruits.lastPlayed';

export type PlayKind = 'new' | 'again' | 'back';
type Signal = { e: string; b?: string; d?: number; s?: number; f?: number; x?: string; t?: number[] };
type EndStats = { score: number; timePlayed?: number; maxTier?: number; reached?: number[] };

let currentKind: PlayKind = 'new';
let startedAt = 0;
let gameNo = 0; // games started in this page visit
let running = false;
let away = false;
let gaveUp = false;
let listening = false;

const localDate = (d: Date = new Date()): string => {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

// 1 when running as the installed home-screen app, else 0.
const appFlag = (): 0 | 1 => {
  try {
    const standalone = typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const ios = typeof navigator !== 'undefined' && (navigator as any).standalone === true;
    return standalone || ios ? 1 : 0;
  } catch {
    return 0;
  }
};

// Whole local days between two YYYY-MM-DD strings, bucketed.
const sinceBucket = (first: string, today: string): string | null => {
  const parse = (v: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  };
  const days = Math.round((parse(today) - parse(first)) / 86400000);
  if (!Number.isFinite(days) || days < 1) return null;
  return days === 1 ? '1' : days <= 7 ? '2-7' : days <= 30 ? '8-30' : '31+';
};

// The device's time zone (e.g. Asia/Tokyo): a rough "where", shared by everyone in that zone.
const timeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

// jplay: the old Worker query, only for the signals it already knew.
const send = (sig: Signal, jplay?: string): void => {
  try {
    if (typeof navigator === 'undefined' || navigator.onLine === false) return;
    const a = appFlag();
    if (jplay && typeof navigator.sendBeacon === 'function') navigator.sendBeacon(`${BASE}?${jplay}&a=${a}`);
    if (RPC && typeof fetch === 'function') {
      fetch(RPC, {
        method: 'POST',
        keepalive: true, // still delivered when the page is closing
        headers: { apikey: SB_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sig, k: currentKind, g: Math.min(gameNo, 3), a, tz: timeZone() }),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      }).catch(() => { });
    }
  } catch {
    // never block the game
  }
};

// Leaving mid-game: "left" when the page is hidden or closed, "returned" when the same game comes back.
// Quits = left - returned.
const onAway = (ev: Event): void => {
  if (!running) return;
  const hidden = ev.type === 'pagehide' || document.visibilityState === 'hidden';
  if (hidden && !away) {
    away = true;
    send({ e: 'left', d: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) });
  } else if (!hidden && away) {
    away = false;
    send({ e: 'returned' });
  }
};

export function playStart(): void {
  try {
    const today = localDate();
    const first = offlineManager.getItem(FIRST_KEY);
    const last = offlineManager.getItem(LAST_KEY);
    const kind: PlayKind = !first ? 'new' : last === today ? 'again' : 'back';
    // b is computed before lastPlayed is updated
    const bucket = kind === 'back' && first ? sinceBucket(first, today) : null;
    if (!first) offlineManager.setItem(FIRST_KEY, today);
    offlineManager.setItem(LAST_KEY, today);
    currentKind = kind;
    startedAt = Date.now();
    gameNo++;
    running = true;
    away = false;
    gaveUp = false;
    if (!listening) {
      listening = true;
      document.addEventListener('visibilitychange', onAway);
      window.addEventListener('pagehide', onAway);
    }
    send({ e: 'start', b: bucket ?? undefined }, `e=start&k=${kind}${bucket ? `&b=${bucket}` : ''}`);
  } catch {
    // ignore
  }
}

// The pause menu's End Game calls this just before the game over, so that end counts as "gave_up".
export function playGiveUp(): void {
  gaveUp = true;
}

// maxTier: biggest fruit this game (0 Cherry .. 9 Watermelon, 10 Watermelon crush). Specials never count.
// reached[tier]: seconds played when that tier first appeared. restart: the pause menu's Restart.
export function playEnd(stats: EndStats, restart = false): void {
  try {
    running = false;
    away = false;
    const ms = typeof stats.timePlayed === 'number' && stats.timePlayed >= 0 ? stats.timePlayed : Date.now() - startedAt;
    const d = Math.max(0, Math.floor(ms / 1000));
    const s = Math.max(0, Math.floor(Number(stats.score) || 0));
    const top = Number(stats.maxTier);
    const known = Number.isFinite(top) && top >= 0;
    const f = known ? Math.min(9, Math.floor(top)) : undefined;
    const t = known ? Array.from({ length: Math.min(10, Math.floor(top)) }, (_, i) => stats.reached?.[i + 1] ?? -1) : undefined;
    const how = restart ? 'restart' : gaveUp ? 'gave_up' : 'over';
    const jplay = restart ? undefined : `e=end&k=${currentKind}&d=${d}${known ? `&f=${f}` : ''}&s=${s}`;
    send({ e: 'end', x: how, d, s, f, t }, jplay);
  } catch {
    // ignore
  }
}

// x=record (new-best card) or link (small link). Fire-and-forget; never delays the link.
export function trackKofi(x: 'record' | 'link'): void {
  send({ e: 'kofi', x }, `e=kofi&k=${currentKind}&x=${x}`);
}

// x=shared (share sheet used) or copied (clipboard fallback). Not called when the player cancels.
export function trackShare(x: 'shared' | 'copied'): void {
  send({ e: 'share', x }, `e=share&k=${currentKind}&x=${x}`);
}

// Personal best on this device: true when score beats the stored best. Updates the stored best.
export function checkPersonalBest(score: number): boolean {
  try {
    const raw = offlineManager.getItem('jfruits.best');
    const best = raw === null ? 0 : Number(raw);
    const prev = Number.isFinite(best) ? best : 0;
    if (score > 0 && score > prev) {
      offlineManager.setItem('jfruits.best', String(score));
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}
