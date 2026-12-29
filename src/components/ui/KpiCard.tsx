'use client';

import React from 'react';
import { type LucideIcon } from 'lucide-react';

export type KpiTone = 'slate' | 'blue' | 'emerald' | 'amber' | 'rose';

const TONE_ICON_BOX: Record<KpiTone, string> = {
  slate: 'bg-slate-100 border-slate-200/80 text-slate-700',
  blue: 'bg-blue-50 border-blue-200/70 text-blue-700',
  emerald: 'bg-emerald-50 border-emerald-200/70 text-emerald-700',
  amber: 'bg-amber-50 border-amber-200/70 text-amber-700',
  rose: 'bg-rose-50 border-rose-200/70 text-rose-700',
};

const TONE_HINT: Record<KpiTone, string> = {
  slate: 'text-slate-600',
  blue: 'text-blue-700',
  emerald: 'text-emerald-700',
  amber: 'text-amber-700',
  rose: 'text-rose-700',
};

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  tone?: KpiTone;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}

export default function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'slate',
  active = false,
  onClick,
  className = '',
}: KpiCardProps) {
  const baseClass = `bg-white border rounded-md p-3.5 flex items-center gap-3 text-left transition ${
    active
      ? 'bg-slate-50/90 border-slate-900'
      : 'border-slate-200/80 hover:border-slate-300'
  } ${onClick ? 'cursor-pointer hover:bg-slate-50/40' : ''} ${className}`;

  const content = (
    <>
      <div
        className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${TONE_ICON_BOX[tone]}`}
      >
        <Icon className="w-4 h-4" strokeWidth={1.85} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold text-slate-600 truncate">{label}</p>
        <div className="text-xl font-extrabold text-slate-900 leading-tight tabular-nums mt-0.5 truncate">
          {value}
        </div>
        {hint && (
          <div className={`text-[10.5px] font-semibold mt-0.5 truncate ${TONE_HINT[tone]}`}>
            {hint}
          </div>
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={active} className={baseClass}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
