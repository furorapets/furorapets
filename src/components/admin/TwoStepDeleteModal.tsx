'use client';

import React, { useEffect, useState } from 'react';
import { Trash2, AlertTriangle, X } from 'lucide-react';

export interface TwoStepDeleteModalProps {
  title: string;
  itemName: string;
  itemSubtitle?: string;
  itemMeta?: string;
  warningText: string;
  blockedMessage?: string | null;
  confirmKeyword?: string;
  confirmButtonLabel?: string;
  submitting?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export default function TwoStepDeleteModal({
  title,
  itemName,
  itemSubtitle,
  itemMeta,
  warningText,
  blockedMessage,
  confirmKeyword = 'DELETE',
  confirmButtonLabel = 'Permanently Delete',
  submitting = false,
  error,
  onClose,
  onConfirm,
}: TwoStepDeleteModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [confirmText, setConfirmText] = useState('');

  const isBlocked = Boolean(blockedMessage);
  const canConfirm = confirmText.trim() === confirmKeyword;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm || submitting || isBlocked) return;
    await onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="bg-white rounded-md border border-slate-200 max-w-md w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-rose-100 bg-rose-50/70">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <Trash2 className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">{title}</h3>
              <p className="text-[11px] text-rose-700 font-semibold">
                Step {step} of 2 &middot; {step === 1 ? 'Review Impact' : 'Final Confirmation'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close delete dialog"
            className="w-7 h-7 rounded text-slate-400 hover:text-slate-700 hover:bg-rose-100/60 flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 1 ? (
          <div className="p-4 space-y-3 text-xs">
            <div className="p-3 rounded border border-slate-200 bg-slate-50 space-y-1">
              <p className="font-bold text-slate-900 break-words">{itemName}</p>
              {itemSubtitle && <p className="text-slate-600 break-all">{itemSubtitle}</p>}
              {itemMeta && <p className="text-[11px] text-slate-500">{itemMeta}</p>}
            </div>

            {isBlocked ? (
              <div className="p-3 rounded border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{blockedMessage}</span>
              </div>
            ) : (
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{warningText}</span>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded border border-rose-200 bg-rose-50 text-rose-700 font-semibold">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBlocked}
                onClick={() => {
                  setConfirmText('');
                  setStep(2);
                }}
                className="px-3.5 py-2 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Continue to Step 2 &rarr;
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
            <p className="text-slate-700 leading-relaxed">
              To permanently delete <strong className="text-slate-900">{itemName}</strong>
              {itemSubtitle ? ` (${itemSubtitle})` : ''}, type{' '}
              <code className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-mono font-bold">
                {confirmKeyword}
              </code>{' '}
              below.
            </p>

            <input
              type="text"
              autoFocus
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`Type ${confirmKeyword} to confirm`}
              className="w-full px-3 py-2 rounded border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-rose-600"
            />

            {error && (
              <div className="p-2.5 rounded border border-rose-200 bg-rose-50 text-rose-700 font-semibold">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep(1)}
                className="px-3 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                &larr; Back
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-3.5 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !canConfirm}
                  className="px-3.5 py-2 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Deleting...' : confirmButtonLabel}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
