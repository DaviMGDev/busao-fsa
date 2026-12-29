'use client';

import type { ReactNode } from 'react';

interface RoutePlateProps {
  sigla: string;
  variant?: 'solid' | 'soft' | 'colored';
  color?: string;
  icon?: ReactNode;
  className?: string;
}

export default function RoutePlate({
  sigla,
  variant = 'soft',
  color,
  icon,
  className = '',
}: RoutePlateProps) {
  const variantClass =
    variant === 'solid'
      ? 'app-accent-bg'
      : variant === 'colored'
        ? 'text-white'
        : 'app-accent-soft';

  return (
    <span
      className={`font-signage inline-flex min-w-12 shrink-0 items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium leading-none ${variantClass} ${className}`}
      style={variant === 'colored' && color ? { backgroundColor: color } : undefined}
    >
      {icon}
      <span>{sigla}</span>
    </span>
  );
}
