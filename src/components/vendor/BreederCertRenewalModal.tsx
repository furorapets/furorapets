'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  Clock,
  CheckCircle2,
  X,
  Upload,
  Calendar,
  Award,
  AlertTriangle,
  Plus,
  Trash2,
  Lock,
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import { useSession } from '@/context/session-context';
import {
  parseDocReviewStatus,
  getFlaggedDocKeys,
  getOtherDocKey,
  isExpiryDatePassed,
  type DocReviewMap,
} from '@/lib/doc-review';

interface SupportingCertItem {
  id: string;
  name: string;
  category: string;
  url: string;
  expiryDate?: string;
  uploadedAt?: string;
}

interface InitialCertSnapshot {
  kennelRegNumber: string;
  kennelRegExpiry: string;
  kennelRegDoc: string;
  kciExpiryDate: string;
  tradeLicenseExpiry: string;
  tradeLicenseDoc: string;
  otherDocsByKey: Record<string, { name: string; url: string; expiryDate: string }>;
  otherDocKeys: string[];
}

interface BreederCertRenewalModalProps {
  vendorId?: string;
  blocking?: boolean;
  onClose?: () => void;
  onSuccess?: () => Promise<void> | void;
}

export default function BreederCertRenewalModal({
  vendorId,
  blocking = false,
  onClose,
  onSuccess,
}: BreederCertRenewalModalProps) {
  const { currentUser, refreshSession } = useSession();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [compliance, setCompliance] = useState<any | null>(null);
  const [onboardingStatus, setOnboardingStatus] = useState<string>('APPROVED');
  const [onboardingNotes, setOnboardingNotes] = useState<string>('');
  const [docReviewStatus, setDocReviewStatus] = useState<DocReviewMap>({});
  const [initialSnapshot, setInitialSnapshot] = useState<InitialCertSnapshot | null>(null);

  const [kennelRegNumber, setKennelRegNumber] = useState('');
  const [kennelRegExpiry, setKennelRegExpiry] = useState('');
  const [kennelRegDoc, setKennelRegDoc] = useState('');
  const [kciExpiryDate, setKciExpiryDate] = useState('');
  const [tradeLicenseExpiry, setTradeLicenseExpiry] = useState('');
  const [tradeLicenseDoc, setTradeLicenseDoc] = useState('');
  const [otherDocs, setOtherDocs] = useState<SupportingCertItem[]>([]);

  useEffect(() => {
    const loadCerts = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const url = vendorId
          ? `/api/vendor/certificates?vendorId=${encodeURIComponent(vendorId)}`
          : '/api/vendor/certificates';
        const res = await fetch(url, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load certificates');
        }
        const v = data.data;
        const nextKennelNum = v.kennelRegNumber || '';
        const nextKennelExp = v.kennelRegExpiry ? new Date(v.kennelRegExpiry).toISOString().split('T')[0] : '';
        const nextKennelDoc = v.kennelRegDoc || '';
        const nextKciExp = v.kciExpiryDate ? new Date(v.kciExpiryDate).toISOString().split('T')[0] : '';
        const nextTradeExp = v.tradeLicenseExpiry ? new Date(v.tradeLicenseExpiry).toISOString().split('T')[0] : '';
        const nextTradeDoc = v.tradeLicenseDoc || '';

        setCompliance(v.compliance || null);
        setOnboardingStatus(v.onboardingStatus || 'APPROVED');
        setOnboardingNotes(v.onboardingNotes || '');
        setDocReviewStatus(parseDocReviewStatus(v.docReviewStatus));

        setKennelRegNumber(nextKennelNum);
        setKennelRegExpiry(nextKennelExp);
        setKennelRegDoc(nextKennelDoc);
        setKciExpiryDate(nextKciExp);
        setTradeLicenseExpiry(nextTradeExp);
        setTradeLicenseDoc(nextTradeDoc);

        let parsedOther: any[] = [];
        try {
          parsedOther = typeof v.otherDocs === 'string' ? JSON.parse(v.otherDocs) : v.otherDocs || [];
        } catch {
          parsedOther = [];
        }
        const normalizedOther: SupportingCertItem[] = Array.isArray(parsedOther)
          ? parsedOther.map((d: any, idx: number) => ({
              id: d.id || `cert_${idx}`,
              name: d.name || `Supporting Document ${idx + 1}`,
              category: d.category || 'Supporting Document',
              url: d.url || d.fileUrl || '',
              expiryDate: d.expiryDate || d.expiresAt || '',
              uploadedAt: d.uploadedAt,
            }))
          : [];
        setOtherDocs(normalizedOther);

        const otherDocsByKey: Record<string, { name: string; url: string; expiryDate: string }> = {};
        const otherDocKeys: string[] = [];
        normalizedOther.forEach((d, idx) => {
          const key = getOtherDocKey(d, idx);
          otherDocKeys.push(key);
          otherDocsByKey[key] = {
            name: (d.name || '').trim(),
            url: (d.url || '').trim(),
            expiryDate: d.expiryDate || '',
          };
        });

        setInitialSnapshot({
          kennelRegNumber: nextKennelNum.trim(),
          kennelRegExpiry: nextKennelExp,
          kennelRegDoc: nextKennelDoc.trim(),
          kciExpiryDate: nextKciExp,
          tradeLicenseExpiry: nextTradeExp,
          tradeLicenseDoc: nextTradeDoc.trim(),
          otherDocsByKey,
          otherDocKeys,
        });
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not load breeder certificates.');
      } finally {
        setLoading(false);
      }
    };
    loadCerts();
  }, [vendorId]);

  const isVendorMode = !vendorId && currentUser?.role === 'VENDOR';
  const isVendorLockedMode =
    isVendorMode && (onboardingStatus === 'APPROVED' || onboardingStatus === 'PENDING');

  const kennelExpired = isExpiryDatePassed(initialSnapshot?.kennelRegExpiry);
  const kennelFlagged = docReviewStatus.kennelRegDoc?.status === 'NEEDS_UPDATE';
  const kennelPending = docReviewStatus.kennelRegDoc?.status === 'PENDING_REVIEW';
  const kennelLocked =
    isVendorLockedMode && Boolean(initialSnapshot?.kennelRegDoc) && !kennelExpired && !kennelFlagged;

  const kciExpired = isExpiryDatePassed(initialSnapshot?.kciExpiryDate);
  const kciFlagged = docReviewStatus.kciCert?.status === 'NEEDS_UPDATE';
  const kciPending = docReviewStatus.kciCert?.status === 'PENDING_REVIEW';
  const kciLocked =
    isVendorLockedMode && Boolean(initialSnapshot?.kciExpiryDate) && !kciExpired && !kciFlagged;

  const tradeExpired = isExpiryDatePassed(initialSnapshot?.tradeLicenseExpiry);
  const tradeFlagged = docReviewStatus.tradeLicenseDoc?.status === 'NEEDS_UPDATE';
  const tradePending = docReviewStatus.tradeLicenseDoc?.status === 'PENDING_REVIEW';
  const tradeLocked =
    isVendorLockedMode && Boolean(initialSnapshot?.tradeLicenseDoc) && !tradeExpired && !tradeFlagged;

  const flaggedKeys = useMemo(() => getFlaggedDocKeys(docReviewStatus), [docReviewStatus]);

  const hasVendorChanges = useMemo(() => {
    if (!isVendorMode || !initialSnapshot) return true;
    const kennelChanged =
      kennelRegNumber.trim() !== initialSnapshot.kennelRegNumber ||
      kennelRegExpiry !== initialSnapshot.kennelRegExpiry ||
      kennelRegDoc.trim() !== initialSnapshot.kennelRegDoc;
    const kciChanged = kciExpiryDate !== initialSnapshot.kciExpiryDate;
    const tradeChanged =
      tradeLicenseExpiry !== initialSnapshot.tradeLicenseExpiry ||
      tradeLicenseDoc.trim() !== initialSnapshot.tradeLicenseDoc;
    if (kennelChanged || kciChanged || tradeChanged) return true;

    if (otherDocs.length !== initialSnapshot.otherDocKeys.length) return true;
    for (let i = 0; i < otherDocs.length; i++) {
      const d = otherDocs[i];
      const key = getOtherDocKey(d, i);
      const prev = initialSnapshot.otherDocsByKey[key];
      if (!prev) {
        if (d.url.trim() || (d.expiryDate || '').trim()) return true;
        continue;
      }
      if (
        d.name.trim() !== prev.name ||
        d.url.trim() !== prev.url ||
        (d.expiryDate || '') !== prev.expiryDate
      ) {
        return true;
      }
    }
    return false;
  }, [
    isVendorMode,
    initialSnapshot,
    kennelRegNumber,
    kennelRegExpiry,
    kennelRegDoc,
    kciExpiryDate,
    tradeLicenseExpiry,
    tradeLicenseDoc,
    otherDocs,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVendorMode && !hasVendorChanges) return;
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch('/api/vendor/certificates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(vendorId ? { vendorId } : {}),
          kennelRegNumber: kennelRegNumber.trim() || null,
          kennelRegExpiry: kennelRegExpiry || null,
          kennelRegDoc: kennelRegDoc || null,
          kciExpiryDate: kciExpiryDate || null,
          tradeLicenseExpiry: tradeLicenseExpiry || null,
          tradeLicenseDoc: tradeLicenseDoc || null,
          otherDocs: otherDocs.map((d) => ({
            ...d,
            category: d.category || 'Supporting Document',
            uploadedAt: d.uploadedAt || new Date().toISOString(),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update certificate');
      }

      setCompliance(data.data?.compliance || null);
      if (data.data?.onboardingStatus) setOnboardingStatus(data.data.onboardingStatus);
      if (data.data?.docReviewStatus) setDocReviewStatus(parseDocReviewStatus(data.data.docReviewStatus));

      setSuccessMsg(
        isVendorMode
          ? 'Updated document(s) submitted for manual Admin review. Your account will be reactivated once Furora Admin HQ verifies and approves them.'
          : 'Renewed certificate saved cleanly and confirmation sent to Admin HQ!'
      );
      if (!vendorId) {
        await refreshSession();
      }
      if (onSuccess) await onSuccess();
      if (onClose) {
        setTimeout(() => onClose(), 1000);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Renewal submission failed.');
    } finally {
      setSaving(false);
    }
  };

  const expiredCerts = compliance?.expiredCerts || [];
  const expiringCerts = compliance?.expiringSoonCerts || [];
  const showKciField = Boolean(kciExpiryDate) || !isVendorMode;

  const headerTone =
    expiredCerts.length > 0
      ? 'bg-rose-50 border-rose-200'
      : flaggedKeys.length > 0
      ? 'bg-orange-50 border-orange-200'
      : onboardingStatus === 'PENDING'
      ? 'bg-amber-50 border-amber-200'
      : 'bg-slate-50 border-slate-200';

  const iconTone =
    expiredCerts.length > 0
      ? 'bg-rose-600 text-white'
      : flaggedKeys.length > 0
      ? 'bg-orange-500 text-white'
      : onboardingStatus === 'PENDING'
      ? 'bg-amber-500 text-white'
      : 'bg-emerald-600 text-white';

  const renderSectionBadge = (locked: boolean, expired: boolean, flagged: boolean, pending: boolean) => {
    if (flagged) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-orange-100 text-orange-800 border border-orange-200">
          <AlertTriangle className="w-2.5 h-2.5" /> Action Required
        </span>
      );
    }
    if (expired) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
          <ShieldAlert className="w-2.5 h-2.5" /> Expired — Renewal Required
        </span>
      );
    }
    if (pending) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
          <Clock className="w-2.5 h-2.5" /> Pending Admin Review
        </span>
      );
    }
    if (locked) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
          <Lock className="w-2.5 h-2.5" /> Approved · Locked
        </span>
      );
    }
    return null;
  };

  const mapComplianceStatus = (
    flagged: boolean,
    pending: boolean,
    locked: boolean
  ): 'APPROVED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW' | 'NONE' => {
    if (flagged) return 'NEEDS_UPDATE';
    if (pending) return 'PENDING_REVIEW';
    if (locked) return 'APPROVED';
    return 'NONE';
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
      onClick={() => {
        if (!blocking && onClose) onClose();
      }}
    >
      <div
        className="bg-white border border-slate-200 rounded-md max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`p-4 border-b flex items-center justify-between gap-3 shrink-0 ${headerTone}`}>
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 ${iconTone}`}>
              {expiredCerts.length > 0 || flaggedKeys.length > 0 ? (
                <ShieldAlert className="w-5 h-5" />
              ) : onboardingStatus === 'PENDING' ? (
                <Clock className="w-5 h-5" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {expiredCerts.length > 0
                  ? 'Certificate Expired — Update Your Renewed Certificate to Continue'
                  : flaggedKeys.length > 0
                  ? 'Document Update Requested by Admin HQ'
                  : onboardingStatus === 'PENDING'
                  ? 'Certificates Pending Manual Admin Review'
                  : 'Compliance Certificates & Renewal Desk'}
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {isVendorMode
                  ? expiredCerts.length > 0 || flaggedKeys.length > 0
                    ? 'Only expired or Admin-flagged documents are unlocked for replacement. Updates require manual Admin review before reactivation.'
                    : 'Approved documents stay locked and cannot be replaced unless expired or flagged for revision by Admin HQ.'
                  : 'Manage AWBI Registration, Municipal Trade License, and supporting certificate expiry dates.'}
              </p>
            </div>
          </div>

          {!blocking && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-md bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center border border-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 space-y-2">
              <div className="w-7 h-7 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
              <span>Loading certificate compliance records...</span>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {onboardingStatus === 'PENDING' && isVendorMode && (
                <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-[11px]">Awaiting Manual Admin Verification</p>
                    <p className="text-[11px] text-amber-900 mt-0.5">
                      {onboardingNotes ||
                        'Your updated document(s) have been queued for Admin review. New orders stay paused until approved.'}
                    </p>
                  </div>
                </div>
              )}

              {expiredCerts.length > 0 && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 space-y-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 block">
                    Expired Certificate(s) Blocking Account
                  </span>
                  {expiredCerts.map((c: any) => (
                    <div key={c.key} className="flex items-center justify-between text-xs font-bold text-rose-900">
                      <span>{c.label}</span>
                      <span className="font-mono bg-rose-100 px-2 py-0.5 rounded border border-rose-300 text-[10px]">
                        Expired {c.expiryDate}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {expiringCerts.length > 0 && (
                <div className="p-3 rounded-md bg-amber-50 border border-amber-200 space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">
                    Expiring Within 7 Days
                  </span>
                  {expiringCerts.map((c: any) => (
                    <div key={c.key} className="flex items-center justify-between text-xs font-semibold text-amber-900">
                      <span>{c.label}</span>
                      <span className="font-mono text-[10px]">
                        In {c.daysRemaining}d ({c.expiryDate})
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* 1. AWBI Registration Certificate */}
              <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-600" />
                    <span>1. AWBI Registration Certificate</span>
                  </h4>
                  {renderSectionBadge(kennelLocked, kennelExpired, kennelFlagged, kennelPending)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      AWBI Registration Number
                    </label>
                    <input
                      type="text"
                      value={kennelRegNumber}
                      onChange={(e) => setKennelRegNumber(e.target.value)}
                      disabled={kennelLocked}
                      placeholder="e.g. AWBI-TN-2026-8891"
                      className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      AWBI Expiry Date *
                    </label>
                    <input
                      type="date"
                      value={kennelRegExpiry}
                      onChange={(e) => setKennelRegExpiry(e.target.value)}
                      disabled={kennelLocked}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs font-semibold bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
                <FileUploadField
                  label="AWBI Registration Certificate"
                  required={false}
                  value={kennelRegDoc}
                  onChange={setKennelRegDoc}
                  folder="compliance/kennel"
                  readOnly={kennelLocked}
                  complianceStatus={mapComplianceStatus(kennelFlagged, kennelPending, kennelLocked)}
                  complianceFeedback={docReviewStatus.kennelRegDoc?.reason}
                />
              </div>

              {/* 2. Municipal / Trade License (+ Legacy KCI expiry only if set or Admin mode) */}
              <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-indigo-600" />
                    <span>2. Municipal / AWBI Trade License</span>
                  </h4>
                  {renderSectionBadge(tradeLocked, tradeExpired, tradeFlagged, tradePending)}
                </div>
                <div className={`grid grid-cols-1 ${showKciField ? 'sm:grid-cols-2' : ''} gap-3`}>
                  {showKciField && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[10px] font-bold uppercase text-slate-400">
                          Legacy Cert Expiry (Optional)
                        </label>
                        {renderSectionBadge(kciLocked, kciExpired, kciFlagged, kciPending)}
                      </div>
                      <input
                        type="date"
                        value={kciExpiryDate}
                        onChange={(e) => setKciExpiryDate(e.target.value)}
                        disabled={kciLocked}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-semibold bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      Municipal / Trade License Expiry Date
                    </label>
                    <input
                      type="date"
                      value={tradeLicenseExpiry}
                      onChange={(e) => setTradeLicenseExpiry(e.target.value)}
                      disabled={tradeLocked}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs font-semibold bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
                <FileUploadField
                  label="Municipal / AWBI Trade License"
                  required={false}
                  value={tradeLicenseDoc}
                  onChange={setTradeLicenseDoc}
                  folder="compliance/license"
                  readOnly={tradeLocked}
                  complianceStatus={mapComplianceStatus(tradeFlagged, tradePending, tradeLocked)}
                  complianceFeedback={docReviewStatus.tradeLicenseDoc?.reason}
                />
              </div>

              {/* 3. Additional Supporting Certificates */}
              <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-extrabold text-slate-900">
                      3. Additional Supporting Certificates
                    </h4>
                    <p className="text-[10px] text-slate-500">
                      Approved supporting documents stay locked until expiry or Admin revision request. You can add new certificates anytime.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOtherDocs((prev) => [
                        ...prev,
                        {
                          id: `cert_${Date.now()}`,
                          name: '',
                          category: 'Supporting Document',
                          url: '',
                          expiryDate: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-[11px] font-bold cursor-pointer hover:bg-slate-800 shrink-0"
                  >
                    <Plus className="w-3 h-3" /> Add Certificate
                  </button>
                </div>

                {otherDocs.length === 0 ? (
                  <p className="text-slate-400 italic text-[11px]">No extra certificates added yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {otherDocs.map((doc, idx) => {
                      const key = getOtherDocKey(doc, idx);
                      const prev = initialSnapshot?.otherDocsByKey[key];
                      const docExpired = prev ? isExpiryDatePassed(prev.expiryDate) : false;
                      const docFlagged = docReviewStatus[key]?.status === 'NEEDS_UPDATE';
                      const docPending = docReviewStatus[key]?.status === 'PENDING_REVIEW';
                      const docLocked =
                        isVendorLockedMode && Boolean(prev?.url) && !docExpired && !docFlagged;

                      return (
                        <div key={doc.id || idx} className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-bold text-slate-800">
                              {doc.name || `Supporting Document ${idx + 1}`}
                            </span>
                            {renderSectionBadge(docLocked, docExpired, docFlagged, docPending)}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <div className={docLocked ? 'sm:col-span-7' : 'sm:col-span-6'}>
                              <input
                                type="text"
                                value={doc.name}
                                disabled={docLocked}
                                onChange={(e) =>
                                  setOtherDocs((prevList) =>
                                    prevList.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d))
                                  )
                                }
                                placeholder="Document Name (e.g. MOU)"
                                className="w-full border border-slate-200 rounded p-1.5 text-xs bg-white font-semibold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <input
                                type="date"
                                value={doc.expiryDate || ''}
                                disabled={docLocked}
                                onChange={(e) =>
                                  setOtherDocs((prevList) =>
                                    prevList.map((d, i) => (i === idx ? { ...d, expiryDate: e.target.value } : d))
                                  )
                                }
                                className="w-full border border-slate-200 rounded p-1.5 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                              />
                            </div>
                            {!docLocked && (
                              <div className="sm:col-span-1 text-right">
                                <button
                                  type="button"
                                  onClick={() => setOtherDocs((prevList) => prevList.filter((_, i) => i !== idx))}
                                  className="p-1.5 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                                  title="Remove unsaved/unlocked certificate"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                          <FileUploadField
                            label={doc.name || `Supporting Document ${idx + 1}`}
                            required={false}
                            value={doc.url}
                            onChange={(url) =>
                              setOtherDocs((prevList) =>
                                prevList.map((d, i) => (i === idx ? { ...d, url } : d))
                              )
                            }
                            folder="compliance/other"
                            readOnly={docLocked}
                            complianceStatus={mapComplianceStatus(docFlagged, docPending, docLocked)}
                            complianceFeedback={docReviewStatus[key]?.reason}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {isVendorMode && !hasVendorChanges && (
                <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                  All approved documents are locked. Replacement is unlocked only when expired or flagged by Admin HQ.
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                {!blocking && onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-md border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    {isVendorMode && !hasVendorChanges ? 'Close' : 'Cancel'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || (isVendorMode && !hasVendorChanges)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {saving
                      ? 'Submitting...'
                      : isVendorMode
                      ? 'Submit Updates for Admin Review'
                      : 'Save Renewed Certificate'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
