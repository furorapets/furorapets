'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MoreVertical } from 'lucide-react';

export interface RowActionItem {
  label: string;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  icon?: React.ReactNode;
  tone?: 'default' | 'danger' | 'primary' | 'amber' | 'emerald';
  disabled?: boolean;
}

interface RowActionMenuProps {
  items: RowActionItem[];
  label?: string;
}

export default function RowActionMenu({ items, label = 'More actions' }: RowActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter(Boolean);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 196;
    const estHeight = Math.min(visibleItems.length * 36 + 12, 280);
    const openUp = rect.bottom + estHeight + 8 > window.innerHeight && rect.top > estHeight;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = openUp ? Math.max(8, rect.top - 4) : Math.min(rect.bottom + 4, window.innerHeight - 16);
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const toneClass = (tone?: RowActionItem['tone']) => {
    switch (tone) {
      case 'danger':
        return 'text-rose-700 hover:bg-rose-50';
      case 'emerald':
        return 'text-emerald-700 hover:bg-emerald-50';
      case 'amber':
        return 'text-amber-700 hover:bg-amber-50';
      case 'primary':
        return 'text-slate-900 font-semibold hover:bg-slate-100';
      default:
        return 'text-slate-700 hover:bg-slate-50';
    }
  };

  return (
    <div className="inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            updatePosition();
            setOpen(true);
          }
        }}
        className="inline-flex items-center justify-center w-7 h-7 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition cursor-pointer"
        title={label}
      >
        <MoreVertical className="w-3.5 h-3.5" />
      </button>

      {open && coords && (
        <div
          ref={menuRef}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: 196,
            transform: coords.openUp ? 'translateY(-100%)' : undefined,
          }}
          className="z-[90] bg-white border border-slate-200 rounded-md py-1 text-left"
        >
          {visibleItems.map((item, idx) => {
            const cls = `w-full px-3 py-2 text-xs font-medium flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${toneClass(
              item.tone
            )}`;

            if (item.href) {
              if (item.external) {
                return (
                  <a
                    key={`${item.label}-${idx}`}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={cls}
                  >
                    {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                    <span className="truncate">{item.label}</span>
                  </a>
                );
              }
              return (
                <Link
                  key={`${item.label}-${idx}`}
                  href={item.href}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={cls}
                >
                  {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            }

            return (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
                className={cls}
              >
                {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
