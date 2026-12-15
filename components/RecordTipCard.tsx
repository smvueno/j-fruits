import React from 'react';
import { trackKofi } from '../services/playStats';

export const RecordTipCard: React.FC = () => (
  <div
    data-testid="kofi-record-card"
    className="w-full mt-3 flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl p-2.5 text-left shrink-0"
  >
    <img
      src={`${import.meta.env.BASE_URL}img/jens.png`}
      alt="Jens, the maker of J-FRUITS"
      width={44}
      height={44}
      className="w-11 h-11 rounded-full object-cover shrink-0 border-2 border-white shadow"
    />
    <div className="flex-1 min-w-0 sm:flex sm:items-center sm:gap-3">
      <p className="flex-1 text-sm font-bold text-slate-700 leading-snug">
        New record! If J-FRUITS made you smile, a coffee would make my day ☕
      </p>
      <a
        href="https://ko-fi.com/jensmadsen"
        target="_blank"
        rel="noopener"
        onClick={() => trackKofi('record')}
        className="inline-block mt-2 sm:mt-0 shrink-0 text-sm font-bold bg-amber-500 hover:bg-amber-400 text-white px-3 py-1.5 rounded-xl active:scale-95 transition-all"
      >
        Tip on Ko-fi
      </a>
    </div>
  </div>
);
