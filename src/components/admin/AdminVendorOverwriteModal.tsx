'use client';

import React, { useState } from 'react';
import { X, RefreshCw, AlertCircle, CheckCircle2, Store } from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import MultiDocumentUpload, { UploadedDocItem } from '@/components/MultiDocumentUpload';

interface AdminVendorOverwriteModalProps {
  vendor: any;
  categories: any[];
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

export default function AdminVendorOverwriteModal({
  vendor,
  categories,
  onClose,
  onSuccess,
}: AdminVendorOverwriteModalProps) {
  const safeParseCategories = () => {
    try {
      const p = typeof vendor.assignedCategories === 'string' ? JSON.parse(vendor.assignedCategories) : vendor.assignedCategories;
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  };

  const safeParseOtherDocs = (): UploadedDocItem[] => {
    try {
      const p = typeof vendor.otherDocs === 'string' ? JSON.parse(vendor.otherDocs) : vendor.otherDocs;
      if (!Array.isArray(p)) return [];
      return p.map((item: any, idx: number) => ({
        id: item.id || `other_${idx}`,
        name: item.name || `Supporting Document ${idx + 1}`,
        category: item.category || 'Other Supporting Document',
        url: item.url || '',
        uploadedAt: item.uploadedAt,
      }));
    } catch {
      return [];
    }
  };

  const [name, setName] = useState(vendor.name || '');
  const [email, setEmail] = useState(vendor.email || '');
  const [phone, setPhone] = useState(vendor.phone || '');
  const [password, setPassword] = useState('');
  const [onboardingStatus, setOnboardingStatus] = useState(vendor.onboardingStatus || 'APPROVED');
  const [onboardingNotes, setOnboardingNotes] = useState(vendor.onboardingNotes || '');

  const [address, setAddress] = useState(vendor.address || '');
  const [mapUrl, setMapUrl] = useState(vendor.mapUrl || '');
  const [secondaryAddress, setSecondaryAddress] = useState(vendor.secondaryAddress || '');
  const [secondaryMapUrl, setSecondaryMapUrl] = useState(vendor.secondaryMapUrl || '');

  const [kennelRegNumber, setKennelRegNumber] = useState(vendor.kennelRegNumber || '');
  const [kennelRegExpiry, setKennelRegExpiry] = useState(
    vendor.kennelRegExpiry ? new Date(vendor.kennelRegExpiry).toISOString().split('T')[0] : ''
  );
  const [kciExpiryDate, setKciExpiryDate] = useState(
    vendor.kciExpiryDate ? new Date(vendor.kciExpiryDate).toISOString().split('T')[0] : ''
  );
  const [tradeLicenseNumber, setTradeLicenseNumber] = useState(vendor.tradeLicenseNumber || '');
  const [tradeLicenseExpiry, setTradeLicenseExpiry] = useState(
    vendor.tradeLicenseExpiry ? new Date(vendor.tradeLicenseExpiry).toISOString().split('T')[0] : ''
  );

  const [kennelRegDoc, setKennelRegDoc] = useState(vendor.kennelRegDoc || '');
  const [govIdDoc, setGovIdDoc] = useState(vendor.govIdDoc || '');
  const [tradeLicenseDoc, setTradeLicenseDoc] = useState(vendor.tradeLicenseDoc || '');
  const [vetAffiliationDoc, setVetAffiliationDoc] = useState(vendor.vetAffiliationDoc || '');
  const [bankDetailsDoc, setBankDetailsDoc] = useState(vendor.bankDetailsDoc || '');
  const [otherDocs, setOtherDocs] = useState<UploadedDocItem[]>(safeParseOtherDocs());

  const [bankAccountName, setBankAccountName] = useState(vendor.bankAccountName || '');
  const [bankName, setBankName] = useState(vendor.bankName || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(vendor.bankAccountNumber || '');
  const [bankIfsc, setBankIfsc] = useState(vendor.bankIfsc || '');
  const [assignedCategories, setAssignedCategories] = useState<string[]>(safeParseCategories());

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch(`/api/vendors/${vendor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          ...(password.trim() ? { password: password.trim() } : {}),
          onboardingStatus,
          onboardingNotes,
          address,
          mapUrl,
          secondaryAddress,
          secondaryMapUrl,
          kennelRegNumber,
          kennelRegExpiry: kennelRegExpiry || null,
          kciExpiryDate: kciExpiryDate || null,
          tradeLicenseNumber: tradeLicenseNumber.trim() || null,
          tradeLicenseExpiry: tradeLicenseExpiry || null,
          kennelRegDoc,
          govIdDoc,
          tradeLicenseDoc,
          vetAffiliationDoc,
          bankDetailsDoc,
          bankAccountName,
          bankName,
          bankAccountNumber,
          bankIfsc,
          otherDocs: otherDocs.map((d) => ({
            id: d.id,
            name: d.name,
            category: d.category,
            url: d.url,
            uploadedAt: d.uploadedAt || new Date().toISOString(),
          })),
          assignedCategories,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to overwrite vendor details');
      }

      setSuccessMsg('Breeder / Seller profile and compliance files successfully overwritten.');
      await onSuccess();
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-md max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-100 bg-amber-50/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-md bg-amber-500 text-white flex items-center justify-center">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Admin Overwrite Breeder / Seller Profile &amp; Docs — {vendor.name}
              </h3>
              <p className="text-[11px] text-slate-500">
                Edit facility info, expiry dates, bank details, credentials, or replace wrongly uploaded compliance documents.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-200/70 text-slate-600 hover:bg-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {errorMsg && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Basic Info & Credentials */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kennel / Breeder Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email *</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Onboarding Status</label>
              <select
                value={onboardingStatus}
                onChange={(e) => setOnboardingStatus(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-bold"
              >
                <option value="DRAFT">DRAFT</option>
                <option value="PENDING">PENDING</option>
                <option value="CHANGES_REQUESTED">CHANGES_REQUESTED</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Reset Password (Optional)</label>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank to keep existing"
                className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-mono"
              />
            </div>
          </div>

          {/* Registration & Locations */}
          <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">AWBI Registration #</label>
                <input
                  type="text"
                  value={kennelRegNumber}
                  onChange={(e) => setKennelRegNumber(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">AWBI Expiry Date</label>
                <input
                  type="date"
                  value={kennelRegExpiry}
                  onChange={(e) => setKennelRegExpiry(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Municipal / Trade License # (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. MUN-TL-2026-1234"
                  value={tradeLicenseNumber}
                  onChange={(e) => setTradeLicenseNumber(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Trade License Expiry Date (Optional)</label>
                <input
                  type="date"
                  value={tradeLicenseExpiry}
                  onChange={(e) => setTradeLicenseExpiry(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Primary Facility Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Primary Google Maps URL</label>
                <input
                  type="url"
                  value={mapUrl}
                  onChange={(e) => setMapUrl(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Secondary Facility Address</label>
                <input
                  type="text"
                  value={secondaryAddress}
                  onChange={(e) => setSecondaryAddress(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Secondary Maps URL</label>
                <input
                  type="url"
                  value={secondaryMapUrl}
                  onChange={(e) => setSecondaryMapUrl(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                />
              </div>
            </div>
          </div>

          {/* Bank Details */}
          <div className="p-3.5 rounded-md bg-indigo-50/40 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Beneficiary Name</label>
              <input
                type="text"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Account Number</label>
              <input
                type="text"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">IFSC Code</label>
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value)}
                className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono uppercase bg-white"
              />
            </div>
          </div>

          {/* Overwrite / Replace Compliance Documents */}
          <div className="space-y-3 pt-1">
            <h4 className="font-extrabold text-slate-900">Compliance Documents (Replace or Re-upload Any File)</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FileUploadField
                label="1. Kennel Registration Certificate"
                required={false}
                value={kennelRegDoc}
                onChange={(u) => setKennelRegDoc(u)}
                folder="compliance/kennel"
              />
              <FileUploadField
                label="2. Breeder Govt ID"
                required={false}
                value={govIdDoc}
                onChange={(u) => setGovIdDoc(u)}
                folder="compliance/govid"
              />
              <FileUploadField
                label="3. Municipal / AWBI Trade License"
                required={false}
                value={tradeLicenseDoc}
                onChange={(u) => setTradeLicenseDoc(u)}
                folder="compliance/license"
              />
              <FileUploadField
                label="4. Bank Proof / Canceled Cheque"
                required={false}
                value={bankDetailsDoc}
                onChange={(u) => setBankDetailsDoc(u)}
                folder="compliance/bank"
              />
              <div className="sm:col-span-2">
                <FileUploadField
                  label="5. Registered Vet Clinic Tie-up / MoU (Optional)"
                  required={false}
                  badge="Optional"
                  value={vetAffiliationDoc}
                  onChange={(u) => setVetAffiliationDoc(u)}
                  folder="compliance/vet"
                />
              </div>
            </div>

            <MultiDocumentUpload
              label="Other Supporting Documents (Add / Replace Multiple)"
              documents={otherDocs}
              onChange={setOtherDocs}
              folder="compliance/other"
              categories={[
                'Pedigree Certificate',
                'Facility Inspection',
                'Vet Healthcare Record',
                'Other Supporting Document',
              ]}
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Onboarding / Review Notes</label>
            <textarea
              rows={2}
              value={onboardingNotes}
              onChange={(e) => setOnboardingNotes(e.target.value)}
              className="w-full border border-slate-200 rounded-md p-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Overwriting...' : 'Save & Overwrite Breeder / Seller'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
