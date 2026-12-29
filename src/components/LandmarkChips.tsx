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
      aria-label="Locais rápidos de Feira de Santana"
      className="pointer-events-auto flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
    >
      {FSA_LANDMARKS.map((lm) => {
        const isActive = activeLandmarkId === lm.id;
        return (
          <button
            key={lm.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectLandmark(lm)}
            className={`inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-xs font-medium transition-colors duration-150 active:scale-[0.98] cursor-pointer ${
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
