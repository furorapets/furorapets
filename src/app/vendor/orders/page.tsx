'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import {
  Store,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  X,
  Sparkles,
  Search,
  Layers,
  ChevronDown,
  Clock,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  Truck,
  Check,
  FileText,
  Upload,
  Loader2,
  ExternalLink,
  DollarSign,
  Copy,
  Printer,
  QrCode,
  Edit2,
} from 'lucide-react';
import { compressImageClientSide } from '@/lib/client-image-compressor';
import { useSession } from '@/context/session-context';
import BreederCertRenewalModal from '@/components/vendor/BreederCertRenewalModal';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import RowActionMenu from '@/components/ui/RowActionMenu';
import PetSexBadge from '@/components/ui/PetSexBadge';
import { normalizeRequiredSex, normalizePetSex, hasSexMismatch } from '@/lib/pet-sex';
import { Plus } from 'lucide-react';
import PetMediaUpload from '@/components/media/PetMediaUpload';
import LineageProvenanceUpload from '@/components/media/LineageProvenanceUpload';
import KciDocumentsUpload from '@/components/media/KciDocumentsUpload';

function getOrderSpeciesRegConfig(categoryName?: string) {
  const norm = (categoryName || '').toLowerCase().trim();
  if (norm.includes('dog')) {
    return {
      checkboxLabel: 'Kennel Club of India (KCI) Registered',
      docTitle: 'KCI Registration Certificate & Pedigree',
      docLabel: 'KCI Certificate',
    };
  }
  if (norm.includes('cat')) {
    return {
      checkboxLabel: 'Feline Registry (TICA / CFA / WCF Certified)',
      docTitle: 'Feline Pedigree & Lineage Document',
      docLabel: 'Feline Certificate',
    };
  }
  return {
    checkboxLabel: 'Official Registry / Pedigree Certified',
    docTitle: 'Registration & Pedigree Document',
    docLabel: 'Registration Certificate',
  };
}

interface OrderDocumentUploadProps {
  label: string;
  required?: boolean;
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  sampleUrl?: string;
  sampleName?: string;
  disabled?: boolean;
}

function OrderDocumentUpload({
  label,
  required = false,
  value,
  onChange,
  folder = 'vendor/orders',
  sampleUrl,
  sampleName,
  disabled = false,
}: OrderDocumentUploadProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState('');

  const isImage = useMemo(() => {
    if (!value) return false;
    return (
      value.match(/\.(jpe?g|png|webp)($|\?)/i) !== null ||
      value.includes('photo-') ||
      value.includes('images.unsplash') ||
      value.startsWith('data:image/')
    );
  }, [value]);

  const displayFileName = useMemo(() => {
    if (fileName) return fileName;
    if (!value) return '';
    try {
      const urlParts = value.split('/');
      const lastPart = urlParts[urlParts.length - 1];
      return decodeURIComponent(lastPart.split('?')[0]) || 'Uploaded Document';
    } catch {
      return 'Uploaded Document';
    }
  }, [fileName, value]);

  const handleFileChange = async (file: File) => {
    if (!file || disabled) return;

    // Allowed file types: JPEG, PNG, WebP, PDF
    const isValidType =
      file.type === 'application/pdf' ||
      file.type.startsWith('image/') ||
      /\.(pdf|jpe?g|png|webp)$/i.test(file.name);

    if (!isValidType) {
      setUploadError('Unsupported file format. Please upload JPEG, PNG, WebP, or PDF.');
      return;
    }

    // Size limit: 15MB
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('File size exceeds 15MB limit. Please upload a smaller file.');
      return;
    }

    setIsUploading(true);
    setUploadError('');

    try {
      let uploadFile = file;
      if (file.type.startsWith('image/')) {
        try {
          uploadFile = await compressImageClientSide(file, 1600, 1600, 0.82);
        } catch (compErr) {
          console.warn('[Image Compressor] Client compression fallback:', compErr);
        }
      }

      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('folder', folder);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to upload document');
      }

      setFileName(data.fileName || file.name);
      onChange(data.url);
    } catch (err: any) {
      setUploadError(err.message || 'Error uploading document. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled && !isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        {sampleUrl && !value && !isUploading && (
          <button
            type="button"
            onClick={() => {
              onChange(sampleUrl);
              setFileName(sampleName || 'sample-document.pdf');
              setUploadError('');
            }}
            className="inline-flex items-center gap-1 text-[10px] text-amber-700 hover:text-amber-800 font-semibold hover:underline cursor-pointer"
          >
            <Sparkles className="w-2.5 h-2.5 text-amber-500" />
            <span>Use sample document</span>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        disabled={disabled || isUploading}
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFileChange(e.target.files[0]);
          }
        }}
      />

      {isUploading ? (
        <div className="p-3.5 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center gap-2.5">
          <Loader2 className="w-4 h-4 text-slate-800 animate-spin" />
          <span className="text-xs font-semibold text-slate-700">Uploading document...</span>
        </div>
      ) : value ? (
        <div className="p-2.5 rounded-md border border-emerald-200 bg-emerald-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isImage ? (
              <img
                src={value}
                alt="Document Preview"
                className="w-9 h-9 rounded object-cover border border-emerald-200 shrink-0 bg-white"
              />
            ) : (
              <div className="w-9 h-9 rounded bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 stroke-[2.5]" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate">
                {displayFileName}
              </p>
              <div className="flex items-center gap-1.5 text-[10px] text-emerald-700 font-semibold mt-0.5">
                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                <span>Document Uploaded</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition"
              title="View document in new tab"
            >
              <ExternalLink className="w-3 h-3 text-slate-500" />
              <span>View</span>
            </a>
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition cursor-pointer"
              title="Replace document"
            >
              <Upload className="w-3 h-3 text-slate-500" />
              <span>Replace</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                onChange('');
                setFileName('');
                setUploadError('');
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              className="w-7 h-7 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition cursor-pointer"
              title="Remove document"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div
          onClick={() => !disabled && fileInputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`p-3.5 rounded-md border-2 border-dashed transition text-center cursor-pointer ${
            isDragging
              ? 'border-slate-900 bg-slate-100/90 scale-[1.01]'
              : 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50/60'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <div className="flex items-center justify-center gap-2 mb-1">
            <div className="w-6 h-6 rounded bg-slate-100 flex items-center justify-center text-slate-600">
              <Upload className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-bold text-slate-800">
              Click to browse file <span className="text-slate-400 font-normal">or drag & drop</span>
            </span>
          </div>
          <p className="text-[10px] text-slate-400">
            Accepts JPEG, PNG, WebP, or PDF (Max 15MB)
          </p>
        </div>
      )}

      {uploadError && (
        <div className="p-2 rounded bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-center justify-between gap-2 animate-fadeIn">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="truncate">{uploadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="text-rose-400 hover:text-rose-600 shrink-0 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}

function InlineQuickAddPet({
  order,
  onCreated,
  onCancel,
}: {
  order: any;
  onCreated: (pet: any) => void;
  onCancel: () => void;
}) {
  const reqSex = normalizeRequiredSex(order?.preferredGender);
  const regConfig = getOrderSpeciesRegConfig(order?.category?.name);
  const [dob, setDob] = useState('2026-10-01');
  const [sex, setSex] = useState<string>(reqSex === 'MALE' ? 'Male' : reqSex === 'FEMALE' ? 'Female' : 'Male');
  const [colour, setColour] = useState<string>(order?.preferredColour || '');
  const [microchip, setMicrochip] = useState<string>('');
  const [otherDetails, setOtherDetails] = useState<string>('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [videos, setVideos] = useState<string[]>([]);
  const [fatherName, setFatherName] = useState<string>('');
  const [fatherPhoto, setFatherPhoto] = useState<string>('');
  const [fatherDocs, setFatherDocs] = useState<string[]>([]);
  const [motherName, setMotherName] = useState<string>('');
  const [motherPhoto, setMotherPhoto] = useState<string>('');
  const [motherDocs, setMotherDocs] = useState<string[]>([]);
  const [kciRegistered, setKciRegistered] = useState(false);
  const [kciDocs, setKciDocs] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');

  const handleCreate = async () => {
    if (!dob || !colour.trim()) {
      setErr('Please enter Date of Birth and Colour.');
      return;
    }
    setCreating(true);
    setErr('');
    try {
      const res = await fetch('/api/pets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryId: order.categoryId || order.category?.id,
          breedId: order.breedId || order.breed?.id,
          dob,
          sex: reqSex === 'MALE' ? 'Male' : reqSex === 'FEMALE' ? 'Female' : sex,
          colour: colour.trim(),
          microchipNumber: microchip.trim() ? microchip.trim().toUpperCase() : null,
          otherDetails: otherDetails.trim() || '',
          photos,
          videos,
          fatherName: fatherName.trim() || null,
          fatherPhoto: fatherPhoto || null,
          fatherDocs,
          motherName: motherName.trim() || null,
          motherPhoto: motherPhoto || null,
          motherDocs,
          kciRegistered,
          kciDocuments: kciDocs,
          inventoryOwner: 'VENDOR',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not create pet.');
      }
      onCreated(data.data);
    } catch (e: any) {
      setErr(e?.message || 'Could not create pet.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="p-3.5 rounded-md bg-white border border-slate-300 space-y-3.5 text-xs">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div>
          <span className="font-extrabold text-slate-900 block">
            Add Complete {reqSex ? `${reqSex === 'MALE' ? 'Male' : 'Female'} ` : ''}{order?.breed?.name} Profile
          </span>
          <span className="text-[10px] text-slate-500">
            Same full fields as Kennel Pets — saved &amp; auto-selected for {order?.orderId}
          </span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
        >
          Close
        </button>
      </div>

      {err && (
        <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium">
          {err}
        </div>
      )}

      {/* 1. Basic Profile & Identification */}
      <div className="space-y-2.5">
        <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          1. Basic Profile &amp; Identification
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sex *</label>
            <select
              value={reqSex === 'MALE' ? 'Male' : reqSex === 'FEMALE' ? 'Female' : sex}
              onChange={(e) => setSex(e.target.value)}
              disabled={Boolean(reqSex)}
              className="w-full border border-slate-200 rounded p-2 text-xs bg-white font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-600"
            >
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Date of Birth *</label>
            <input
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="w-full border border-slate-200 rounded p-2 text-xs bg-white text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Colour *</label>
            <input
              type="text"
              value={colour}
              onChange={(e) => setColour(e.target.value)}
              placeholder="e.g. Fawn, Black & Tan"
              className="w-full border border-slate-200 rounded p-2 text-xs bg-white text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Microchip # / RFID (Optional)</label>
            <input
              type="text"
              value={microchip}
              onChange={(e) => setMicrochip(e.target.value.toUpperCase())}
              placeholder="e.g. 953010002134567"
              className="w-full border border-slate-200 rounded p-2 text-xs bg-white font-mono text-slate-800"
            />
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
            Markings &amp; Identification Traits (Optional)
          </label>
          <input
            type="text"
            value={otherDetails}
            onChange={(e) => setOtherDetails(e.target.value)}
            placeholder="Distinguishing coat markings, eye variations, temperament..."
            className="w-full border border-slate-200 rounded p-2 text-xs bg-white text-slate-800"
          />
        </div>
      </div>

      {/* 2. Photos & Videos */}
      <div className="pt-2 border-t border-slate-100">
        <PetMediaUpload
          photos={photos}
          videos={videos}
          onPhotosChange={setPhotos}
          onVideosChange={setVideos}
          folder="pets"
        />
      </div>

      {/* 3. Lineage Provenance (Sire / Father & Dam / Mother) */}
      <div className="space-y-2 pt-2 border-t border-slate-100">
        <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          3. Lineage Provenance (Sire / Father &amp; Dam / Mother)
        </h4>
        <LineageProvenanceUpload
          fatherName={fatherName}
          fatherPhoto={fatherPhoto}
          fatherDocs={fatherDocs}
          motherName={motherName}
          motherPhoto={motherPhoto}
          motherDocs={motherDocs}
          onChange={(updates) => {
            if (updates.fatherName !== undefined) setFatherName(updates.fatherName);
            if (updates.fatherPhoto !== undefined) setFatherPhoto(updates.fatherPhoto);
            if (updates.fatherDocs !== undefined) setFatherDocs(Array.isArray(updates.fatherDocs) ? updates.fatherDocs : []);
            if (updates.motherName !== undefined) setMotherName(updates.motherName);
            if (updates.motherPhoto !== undefined) setMotherPhoto(updates.motherPhoto);
            if (updates.motherDocs !== undefined) setMotherDocs(Array.isArray(updates.motherDocs) ? updates.motherDocs : []);
          }}
        />
      </div>

      {/* 4. Species-aware Pedigree / Registration */}
      <div className="space-y-2 pt-2 border-t border-slate-100">
        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={kciRegistered}
            onChange={(e) => setKciRegistered(e.target.checked)}
            className="w-4 h-4 rounded text-slate-900 border-slate-300 cursor-pointer"
          />
          <span>{regConfig.checkboxLabel}</span>
        </label>
        {kciRegistered && (
          <KciDocumentsUpload
            title={regConfig.docTitle}
            label={regConfig.docLabel}
            documents={kciDocs}
            onChange={setKciDocs}
          />
        )}
      </div>

      <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 font-semibold text-[11px] hover:bg-slate-50 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleCreate}
          disabled={creating}
          className="px-3.5 py-1.5 rounded bg-slate-900 text-white font-bold text-[11px] hover:bg-slate-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
        >
          {creating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
          <span>{creating ? 'Creating...' : 'Create & Select Pet'}</span>
        </button>
      </div>
    </div>
  );
}

function VendorOrdersContent() {
  const { currentUser } = useSession();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const [orders, setOrders] = useState<any[]>([]);
  const [availablePets, setAvailablePets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [vendorFilter, setVendorFilter] = useState('ALL');

  // Accept Modal
  const [acceptingOrder, setAcceptingOrder] = useState<any | null>(null);
  const [selectedPetId, setSelectedPetId] = useState<string>('');
  const [vaccinationCardUrl, setVaccinationCardUrl] = useState<string>('');
  const [dewormingRecordUrl, setDewormingRecordUrl] = useState<string>('');
  const [isSubmittingAccept, setIsSubmittingAccept] = useState(false);

  // Edit Allocation / Docs Modal (for accepted orders before pickup inspection begins)
  const [editingOrder, setEditingOrder] = useState<any | null>(null);
  const [editPetId, setEditPetId] = useState<string>('');
  const [editVaccinationUrl, setEditVaccinationUrl] = useState<string>('');
  const [editDewormingUrl, setEditDewormingUrl] = useState<string>('');
  const [editError, setEditError] = useState<string>('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Inline quick-add requested pet inside Accept or Edit modal
  const [showQuickAddInAccept, setShowQuickAddInAccept] = useState(false);
  const [showQuickAddInEdit, setShowQuickAddInEdit] = useState(false);
  const [quickAddNotice, setQuickAddNotice] = useState('');

  // Reject Modal
  const [rejectingOrder, setRejectingOrder] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [isSubmittingReject, setIsSubmittingReject] = useState(false);

  // Payment Settlement Voucher Modal
  const [viewingSettlementVoucher, setViewingSettlementVoucher] = useState<any | null>(null);
  const [copiedVoucherRef, setCopiedVoucherRef] = useState(false);
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);

  // Infinite Scroll Pagination
  const [visibleCount, setVisibleCount] = useState(25);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ordersRes, petsRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/pets?status=AVAILABLE'),
      ]);

      const ordersData = await ordersRes.json();
      const petsData = await petsRes.json();

      if (ordersData.success) setOrders(ordersData.data);
      if (petsData.success) setAvailablePets(petsData.data);
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const onFocus = () => loadData(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadData(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [currentUser?.id]);

  // Handle URL query changes
  useEffect(() => {
    if (initialQuery) {
      setSearchQuery(initialQuery);
    }
  }, [initialQuery]);

  // Reset pagination on filter or search changes
  useEffect(() => {
    setVisibleCount(25);
  }, [searchQuery, statusFilter, vendorFilter]);

  // Infinite scroll observer
  useEffect(() => {
    if (!sentinelRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => prev + 25);
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [sentinelRef]);

  // Filtered orders
  const isPendingBreederAccept = (o: any) =>
    o.status === 'VENDOR_ASSIGNED' || (o.status === 'PET_ASSIGNED' && Boolean(o.vendorId) && !o.vendorAccepted);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      // Vendor filter for Admin view
      if (currentUser?.role === 'ADMIN' && vendorFilter !== 'ALL') {
        if (o.vendorId !== vendorFilter) return false;
      }

      // Status Filter
      if (statusFilter === 'ACTION_REQUIRED') {
        if (!isPendingBreederAccept(o)) return false;
      } else if (statusFilter === 'PET_ASSIGNED') {
        if (o.status !== 'VENDOR_ACCEPTED' && !(o.status === 'PET_ASSIGNED' && Boolean(o.vendorAccepted))) return false;
      } else if (statusFilter === 'MEDICAL_STAGE') {
        if (!['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(o.status)) return false;
      } else if (statusFilter === 'MEDICAL_APPROVED') {
        if (o.status !== 'MEDICAL_APPROVED') return false;
      } else if (statusFilter === 'MEDICAL_FAILED') {
        if (o.status !== 'INSPECTION_FAILED' && o.status !== 'MEDICAL_FAILED') return false;
      } else if (statusFilter === 'VENDOR_REJECTED') {
        if (o.status !== 'VENDOR_REJECTED') return false;
      } else if (statusFilter === 'SETTLED' || statusFilter === 'PAID') {
        if (o.vendorPayoutStatus !== 'SETTLED') return false;
      }

      // Search Query (Strictly exclude customer fields from breeder order search)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const orderIdMatch = o.orderId?.toLowerCase().includes(q);
        const breedMatch = o.breed?.name?.toLowerCase().includes(q);
        const catMatch = o.category?.name?.toLowerCase().includes(q);
        const petMatch = o.pet?.petId?.toLowerCase().includes(q);
        const pkgMatch = o.productOrPackage?.toLowerCase().includes(q);
        if (!orderIdMatch && !breedMatch && !catMatch && !petMatch && !pkgMatch) {
          return false;
        }
      }

      return true;
    });
  }, [orders, currentUser, vendorFilter, statusFilter, searchQuery]);

  const displayedOrders = useMemo(() => {
    return filteredOrders.slice(0, visibleCount);
  }, [filteredOrders, visibleCount]);

  // Metrics counts & financial payout tracking (stopped cleanly at Medical Stage)
  const metrics = useMemo(() => {
    const actionRequired = orders.filter((o) => isPendingBreederAccept(o)).length;
    const acceptedStaged = orders.filter(
      (o) => o.status === 'VENDOR_ACCEPTED' || (o.status === 'PET_ASSIGNED' && Boolean(o.vendorAccepted))
    ).length;
    const medicalStageCount = orders.filter((o) =>
      ['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_APPROVED'].includes(o.status)
    ).length;

    let totalSettled = 0;
    let settledCount = 0;
    let totalEscrow = 0;
    let escrowCount = 0;

    orders.forEach((o) => {
      const cost = o.procurementCost ? Number(o.procurementCost) : 0;
      const isVoided =
        o.vendorPayoutStatus === 'REFUNDED' ||
        ['INSPECTION_FAILED', 'MEDICAL_FAILED', 'CANCELLED_REFUNDED', 'VENDOR_REJECTED'].includes(o.status);
      if (cost > 0 && !isVoided) {
        if (o.vendorPayoutStatus === 'SETTLED') {
          totalSettled += cost;
          settledCount += 1;
        } else {
          totalEscrow += cost;
          escrowCount += 1;
        }
      }
    });

    return { actionRequired, acceptedStaged, dispatched: medicalStageCount, totalSettled, settledCount, totalEscrow, escrowCount };
  }, [orders]);

  const dynamicVendorOptions = useMemo(() => {
    const map = new Map<string, string>();
    orders.forEach((o) => {
      if (o.vendorId && o.vendor?.name) {
        map.set(o.vendorId, o.vendor.name);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [orders]);

  const handleConfirmFailedPetReturned = async (petId: string) => {
    try {
      const res = await fetch(`/api/pets/${encodeURIComponent(petId)}/return-ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'Physical return confirmed by Breeder / Seller via Breeder Orders Desk.' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to confirm return');
      }
      await loadData(true);
    } catch (err: any) {
      alert(err.message || 'Could not confirm physical return.');
    }
  };

  const handleAcceptOrderSlotOnly = async () => {
    if (!acceptingOrder) return;
    setIsSubmittingAccept(true);
    try {
      const res = await fetch(`/api/orders/${acceptingOrder.id}/vendor-response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ACCEPT' }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'CERT_EXPIRED') {
          setAcceptingOrder(null);
          setIsRenewModalOpen(true);
        }
        throw new Error(data.error || 'Failed to accept order');
      }
      setAcceptingOrder(null);
      setSelectedPetId('');
      setVaccinationCardUrl('');
      setDewormingRecordUrl('');
      await loadData(true);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSubmittingAccept(false);
    }
  };

  const canBreederEditOrder = (o: any) =>
    Boolean(o?.vendorAccepted) &&
    ['PET_ASSIGNED', 'VENDOR_ACCEPTED', 'PICKUP_ASSIGNED', 'AGENT_ASSIGNED'].includes(o?.status);

  const openEditAllocationModal = (o: any) => {
    const docs = Array.isArray(o?.documents) ? o.documents : [];
    const latestVax = docs.find((d: any) => d.type === 'KENNEL_VACCINATION_CARD');
    const latestDeworm = docs.find((d: any) => d.type === 'KENNEL_DEWORMING_RECORD');
    const isMismatch = Boolean(o?.pet && hasSexMismatch(o.preferredGender, o.pet.sex));
    setEditingOrder(o);
    setEditPetId(isMismatch ? '' : (o.petId || ''));
    setEditVaccinationUrl(latestVax?.fileUrl || '');
    setEditDewormingUrl(latestDeworm?.fileUrl || '');
    setEditError('');
    setShowQuickAddInEdit(false);
    setQuickAddNotice('');
  };

  const handleSaveEditAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setIsSubmittingEdit(true);
    setEditError('');
    try {
      const res = await fetch(`/api/orders/${editingOrder.id}/vendor-response`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editPetId && editPetId !== editingOrder.petId ? { petId: editPetId } : {}),
          vaccinationCardUrl: editVaccinationUrl,
          dewormingRecordUrl: editDewormingUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'CERT_EXPIRED') {
          setEditingOrder(null);
          setIsRenewModalOpen(true);
        }
        throw new Error(data.error || 'Failed to update allocation / documents');
      }
      setEditingOrder(null);
      await loadData(true);
    } catch (err: any) {
      setEditError(err?.message || 'Unable to save changes');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Matching pets for current accepting order (STRICTLY filtered by required sex when MALE or FEMALE)
  const { matchingPetsForAccept, hiddenWrongSexCountForAccept } = useMemo(() => {
    if (!acceptingOrder) return { matchingPetsForAccept: [] as any[], hiddenWrongSexCountForAccept: 0 };
    const requiredSex = normalizeRequiredSex(acceptingOrder.preferredGender);
    let hidden = 0;
    const filtered = availablePets.filter((p) => {
      if (p.breedId !== acceptingOrder.breedId && p.breed?.id !== acceptingOrder.breedId) {
        return false;
      }
      if (currentUser?.role === 'VENDOR' && p.vendorId && p.vendorId !== currentUser.id) {
        return false;
      }
      if (requiredSex) {
        const pSex = normalizePetSex(p.sex);
        if (pSex && pSex !== requiredSex) {
          hidden += 1;
          return false;
        }
      }
      return true;
    });
    return { matchingPetsForAccept: filtered, hiddenWrongSexCountForAccept: hidden };
  }, [acceptingOrder, availablePets, currentUser]);

  // Matching replacement pets for edit modal (STRICTLY filtered by required sex when MALE or FEMALE)
  const { matchingPetsForEdit, hiddenWrongSexCountForEdit } = useMemo(() => {
    if (!editingOrder) return { matchingPetsForEdit: [] as any[], hiddenWrongSexCountForEdit: 0 };
    const requiredSex = normalizeRequiredSex(editingOrder.preferredGender);
    let hidden = 0;
    const filtered = availablePets.filter((p) => {
      if (p.id === editingOrder.petId) return false;
      if (p.breedId !== editingOrder.breedId && p.breed?.id !== editingOrder.breedId) {
        return false;
      }
      if (currentUser?.role === 'VENDOR' && p.vendorId && p.vendorId !== currentUser.id) {
        return false;
      }
      if (requiredSex) {
        const pSex = normalizePetSex(p.sex);
        if (pSex && pSex !== requiredSex) {
          hidden += 1;
          return false;
        }
      }
      return true;
    });
    return { matchingPetsForEdit: filtered, hiddenWrongSexCountForEdit: hidden };
  }, [editingOrder, availablePets, currentUser]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    const isPreLinkedPetAccept =
      acceptingOrder?.status === 'PET_ASSIGNED' && Boolean(acceptingOrder?.petId) && !acceptingOrder?.vendorAccepted;
    if (!acceptingOrder || (!isPreLinkedPetAccept && !selectedPetId)) {
      alert('Please select a matching pet from your kennel inventory');
      return;
    }

    setIsSubmittingAccept(true);
    try {
      const res = await fetch(`/api/orders/${acceptingOrder.id}/vendor-response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ACCEPT',
          ...(isPreLinkedPetAccept ? {} : { petId: selectedPetId }),
          vaccinationCardUrl,
          dewormingRecordUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'CERT_EXPIRED') {
          setAcceptingOrder(null);
          setIsRenewModalOpen(true);
        }
        throw new Error(data.error || 'Failed to accept order');
      }

      setAcceptingOrder(null);
      setSelectedPetId('');
      setVaccinationCardUrl('');
      setDewormingRecordUrl('');
      await loadData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSubmittingAccept(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingOrder || !rejectionReason.trim()) {
      alert('Please enter a rejection reason');
      return;
    }

    setIsSubmittingReject(true);
    try {
      const res = await fetch(`/api/orders/${rejectingOrder.id}/vendor-response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REJECT',
          rejectionReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to decline order');

      setRejectingOrder(null);
      setRejectionReason('');
      await loadData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSubmittingReject(false);
    }
  };

  const getOrderStatusBadge = (status: string, order?: any) => {
    if (status === 'PET_ASSIGNED' && order?.vendorId && !order?.vendorAccepted) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-amber-50 border-amber-300 text-amber-800 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse mr-1.5 inline-block"></span>
          PET BOOKED • AWAITING ACCEPT
        </span>
      );
    }
    const config: Record<string, { dot: string; text: string; bg: string; label: string }> = {
      MEDICAL_CHECK: {
        dot: 'bg-indigo-500 animate-pulse',
        text: 'text-indigo-800',
        bg: 'bg-indigo-50/80 border-indigo-200',
        label: 'AT MEDICAL CLINIC',
      },
      MEDICAL_APPROVED: {
        dot: 'bg-emerald-500',
        text: 'text-emerald-800',
        bg: 'bg-emerald-50/80 border-emerald-300',
        label: 'MEDICAL CLEARED • COMPLETE',
      },
      PICKUP_ACCEPTED: {
        dot: 'bg-indigo-500',
        text: 'text-indigo-700',
        bg: 'bg-indigo-50/80 border-indigo-200',
        label: 'PICKED UP • HEADING TO CLINIC',
      },
      VENDOR_ASSIGNED: {
        dot: 'bg-purple-500',
        text: 'text-purple-700',
        bg: 'bg-purple-50/70 border-purple-200',
        label: 'BREEDER ASSIGNED',
      },
      VENDOR_ACCEPTED: {
        dot: 'bg-indigo-500',
        text: 'text-indigo-700',
        bg: 'bg-indigo-50/70 border-indigo-200',
        label: 'BREEDER ACCEPTED',
      },
      VENDOR_REJECTED: {
        dot: 'bg-rose-500',
        text: 'text-rose-700',
        bg: 'bg-rose-50/70 border-rose-200',
        label: 'DECLINED BY BREEDER',
      },
      PET_ASSIGNED: {
        dot: 'bg-teal-500',
        text: 'text-teal-700',
        bg: 'bg-teal-50/70 border-teal-200',
        label: 'PET ALLOCATED',
      },
      PICKUP_ASSIGNED: {
        dot: 'bg-amber-500',
        text: 'text-amber-700',
        bg: 'bg-amber-50/70 border-amber-200',
        label: 'AGENT EN ROUTE TO KENNEL',
      },
      PICKUP_INSPECTION: {
        dot: 'bg-amber-500',
        text: 'text-amber-700',
        bg: 'bg-amber-50/70 border-amber-200',
        label: 'AT BREEDER PICKUP',
      },
      MEDICAL_FAILED: {
        dot: 'bg-rose-500',
        text: 'text-rose-700',
        bg: 'bg-rose-50/70 border-rose-200',
        label: 'CLINIC MEDICAL FAILED',
      },
      INSPECTION_FAILED: {
        dot: 'bg-rose-500',
        text: 'text-rose-700',
        bg: 'bg-rose-50/70 border-rose-200',
        label: 'PICKUP INSPECTION FAILED',
      },
      ORDER_RECEIVED: {
        dot: 'bg-blue-500',
        text: 'text-blue-700',
        bg: 'bg-blue-50/70 border-blue-200',
        label: 'ORDER RECEIVED',
      },
      CANCELLED_REFUNDED: {
        dot: 'bg-slate-400',
        text: 'text-slate-600',
        bg: 'bg-slate-50 border-slate-200',
        label: 'CANCELLED',
      },
    };

    const cfg = config[status] || {
      dot: 'bg-slate-400',
      text: 'text-slate-700',
      bg: 'bg-slate-50 border-slate-200',
      label: status.replace(/_/g, ' '),
    };

    return (
      <span
        className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${cfg.bg} ${cfg.text} whitespace-nowrap`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot} mr-1.5 inline-block`}></span>
        {cfg.label}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  // Persona Guard: allow Vendor and Admin
  if (currentUser && currentUser.role !== 'VENDOR' && currentUser.role !== 'ADMIN') {
    return (
      <div className="card-clean p-8 text-center max-w-lg mx-auto mt-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Vendor Portal (Breeder Kennels)</h2>
          <p className="text-xs text-slate-500 mt-1">
            Order fulfillment and inventory allocation require verified Vendor or Admin authentication.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex items-center px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-md hover:bg-slate-800 transition cursor-pointer"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  // Vendor Onboarding Compliance Gate
  if (currentUser?.role === 'VENDOR' && currentUser?.onboardingStatus && currentUser.onboardingStatus !== 'APPROVED') {
    const isPending = currentUser.onboardingStatus === 'PENDING';
    const isChangesRequested = currentUser.onboardingStatus === 'CHANGES_REQUESTED';
    const isRejected = currentUser.onboardingStatus === 'REJECTED';

    return (
      <div className="card-clean p-8 max-w-xl mx-auto mt-12 text-center space-y-5">
        <div
          className={`w-14 h-14 rounded-md mx-auto flex items-center justify-center ${
            isPending
              ? 'bg-amber-50 text-amber-600 border border-amber-200'
              : isChangesRequested
              ? 'bg-orange-50 text-orange-600 border border-orange-200'
              : 'bg-rose-50 text-rose-600 border border-rose-200'
          }`}
        >
          {isPending ? (
            <Clock className="w-7 h-7 animate-pulse" />
          ) : isChangesRequested ? (
            <AlertCircle className="w-7 h-7" />
          ) : (
            <XCircle className="w-7 h-7" />
          )}
        </div>

        <div>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-2 ${
              isPending
                ? 'bg-amber-100 text-amber-800'
                : isChangesRequested
                ? 'bg-orange-100 text-orange-800'
                : 'bg-rose-100 text-rose-800'
            }`}
          >
            {isPending
              ? 'Verification Under Review'
              : isChangesRequested
              ? 'Action Required: Re-submission'
              : 'Application Not Approved'}
          </span>
          <h2 className="text-lg font-extrabold text-slate-900">
            {isPending
              ? 'Breeder Partner Account Pending Review'
              : isChangesRequested
              ? 'Document Re-submission Requested'
              : 'Application Not Approved'}
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Facility: <strong>{currentUser.name}</strong> • AWBI Reg:{' '}
            <span className="font-mono">{currentUser.kennelRegNumber || 'Under Review'}</span>
          </p>
        </div>

        {isChangesRequested && currentUser.onboardingNotes && (
          <div className="p-3.5 rounded-md bg-orange-50 border border-orange-200 text-left text-xs text-orange-950 space-y-1">
            <span className="font-bold text-orange-800 block">Furora Admin Correction Notes:</span>
            <p className="italic">&ldquo;{currentUser.onboardingNotes}&rdquo;</p>
          </div>
        )}

        {isPending && (
          <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
            Our compliance team is verifying your 5 compliance documents (Kennel Registration, Breeder Govt ID, Municipal
            Trade License, Vet MoU, and Bank Proof). Once approved, you can accept puppy orders and register inventory
            here.
          </p>
        )}

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href={`/partner/onboard?email=${encodeURIComponent(currentUser.email)}&tab=track`}
            className="w-full sm:w-auto px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition flex items-center justify-center gap-2"
          >
            <span>{isChangesRequested ? 'Update & Re-submit Documents' : 'Track Status on Partner Portal'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  const isSimulatingAdmin = currentUser?.role === 'ADMIN';

  return (
    <div className="w-full pb-16 space-y-4 animate-fadeIn">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Breeder / Seller Dispatch Orders
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Accept orders, allocate registered pets, and track through clinic clearance.
          </p>
        </div>

        <Link
          href="/vendor/pets"
          className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition active:scale-95"
        >
          Manage Kennel Pets &rarr;
        </Link>
      </div>

      {/* Interactive Status Filter Cards (Single source of status filtering) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          onClick={() => setStatusFilter(statusFilter === 'ACTION_REQUIRED' ? 'ALL' : 'ACTION_REQUIRED')}
          className={`card-clean p-3.5 cursor-pointer transition border ${
            statusFilter === 'ACTION_REQUIRED'
              ? 'border-2 border-purple-600 bg-purple-50/40'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
            <span>Action Required</span>
            <span className="w-2 h-2 rounded-full bg-purple-500" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1">{metrics.actionRequired}</div>
          <div className="text-[10px] text-purple-700 font-semibold mt-0.5">Awaiting response</div>
        </div>

        <div
          onClick={() => setStatusFilter(statusFilter === 'PET_ASSIGNED' ? 'ALL' : 'PET_ASSIGNED')}
          className={`card-clean p-3.5 cursor-pointer transition border ${
            statusFilter === 'PET_ASSIGNED'
              ? 'border-2 border-teal-600 bg-teal-50/40'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
            <span>Accepted &amp; Staged</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1">{metrics.acceptedStaged}</div>
          <div className="text-[10px] text-teal-700 font-semibold mt-0.5">Pet allocated</div>
        </div>

        <div
          onClick={() => setStatusFilter(statusFilter === 'MEDICAL_STAGE' ? 'ALL' : 'MEDICAL_STAGE')}
          className={`card-clean p-3.5 cursor-pointer transition border ${
            statusFilter === 'MEDICAL_STAGE'
              ? 'border-2 border-amber-600 bg-amber-50/40'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
            <span>Pickup &amp; Clinic</span>
            <Truck className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1">{metrics.dispatched}</div>
          <div className="text-[10px] text-amber-700 font-semibold mt-0.5">Ends at medical clearance</div>
        </div>

        <div
          onClick={() => setStatusFilter(statusFilter === 'SETTLED' ? 'ALL' : 'SETTLED')}
          className={`card-clean p-3.5 cursor-pointer transition border ${
            statusFilter === 'SETTLED'
              ? 'border-2 border-emerald-600 bg-emerald-50/40'
              : 'border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
            <span>Settled Payouts</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-xl font-black text-emerald-700 mt-1">
            ₹{metrics.totalSettled.toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
            {metrics.settledCount} Paid • ₹{metrics.totalEscrow.toLocaleString('en-IN')} Escrow
          </div>
        </div>
      </div>

      {/* Single-Row Search & Count Bar */}
      <div className="card-clean p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by Order ID, breed, or Pet ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                &times;
              </button>
            )}
          </div>

          {isSimulatingAdmin && (
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              <option value="ALL">All Breeder Facilities</option>
              {dynamicVendorOptions.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
          )}

          {statusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className="text-xs font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer"
            >
              Reset filter ({statusFilter.replace(/_/g, ' ')})
            </button>
          )}
        </div>

        <span className="text-[11px] font-medium text-slate-500">
          Showing <strong className="text-slate-900">{displayedOrders.length}</strong> of {filteredOrders.length}
        </span>
      </div>

      {/* Clean 5-Column Zero-Overflow Orders Table */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full divide-y divide-slate-100 text-xs">
            <thead className="bg-slate-50/70 text-slate-500 uppercase text-[10px] font-bold tracking-wider">
              <tr>
                <th className="px-3.5 py-2.5 text-left whitespace-nowrap">Order &amp; Breed</th>
                <th className="px-3.5 py-2.5 text-left whitespace-nowrap">Pet &amp; Package</th>
                <th className="px-3.5 py-2.5 text-left whitespace-nowrap">Agreed Payout</th>
                <th className="px-3.5 py-2.5 text-left whitespace-nowrap">Status</th>
                <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-400 text-xs">
                    {searchQuery || statusFilter !== 'ALL'
                      ? 'No orders found matching your filters.'
                      : 'No orders currently assigned to your facility.'}
                  </td>
                </tr>
              ) : (
                displayedOrders.map((o) => {
                  const hasExpired =
                    currentUser?.role === 'VENDOR' && currentUser?.breederCompliance?.hasExpiredCert;
                  const qrHref = `/vendor?tab=qr&qr=${encodeURIComponent(o.orderId)}`;

                  const renderPrimaryAction = () => {
                    const pendingAccept = isPendingBreederAccept(o);
                    if (pendingAccept) {
                      if (hasExpired) {
                        return (
                          <button
                            type="button"
                            onClick={() => setIsRenewModalOpen(true)}
                            className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-rose-600 text-white hover:bg-rose-700 transition cursor-pointer"
                          >
                            <AlertCircle className="w-3 h-3 mr-1" /> Renew Cert
                          </button>
                        );
                      }
                      return (
                        <button
                          onClick={() => {
                            setAcceptingOrder(o);
                            setSelectedPetId(o.petId || '');
                            setVaccinationCardUrl('');
                            setDewormingRecordUrl('');
                          }}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" /> Accept
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_ACCEPTED') {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setAcceptingOrder(o);
                            setSelectedPetId('');
                            setVaccinationCardUrl('');
                            setDewormingRecordUrl('');
                          }}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-teal-600 text-white hover:bg-teal-700 transition cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" /> Allocate Pet
                        </button>
                      );
                    }
                    if ((o.status === 'MEDICAL_FAILED' || o.status === 'INSPECTION_FAILED') && o.pet?.id && !o.pet?.returnConfirmedAt) {
                      return (
                        <button
                          type="button"
                          onClick={() => handleConfirmFailedPetReturned(o.pet.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Confirm Return
                        </button>
                      );
                    }
                    return (
                      <Link
                        href={qrHref}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[11px]"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>Breeder QR</span>
                      </Link>
                    );
                  };

                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70 transition">
                      {/* 1. Order & Breed */}
                      <td className="px-3.5 py-3">
                        <div className="font-mono font-bold text-slate-900">{o.orderId}</div>
                        <div className="font-semibold text-slate-700 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            {o.breed?.name} <span className="text-slate-400 font-normal">• {o.category?.name}</span>
                          </span>
                          <PetSexBadge sex={o.preferredGender} labelPrefix="Req:" showAny />
                        </div>
                        {o.preferredColour && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Colour Pref: <strong className="text-slate-700">{o.preferredColour}</strong>
                          </div>
                        )}
                      </td>

                      {/* 2. Pet & Package */}
                      <td className="px-3.5 py-3">
                        <div className="font-medium text-slate-800 truncate max-w-[160px]">{o.productOrPackage}</div>
                        {o.pet ? (
                          <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-blue-700">{o.pet.petId}</span>
                            <PetSexBadge sex={o.pet.sex} mismatch={hasSexMismatch(o.preferredGender, o.pet.sex)} />
                            <span className="text-slate-400">({o.pet.colour})</span>
                          </div>
                        ) : (
                          <span className="text-[10px] font-semibold text-amber-700 block mt-0.5">
                            Pending pet allocation
                          </span>
                        )}
                        {o.pet && hasSexMismatch(o.preferredGender, o.pet.sex) && (
                          canBreederEditOrder(o) ? (
                            <button
                              type="button"
                              onClick={() => openEditAllocationModal(o)}
                              className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[10px] font-bold cursor-pointer transition"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                              Wrong Sex Linked — Edit Now
                            </button>
                          ) : (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-50 border border-rose-300 text-rose-800 text-[10px] font-bold">
                              Wrong Sex Linked
                            </span>
                          )
                        )}
                      </td>

                      {/* 3. Agreed Payout */}
                      <td className="px-3.5 py-3">
                        <div className="font-mono font-bold text-emerald-700">
                          {o.procurementCost ? `₹${o.procurementCost.toLocaleString('en-IN')}` : 'On Assignment'}
                        </div>
                        <div className="mt-0.5 text-[10px]">
                          {o.vendorPayoutStatus === 'SETTLED' ? (
                            <button
                              type="button"
                              onClick={() => setViewingSettlementVoucher(o)}
                              className="font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              Paid ({o.vendorPayoutRef?.slice(0, 12) || 'UTR'})
                            </button>
                          ) : o.vendorPayoutStatus === 'REFUNDED' || ['INSPECTION_FAILED', 'MEDICAL_FAILED', 'CANCELLED_REFUNDED', 'VENDOR_REJECTED'].includes(o.status) ? (
                            <span className="text-rose-700 font-medium">Voided</span>
                          ) : (
                            <span className="text-slate-500">
                              {['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ? 'Ready for Payout' : 'In Escrow'}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 4. Status */}
                      <td className="px-3.5 py-3">
                        <div>{getOrderStatusBadge(o.status, o)}</div>
                        {(o.status === 'MEDICAL_FAILED' || o.status === 'INSPECTION_FAILED') && o.pet?.returnConfirmedAt && (
                          <span className="text-[10px] font-semibold text-emerald-700 block mt-0.5">
                            Returned ✓
                          </span>
                        )}
                      </td>

                      {/* 5. Clean Primary CTA + Overflow Menu */}
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canBreederEditOrder(o) && o.status !== 'VENDOR_ACCEPTED' && (
                            <button
                              type="button"
                              onClick={() => openEditAllocationModal(o)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold border transition cursor-pointer ${
                                o.pet && hasSexMismatch(o.preferredGender, o.pet.sex)
                                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-800'
                                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                              title="Edit allocated pet or kennel origin documents"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                          {renderPrimaryAction()}
                          <RowActionMenu
                            label={`Actions for ${o.orderId}`}
                            items={[
                              ...(!isPendingBreederAccept(o)
                                ? [
                                    {
                                      label: 'Open Breeder QR Pass',
                                      icon: <QrCode className="w-3.5 h-3.5 text-indigo-600" />,
                                      href: qrHref,
                                    },
                                  ]
                                : []),
                              ...(o.vendorPayoutStatus === 'SETTLED'
                                ? [
                                    {
                                      label: 'Payment Voucher',
                                      icon: <DollarSign className="w-3.5 h-3.5 text-emerald-600" />,
                                      onClick: () => setViewingSettlementVoucher(o),
                                    },
                                  ]
                                : []),
                              ...(isPendingBreederAccept(o)
                                ? [
                                    {
                                      label: 'Decline Order',
                                      icon: <XCircle className="w-3.5 h-3.5 text-rose-600" />,
                                      tone: 'danger' as const,
                                      onClick: () => {
                                        setRejectingOrder(o);
                                        setRejectionReason('');
                                      },
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Infinite Scroll Sentinel */}
        {displayedOrders.length < filteredOrders.length && (
          <div ref={sentinelRef} className="py-4 text-center text-xs text-slate-400 border-t border-slate-50 flex items-center justify-center gap-2">
            <div className="w-4 h-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin"></div>
            Loading more orders...
          </div>
        )}
      </div>

      {/* Accept & Allocate Pet Modal */}
      {acceptingOrder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className={`card-clean ${showQuickAddInAccept || showQuickAddInEdit ? 'max-w-2xl' : 'max-w-lg'} w-full max-h-[90vh] overflow-y-auto modal-content-scroll p-6 space-y-4 rounded-md animate-scaleUp`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Accept Order & Allocate Pet</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Select a matching <strong className="text-slate-800">{acceptingOrder.breed?.name}</strong> from your kennel inventory.
                </p>
              </div>
              <button
                onClick={() => {
                  setAcceptingOrder(null);
                  setSelectedPetId('');
                  setVaccinationCardUrl('');
                  setDewormingRecordUrl('');
                }}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Order Brief */}
            <div className="p-3.5 bg-slate-50/80 rounded-md border border-slate-100 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400 font-semibold">Order ID:</span>
                <span className="font-mono font-bold text-slate-900">{acceptingOrder.orderId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-semibold">Quoted Purchase Payout:</span>
                <span className="font-mono font-bold text-emerald-700">
                  {acceptingOrder.procurementCost ? `₹${acceptingOrder.procurementCost.toLocaleString('en-IN')}` : 'Agreed Procurement Quote'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-semibold">Breed & Package:</span>
                <span className="text-slate-700">{acceptingOrder.breed?.name} • {acceptingOrder.productOrPackage}</span>
              </div>
              <div className="flex justify-between items-center pt-1 border-t border-slate-200/50">
                <span className="text-slate-400 font-semibold">Required Sex &amp; Colour:</span>
                <div className="flex items-center gap-1.5">
                  <PetSexBadge sex={acceptingOrder.preferredGender} showAny />
                  {acceptingOrder.preferredColour && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-100">
                      {acceptingOrder.preferredColour}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleAccept} className="space-y-4 text-xs">
              {acceptingOrder.status === 'PET_ASSIGNED' && acceptingOrder.petId && !acceptingOrder.vendorAccepted ? (
                <div className={`p-3.5 border rounded-md space-y-1.5 ${
                  hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-emerald-50 border-emerald-200'
                }`}>
                  <span className={`text-[10px] font-bold uppercase tracking-wider block ${
                    hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)
                      ? 'text-rose-800'
                      : 'text-emerald-800'
                  }`}>
                    Pre-Linked Pet from Your Kennel Inventory
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <strong className="font-mono text-slate-900">
                      {acceptingOrder.pet?.petId || acceptingOrder.petId}
                    </strong>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-700 font-semibold">{acceptingOrder.breed?.name}</span>
                      <PetSexBadge
                        sex={acceptingOrder.pet?.sex}
                        mismatch={hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)}
                      />
                      {acceptingOrder.pet?.colour && (
                        <span className="text-slate-600">• {acceptingOrder.pet.colour}</span>
                      )}
                    </div>
                  </div>
                  <p className={`text-[11px] ${
                    hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)
                      ? 'text-rose-900 font-semibold'
                      : 'text-emerald-900'
                  }`}>
                    {hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)
                      ? `Sex mismatch: This order requires a ${normalizeRequiredSex(acceptingOrder.preferredGender)} pet, but ${acceptingOrder.pet?.petId} is ${acceptingOrder.pet?.sex}. Please decline this order or contact Admin HQ.`
                      : 'Sales booked this pet directly from your inventory. Confirm below to accept this order so Admin HQ can dispatch a pickup agent.'}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Select Matching In-Stock Pet ({matchingPetsForAccept.length} matching)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setShowQuickAddInAccept((prev) => !prev);
                        setQuickAddNotice('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2 py-0.5 rounded cursor-pointer transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>
                        Add {normalizeRequiredSex(acceptingOrder.preferredGender)
                          ? `${normalizeRequiredSex(acceptingOrder.preferredGender) === 'MALE' ? 'Male' : 'Female'} `
                          : ''}
                        {acceptingOrder.breed?.name}
                      </span>
                    </button>
                  </div>

                  {quickAddNotice && (
                    <div className="mb-2 p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                      {quickAddNotice}
                    </div>
                  )}

                  {showQuickAddInAccept && (
                    <div className="mb-2.5">
                      <InlineQuickAddPet
                        order={acceptingOrder}
                        onCancel={() => setShowQuickAddInAccept(false)}
                        onCreated={(createdPet) => {
                          setAvailablePets((prev) => [createdPet, ...prev.filter((p) => p.id !== createdPet.id)]);
                          setSelectedPetId(createdPet.id);
                          setShowQuickAddInAccept(false);
                          setQuickAddNotice(`Added & selected ${createdPet.petId} (${createdPet.sex} • ${createdPet.colour}). Click Confirm below.`);
                        }}
                      />
                    </div>
                  )}

                  {hiddenWrongSexCountForAccept > 0 && (
                    <div className="mb-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        <strong>{hiddenWrongSexCountForAccept}</strong> other-sex {acceptingOrder.breed?.name} pet(s) hidden because this order strictly requires{' '}
                        <strong>{normalizeRequiredSex(acceptingOrder.preferredGender)}</strong>.
                      </span>
                    </div>
                  )}
                  {matchingPetsForAccept.length === 0 ? (
                    <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-md text-xs text-amber-800 space-y-2">
                      <p>
                        You currently have no available{' '}
                        {normalizeRequiredSex(acceptingOrder.preferredGender)
                          ? <strong>{normalizeRequiredSex(acceptingOrder.preferredGender)} </strong>
                          : ''}
                        <strong>{acceptingOrder.breed?.name}</strong> in your kennel inventory.
                      </p>
                      <div className="pt-1 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setShowQuickAddInAccept(true)}
                          className="px-3 py-1.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Requested Pet Here</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const o = acceptingOrder;
                            setAcceptingOrder(null);
                            setRejectingOrder(o);
                            setRejectionReason('Breed currently out of stock at facility');
                          }}
                          className="px-3 py-1.5 border border-amber-300 text-amber-800 rounded-md text-xs font-semibold hover:bg-amber-100/60 transition"
                        >
                          Decline Order
                        </button>
                      </div>
                    </div>
                  ) : (
                    <select
                      value={selectedPetId}
                      onChange={(e) => setSelectedPetId(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                      required
                    >
                      <option value="">-- Choose Matching In-Stock Pet --</option>
                      {matchingPetsForAccept.map((p) => (
                        <option key={p.id} value={p.id}>
                          {`${p.petId} — ${p.sex} • ${p.colour} (Age: ${p.age || 'Puppy'})`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Breeder Kennel Origin Documents */}
              <div className="p-3.5 bg-slate-50 rounded-md border border-slate-200 space-y-3">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-700" /> Attach Kennel Origin Documents
                </span>

                <OrderDocumentUpload
                  label="Puppy Vaccination Card URL / Scan (Optional)"
                  required={false}
                  value={vaccinationCardUrl}
                  onChange={setVaccinationCardUrl}
                  folder="vendor/orders"
                  disabled={isSubmittingAccept}
                />

                <OrderDocumentUpload
                  label="Deworming Record & Pedigree Slip URL (Optional)"
                  required={false}
                  value={dewormingRecordUrl}
                  onChange={setDewormingRecordUrl}
                  folder="vendor/orders"
                  disabled={isSubmittingAccept}
                />
              </div>

              <div className="p-3 bg-blue-50/50 rounded-md border border-blue-100 text-[11px] text-blue-900 leading-relaxed">
                <strong className="block mb-0.5">Permanent Order-to-Pet Allocation</strong>
                Once accepted, this pet is permanently locked to order <strong>{acceptingOrder.orderId}</strong> and will be staged for ops agent pickup and medical inspection.
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setAcceptingOrder(null);
                    setSelectedPetId('');
                    setVaccinationCardUrl('');
                    setDewormingRecordUrl('');
                  }}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                {acceptingOrder.status === 'VENDOR_ASSIGNED' && (
                  <button
                    type="button"
                    disabled={isSubmittingAccept}
                    onClick={handleAcceptOrderSlotOnly}
                    className="px-4 py-2 border border-indigo-200 bg-indigo-50 text-indigo-800 rounded-md text-xs font-bold hover:bg-indigo-100 disabled:opacity-50 transition cursor-pointer"
                  >
                    {isSubmittingAccept ? 'Saving...' : 'Accept Order (Allocate Pet Next)'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    isSubmittingAccept ||
                    (acceptingOrder.status === 'PET_ASSIGNED' &&
                    acceptingOrder.petId &&
                    !acceptingOrder.vendorAccepted
                      ? hasSexMismatch(acceptingOrder.preferredGender, acceptingOrder.pet?.sex)
                      : matchingPetsForAccept.length === 0 || !selectedPetId)
                  }
                  className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer flex items-center gap-1.5"
                >
                  {isSubmittingAccept
                    ? 'Confirming...'
                    : acceptingOrder.status === 'PET_ASSIGNED' && acceptingOrder.petId && !acceptingOrder.vendorAccepted
                    ? 'Confirm & Accept Order'
                    : 'Confirm Allocation & Accept'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Allocated Pet & Origin Docs Modal (allowed before pickup inspection starts) */}
      {editingOrder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className={`card-clean ${showQuickAddInAccept || showQuickAddInEdit ? 'max-w-2xl' : 'max-w-lg'} w-full max-h-[90vh] overflow-y-auto modal-content-scroll p-6 space-y-4 rounded-md animate-scaleUp`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Edit Allocated Pet &amp; Origin Documents</h3>
                <p className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span>Order <strong className="font-mono text-slate-800">{editingOrder.orderId}</strong> • {editingOrder.breed?.name}</span>
                  <PetSexBadge sex={editingOrder.preferredGender} labelPrefix="Req:" showAny />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEditAllocation} className="space-y-4 text-xs">
              <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Currently Attached Pet
                </span>
                {editingOrder.pet ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-900">{editingOrder.pet.petId}</span>
                    <div className="flex items-center gap-1.5">
                      <PetSexBadge
                        sex={editingOrder.pet.sex}
                        mismatch={hasSexMismatch(editingOrder.preferredGender, editingOrder.pet.sex)}
                      />
                      <span className="text-slate-600">{editingOrder.pet.colour}</span>
                    </div>
                  </div>
                ) : (
                  <span className="text-slate-500">No pet attached yet</span>
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {hasSexMismatch(editingOrder.preferredGender, editingOrder.pet?.sex)
                      ? `Select Matching ${normalizeRequiredSex(editingOrder.preferredGender)} Replacement *`
                      : 'Swap to Different Matching Pet (Optional)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickAddInEdit((prev) => !prev);
                      setQuickAddNotice('');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2 py-0.5 rounded cursor-pointer transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>
                      Add {normalizeRequiredSex(editingOrder.preferredGender)
                        ? `${normalizeRequiredSex(editingOrder.preferredGender) === 'MALE' ? 'Male' : 'Female'} `
                        : ''}
                      {editingOrder.breed?.name}
                    </span>
                  </button>
                </div>

                {quickAddNotice && (
                  <div className="mb-2 p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                    {quickAddNotice}
                  </div>
                )}

                {showQuickAddInEdit && (
                  <div className="mb-2.5">
                    <InlineQuickAddPet
                      order={editingOrder}
                      onCancel={() => setShowQuickAddInEdit(false)}
                      onCreated={(createdPet) => {
                        setAvailablePets((prev) => [createdPet, ...prev.filter((p) => p.id !== createdPet.id)]);
                        setEditPetId(createdPet.id);
                        setShowQuickAddInEdit(false);
                        setQuickAddNotice(`Added & selected ${createdPet.petId} (${createdPet.sex} • ${createdPet.colour}). Click Save Changes below to swap.`);
                      }}
                    />
                  </div>
                )}

                {hiddenWrongSexCountForEdit > 0 && (
                  <div className="mb-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    <strong>{hiddenWrongSexCountForEdit}</strong> other-sex {editingOrder.breed?.name} pet(s) hidden — order requires{' '}
                    <strong>{normalizeRequiredSex(editingOrder.preferredGender)}</strong>.
                  </div>
                )}
                <select
                  value={editPetId}
                  onChange={(e) => setEditPetId(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                >
                  {editingOrder.pet && !hasSexMismatch(editingOrder.preferredGender, editingOrder.pet.sex) ? (
                    <option value={editingOrder.petId}>
                      Keep current: {editingOrder.pet.petId} — {editingOrder.pet.sex} • {editingOrder.pet.colour}
                    </option>
                  ) : (
                    <option value="">
                      -- Choose Matching {normalizeRequiredSex(editingOrder.preferredGender) || ''} Pet ({matchingPetsForEdit.length} available) --
                    </option>
                  )}
                  {matchingPetsForEdit.map((p) => (
                    <option key={p.id} value={p.id}>
                      Swap to: {p.petId} — {p.sex} • {p.colour}
                    </option>
                  ))}
                </select>
                {matchingPetsForEdit.length === 0 && hasSexMismatch(editingOrder.preferredGender, editingOrder.pet?.sex) && !showQuickAddInEdit && (
                  <p className="text-[11px] text-rose-700 font-semibold mt-1.5">
                    Click <strong>Add {normalizeRequiredSex(editingOrder.preferredGender) === 'MALE' ? 'Male' : 'Female'} {editingOrder.breed?.name}</strong> above to create &amp; swap immediately (the mismatched pet returns to AVAILABLE automatically).
                  </p>
                )}
              </div>

              <div className="p-3.5 bg-slate-50 rounded-md border border-slate-200 space-y-3">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-700" /> Update Kennel Origin Documents
                </span>

                <OrderDocumentUpload
                  label="Puppy Vaccination Card URL / Scan (Optional)"
                  required={false}
                  value={editVaccinationUrl}
                  onChange={setEditVaccinationUrl}
                  folder="vendor/orders"
                  disabled={isSubmittingEdit}
                />

                <OrderDocumentUpload
                  label="Deworming Record & Pedigree Slip URL (Optional)"
                  required={false}
                  value={editDewormingUrl}
                  onChange={setEditDewormingUrl}
                  folder="vendor/orders"
                  disabled={isSubmittingEdit}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer"
                >
                  {isSubmittingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Decline Order Modal */}
      {rejectingOrder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="card-clean max-w-md w-full p-6 space-y-4 rounded-md animate-scaleUp">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Decline Order Assignment</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Order <span className="font-mono font-bold text-slate-800">{rejectingOrder.orderId}</span> will be marked as VENDOR REJECTED.
                </p>
              </div>
              <button
                onClick={() => setRejectingOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReject} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Rejection Reason (Mandatory)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Breed currently out of stock at our kennel"
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900 mb-2"
                  required
                />

                {/* Quick presets */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    'Breed currently out of stock',
                    'Facility at maximum capacity',
                    'Medical quarantine in effect',
                    'Unable to meet delivery date',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectionReason(preset)}
                      className="text-[10px] font-medium px-2 py-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-rose-50 rounded-md border border-rose-100 text-[11px] text-rose-800">
                Declining this order returns it to the Admin order queue for re-assignment to another partner kennel.
                {rejectingOrder.petId ? ' The pre-linked pet will be released back to your AVAILABLE inventory.' : ''}
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!rejectionReason.trim() || isSubmittingReject}
                  className="px-4 py-2 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 disabled:opacity-50 transition cursor-pointer"
                >
                  {isSubmittingReject ? 'Submitting...' : 'Confirm Rejection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VENDOR PAYMENT SETTLEMENT VOUCHER MODAL */}
      {viewingSettlementVoucher && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto modal-backdrop"
          onClick={() => setViewingSettlementVoucher(null)}
        >
          <div
            className="card-clean max-w-lg w-full p-6 rounded-md bg-white space-y-5 my-auto border border-emerald-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Voucher Header with Watermark & Logo */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">Payment Settlement Advice</h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                      SETTLED
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-medium">Official Furora Partner Procurement Voucher</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingSettlementVoucher(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Prominent Amount Box */}
            <div className="p-5 rounded-md bg-gradient-to-br from-emerald-600 via-teal-700 to-slate-900 text-white text-center space-y-1 relative overflow-hidden">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">Disbursed Procurement Amount</div>
              <div className="text-3xl font-black tracking-tight">
                ₹{viewingSettlementVoucher.procurementCost ? Number(viewingSettlementVoucher.procurementCost).toLocaleString('en-IN') : '0'}
              </div>
              <div className="text-[11px] text-emerald-100 font-medium flex items-center justify-center gap-1.5 pt-1">
                <span>Bank UTR:</span>
                <span className="font-mono font-bold text-white bg-black/20 px-2 py-0.5 rounded">
                  {viewingSettlementVoucher.vendorPayoutRef || 'Verified Transfer'}
                </span>
              </div>
            </div>

            {/* Voucher Data Table */}
            <div className="space-y-2.5 text-xs text-slate-600 bg-slate-50/70 p-4 rounded-md border border-slate-100">
              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-400 font-medium">Order ID:</span>
                <strong className="text-slate-900 font-mono text-xs">{viewingSettlementVoucher.orderId}</strong>
              </div>

              {viewingSettlementVoucher.pet && (
                <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                  <span className="text-slate-400 font-medium">Delivered Pet ID:</span>
                  <div className="text-right">
                    <span className="font-mono font-bold text-blue-700">{viewingSettlementVoucher.pet.petId}</span>
                    <span className="text-[10px] text-slate-400 block font-normal">
                      {viewingSettlementVoucher.pet.colour} • {viewingSettlementVoucher.pet.sex}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-400 font-medium">Breed / Category:</span>
                <span className="font-semibold text-slate-800">
                  {viewingSettlementVoucher.breed?.name || viewingSettlementVoucher.category?.name || 'Companion Animal'}
                </span>
              </div>

              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-400 font-medium">Settlement Date:</span>
                <span className="font-medium text-slate-800 font-mono text-[11px]">
                  {viewingSettlementVoucher.vendorPayoutAt
                    ? new Date(viewingSettlementVoucher.vendorPayoutAt).toLocaleString('en-IN')
                    : new Date(viewingSettlementVoucher.updatedAt || viewingSettlementVoucher.createdAt).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-400 font-medium">Bank UTR / Transaction Ref:</span>
                <div className="flex items-center gap-1.5">
                  <code className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                    {viewingSettlementVoucher.vendorPayoutRef || 'Verified'}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      if (viewingSettlementVoucher.vendorPayoutRef) {
                        navigator.clipboard.writeText(viewingSettlementVoucher.vendorPayoutRef);
                        setCopiedVoucherRef(true);
                        setTimeout(() => setCopiedVoucherRef(false), 2000);
                      }
                    }}
                    className="p-1 rounded hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                    title="Copy UTR Reference"
                  >
                    {copiedVoucherRef ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {viewingSettlementVoucher.vendorPayoutNotes && (
                <div className="flex justify-between items-start gap-2 py-1">
                  <span className="text-slate-400 font-medium">Admin Settlement Notes:</span>
                  <span className="text-slate-800 italic text-right max-w-[240px] text-[11px]">
                    {viewingSettlementVoucher.vendorPayoutNotes}
                  </span>
                </div>
              )}

              {viewingSettlementVoucher.vendorPayoutProofUrl && (
                <div className="flex justify-between items-center gap-2 pt-2 border-t border-slate-200/60">
                  <span className="text-slate-500 font-semibold">Payment Proof:</span>
                  <a
                    href={viewingSettlementVoucher.vendorPayoutProofUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-[11px] transition"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>View Payment Proof</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Note & Actions */}
            <div className="p-3 bg-slate-50 border border-slate-200/70 rounded-md text-[11px] text-slate-500 leading-relaxed">
              This digital settlement advice is generated by Furora Admin HQ upon successful electronic funds transfer (NEFT / IMPS / RTGS) to your registered bank account on file.
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 border border-slate-200 rounded-md text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save Voucher</span>
              </button>
              <button
                type="button"
                onClick={() => setViewingSettlementVoucher(null)}
                className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {isRenewModalOpen && (
        <BreederCertRenewalModal
          blocking={false}
          onClose={() => setIsRenewModalOpen(false)}
          onSuccess={() => loadData(true)}
        />
      )}
    </div>
  );
}

export default function VendorOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
        </div>
      }
    >
      <VendorOrdersContent />
    </Suspense>
  );
}
