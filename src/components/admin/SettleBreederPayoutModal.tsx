'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  DollarSign,
  FileText,
  Info,
  ShieldCheck,
  X,
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import { useBodyScrollLock } from '@/hooks/use-scroll-lock';
import { isValidAccountNumber, isValidIfsc, normalizeIfsc } from '@/lib/bank-validation';

interface SettleBreederPayoutModalProps {
  order: any;
  onClose: () => void;
  onSettled: () => void | Promise<void>;
}

export default function SettleBreederPayoutModal({
  order,
  onClose,
  onSettled,
}: SettleBreederPayoutModalProps) {
  useBodyScrollLock(true);

  const [payoutAmountInput, setPayoutAmountInput] = useState<string>(
    order?.procurementCost ? String(order.procurementCost) : ''
  );
  const [payoutRefInput, setPayoutRefInput] = useState<string>('');
  const [payoutNotesInput, setPayoutNotesInput] = useState<string>('');
  const [payoutProofUrlInput, setPayoutProofUrlInput] = useState<string>(
    order?.vendorPayoutProofUrl || ''
  );
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);
  const [payoutError, setPayoutError] = useState('');
  const [payoutBankConfirmed, setPayoutBankConfirmed] = useState(false);
  const [copiedBankField, setCopiedBankField] = useState<string | null>(null);

  useEffect(() => {
    setPayoutAmountInput(order?.procurementCost ? String(order.procurementCost) : '');
    setPayoutRefInput('');
    setPayoutNotesInput('');
    setPayoutProofUrlInput(order?.vendorPayoutProofUrl || '');
    setPayoutError('');
    setPayoutBankConfirmed(false);
    setCopiedBankField(null);
  }, [order?.id, order?.procurementCost, order?.vendorPayoutProofUrl]);

  const handleCopyBankDetail = (text: string, fieldKey: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedBankField(fieldKey);
    setTimeout(() => setCopiedBankField(null), 2500);
  };

  const handleSettlePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setPayoutSubmitting(true);
    setPayoutError('');

    try {
      const finalRef = payoutRefInput.trim();
      if (!finalRef) {
        setPayoutError(
          'Please enter the Bank UTR or Payment Transaction Reference from your netbanking or payment proof'
        );
        setPayoutSubmitting(false);
        return;
      }
      const existingQuotedCost =
        order.procurementCost !== null &&
        order.procurementCost !== undefined &&
        Number(order.procurementCost) > 0
          ? Number(order.procurementCost)
          : 0;

      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(existingQuotedCost === 0 && payoutAmountInput
            ? { procurementCost: Number(payoutAmountInput) }
            : {}),
          vendorPayoutStatus: 'SETTLED',
          vendorPayoutRef: finalRef,
          vendorPayoutNotes: payoutNotesInput.trim() || undefined,
          vendorPayoutProofUrl: payoutProofUrlInput.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to settle vendor payout');

      await onSettled();
      onClose();
    } catch (err: any) {
      setPayoutError(err.message);
    } finally {
      setPayoutSubmitting(false);
    }
  };

  const payoutVendor = order?.vendor;
  const payoutIfscInvalid = Boolean(payoutVendor?.bankIfsc && !isValidIfsc(payoutVendor.bankIfsc));
  const payoutAccInvalid = Boolean(
    payoutVendor?.bankAccountNumber && !isValidAccountNumber(payoutVendor.bankAccountNumber)
  );
  const payoutBankVerified =
    Boolean(payoutVendor?.bankVerified) && !payoutIfscInvalid && !payoutAccInvalid;
  const payoutRequiresConfirm = !payoutBankVerified;

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp bg-white border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Settle Breeder / Seller Procurement Payout
              </h3>
              <p className="text-[11px] text-slate-400">
                Order <span className="font-mono font-bold text-slate-800">{order.orderId}</span> •
                Delivered to Medical Hub
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {payoutError && (
          <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{payoutError}</span>
          </div>
        )}

        {/* Vendor Beneficiary Bank Details Card with One-Click Copy */}
        <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap font-bold text-slate-900 border-b border-slate-200 pb-2.5">
            <span className="flex items-center gap-1.5 text-slate-900">
              <Building2 className="w-4 h-4 text-blue-600" />
              <span className="font-extrabold">Breeder / Seller Beneficiary Bank Account</span>
            </span>
            {payoutBankVerified ? (
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                Bank Verified
              </span>
            ) : payoutIfscInvalid || payoutAccInvalid ? (
              <span className="text-[10px] px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold flex items-center gap-1">
                <AlertCircle className="w-3 h-3 text-rose-600" />
                Invalid Format
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold flex items-center gap-1">
                <AlertCircle className="w-3 h-3 text-amber-600" />
                Unverified Bank
              </span>
            )}
          </div>

          {payoutRequiresConfirm && (
            <div
              className={`p-2.5 rounded-md border text-[11px] flex items-start gap-2 ${
                payoutIfscInvalid || payoutAccInvalid
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <AlertCircle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  payoutIfscInvalid || payoutAccInvalid ? 'text-rose-600' : 'text-amber-600'
                }`}
              />
              <div className="space-y-0.5">
                {payoutIfscInvalid && (
                  <p className="font-bold">
                    Invalid IFSC: &ldquo;{payoutVendor.bankIfsc}&rdquo; (
                    {normalizeIfsc(payoutVendor.bankIfsc).length} chars — must be 11 characters).
                  </p>
                )}
                {payoutAccInvalid && (
                  <p className="font-bold">
                    Invalid Account Number: must be 9–18 numeric digits.
                  </p>
                )}
                {!payoutVendor?.bankVerified && (
                  <p>
                    This breeder&apos;s bank details have not yet been verified against their
                    cancelled cheque / passbook.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Grid of Bank Details with One-Click Copy Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* 1. Beneficiary Name */}
            <div className="p-2.5 rounded-md bg-white border border-slate-200/80 flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">
                  Beneficiary Name
                </span>
                <span
                  className="font-bold text-slate-900 text-xs truncate block"
                  title={payoutVendor?.bankAccountName || payoutVendor?.name}
                >
                  {payoutVendor?.bankAccountName || payoutVendor?.name || 'Partner On File'}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCopyBankDetail(
                    payoutVendor?.bankAccountName || payoutVendor?.name || '',
                    'name'
                  )
                }
                className="px-2 py-1 rounded text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition flex items-center gap-1 cursor-pointer shrink-0"
                title="Copy Beneficiary Name"
              >
                {copiedBankField === 'name' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-500" />
                )}
                <span>{copiedBankField === 'name' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {/* 2. Bank Name */}
            <div className="p-2.5 rounded-md bg-white border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">
                Bank Name
              </span>
              <span className="font-bold text-slate-900 text-xs">
                {payoutVendor?.bankName ||
                  (payoutVendor?.bankDetailsDoc
                    ? 'Check Uploaded Document'
                    : 'Pending Verification')}
              </span>
            </div>

            {/* 3. Bank Account Number with One-Click Copy */}
            <div className="p-2.5 rounded-md bg-white border border-blue-200 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold uppercase text-blue-700 block tracking-wider">
                  Account Number
                </span>
                <span
                  className={`block font-mono font-bold text-xs break-all ${
                    payoutVendor?.bankAccountNumber
                      ? 'text-slate-900'
                      : 'text-slate-400 font-normal italic'
                  }`}
                >
                  {payoutVendor?.bankAccountNumber ||
                    (payoutVendor?.bankDetailsDoc ? 'Refer to attached cheque' : 'Not Provided')}
                </span>
              </div>
              {payoutVendor?.bankAccountNumber ? (
                <button
                  type="button"
                  onClick={() => handleCopyBankDetail(payoutVendor.bankAccountNumber, 'acc')}
                  className="px-2 py-1 rounded text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white transition flex items-center gap-1 cursor-pointer shrink-0 active:scale-95 whitespace-nowrap"
                  title="Copy Account Number"
                >
                  {copiedBankField === 'acc' ? (
                    <Check className="w-3 h-3 text-white" />
                  ) : (
                    <Copy className="w-3 h-3 text-white" />
                  )}
                  <span>{copiedBankField === 'acc' ? 'Copied!' : 'Copy A/C'}</span>
                </button>
              ) : (
                <span className="text-[10px] text-slate-400 italic shrink-0">No A/C #</span>
              )}
            </div>

            {/* 4. IFSC Code with One-Click Copy */}
            <div className="p-2.5 rounded-md bg-white border border-blue-200 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold uppercase text-blue-700 block tracking-wider">
                  IFSC Code
                </span>
                <span
                  className={`block font-mono font-bold text-xs break-all uppercase ${
                    payoutVendor?.bankIfsc
                      ? 'text-slate-900'
                      : 'text-slate-400 font-normal italic'
                  }`}
                >
                  {payoutVendor?.bankIfsc ||
                    (payoutVendor?.bankDetailsDoc ? 'Refer to attached cheque' : 'Not Provided')}
                </span>
              </div>
              {payoutVendor?.bankIfsc ? (
                <button
                  type="button"
                  onClick={() => handleCopyBankDetail(payoutVendor.bankIfsc, 'ifsc')}
                  className="px-2 py-1 rounded text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white transition flex items-center gap-1 cursor-pointer shrink-0 active:scale-95 whitespace-nowrap"
                  title="Copy IFSC Code"
                >
                  {copiedBankField === 'ifsc' ? (
                    <Check className="w-3 h-3 text-white" />
                  ) : (
                    <Copy className="w-3 h-3 text-white" />
                  )}
                  <span>{copiedBankField === 'ifsc' ? 'Copied!' : 'Copy IFSC'}</span>
                </button>
              ) : (
                <span className="text-[10px] text-slate-400 italic shrink-0">No IFSC</span>
              )}
            </div>
          </div>

          {/* Uploaded Bank Passbook / Canceled Cheque PDF Link */}
          {payoutVendor?.bankDetailsDoc && (
            <div className="pt-1.5 flex items-center justify-between text-[11px] border-t border-blue-100">
              <span className="text-slate-500 font-medium">Uploaded Bank Verification Proof:</span>
              <a
                href={payoutVendor.bankDetailsDoc}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-800 hover:underline"
              >
                <FileText className="w-3 h-3" />
                <span>View Canceled Cheque / Passbook PDF ↗</span>
              </a>
            </div>
          )}
        </div>

        {/* Mode B: Assisted Disbursal Instructions Banner */}
        <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-md text-amber-950 text-xs flex items-start gap-2.5">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-relaxed">
            <span className="font-extrabold text-amber-900 block">
              Mode B: Assisted Disbursal (One-Click Copy)
            </span>
            <p className="text-[11px] text-amber-800">
              Copy the vendor&apos;s verified bank account and IFSC code above into your{' '}
              <strong>Payment Gateway</strong> (Payouts / Bank Transfer) or{' '}
              <strong>Bank Netbanking (IMPS / NEFT)</strong>. Once transferred, record the official
              Bank UTR or Payment Reference below to mark this escrow settlement complete.
            </p>
          </div>
        </div>

        <form onSubmit={handleSettlePayout} className="space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Agreed Payout Amount (₹) *
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">
                ₹
              </span>
              <input
                type="number"
                min="0"
                step="any"
                required
                readOnly={Number(order.procurementCost || 0) > 0}
                value={payoutAmountInput}
                onChange={(e) => setPayoutAmountInput(e.target.value)}
                className={`w-full pl-8 pr-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold focus:outline-none ${
                  Number(order.procurementCost || 0) > 0
                    ? 'bg-slate-50 text-slate-700 cursor-not-allowed'
                    : 'bg-white text-slate-900 focus:border-slate-900'
                }`}
              />
            </div>
            {Number(order.procurementCost || 0) > 0 && (
              <p className="text-[10px] text-slate-500 mt-1">
                Locked to agreed Breeder Quote (₹
                {Number(order.procurementCost).toLocaleString('en-IN')}). Use &ldquo;Edit Breeder
                Quote&rdquo; in Orders &amp; Dispatch if the quote itself must change.
              </p>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Payment Transaction ID / Bank UTR Reference *
            </label>
            <input
              type="text"
              required
              value={payoutRefInput}
              onChange={(e) => setPayoutRefInput(e.target.value)}
              placeholder="e.g. UTR20261128001928 / pay_Nxxxxxxxxxxx / IMPS"
              className="w-full px-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Enter the bank transfer UTR or payment transaction reference to permanently clear
              vendor escrow.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Settlement Notes (Optional)
            </label>
            <input
              type="text"
              value={payoutNotesInput}
              onChange={(e) => setPayoutNotesInput(e.target.value)}
              placeholder="e.g. Transferred after physical 10-point check at Vadodara Medical Center"
              className="w-full px-3 py-2 border border-slate-200 rounded-md text-xs text-slate-800 focus:outline-none focus:border-slate-900 bg-white"
            />
          </div>

          <FileUploadField
            label="Payment Proof (Optional)"
            badge="Visible to Breeder"
            badgeColor="bg-emerald-50 text-emerald-700 border border-emerald-200"
            description="Upload the bank transfer screenshot or PDF payment proof. It will be shown in the breeder's Settlement Voucher and linked in their payout email."
            value={payoutProofUrlInput}
            onChange={(url) => setPayoutProofUrlInput(url)}
            folder="orders/payouts"
            required={false}
          />

          {payoutRequiresConfirm && (
            <label className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={payoutBankConfirmed}
                onChange={(e) => setPayoutBankConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
              />
              <span className="text-[11px] font-semibold text-amber-950">
                I confirmed this bank account &amp; IFSC before transferring.
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payoutSubmitting || (payoutRequiresConfirm && !payoutBankConfirmed)}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-bold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {payoutSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Recording...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm &amp; Disburse Payout</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
