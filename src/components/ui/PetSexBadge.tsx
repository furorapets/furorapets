'use client';

import React from 'react';
import { normalizePetSex } from '@/lib/pet-sex';

interface PetSexBadgeProps {
  sex?: string | null;
  labelPrefix?: string;
  showAny?: boolean;
  mismatch?: boolean;
  className?: string;
}

export default function PetSexBadge({
  sex,
  labelPrefix,
  showAny = false,
  mismatch = false,
  className = '',
}: PetSexBadgeProps) {
  const norm = normalizePetSex(sex);

  if (!norm) {
    if (!showAny) return null;
    return (
      <span
        className={`inline-flex items-center px-1.5 py-px rounded text-[10px] font-medium leading-tight border bg-slate-50 text-slate-500 border-slate-200 whitespace-nowrap ${className}`}
      >
        {labelPrefix ? `${labelPrefix} ` : ''}Any
      </span>
    );
  }

  const label = norm === 'MALE' ? 'Male' : 'Female';
  const style = mismatch
    ? 'bg-white text-rose-700 border-rose-300 font-bold'
    : 'bg-slate-50 text-slate-700 border-slate-200 font-semibold';

  return (
    <span
      className={`inline-flex items-center px-1.5 py-px rounded text-[10px] leading-tight border whitespace-nowrap ${style} ${className}`}
    >
      {labelPrefix ? `${labelPrefix} ` : ''}
      {label}
      {mismatch ? ' (Mismatch)' : ''}
    </span>
  );
}
