'use client';

import type { ReactNode } from 'react';

export type RoutePlateVariant =
  | 'dark'
  | 'accent'
  | 'colored'
  | 'subtle'
  | 'neutral'
  | 'solid'
  | 'soft';

export interface RoutePlateProps {
  sigla: string;
  variant?: RoutePlateVariant;
  color?: string;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  className?: string;
}

export default function RoutePlate({
  sigla,
  variant = 'dark',
  color,
  size = 'md',
  icon,
  className = '',
}: RoutePlateProps) {
  let variantClass: string;
  switch (variant) {
    case 'accent':
    case 'solid':
      variantClass = 'app-accent-bg border border-transparent';
      break;
    case 'colored':
      variantClass = 'text-white border border-transparent';
      break;
    case 'subtle':
      variantClass = 'app-subtle border app-border';
      break;
    case 'soft':
      variantClass = 'app-accent-soft border border-transparent';
      break;
    case 'neutral':
    case 'dark':
    default:
      variantClass = 'app-plate-dark border border-transparent';
      break;
  }

  const sizeClass =
    size === 'sm'
      ? 'min-w-10 px-1.5 py-0.5 text-[11px]'
      : 'min-w-12 px-2 py-1 text-xs';

  return (
    <span
      className={`font-signage inline-flex shrink-0 items-center justify-center gap-1 rounded-[6px] font-semibold leading-none ${sizeClass} ${variantClass} ${className}`}
      style={variant === 'colored' && color ? { backgroundColor: color } : undefined}
    >
      {icon}
      <span>{sigla}</span>
    </span>
  );
}
