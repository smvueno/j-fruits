// Anonymous play counting (see JBRAND docs/privacy.md, Tracking).
// Two beacons only: game start and game end. No ids, no cookies, nothing else is sent.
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

const send = (query: string): void => {
  try {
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
    if (!first) offlineManager.setItem(FIRST_KEY, today);
    offlineManager.setItem(LAST_KEY, today);
    currentKind = kind;
    startedAt = Date.now();
    send(`e=start&k=${kind}`);
  } catch {
    // ignore
  }
}

export function playEnd(score: number, playedMs?: number): void {
  try {
    const ms = typeof playedMs === 'number' && playedMs >= 0 ? playedMs : Date.now() - startedAt;
    const secs = Math.max(0, Math.floor(ms / 1000));
    const s = Math.max(0, Math.floor(Number(score) || 0));
    send(`e=end&k=${currentKind}&d=${secs}&s=${s}`);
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
