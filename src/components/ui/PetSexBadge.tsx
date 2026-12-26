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
        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border bg-slate-50 text-slate-600 border-slate-200 whitespace-nowrap ${className}`}
      >
        {labelPrefix ? `${labelPrefix} ` : ''}Any Sex
      </span>
    );
  }

  const isMale = norm === 'MALE';
  const style = mismatch
    ? 'bg-rose-50 text-rose-800 border-rose-300'
    : isMale
    ? 'bg-sky-50 text-sky-800 border-sky-200'
    : 'bg-pink-50 text-pink-800 border-pink-200';

  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold border whitespace-nowrap ${style} ${className}`}
    >
      <span aria-hidden="true">{isMale ? '♂' : '♀'}</span>
      <span>
        {labelPrefix ? `${labelPrefix} ` : ''}
        {isMale ? 'Male' : 'Female'}
        {mismatch ? ' (!)' : ''}
      </span>
    </span>
  );
}
