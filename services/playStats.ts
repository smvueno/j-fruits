// Anonymous play counting (see JBRAND docs/privacy.md, Tracking).
// Beacons: start, end, kofi (tip click), share. Only the fixed parameters below; no ids, no cookies.
import { offlineManager } from './offlineManager';

const BASE = 'https://j-play.smvueno.workers.dev/p';
const FIRST_KEY = 'jfruits.firstPlayed';
const LAST_KEY = 'jfruits.lastPlayed';

export type PlayKind = 'new' | 'again' | 'back';

let currentKind: PlayKind = 'new';
let startedAt = 0;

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

const send = (query: string): void => {
  try {
    query += `&a=${appFlag()}`;
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
    if (navigator.onLine === false) return;
    navigator.sendBeacon(`${BASE}?${query}`);
  } catch {
    // never block the game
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
    send(`e=start&k=${kind}${bucket ? `&b=${bucket}` : ''}`);
  } catch {
    // ignore
  }
}

// maxTier: biggest normal fruit this game (0 Cherry .. 9 Watermelon). Specials never count.
export function playEnd(score: number, playedMs?: number, maxTier?: number): void {
  try {
    const ms = typeof playedMs === 'number' && playedMs >= 0 ? playedMs : Date.now() - startedAt;
    const secs = Math.max(0, Math.floor(ms / 1000));
    const s = Math.max(0, Math.floor(Number(score) || 0));
    const t = Number(maxTier);
    const f = Number.isFinite(t) && t >= 0 ? `&f=${Math.min(9, Math.floor(t))}` : '';
    send(`e=end&k=${currentKind}&d=${secs}${f}&s=${s}`);
  } catch {
    // ignore
  }
}

// x=record (new-best card) or link (small link). Fire-and-forget; never delays the link.
export function trackKofi(x: 'record' | 'link'): void {
  try {
    send(`e=kofi&k=${currentKind}&x=${x}`);
  } catch {
    // ignore
  }
}

// x=shared (share sheet used) or copied (clipboard fallback). Not called when the player cancels.
export function trackShare(x: 'shared' | 'copied'): void {
  try {
    send(`e=share&k=${currentKind}&x=${x}`);
  } catch {
    // ignore
  }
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
