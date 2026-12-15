// Test-only helper, served by the Vite dev server. Headless Chromium cannot start the
// PixiJS game, so tests mount the real GameOverScreen directly with chosen props.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { GameOverScreen } from '../../components/GameOverScreen';

export function mountGameOver(score: number, leaderboard: { name: string; score: number }[], isNewHigh: boolean, isPersonalBest = false) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  createRoot(host).render(
    <GameOverScreen
      stats={{ score, timePlayed: 95000, maxTier: 6 } as any}
      isNewHigh={isNewHigh}
      isPersonalBest={isPersonalBest}
      leaderboard={leaderboard.map(l => ({ ...l, timePlayed: 60000, maxTier: 5, date: '2026-01-01' })) as any}
      isLocalOnly={false}
      onRestart={() => { (window as any).__restarted = true; }}
      onMenu={() => {}}
      onSaveScore={() => {}}
    />
  );
}
