import React, { useState } from 'react';
import { Share2, Check } from 'lucide-react';
import { trackShare } from '../services/playStats';

export const GAME_URL = 'https://smvueno.github.io/j-fruits/play/';

export const buildShareText = (score: number) =>
  `I scored ${Math.floor(score).toLocaleString('en-US')} in J-FRUITS 🍉 Can you beat it?`;

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export const ShareScoreButton: React.FC<{ score: number }> = ({ score }) => {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const text = buildShareText(score);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url: GAME_URL });
        trackShare('shared');
        return;
      } catch (e) {
        // The player closed the share sheet: do nothing.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    if (await copyToClipboard(`${text} ${GAME_URL}`)) {
      trackShare('copied');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <button
      onClick={handleShare}
      className="w-full mt-3 font-bold text-base py-2 rounded-2xl bg-sky-100 hover:bg-sky-200 text-sky-700 active:scale-95 transition-all flex items-center justify-center gap-2 shrink-0"
    >
      {copied ? <Check size={18} strokeWidth={3} /> : <Share2 size={18} />}
      {copied ? 'Copied!' : 'Share my score'}
    </button>
  );
};
