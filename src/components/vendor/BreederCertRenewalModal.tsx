'use client';

import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import { useSession } from '@/context/session-context';

interface SupportingCertItem {
  id: string;
  name: string;
  category: string;
  url: string;
  expiryDate?: string;
  uploadedAt?: string;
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
        const res = await fetch(url);
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load certificates');
        }
        const v = data.data;
        setCompliance(v.compliance || null);
        setKennelRegNumber(v.kennelRegNumber || '');
        setKennelRegExpiry(v.kennelRegExpiry ? new Date(v.kennelRegExpiry).toISOString().split('T')[0] : '');
        setKennelRegDoc(v.kennelRegDoc || '');
        setKciExpiryDate(v.kciExpiryDate ? new Date(v.kciExpiryDate).toISOString().split('T')[0] : '');
        setTradeLicenseExpiry(v.tradeLicenseExpiry ? new Date(v.tradeLicenseExpiry).toISOString().split('T')[0] : '');
        setTradeLicenseDoc(v.tradeLicenseDoc || '');

        let parsedOther: any[] = [];
        try {
          parsedOther = typeof v.otherDocs === 'string' ? JSON.parse(v.otherDocs) : v.otherDocs || [];
        } catch {
          parsedOther = [];
        }
        setOtherDocs(
          Array.isArray(parsedOther)
            ? parsedOther.map((d: any, idx: number) => ({
                id: d.id || `cert_${idx}`,
                name: d.name || `Certificate #${idx + 1}`,
                category: d.category || 'KCI / Compliance Certificate',
                url: d.url || d.fileUrl || '',
                expiryDate: d.expiryDate || d.expiresAt || '',
                uploadedAt: d.uploadedAt,
              }))
            : []
        );
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not load breeder certificates.');
      } finally {
        setLoading(false);
      }
    };
    loadCerts();
  }, [vendorId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
            uploadedAt: d.uploadedAt || new Date().toISOString(),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update certificate');
      }

      setCompliance(data.data?.compliance || null);
      setSuccessMsg('Renewed certificate saved cleanly and confirmation sent to Admin HQ!');
      if (!vendorId) {
        await refreshSession();
      }
      if (onSuccess) await onSuccess();
      if (onClose) {
        setTimeout(() => onClose(), 800);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Renewal submission failed.');
    } finally {
      setSaving(false);
    }
  };

  const expiredCerts = compliance?.expiredCerts || [];
  const expiringCerts = compliance?.expiringSoonCerts || [];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
      onClick={() => {
        if (!blocking && onClose) onClose();
      }}
    >
      <div
        className="bg-white border border-slate-200 rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`p-5 border-b flex items-center justify-between gap-3 shrink-0 ${
            expiredCerts.length > 0 ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                expiredCerts.length > 0 ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                {expiredCerts.length > 0
                  ? 'Certificate Expired — Update Your New Renewed Certificate to Continue'
                  : 'Breeder / Seller Certificate & Expiry Renewal Desk'}
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {expiredCerts.length > 0
                  ? 'Orders cannot be assigned or accepted while any compliance certificate is expired. Upload your renewed certificate and expiry date below to reactivate.'
                  : 'Manage your KCI, AWBI / Kennel Registration, and Trade License expiry dates and renewed scans.'}
              </p>
            </div>
          </div>

          {!blocking && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/80 hover:bg-white text-slate-600 flex items-center justify-center border border-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 space-y-2">
              <div className="w-7 h-7 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
              <span>Loading certificate compliance records...</span>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {expiredCerts.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1.5">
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
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">
                    Expiring Within 7 Days — Renew Now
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

              {/* 1. AWBI / Kennel Registration Certificate */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-600" />
                    <span>1. AWBI / Kennel Registration Certificate</span>
                  </h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      AWBI / Kennel Reg Number
                    </label>
                    <input
                      type="text"
                      value={kennelRegNumber}
                      onChange={(e) => setKennelRegNumber(e.target.value)}
                      placeholder="e.g. KCI-KEN-2026-8891"
                      className="w-full border border-slate-200 rounded-xl p-2 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      AWBI / Kennel Expiry Date *
                    </label>
                    <input
                      type="date"
                      value={kennelRegExpiry}
                      onChange={(e) => setKennelRegExpiry(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl p-2 text-xs font-semibold bg-white"
                    />
                  </div>
                </div>
                <FileUploadField
                  label="Upload Renewed AWBI / Kennel Registration Certificate"
                  required={false}
                  value={kennelRegDoc}
                  onChange={setKennelRegDoc}
                  folder="compliance/kennel"
                />
              </div>

              {/* 2. KCI Certificate & Municipal Trade License */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-indigo-600" />
                  <span>2. KCI Certificate &amp; Municipal Trade License</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      KCI Certificate Expiry Date (If Separate)
                    </label>
                    <input
                      type="date"
                      value={kciExpiryDate}
                      onChange={(e) => setKciExpiryDate(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl p-2 text-xs font-semibold bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                      Municipal / Trade License Expiry Date
                    </label>
                    <input
                      type="date"
                      value={tradeLicenseExpiry}
                      onChange={(e) => setTradeLicenseExpiry(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl p-2 text-xs font-semibold bg-white"
                    />
                  </div>
                </div>
                <FileUploadField
                  label="Upload Renewed Municipal / AWBI Trade License"
                  required={false}
                  value={tradeLicenseDoc}
                  onChange={setTradeLicenseDoc}
                  folder="compliance/license"
                />
              </div>

              {/* 3. Supporting Certificates with Optional Expiry Dates */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-extrabold text-slate-900">
                      3. Additional KCI / Compliance Certificates (With Expiry)
                    </h4>
                    <p className="text-[10px] text-slate-500">
                      Update expiry dates or upload renewed files for extra certificates.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOtherDocs((prev) => [
                        ...prev,
                        {
                          id: `cert_${Date.now()}`,
                          name: 'KCI / Breeder Renewal Certificate',
                          category: 'KCI Renewal',
                          url: '',
                          expiryDate: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-[11px] font-bold cursor-pointer hover:bg-slate-800"
                  >
                    <Plus className="w-3 h-3" /> Add Certificate
                  </button>
                </div>

                {otherDocs.length === 0 ? (
                  <p className="text-slate-400 italic text-[11px]">No extra certificates added yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {otherDocs.map((doc, idx) => (
                      <div key={doc.id || idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-6">
                            <input
                              type="text"
                              value={doc.name}
                              onChange={(e) =>
                                setOtherDocs((prev) =>
                                  prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d))
                                )
                              }
                              placeholder="Certificate Name"
                              className="w-full border border-slate-200 rounded-lg p-1.5 text-xs bg-white font-semibold"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <input
                              type="date"
                              value={doc.expiryDate || ''}
                              onChange={(e) =>
                                setOtherDocs((prev) =>
                                  prev.map((d, i) => (i === idx ? { ...d, expiryDate: e.target.value } : d))
                                )
                              }
                              className="w-full border border-slate-200 rounded-lg p-1.5 text-xs bg-white"
                            />
                          </div>
                          <div className="sm:col-span-1 text-right">
                            <button
                              type="button"
                              onClick={() => setOtherDocs((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <FileUploadField
                          label={`Upload ${doc.name || 'Certificate'}`}
                          required={false}
                          value={doc.url}
                          onChange={(url) =>
                            setOtherDocs((prev) => prev.map((d, i) => (i === idx ? { ...d, url } : d)))
                          }
                          folder="compliance/other"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                {!blocking && onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{saving ? 'Updating Certificate...' : 'Save Renewed Certificate & Continue'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
