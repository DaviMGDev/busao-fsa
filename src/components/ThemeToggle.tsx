'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type ResolvedTheme = 'light' | 'dark';

interface ThemeToggleProps {
  onResolvedChange?: (theme: ResolvedTheme) => void;
  className?: string;
}

const STORAGE_KEY = 'color-scheme';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredOverride(): ResolvedTheme | null {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applyMeta(override: ResolvedTheme | null) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', override ?? 'light dark');
  }
}

export default function ThemeToggle({ onResolvedChange, className }: ThemeToggleProps) {
  const [resolved, setResolved] = useState<ResolvedTheme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const sync = () => {
      const override = getStoredOverride();
      applyMeta(override);
      const next = override ?? getSystemTheme();
      setResolved(next);
      onResolvedChange?.(next);
    };

    sync();
    setMounted(true);

    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMedia = () => {
      const override = getStoredOverride();
      if (!override) {
        const next = getSystemTheme();
        setResolved(next);
        onResolvedChange?.(next);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) {
        sync();
      }
    };

    const handleSync = () => sync();

    mql.addEventListener('change', handleMedia);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('busao-theme-change', handleSync);
    return () => {
      mql.removeEventListener('change', handleMedia);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('busao-theme-change', handleSync);
    };
  }, [onResolvedChange]);

  const handleToggle = () => {
    const system = getSystemTheme();
    const override = getStoredOverride();
    const currentRendered = override ?? system;
    const target: ResolvedTheme = currentRendered === 'dark' ? 'light' : 'dark';
    const nextOverride: ResolvedTheme | null = target === system ? null : target;

    try {
      if (nextOverride) {
        window.localStorage.setItem(STORAGE_KEY, nextOverride);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }

    applyMeta(nextOverride);
    setResolved(target);
    onResolvedChange?.(target);
    window.dispatchEvent(new Event('busao-theme-change'));
  };

  const label =
    resolved === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro';

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={label}
      title={label}
      className={
        className ??
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] active:scale-[0.98] md:h-10 md:w-10 cursor-pointer'
      }
    >
      {mounted && resolved === 'dark' ? (
        <Sun className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Moon className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
      )}
    </button>
  );
}
