'use client';

import { FSA_LANDMARKS, type FsaLandmark } from '@/lib/fsa-places';

interface LandmarkChipsProps {
  activeLandmarkId: string | null;
  onSelectLandmark: (lm: FsaLandmark) => void;
}

export default function LandmarkChips({
  activeLandmarkId,
  onSelectLandmark,
}: LandmarkChipsProps) {
  return (
    <nav
      aria-label="Explorar paradas em locais populares"
      className="pointer-events-auto no-scrollbar scroll-fade-x flex items-center gap-2 overflow-x-auto pb-1 pr-6"
    >
      {FSA_LANDMARKS.map((lm) => {
        const isActive = activeLandmarkId === lm.id;
        return (
          <button
            key={lm.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectLandmark(lm)}
            className={`inline-flex min-h-[38px] shrink-0 items-center whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors duration-150 active:scale-[0.98] cursor-pointer ${
              isActive
                ? 'border-transparent app-accent-bg'
                : 'app-panel hover:border-[var(--border-strong)]'
            }`}
          >
            {lm.label}
          </button>
        );
      })}
    </nav>
  );
}
