'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import {
  Truck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Camera,
  MapPin,
  Store,
  Check,
  Sparkles,
  FileCheck2,
  User,
  Phone,
  CheckSquare,
  Square,
  AlertTriangle,
  ShieldCheck,
  ChevronRight,
  Clock,
  Layers,
  ArrowRight,
  QrCode,
  Upload,
  FileText,
  ExternalLink,
  Stethoscope,
  Info,
  RefreshCw,
  Copy,
  RotateCcw,
  Mail,
  Plus,
  Trash2,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import PetSexBadge from '@/components/ui/PetSexBadge';
import { hasSexMismatch } from '@/lib/pet-sex';
import { GOV_ID_OPTIONS, formatGovIdInput, validateGovId, type GovIdType } from '@/lib/gov-id-validation';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { compressImageClientSide } from '@/lib/client-image-compressor';
import LiveCameraCaptureModal from '@/components/ui/LiveCameraCaptureModal';

// 10-Point Physical Pickup Inspection Checklist Items
const INSPECTION_POINTS = [
  'Alert posture, energetic demeanor & normal gait',
  'Clear eyes with no signs of discharge, cloudiness or redness',
  'Clean ears and clear nasal passages without irritation',
  'Normal resting respiratory rate and unlabored breathing',
  'Healthy, shiny coat with zero evidence of ticks, fleas or skin rashes',
  'Pink, healthy gums with normal hydration capillary refill',
  'Clean paws, intact pads, normal nail length & joint mobility',
  'Microchip / Pet ID verification confirmed against physical record',
  'Normal body temperature and alert responsiveness',
  'Transport carrier sanitized, ventilated, and lined with clean pad',
];

function getChecklistDraftKey(orderId?: string | null, petId?: string | null) {
  if (!orderId) return '';
  return `furora_stage2_checklist:${orderId}:${petId || 'none'}`;
}

function parseChecklistArray(raw: unknown): number[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const nums = list
    .map((item) => Number(item))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < INSPECTION_POINTS.length);
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

function indicesToChecklistMap(indices: number[]): Record<number, boolean> {
  const map: Record<number, boolean> = {};
  INSPECTION_POINTS.forEach((_, idx) => {
    map[idx] = false;
  });
  indices.forEach((idx) => {
    if (Number.isInteger(idx) && idx >= 0 && idx < INSPECTION_POINTS.length) {
      map[idx] = true;
    }
  });
  return map;
}

function checklistMapToIndices(map: Record<number, boolean>): number[] {
  return Object.entries(map)
    .filter(([, checked]) => Boolean(checked))
    .map(([idx]) => Number(idx))
    .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < INSPECTION_POINTS.length)
    .sort((a, b) => a - b);
}

function readChecklistDraft(
  orderId?: string | null,
  petId?: string | null
): { indices: number[]; updatedAt: number } | null {
  if (typeof window === 'undefined' || !orderId) return null;
  try {
    const raw = window.localStorage.getItem(getChecklistDraftKey(orderId, petId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      indices: parseChecklistArray(parsed.indices),
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

function writeChecklistDraft(orderId: string | undefined | null, petId: string | undefined | null, indices: number[]) {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    window.localStorage.setItem(
      getChecklistDraftKey(orderId, petId),
      JSON.stringify({ indices, updatedAt: Date.now() })
    );
  } catch {
    // ignore storage quota errors
  }
}

function clearChecklistDraft(orderId?: string | null, petId?: string | null) {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    window.localStorage.removeItem(getChecklistDraftKey(orderId, petId));
  } catch {
    // ignore storage errors
  }
}

interface AgentCameraPhotoUploadProps {
  label: string;
  required?: boolean;
  value: string;
  onChange: (url: string) => void;
  folder: string;
  description?: string;
  badge?: string;
}

function AgentCameraPhotoUpload({
  label,
  required,
  value,
  onChange,
  folder,
  description,
  badge,
}: AgentCameraPhotoUploadProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [value]);

  const handleFile = async (file: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select an image file (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setErrorMsg('Image size exceeds 20MB limit. Please choose a smaller photo.');
      return;
    }

    setIsUploading(true);
    setErrorMsg('');

    try {
      // 1. Client-side compression
      let uploadFile = file;
      try {
        uploadFile = await compressImageClientSide(file, 1600, 1600, 0.82);
      } catch (cErr) {
        console.warn('Client-side compression fallback:', cErr);
      }

      // 2. Direct multipart upload to /api/upload
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('folder', folder);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to upload photo');
      }

      onChange(data.url);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error uploading photo. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between">
        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        {badge && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
            {badge}
          </span>
        )}
      </div>

      {description && <p className="text-[10px] text-slate-400">{description}</p>}

      {/* Hidden File Inputs: Gallery & Fallback Capture */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFile(e.target.files[0]);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFile(e.target.files[0]);
          }
          e.target.value = '';
        }}
      />

      <LiveCameraCaptureModal
        open={cameraModalOpen}
        title={label}
        onClose={() => setCameraModalOpen(false)}
        onCapture={handleFile}
        onFallbackGallery={() => fileInputRef.current?.click()}
      />

      {/* Uploading State */}
      {isUploading ? (
        <div className="p-4 rounded-md border-2 border-dashed border-indigo-300 bg-indigo-50/50 text-center space-y-2 animate-pulse">
          <div className="w-6 h-6 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin mx-auto"></div>
          <p className="text-[11px] font-bold text-indigo-900">
            Compressing &amp; uploading photo...
          </p>
        </div>
      ) : value ? (
        /* Image Preview State */
        <div className="rounded-md border border-slate-200 overflow-hidden bg-slate-50 relative group">
          <div className="relative h-40 sm:h-44 w-full bg-slate-900 flex items-center justify-center overflow-hidden">
            {!imgError ? (
              <img
                src={value}
                alt={label}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover transition duration-200 group-hover:scale-105"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-300 gap-1">
                <Camera className="w-7 h-7" />
                <span className="text-[10px] font-semibold">Photo Uploaded</span>
              </div>
            )}
            <div className="absolute top-2 left-2 bg-slate-900/80 text-emerald-400 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>Uploaded</span>
            </div>
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="absolute top-2 right-2 p-1.5 rounded bg-slate-900/80 text-white hover:bg-slate-900 transition text-[10px] font-bold flex items-center gap-1"
              title="Open full photo in new tab"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="p-2 bg-white border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-slate-500 truncate min-w-0 flex-1">
              {value.split('/').pop() || 'photo.webp'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCameraModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] transition cursor-pointer"
                title="Open live device camera"
              >
                <Camera className="w-3 h-3 text-indigo-600" />
                <span className="hidden sm:inline">Camera</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] transition cursor-pointer"
                title="Select photo from files"
              >
                <Upload className="w-3 h-3 text-slate-600" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                onClick={() => onChange('')}
                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                title="Remove photo"
              >
                <XCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Empty / Pick State */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`p-4 rounded-md border-2 border-dashed text-center transition ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50'
              : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
          }`}
        >
          <div className="w-10 h-10 rounded-full bg-white border border-slate-200 mx-auto flex items-center justify-center text-slate-600 mb-2">
            <Camera className="w-5 h-5 text-indigo-600" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setCameraModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 text-white font-bold text-[11px] hover:bg-indigo-700 transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Snap Camera Photo</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-slate-200 text-slate-700 font-bold text-[11px] hover:bg-slate-50 transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" />
                <span>Browse Gallery</span>
              </button>
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              Tap to capture or drop photo here (JPG, PNG, WebP)
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-rose-500 hover:text-rose-700 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

interface AgentDocumentUploadProps {
  label: string;
  required?: boolean;
  value: string;
  fileName?: string;
  onChange: (url: string, fileName?: string) => void;
  folder: string;
  description?: string;
  acceptedTypes?: string;
}

function AgentDocumentUpload({
  label,
  required,
  value,
  fileName,
  onChange,
  folder,
  description,
  acceptedTypes = '.pdf,.jpg,.jpeg,.png,.webp',
}: AgentDocumentUploadProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [currentFileName, setCurrentFileName] = useState(
    fileName || (value ? value.split('/').pop() || 'Document.pdf' : '')
  );
  const [imgError, setImgError] = useState(false);

  React.useEffect(() => {
    setImgError(false);
    if (fileName) {
      setCurrentFileName(fileName);
    } else if (value) {
      const extracted = value.split('/').pop();
      if (extracted) setCurrentFileName(extracted);
    }
  }, [fileName, value]);

  const handleFile = async (file: File) => {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('File size exceeds 25MB limit. Please upload a smaller file.');
      return;
    }

    setIsUploading(true);
    setErrorMsg('');

    try {
      let uploadFile = file;
      if (file.type.startsWith('image/')) {
        try {
          uploadFile = await compressImageClientSide(file, 1600, 1600, 0.82);
        } catch (cErr) {
          console.warn('Client-side compression fallback:', cErr);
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

      setCurrentFileName(data.fileName);
      onChange(data.url, data.fileName);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error uploading document. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const isImageFile =
    Boolean(value) &&
    !/\.pdf(\?|$)/i.test(value) &&
    Boolean(value.match(/\.(jpeg|jpg|png|webp|gif|avif|svg)($|\?)/i));

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between">
        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        {value && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1 shrink-0">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            <span>Stored</span>
          </span>
        )}
      </div>

      {description && <p className="text-[10px] text-slate-400">{description}</p>}

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptedTypes}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFile(e.target.files[0]);
          }
          e.target.value = '';
        }}
      />

      {/* Uploading State */}
      {isUploading ? (
        <div className="p-3.5 rounded-md border-2 border-dashed border-indigo-300 bg-indigo-50/50 text-center space-y-1.5 animate-pulse">
          <div className="w-5 h-5 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin mx-auto"></div>
          <p className="text-[11px] font-bold text-indigo-900">
            Uploading document...
          </p>
        </div>
      ) : value ? (
        /* Uploaded Document Card with Clean Non-Overlapping Wrapping */
        <div className="p-2.5 rounded-md border border-emerald-200 bg-emerald-50/40 flex flex-col gap-2 transition">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isImageFile && !imgError ? (
              <div className="w-9 h-9 rounded overflow-hidden border border-emerald-200 bg-slate-100 flex-shrink-0">
                <img
                  src={value}
                  alt={currentFileName || 'Uploaded document'}
                  onError={() => setImgError(true)}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-9 h-9 rounded bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                <FileText className="w-4 h-4 stroke-[2]" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-bold text-xs text-slate-900 truncate">
                {currentFileName || 'Uploaded Document'}
              </p>
              <div className="flex items-center gap-1 text-[10px] text-emerald-700 font-medium min-w-0">
                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="truncate">Document uploaded securely</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-1.5 flex-shrink-0 border-t border-emerald-100/80 pt-1.5">
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition cursor-pointer"
              title="Open document in new window"
            >
              <span>View</span>
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition flex items-center gap-1 cursor-pointer"
              title="Replace document"
            >
              <Upload className="w-3 h-3 text-slate-500" />
              <span>Replace</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChange('', '');
                setCurrentFileName('');
              }}
              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
              title="Remove document"
            >
              <XCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        /* Empty Dropzone State */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`p-3 rounded-md border-2 border-dashed text-center transition cursor-pointer flex items-center justify-center gap-2.5 ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50'
              : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
          }`}
        >
          <div className="w-8 h-8 rounded bg-white border border-slate-200 flex items-center justify-center text-slate-500 flex-shrink-0">
            <Upload className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-left min-w-0">
            <p className="text-[11px] font-bold text-slate-800">
              Click to upload document or drop file
            </p>
            <p className="text-[10px] text-slate-400">
              PDF, JPG, PNG up to 25MB
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-rose-500 hover:text-rose-700 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

function AgentOrderWorkflowContent() {
  const { currentUser } = useSession();
  const searchParams = useSearchParams();
  const targetOrderId = searchParams.get('orderId') || '';

  const [assignedOrders, setAssignedOrders] = useState<any[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // 10-point checklist state - All UNCHECKED (false) by default per operational mandate
  const [checklist, setChecklist] = useState<Record<number, boolean>>({
    0: false,
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
    6: false,
    7: false,
    8: false,
    9: false,
  });

  // Bidirectional stage tab selection (null = auto follows live trip max stage)
  const [activeStageTab, setActiveStageTab] = useState<number | null>(null);
  // Track locally accepted orders en route to breeder facility
  const [localEnRouteOrders, setLocalEnRouteOrders] = useState<Record<string, boolean>>({});

  // Stage 1: Acceptance Notes
  const [acceptanceNotes, setAcceptanceNotes] = useState('Agent accepted delivery assignment. Transit vehicle sanitized and en route to partner breeder kennel.');

  // Stage 2: Vendor Pickup & Document Collection Form State - CLEAN BY DEFAULT (NO RANDOM MOCKS)
  const [microchipNumber, setMicrochipNumber] = useState('');
  const [microchipVerified, setMicrochipVerified] = useState(false);
  const [physicalCondition, setPhysicalCondition] = useState('');
  const [pickupNotes, setPickupNotes] = useState('');
  const [pickupPhotoUrl, setPickupPhotoUrl] = useState('');
  const [vaccinationCardUrl, setVaccinationCardUrl] = useState('');
  const [vaccinationCardName, setVaccinationCardName] = useState('');
  const [dewormingRecordUrl, setDewormingRecordUrl] = useState('');
  const [dewormingRecordName, setDewormingRecordName] = useState('');
  const [pedigreeDocUrl, setPedigreeDocUrl] = useState('');
  const [pedigreeDocName, setPedigreeDocName] = useState('');
  const [pickupFailureReason, setPickupFailureReason] = useState('');

  const hydratedOrderKeyRef = useRef('');
  const selectedOrderIdRef = useRef<string | null>(null);
  const [availableClinics, setAvailableClinics] = useState<any[]>([]);
  const [selectedClinicId, setSelectedClinicId] = useState('');

  // Stage 3: Medical Center Form State - CLEAN BY DEFAULT
  const [vetClinicName, setVetClinicName] = useState('');
  const [vetDoctorName, setVetDoctorName] = useState('');
  const [parvoTestResult, setParvoTestResult] = useState<'NEGATIVE' | 'POSITIVE'>('NEGATIVE');
  const [distemperTestResult, setDistemperTestResult] = useState<'NEGATIVE' | 'POSITIVE'>('NEGATIVE');
  const [coronaTestResult, setCoronaTestResult] = useState<'NEGATIVE' | 'POSITIVE'>('NEGATIVE');
  const [medicalCertUrl, setMedicalCertUrl] = useState('');
  const [medicalCertName, setMedicalCertName] = useState('');
  const [antigenPhotoUrl, setAntigenPhotoUrl] = useState('');
  const [extraMedicalDocs, setExtraMedicalDocs] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [medicalNotes, setMedicalNotes] = useState('');
  const [medicalValidationError, setMedicalValidationError] = useState('');

  // 2-Step Medical Check Failure Confirmation Modal
  const [isMedicalFailModalOpen, setIsMedicalFailModalOpen] = useState(false);
  const [medicalFailReason, setMedicalFailReason] = useState('Canine Parvovirus (CPV) Positive');
  const [medicalFailNotes, setMedicalFailNotes] = useState('');
  const [medicalFailConfirmed, setMedicalFailConfirmed] = useState(false);

  // Stage 4: Customer Delivery Handover Form State - CLEAN BY DEFAULT
  const [deliveryCustIdType, setDeliveryCustIdType] = useState<GovIdType>('AADHAAR');
  const [deliveryCustId, setDeliveryCustId] = useState('');
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [deliveryPhoto, setDeliveryPhoto] = useState('');
  const [deliverySignature, setDeliverySignature] = useState('');
  const [deliverySignatureName, setDeliverySignatureName] = useState('');
  const [signedDocInputMode, setSignedDocInputMode] = useState<'file' | 'camera'>('file');
  const [deliveryAck, setDeliveryAck] = useState('Customer verified pet health and accepted companion handover safely.');
  const [balanceCollectedAmount, setBalanceCollectedAmount] = useState('');
  const [balancePaymentMethod, setBalancePaymentMethod] = useState<'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD'>('UPI');
  const [balancePaymentRef, setBalancePaymentRef] = useState('');
  const [balancePaymentProofUrl, setBalancePaymentProofUrl] = useState('');
  const [balancePaymentProofName, setBalancePaymentProofName] = useState('');
  const [balanceProofInputMode, setBalanceProofInputMode] = useState<'file' | 'camera'>('file');
  const [extraDeliveryDocs, setExtraDeliveryDocs] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [otpSending, setOtpSending] = useState(false);
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [deliveryError, setDeliveryError] = useState('');
  const [stageQrData, setStageQrData] = useState<{ qrCodeUrl: string; verificationUrl: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const notifyAction = (type: 'success' | 'error', text: string) => {
    setActionNotice({ type, text });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Load agent orders (auto-clears stale selectedOrder when reverted/reassigned by Admin)
  const loadClinics = async () => {
    try {
      const res = await fetch('/api/clinics?activeOnly=true&minimal=true');
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setAvailableClinics(data.data);
      }
    } catch {
      // ignore non-fatal clinic list errors
    }
  };

  useEffect(() => {
    loadClinics();
  }, []);

  const loadData = async (silent = false, options?: { preserveStageTab?: boolean }) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/orders', { cache: 'no-store' });
      const data = await res.json();

      if (data.success && Array.isArray(data.data)) {
        setAssignedOrders(data.data);

        if (data.data.length === 0) {
          setSelectedOrder(null);
          selectedOrderIdRef.current = null;
          return;
        }

        let chosen: any = null;

        // Preserve currently selected order across silent refreshes
        if (selectedOrderIdRef.current) {
          chosen = data.data.find((o: any) => o.id === selectedOrderIdRef.current) || null;
        }

        // Pre-select order if query param supplied
        if (!chosen && targetOrderId) {
          chosen =
            data.data.find(
              (o: any) => o.id === targetOrderId || o.orderId === targetOrderId
            ) || null;
        }

        // Default to active order in progress
        if (!chosen) {
          chosen =
            data.data.find(
              (o: any) =>
                o.status !== 'DELIVERY_COMPLETED' && o.status !== 'CANCELLED_REFUNDED'
            ) || data.data[0];
        }

        setSelectedOrder(chosen);
        selectedOrderIdRef.current = chosen.id;
        const orderKey = `${chosen.id}:${chosen.status}`;
        if (!silent || hydratedOrderKeyRef.current !== orderKey) {
          syncOrderState(chosen, Boolean(options?.preserveStageTab));
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const syncOrderState = (order: any, preserveStageTab = false) => {
    hydratedOrderKeyRef.current = `${order?.id || ''}:${order?.status || ''}`;
    selectedOrderIdRef.current = order?.id || null;
    setSelectedClinicId(order?.clinicId || '');
    if (!preserveStageTab) {
      setActiveStageTab(null);
    }
    setMedicalValidationError('');
    if (order?.pet?.microchipNumber) {
      setMicrochipNumber(order.pet.microchipNumber);
      setMicrochipVerified(true);
    } else {
      setMicrochipNumber('');
      setMicrochipVerified(false);
    }

    setPickupPhotoUrl(order?.petPhotoAtPickup || '');
    setVetClinicName(order?.vetClinicName || '');
    setVetDoctorName(order?.vetDoctorName || '');
    setMedicalCertUrl(order?.medicalCertUrl || '');

    // Check active documents matching current pet (prevents stale previous-pet docs post-failure)
    if (Array.isArray(order?.documents)) {
      const activeDocs = order.documents.filter((d: any) => !order.petId || !d.petId || d.petId === order.petId);
      const vax = activeDocs.find((d: any) => d.type === 'KENNEL_VACCINATION_CARD');
      if (vax) {
        setVaccinationCardUrl(vax.fileUrl);
        setVaccinationCardName(vax.fileName);
      } else {
        setVaccinationCardUrl('');
        setVaccinationCardName('');
      }

      const dew = activeDocs.find((d: any) => d.type === 'KENNEL_DEWORMING_RECORD');
      if (dew) {
        setDewormingRecordUrl(dew.fileUrl);
        setDewormingRecordName(dew.fileName);
      } else {
        setDewormingRecordUrl('');
        setDewormingRecordName('');
      }

      const ped = activeDocs.find(
        (d: any) => d.type === 'KENNEL_KCI_PEDIGREE' || d.type === 'KENNEL_PEDIGREE_CERTIFICATE'
      );
      if (ped) {
        setPedigreeDocUrl(ped.fileUrl);
        setPedigreeDocName(ped.fileName);
      } else {
        setPedigreeDocUrl('');
        setPedigreeDocName('');
      }

      const med = activeDocs.find((d: any) => d.type === 'VET_MEDICAL_CERTIFICATE');
      if (med) {
        setMedicalCertUrl(med.fileUrl);
        setMedicalCertName(med.fileName);
      } else if (order?.medicalCertUrl) {
        setMedicalCertUrl(order.medicalCertUrl);
        setMedicalCertName('');
      } else {
        setMedicalCertUrl('');
        setMedicalCertName('');
      }

      const ant = activeDocs.find((d: any) => d.type === 'VET_VIRAL_TEST_REPORT');
      if (ant) {
        setAntigenPhotoUrl(ant.fileUrl);
      } else {
        setAntigenPhotoUrl('');
      }

      const extras = activeDocs
        .filter((d: any) => d.type === 'VET_EXTRA_DOCUMENT' && String(d.fileUrl || '').trim())
        .map((d: any, idx: number) => ({
          id: d.id || `extra-${idx}-${Date.now()}`,
          name: d.fileName || '',
          url: d.fileUrl,
        }));
      setExtraMedicalDocs(extras);
    } else {
      setVaccinationCardUrl('');
      setVaccinationCardName('');
      setDewormingRecordUrl('');
      setDewormingRecordName('');
      setPedigreeDocUrl('');
      setPedigreeDocName('');
      setMedicalCertName('');
      setAntigenPhotoUrl('');
      setExtraMedicalDocs([]);
    }

    setDeliveryOtp('');
    setOtpStatusMsg('');
    setDeliveryError('');
    setStageQrData(null);

    if (
      order?.orderId &&
      ['READY_FOR_DELIVERY', 'MEDICAL_APPROVED', 'DELIVERY_COMPLETED'].includes(order.status)
    ) {
      const tokenQuery = order?.qrAccessToken ? `?t=${encodeURIComponent(order.qrAccessToken)}` : '';
      fetch(`/api/records/${encodeURIComponent(order.orderId)}${tokenQuery}`)
        .then((r) => r.json())
        .then((resData) => {
          if (resData?.success && resData?.data?.certificate) {
            setStageQrData({
              qrCodeUrl: resData.data.certificate.qrCodeUrl || '',
              verificationUrl: resData.data.certificate.verificationUrl || '',
            });
          }
        })
        .catch(() => {});
    }

    const activeInspections = Array.isArray(order?.inspections)
      ? order.inspections.filter((i: any) => !order?.petId || !i.petId || i.petId === order.petId)
      : [];
    if (activeInspections.length > 0 && !['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_ACCEPTED', 'PET_ASSIGNED'].includes(order?.status)) {
      const latestInsp = activeInspections[0];
      if (latestInsp.physicalCondition) setPhysicalCondition(latestInsp.physicalCondition);
      if (latestInsp.notes) setPickupNotes(latestInsp.notes);
      if (latestInsp.failureReason) setPickupFailureReason(latestInsp.failureReason);
      let inspPhotos: string[] = [];
      if (Array.isArray(latestInsp.photos)) {
        inspPhotos = latestInsp.photos;
      } else if (typeof latestInsp.photos === 'string') {
        try {
          const parsed = JSON.parse(latestInsp.photos);
          if (Array.isArray(parsed)) inspPhotos = parsed;
        } catch {
          // ignore invalid JSON
        }
      }
      if (inspPhotos.length > 0 && !order?.petPhotoAtPickup) {
        setPickupPhotoUrl(inspPhotos[0]);
      }
      // Restore saved 10-point physical inspection checklist (preferring any newer local draft so ticks never vanish on step switch/reload)
      const dbIndices = parseChecklistArray(latestInsp.checklist);
      const localDraft = readChecklistDraft(order?.id, order?.petId);
      const inspTimestamp = latestInsp.timestamp ? new Date(latestInsp.timestamp).getTime() : 0;
      const effectiveIndices =
        localDraft && (localDraft.updatedAt > inspTimestamp || (dbIndices.length === 0 && localDraft.indices.length > 0))
          ? localDraft.indices
          : dbIndices;
      setChecklist(indicesToChecklistMap(effectiveIndices));
      setMicrochipVerified(Boolean(latestInsp.microchipVerified || order?.pet?.microchipNumber));
    } else {
      setPhysicalCondition('');
      setPickupNotes('');
      setPickupFailureReason('');
      const localDraft = readChecklistDraft(order?.id, order?.petId);
      setChecklist(indicesToChecklistMap(localDraft ? localDraft.indices : []));
    }

    if (order?.deliveryRecord) {
      setDeliveryPhoto(order.deliveryRecord.photo || '');
      setDeliveryCustId(order.deliveryRecord.customerIdCaptured || '');
      setDeliverySignature(order.deliveryRecord.signedDeliveryReport || '');
      setDeliverySignatureName(order.deliveryRecord.signedDeliveryReport ? 'Signed Handover Document' : '');
      setDeliveryAck(order.deliveryRecord.customerAcknowledgement || '');
    } else {
      setDeliveryPhoto('');
      setDeliveryCustId('');
      setDeliverySignature('');
      setDeliverySignatureName('');
      setDeliveryAck('Customer inspected companion, verified microchip & medical records, and signed handover acknowledgement.');
    }

    const orderBalanceDue =
      Number(order?.totalAmount || 0) > 0
        ? Math.max(0, Number(order.totalAmount) - Number(order?.advancePaid || 0))
        : 0;
    const savedBalProof = Array.isArray(order?.documents)
      ? order.documents.find((d: any) => d.type === 'BALANCE_PAYMENT_PROOF')
      : null;
    setBalanceCollectedAmount(orderBalanceDue > 0 ? String(orderBalanceDue) : '');
    setBalancePaymentMethod('UPI');
    setBalancePaymentRef('');
    setBalancePaymentProofUrl(savedBalProof?.fileUrl || '');
    setBalancePaymentProofName(savedBalProof?.fileName || '');
    setBalanceProofInputMode('file');

    const savedExtraDelivery = Array.isArray(order?.documents)
      ? order.documents
          .filter((d: any) => d.type === 'DELIVERY_EXTRA_DOCUMENT' && String(d.fileUrl || '').trim())
          .map((d: any, idx: number) => ({
            id: d.id || `del-extra-${idx}-${Date.now()}`,
            name: d.fileName || '',
            url: d.fileUrl,
          }))
      : [];
    setExtraDeliveryDocs(savedExtraDelivery);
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

  // Check whether mandatory Stage 3 clinic uploads exist for the current pet
  const missingStage3Docs = useMemo(() => {
    if (!selectedOrder) return [] as string[];
    const docs = Array.isArray(selectedOrder.documents)
      ? selectedOrder.documents.filter(
          (d: any) => !selectedOrder.petId || !d.petId || d.petId === selectedOrder.petId
        )
      : [];
    const hasMedCert = Boolean(
      selectedOrder.medicalCertUrl ||
        docs.some((d: any) => d.type === 'VET_MEDICAL_CERTIFICATE' && String(d.fileUrl || '').trim())
    );
    const hasAntigenPhoto = Boolean(
      docs.some((d: any) => d.type === 'VET_VIRAL_TEST_REPORT' && String(d.fileUrl || '').trim())
    );
    const missing: string[] = [];
    if (!hasMedCert) missing.push('Official Stamped Vet Fitness Certificate');
    if (!hasAntigenPhoto) missing.push('Pickup Photo');
    return missing;
  }, [selectedOrder]);

  // Checklist Helpers (persist draft locally immediately so ticked boxes never reset when moving across steps or reloading)
  const handleCheckAllPoints = () => {
    const allIndices = INSPECTION_POINTS.map((_, idx) => idx);
    setChecklist(indicesToChecklistMap(allIndices));
    if (selectedOrder) {
      writeChecklistDraft(selectedOrder.id, selectedOrder.petId, allIndices);
    }
  };

  const handleToggleChecklist = (idx: number) => {
    setChecklist((prev) => {
      const next = { ...prev, [idx]: !prev[idx] };
      if (selectedOrder) {
        writeChecklistDraft(selectedOrder.id, selectedOrder.petId, checklistMapToIndices(next));
      }
      return next;
    });
  };

  // Stage 1 Action A: Accept Delivery Assignment (Keeps order in Stage 1 en route)
  const handleAcceptAssignment = async () => {
    if (!selectedOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${selectedOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'AGENT_ACCEPT',
          estimatedDeliveryTime: 'EN_ROUTE_TO_BREEDER',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to accept order assignment');

      setLocalEnRouteOrders((prev) => ({ ...prev, [selectedOrder.id]: true }));
      setSelectedOrder((prev: any) =>
        prev
          ? {
              ...prev,
              status: data?.data?.status || 'PICKUP_ASSIGNED',
              estimatedDeliveryTime: data?.data?.estimatedDeliveryTime || 'EN_ROUTE_TO_BREEDER',
            }
          : prev
      );
      notifyAction('success', 'Assignment accepted! You are now en route to the breeder kennel facility. Stage 1 remains active until you arrive physically at the kennel.');
      await loadData();
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 1 Action B: Mark Arrived at Breeder Kennel (Advances trip to Stage 2)
  const handleArriveAtKennel = async () => {
    if (!selectedOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${selectedOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'AGENT_ARRIVE_KENNEL',
          estimatedDeliveryTime: 'ARRIVED_AT_KENNEL',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record arrival at breeder kennel');

      setSelectedOrder((prev: any) =>
        prev
          ? {
              ...prev,
              status: 'PICKUP_INSPECTION',
              estimatedDeliveryTime: 'ARRIVED_AT_KENNEL',
            }
          : prev
      );
      setActiveStageTab(2);
      notifyAction('success', 'Arrival confirmed! You have physically reached the breeder kennel. Stage 2 Inspection & Document Collection is now open.');
      await loadData();
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 3A Action: Check-In at Veterinary Clinic (PICKUP_ACCEPTED -> MEDICAL_CHECK)
  const handleArriveAtClinic = async () => {
    if (!selectedOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${selectedOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'AGENT_ARRIVE_CLINIC',
          ...(selectedClinicId ? { clinicId: selectedClinicId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record clinic check-in');

      setSelectedOrder((prev: any) =>
        prev ? { ...prev, status: data?.data?.status || 'MEDICAL_CHECK', ...(selectedClinicId ? { clinicId: selectedClinicId } : {}) } : prev
      );
      setActiveStageTab(3);
      notifyAction('success', 'Checked in at Partner Veterinary Clinic! Medical examination is now active.');
      await loadData();
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 4A Action: Depart Clinic for Doorstep Delivery (MEDICAL_APPROVED -> READY_FOR_DELIVERY)
  const handleDepartForDelivery = async () => {
    if (!selectedOrder) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${selectedOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'AGENT_DEPART_DELIVERY',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to mark departure for customer delivery');

      setSelectedOrder((prev: any) =>
        prev ? { ...prev, status: data?.data?.status || 'READY_FOR_DELIVERY' } : prev
      );
      setActiveStageTab(4);
      notifyAction('success', 'Confirmed departure from Veterinary Clinic! You may now dispatch Customer Handover OTP.');
      await loadData();
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 2 Action: Complete Pickup & Collect Documents
  const handleInspection = async (result: 'ACCEPT' | 'FAIL') => {
    if (!selectedOrder) return;
    if (result === 'FAIL' && !pickupFailureReason.trim()) {
      notifyAction('error', 'Please enter a mandatory failure reason when rejecting pickup');
      return;
    }

    if (result === 'ACCEPT' && !pickupPhotoUrl) {
      notifyAction('error', 'Pet pickup photo is mandatory. Please snap or upload a photo of the pet at kennel pickup.');
      return;
    }

    setSubmitting(true);
    try {
      // Build documents payload for backend linking (only include uploaded documents)
      const documentsPayload: any[] = [];
      if (vaccinationCardUrl) {
        documentsPayload.push({
          type: 'KENNEL_VACCINATION_CARD',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: vaccinationCardUrl,
          fileName: vaccinationCardName || `Breeder Kennel Vaccination Card - ${selectedOrder.breed?.name || 'Pet'}.pdf`,
        });
      }
      if (dewormingRecordUrl) {
        documentsPayload.push({
          type: 'KENNEL_DEWORMING_RECORD',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: dewormingRecordUrl,
          fileName: dewormingRecordName || `Deworming Certification Record - ${selectedOrder.breed?.name || 'Pet'}.pdf`,
        });
      }
      if (pedigreeDocUrl) {
        documentsPayload.push({
          type: 'KENNEL_KCI_PEDIGREE',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: pedigreeDocUrl,
          fileName: pedigreeDocName || `Official Pedigree & Lineage Document - ${selectedOrder.breed?.name || 'Pet'}.pdf`,
        });
      }

      const checkedIndices = checklistMapToIndices(checklist);

      const isStage2Update = ['PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(
        selectedOrder.status
      );
      const res = await fetch('/api/inspection', {
        method: isStage2Update ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          result,
          physicalCondition: physicalCondition.trim() || 'Normal / Sound',
          notes: pickupNotes.trim() || 'Pickup verified at breeder kennel',
          checklist: checkedIndices,
          photos: [pickupPhotoUrl],
          failureReason: result === 'FAIL' ? pickupFailureReason : null,
          microchipVerified,
          microchipNumber: microchipNumber.trim() || selectedOrder.pet?.microchipNumber,
          documents: documentsPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit inspection');

      clearChecklistDraft(selectedOrder.id, selectedOrder.petId);
      setChecklist(indicesToChecklistMap(checkedIndices));
      if (data?.data) {
        setSelectedOrder((prev: any) => {
          if (!prev) return prev;
          const prevInsps = Array.isArray(prev.inspections) ? prev.inspections : [];
          const nextInsps =
            prevInsps.length > 0 && prevInsps[0]?.id === data.data.id
              ? [data.data, ...prevInsps.slice(1)]
              : [data.data, ...prevInsps];
          return { ...prev, inspections: nextInsps };
        });
      }

      notifyAction(
        'success',
        isStage2Update
          ? 'Kennel pickup checklist & documents saved. Moved to Stage 3 (Vet Medical Center).'
          : `Pickup inspection submitted: ${
              result === 'ACCEPT'
                ? 'PASSED! Documents and pet collected. Moving to Partner Medical Center.'
                : 'FAILED! Pet rejected and retained by vendor.'
            }`
      );
      if (result === 'ACCEPT') {
        setActiveStageTab(3);
        void loadData(true, { preserveStageTab: true });
      } else {
        await loadData(false);
      }
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 3 Action: Complete Medical Examination & Clearance
  const handleMedicalClearance = async (result: 'APPROVED' | 'FAILED', customReason?: string) => {
    if (!selectedOrder) return;
    setMedicalValidationError('');
    if (result === 'APPROVED') {
      if (!vetClinicName.trim() || !vetDoctorName.trim()) {
        const msg = 'Veterinary Clinic name and Veterinarian details are mandatory before issuing Medical Clearance.';
        setMedicalValidationError(msg);
        notifyAction('error', msg);
        return;
      }
      if ([parvoTestResult, coronaTestResult, distemperTestResult].includes('POSITIVE')) {
        const msg = 'Medical Clearance cannot be approved when any rapid viral test (CPV, CCV, CDV) is POSITIVE. Record failure instead.';
        setMedicalValidationError(msg);
        notifyAction('error', msg);
        return;
      }
      if (!medicalCertUrl.trim() || !antigenPhotoUrl.trim()) {
        const missingLabels: string[] = [];
        if (!medicalCertUrl.trim()) missingLabels.push('Official Stamped Vet Fitness Certificate');
        if (!antigenPhotoUrl.trim()) missingLabels.push('Pickup Photo');
        const msg = `Mandatory upload required before proceeding: ${missingLabels.join(' and ')}.`;
        setMedicalValidationError(msg);
        notifyAction('error', msg);
        return;
      }
    }
    const unnamedExtraDoc = extraMedicalDocs.find((d) => d.url.trim() && !d.name.trim());
    if (unnamedExtraDoc) {
      const msg = 'Please enter a name for every uploaded additional medical document before saving.';
      setMedicalValidationError(msg);
      notifyAction('error', msg);
      return;
    }
    setSubmitting(true);
    try {
      const failReason = customReason || medicalFailReason || 'Veterinary medical examination failed';
      const validExtraDocs = extraMedicalDocs.filter((d) => d.url.trim() && d.name.trim());
      const proofDocs = [
        medicalCertUrl,
        antigenPhotoUrl,
        ...validExtraDocs.map((d) => d.url),
      ].filter(Boolean);

      const isStage3Update = ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(selectedOrder.status);
      const res = await fetch('/api/medical', {
        method: isStage3Update ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          petId: selectedOrder.petId,
          clinicId: selectedClinicId || selectedOrder.clinicId || undefined,
          result,
          reason: result === 'FAILED' ? failReason : null,
          notes: medicalNotes.trim() || undefined,
          medicalNotes: medicalNotes.trim() || undefined,
          parvoTestResult,
          distemperTestResult,
          coronaTestResult,
          proofDocs,
          vetClinicName,
          vetDoctorName,
          medicalCertUrl: medicalCertUrl || undefined,
          antigenPhotoUrl: antigenPhotoUrl || undefined,
          syncExtraMedicalDocs: true,
          documents: [
            ...(medicalCertUrl
              ? [
                  {
                    type: 'VET_MEDICAL_CERTIFICATE',
                    visibility: 'CUSTOMER_VISIBLE',
                    fileUrl: medicalCertUrl,
                    fileName: medicalCertName || `Veterinary Fitness Certificate - ${vetClinicName}.pdf`,
                  },
                ]
              : []),
            ...(antigenPhotoUrl
              ? [
                  {
                    type: 'VET_VIRAL_TEST_REPORT',
                    visibility: 'CUSTOMER_VISIBLE',
                    fileUrl: antigenPhotoUrl,
                    fileName: `Pickup Photo - ${vetClinicName}.${
                      antigenPhotoUrl.match(/\.([a-z0-9]+)(?:$|\?)/i)?.[1]?.toLowerCase() || 'jpg'
                    }`,
                  },
                ]
              : []),
            ...validExtraDocs.map((d) => ({
              type: 'VET_EXTRA_DOCUMENT',
              visibility: 'CUSTOMER_VISIBLE',
              fileUrl: d.url,
              fileName: d.name.trim(),
            })),
          ],
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit medical examination');

      setIsMedicalFailModalOpen(false);
      notifyAction(
        'success',
        isStage3Update
          ? 'Medical clearance & clinic documents saved. Moved to Stage 4 (Customer Doorstep).'
          : `Medical examination: ${
              result === 'APPROVED'
                ? 'APPROVED! Pet is certified Fit-for-Travel. Advance to Customer Doorstep Handover.'
                : 'FAILED! Pet quarantined and returned.'
            }`
      );
      if (result === 'APPROVED') {
        setActiveStageTab(4);
        void loadData(true, { preserveStageTab: true });
      } else {
        await loadData(false);
      }
    } catch (err: any) {
      notifyAction('error', err.message || 'Request failed. Please check details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Stage 4 OTP Trigger: Send 6-Digit Email OTP to BOTH Customer & HQ Admin Fallback
  const handleSendDeliveryOtp = async () => {
    if (!selectedOrder) return;
    if (missingStage3Docs.length > 0 && selectedOrder.status !== 'DELIVERY_COMPLETED') {
      setDeliveryError(
        `Upload missing Stage 3 clinic documents first: ${missingStage3Docs.join(' and ')}.`
      );
      return;
    }
    setOtpSending(true);
    setOtpStatusMsg('');
    try {
      const res = await fetch('/api/delivery/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: selectedOrder.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to dispatch delivery OTP');
      }
      setOtpStatusMsg(data.message || '6-digit Delivery OTP emailed to Customer & HQ Admin.');
      setDeliveryError('');
      setOtpSending(false);
      void loadData(true);
    } catch (err: any) {
      setDeliveryError(err.message || 'Unable to send OTP');
    } finally {
      setOtpSending(false);
    }
  };

  // Stage 4 Action: Complete Final Delivery with Verified Email OTP, Handover Photo & Signed Customer Document
  const handleCompleteDelivery = async () => {
    if (!selectedOrder) return;
    setDeliveryError('');
    if (missingStage3Docs.length > 0 && selectedOrder.status !== 'DELIVERY_COMPLETED') {
      setDeliveryError(
        `Cannot complete delivery until missing Stage 3 clinic documents are uploaded: ${missingStage3Docs.join(' and ')}.`
      );
      return;
    }
    if (!deliveryOtp.trim()) {
      setDeliveryError('Please enter the 6-digit Customer / Admin fallback Email OTP before completing delivery.');
      return;
    }
    if (!deliveryCustId.trim()) {
      setDeliveryError('Recipient Government ID number is mandatory.');
      return;
    }
    const idCheck = validateGovId(deliveryCustIdType, deliveryCustId);
    if (!idCheck.valid) {
      setDeliveryError(idCheck.error || 'Please enter a valid Government ID number.');
      return;
    }
    if (!deliveryPhoto.trim()) {
      setDeliveryError('Customer doorstep handover photo is mandatory.');
      return;
    }
    if (!deliverySignature.trim()) {
      setDeliveryError('Signed Customer Handover Document upload/photo is mandatory.');
      return;
    }

    const orderDueBalance =
      Number(selectedOrder.totalAmount || 0) > 0
        ? Math.max(0, Number(selectedOrder.totalAmount) - Number(selectedOrder.advancePaid || 0))
        : 0;
    const hasBalanceEntry = balanceCollectedAmount.trim() !== '';
    const parsedBalance = hasBalanceEntry ? Number(balanceCollectedAmount) : 0;
    if (hasBalanceEntry && (!Number.isFinite(parsedBalance) || parsedBalance < 0)) {
      setDeliveryError('Enter a valid non-negative collected balance amount.');
      return;
    }
    if (parsedBalance > 0 && orderDueBalance <= 0) {
      setDeliveryError('No remaining balance is due on this order. Delivery agents cannot record extra payments.');
      return;
    }
    if (parsedBalance > orderDueBalance + 0.01) {
      setDeliveryError(
        `Collected amount (₹${parsedBalance.toLocaleString('en-IN')}) cannot exceed remaining balance due (₹${orderDueBalance.toLocaleString('en-IN')}).`
      );
      return;
    }
    if (parsedBalance > 0 && !balancePaymentProofUrl.trim()) {
      setDeliveryError('Please upload or snap a Balance Payment Proof for the remaining payment collected.');
      return;
    }

    const unnamedExtraDelivery = extraDeliveryDocs.find((d) => d.url.trim() && !d.name.trim());
    if (unnamedExtraDelivery) {
      setDeliveryError('Please enter a name for every uploaded additional handover document.');
      return;
    }
    const validExtraDeliveryDocs = extraDeliveryDocs
      .filter((d) => d.url.trim() && d.name.trim())
      .map((d) => ({ name: d.name.trim(), fileUrl: d.url.trim() }));

    setSubmitting(true);
    try {
      const res = await fetch('/api/delivery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          photo: deliveryPhoto,
          photoWithCustomer: deliveryPhoto,
          customerIdCaptured: idCheck.normalized,
          govIdType: deliveryCustIdType,
          signedDeliveryReport: deliverySignature,
          customerAcknowledgement: deliveryAck.trim() || 'Customer verified companion and completed handover.',
          deliveryOtp: deliveryOtp.trim(),
          ...(parsedBalance > 0
            ? {
                balanceCollectedAmount: parsedBalance,
                balancePaymentMethod,
                balancePaymentRef: balancePaymentRef.trim() || undefined,
                balancePaymentProofUrl: balancePaymentProofUrl.trim() || undefined,
                balancePaymentProofName: balancePaymentProofName.trim() || undefined,
              }
            : {}),
          ...(validExtraDeliveryDocs.length > 0 ? { extraDocuments: validExtraDeliveryDocs } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to complete delivery');

      setDeliveryError('');
      notifyAction('success', 'Delivery successfully completed! Proof of Delivery registered, Customer QR email sent, and Certificate issued.');
      setActiveStageTab(null);
      await loadData();
    } catch (err: any) {
      setDeliveryError(err.message || 'Failed to complete delivery');
    } finally {
      setSubmitting(false);
    }
  };

  // Copy signed scannable QR link helper
  const handleCopyLink = () => {
    if (!selectedOrder) return;
    const tokenQuery = selectedOrder.qrAccessToken ? `?t=${encodeURIComponent(selectedOrder.qrAccessToken)}` : '';
    const url =
      stageQrData?.verificationUrl ||
      `${window.location.origin}/records/${selectedOrder.orderId}${tokenQuery}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[450px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  // Role guard
  const isAgentOrAdmin =
    currentUser?.role === 'DELIVERY_AGENT' || currentUser?.role === 'ADMIN';

  if (!isAgentOrAdmin) {
    return (
      <div className="card-clean p-8 text-center max-w-lg mx-auto mt-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Delivery & Ops Agent Portal</h2>
          <p className="text-xs text-slate-500 mt-1">
            Access to live companion pickup and field delivery operations is restricted to authorized Delivery Agents and Admins.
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

  // Determine highest reached operational stage in trip lifecycle (1 through 5)
  const tripMaxStage = !selectedOrder
    ? 0
    : ['VENDOR_ACCEPTED', 'PICKUP_ASSIGNED', 'AGENT_ASSIGNED', 'PET_ASSIGNED'].includes(selectedOrder.status)
    ? 1
    : ['PICKUP_INSPECTION', 'INSPECTION_FAILED'].includes(selectedOrder.status)
    ? 2
    : ['PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_FAILED'].includes(selectedOrder.status)
    ? 3
    : ['READY_FOR_DELIVERY', 'MEDICAL_APPROVED'].includes(selectedOrder.status)
    ? 4
    : selectedOrder.status === 'DELIVERY_COMPLETED'
    ? 5
    : 1;

  // Active viewing stage (defaults to live trip stage; allows navigation back to completed stages)
  const currentStage = activeStageTab ?? Math.min(tripMaxStage, 4);

  const isEnRouteToBreeder =
    (selectedOrder?.status === 'PICKUP_ASSIGNED' &&
      selectedOrder?.estimatedDeliveryTime === 'EN_ROUTE_TO_BREEDER') ||
    Boolean(selectedOrder?.id && localEnRouteOrders[selectedOrder.id]);

  const tokenQuery = selectedOrder?.qrAccessToken
    ? `?t=${encodeURIComponent(selectedOrder.qrAccessToken)}`
    : '';
  const publicRecordUrl =
    stageQrData?.verificationUrl ||
    (selectedOrder
      ? `${typeof window !== 'undefined' ? window.location.origin : ''}/records/${selectedOrder.orderId}${tokenQuery}`
      : '');
  const qrImageUrl = stageQrData?.qrCodeUrl || '';

  return (
    <div className="w-full pb-16 space-y-5 animate-fadeIn max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Field Logistics & Delivery Portal
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
              Live Dispatch Active
            </span>
          </div>
          <p className="text-xs text-slate-400 font-medium mt-0.5">
            Accept assignments, conduct breeder pickup, upload compliance documents, clear medical checks, and complete QR code customer delivery.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/agent"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition"
          >
            &larr; Back to Route Overview
          </Link>
          <span className="inline-flex items-center text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-md text-xs font-medium border border-slate-200">
            Agent: <strong className="ml-1 text-slate-900">{currentUser?.name}</strong>
          </span>
        </div>
      </div>

      {/* 4-Stage Operational Timeline Stepper - CLICKABLE TABS FOR REACHED STAGES */}
      <div className="card-clean p-4 md:p-5 rounded-md bg-white border border-slate-200/80">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Step 1: Assignment */}
          <button
            type="button"
            disabled={tripMaxStage < 1}
            onClick={() => setActiveStageTab(1)}
            className={`p-3 rounded-md border text-left transition cursor-pointer ${
              currentStage === 1
                ? 'bg-amber-50/70 border-amber-300 border-2 border-amber-400'
                : tripMaxStage > 1
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950 hover:bg-emerald-100/60'
                : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider">Stage 1</span>
              {tripMaxStage > 1 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : tripMaxStage === 1 ? (
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-slate-300" />
              )}
            </div>
            <div className="mt-1 font-extrabold text-xs text-slate-900">Accept Order</div>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {isEnRouteToBreeder ? 'En route to kennel' : 'Dispatched to route'}
            </p>
          </button>

          {/* Step 2: Vendor Area */}
          <button
            type="button"
            disabled={tripMaxStage < 2}
            onClick={() => setActiveStageTab(2)}
            className={`p-3 rounded-md border text-left transition ${
              tripMaxStage >= 2
                ? 'cursor-pointer hover:border-purple-300'
                : 'cursor-not-allowed opacity-60'
            } ${
              currentStage === 2
                ? 'bg-purple-50/70 border-purple-300 border-2 border-purple-400'
                : tripMaxStage > 2
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950 hover:bg-emerald-100/60'
                : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider">Stage 2</span>
              {tripMaxStage > 2 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : tripMaxStage === 2 ? (
                <span className="w-2 h-2 rounded-full bg-purple-500 animate-ping" />
              ) : (
                <Store className="w-3.5 h-3.5 text-slate-300" />
              )}
            </div>
            <div className="mt-1 font-extrabold text-xs text-slate-900">Kennel Pickup & Docs</div>
            <p className="text-[10px] text-slate-500 mt-0.5">Chip check & compliance</p>
          </button>

          {/* Step 3: Medical Center */}
          <button
            type="button"
            disabled={tripMaxStage < 3}
            onClick={() => setActiveStageTab(3)}
            className={`p-3 rounded-md border text-left transition ${
              tripMaxStage >= 3
                ? 'cursor-pointer hover:border-indigo-300'
                : 'cursor-not-allowed opacity-60'
            } ${
              currentStage === 3
                ? 'bg-indigo-50/70 border-indigo-300 border-2 border-indigo-400'
                : tripMaxStage > 3
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950 hover:bg-emerald-100/60'
                : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider">Stage 3</span>
              {tripMaxStage > 3 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : tripMaxStage === 3 ? (
                <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" />
              ) : (
                <Stethoscope className="w-3.5 h-3.5 text-slate-300" />
              )}
            </div>
            <div className="mt-1 font-extrabold text-xs text-slate-900">Vet Medical Center</div>
            <p className="text-[10px] text-slate-500 mt-0.5">Antigen viral screening</p>
          </button>

          {/* Step 4: Customer Area */}
          <button
            type="button"
            disabled={tripMaxStage < 4}
            onClick={() => setActiveStageTab(4)}
            className={`p-3 rounded-md border text-left transition ${
              tripMaxStage >= 4
                ? 'cursor-pointer hover:border-blue-300'
                : 'cursor-not-allowed opacity-60'
            } ${
              currentStage === 4
                ? 'bg-blue-50/70 border-blue-300 border-2 border-blue-400'
                : tripMaxStage === 5
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950 hover:bg-emerald-100/60'
                : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider">Stage 4</span>
              {tripMaxStage === 5 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : tripMaxStage === 4 ? (
                <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
              ) : (
                <QrCode className="w-3.5 h-3.5 text-slate-300" />
              )}
            </div>
            <div className="mt-1 font-extrabold text-xs text-slate-900">Customer Doorstep</div>
            <p className="text-[10px] text-slate-500 mt-0.5">QR scan & OTP handover</p>
          </button>
        </div>
      </div>

      {/* Task Queue Selector Bar */}
      {assignedOrders.length > 0 && (
        <div className="card-clean p-4 rounded-md flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Select Trip:
            </span>
            <select
              value={selectedOrder?.id || ''}
              onChange={(e) => {
                const found = assignedOrders.find((o) => o.id === e.target.value);
                if (found) {
                  setActionNotice(null);
                  setSelectedOrder(found);
                  syncOrderState(found);
                }
              }}
              className="text-xs font-bold font-mono px-3 py-2 rounded-md border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              {assignedOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderId} — {o.breed?.name} ({o.status.replace(/_/g, ' ')})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
            <button
              onClick={() => loadData(false, { preserveStageTab: true })}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 transition cursor-pointer"
              title="Refresh order state from server"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold">
              {assignedOrders.length} assigned trips
            </span>
          </div>
        </div>
      )}

      {/* Main Content Layout */}
      {!selectedOrder ? (
        <div className="card-clean p-12 text-center text-slate-400 space-y-3 rounded-md">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
            <Truck className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-700">No Active Order Selected</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            You currently have no active orders dispatched to you. When an Admin assigns a pickup in <code>/admin/orders</code>, it will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Order & Pet Dossier Card */}
          <div className="lg:col-span-1 space-y-5">
            <div className="card-clean p-5 rounded-md space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                    Current Trip Dossier
                  </span>
                  <div className="font-mono font-extrabold text-slate-900 text-base">
                    {selectedOrder.orderId}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold ${
                    currentStage === 5
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : currentStage === 4
                      ? 'bg-blue-50 text-blue-800 border border-blue-200'
                      : currentStage === 3
                      ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                      : currentStage === 2
                      ? 'bg-purple-50 text-purple-800 border border-purple-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current mr-1.5 inline-block"></span>
                  {selectedOrder.status.replace(/_/g, ' ')}
                </span>
              </div>

              {/* Linked Pet Profile */}
              {selectedOrder.pet ? (
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Companion Animal Profile
                  </span>
                  <div className="bg-slate-50/70 p-3.5 rounded-md border border-slate-100 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded text-xs border border-slate-200/60">
                        {selectedOrder.pet.petId}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-semibold">
                        <PetSexBadge sex={selectedOrder.pet.sex} mismatch={hasSexMismatch(selectedOrder.preferredGender, selectedOrder.pet.sex)} />
                        <span>{selectedOrder.pet.colour}</span>
                      </span>
                    </div>
                    <div className="text-xs font-extrabold text-slate-900">
                      {selectedOrder.breed?.name}
                    </div>
                    <div className="text-[11px] text-slate-500 font-medium flex items-center justify-between">
                      <span>Category: {selectedOrder.category?.name}</span>
                      {selectedOrder.pet.microchipNumber && (
                        <span className="font-mono text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                          Chip #{selectedOrder.pet.microchipNumber}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-amber-700 bg-amber-50 p-3.5 rounded-md border border-amber-200">
                  Awaiting vendor pet allocation.
                </div>
              )}

              {/* Breeder Kennel Contact */}
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center">
                  <Store className="w-3.5 h-3.5 text-amber-600 mr-1" /> 1. Breeder Kennel
                </span>
                <div className="bg-slate-50/70 p-3 rounded border border-slate-100 text-xs space-y-1">
                  <div className="font-bold text-slate-900">
                    {selectedOrder.vendor?.name || 'Authorized Breeder Kennel'}
                  </div>
                  <div className="text-slate-500 text-[11px]">
                    {selectedOrder.vendor?.address || 'Kennel address on file'}
                  </div>
                  <div className="text-slate-500 text-[11px]">
                    {selectedOrder.vendor?.phone || selectedOrder.vendor?.email || 'Contact on file'}
                  </div>
                  {(selectedOrder.vendor?.mapUrl || selectedOrder.vendor?.address || selectedOrder.vendor?.secondaryMapUrl) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(selectedOrder.vendor?.mapUrl || selectedOrder.vendor?.address) && (
                        <a
                          href={selectedOrder.vendor?.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedOrder.vendor?.address || '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          <MapPin className="w-3 h-3" /> Kennel Map <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                      {selectedOrder.vendor?.secondaryMapUrl && (
                        <a
                          href={selectedOrder.vendor.secondaryMapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                        >
                          <MapPin className="w-3 h-3" /> Alt Map <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Customer Delivery Destination */}
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center">
                  <MapPin className="w-3.5 h-3.5 text-blue-600 mr-1" /> 2. Customer Destination
                </span>
                <div className="bg-slate-50/70 p-3 rounded border border-slate-100 text-xs space-y-1">
                  <div className="font-bold text-slate-900">{selectedOrder.customerName}</div>
                  <div className="text-slate-500 text-[11px]">{selectedOrder.deliveryAddress}</div>
                  <div className="text-slate-500 text-[11px]">{selectedOrder.customerContact}</div>
                  <div className="text-[11px] flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3 h-3 text-indigo-600 shrink-0" />
                    {selectedOrder.customerEmail ? (
                      <span className="text-slate-700 font-medium truncate">{selectedOrder.customerEmail}</span>
                    ) : (
                      <span className="text-amber-700 font-medium">No email on file</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Compact Vet & Pass Row */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 truncate max-w-[180px]" title={selectedOrder.vetClinicName || vetClinicName || 'Partner Vet Center'}>
                  <Stethoscope className="w-3 h-3 inline mr-1 text-indigo-600" />
                  {selectedOrder.vetClinicName || vetClinicName || 'Clinic assigned Stage 3'}
                </span>
                <Link
                  href={publicRecordUrl || `/records/${selectedOrder.orderId}${tokenQuery}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                >
                  <QrCode className="w-3 h-3 text-emerald-600" /> Pass <ExternalLink className="w-2.5 h-2.5" />
                </Link>
              </div>
            </div>
          </div>

          {/* Right Column: Active Stage Action Panel */}
          <div className="lg:col-span-2 space-y-4">
            {actionNotice && (
              <div
                role="status"
                className={`p-3 rounded-md border flex items-center justify-between gap-3 text-xs font-medium ${
                  actionNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {actionNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span className="break-words">{actionNotice.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="text-[11px] font-bold px-2 py-0.5 rounded border border-current/20 hover:bg-white/60 shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Stage Navigation Review Banner (when agent browses an earlier stage) */}
            {activeStageTab !== null && activeStageTab !== Math.min(tripMaxStage, 4) && (
              <div className="p-3.5 bg-amber-50 rounded-md border border-amber-300 flex items-center justify-between text-xs text-amber-950 animate-fadeIn">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-amber-600 flex-shrink-0" />
                  <span>
                    Viewing <strong>Stage {currentStage}</strong> records. Live trip workflow is currently at <strong>Stage {Math.min(tripMaxStage, 4)}</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveStageTab(Math.min(tripMaxStage, 4))}
                  className="ml-3 px-3 py-1 bg-slate-900 text-white rounded-md font-bold text-[11px] hover:bg-slate-800 transition whitespace-nowrap cursor-pointer"
                >
                  Return to Active Stage ({Math.min(tripMaxStage, 4)}) &rarr;
                </button>
              </div>
            )}

            {/* ========================================================
                STAGE 1: ACCEPT DELIVERY ASSIGNMENT (PICKUP_ASSIGNED)
            ======================================================== */}
            {currentStage === 1 && (
              <div className="card-clean p-6 rounded-md space-y-5 animate-scaleUp border border-amber-200 bg-amber-50/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-amber-100">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 uppercase tracking-wider">
                      {isEnRouteToBreeder
                        ? 'Stage 1 of 4 • Assignment Accepted • En Route'
                        : 'Stage 1 of 4 • Assigned Order'}
                    </span>
                    <h2 className="text-lg font-extrabold text-slate-900 mt-1 flex items-center">
                      <Truck className="w-5 h-5 text-amber-600 mr-2" />
                      {isEnRouteToBreeder
                        ? 'Driving to Breeder Kennel Facility'
                        : 'Accept Delivery Assignment'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {isEnRouteToBreeder
                        ? 'Your acceptance is registered. Head to the breeder kennel using GPS navigation. Once you arrive physically at the kennel, tap the arrival button below to start inspection.'
                        : 'Order has been dispatched by Furora Admin. Accept assignment to confirm you are on duty and moving to the breeder kennel.'}
                    </p>
                  </div>
                </div>

                {isEnRouteToBreeder ? (
                  /* State B: Agent has accepted and is en route to kennel */
                  <div className="space-y-4">
                    <div className="p-4 bg-white rounded border border-emerald-200 space-y-3 text-xs">
                      <div className="flex items-center gap-2 text-emerald-800 font-bold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Assignment Confirmed — En Route to Breeder Kennel</span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <strong className="text-slate-900 text-sm block">
                            {selectedOrder.vendor?.name || 'Authorized Breeder Kennel'}
                          </strong>
                          <div className="text-slate-600 text-xs mt-0.5">
                            {selectedOrder.vendor?.address || 'Kennel address on file'}
                          </div>
                          {selectedOrder.vendor?.secondaryAddress && (
                            <div className="text-slate-500 text-[11px] mt-1">
                              Alt Facility: {selectedOrder.vendor.secondaryAddress}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {(selectedOrder.vendor?.mapUrl || selectedOrder.vendor?.address) && (
                            <a
                              href={selectedOrder.vendor?.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedOrder.vendor?.address || '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-emerald-600 text-white font-semibold text-xs hover:bg-emerald-700 transition"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              <span>Open Maps</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {selectedOrder.vendor?.secondaryMapUrl && (
                            <a
                              href={selectedOrder.vendor.secondaryMapUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-2 rounded bg-sky-50 text-sky-800 font-semibold text-xs border border-sky-200 hover:bg-sky-100 transition"
                            >
                              <MapPin className="w-3 h-3 text-sky-600" />
                              <span>Alt Maps</span>
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-amber-200/80">
                      <span className="text-[11px] text-slate-600">
                        Tap once physically at the kennel to begin inspection:
                      </span>
                      <button
                        onClick={handleArriveAtKennel}
                        disabled={submitting}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-slate-900 text-white font-semibold text-xs hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? 'Updating...' : 'I Have Arrived at Kennel'}
                        <ArrowRight className="w-4 h-4 text-emerald-400" />
                      </button>
                    </div>
                  </div>
                ) : (
                  /* State A: Agent has not yet accepted assignment */
                  <>
                    <div className="p-4 bg-white rounded border border-amber-200/80 space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-400 block text-[10px] uppercase">
                            Pickup Origin
                          </span>
                          <strong className="text-slate-900 text-xs">
                            {selectedOrder.vendor?.name || 'Assigned Breeder Kennel'}
                          </strong>
                          <div className="text-[11px] text-slate-500">{selectedOrder.vendor?.address}</div>
                        </div>
                        {selectedOrder.vendor?.mapUrl && (
                          <a
                            href={selectedOrder.vendor.mapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold hover:bg-emerald-100 shrink-0 self-start"
                          >
                            <MapPin className="w-3 h-3 text-emerald-600" /> Open Maps
                          </a>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Agent Dispatch Note
                        </label>
                        <input
                          type="text"
                          value={acceptanceNotes}
                          onChange={(e) => setAcceptanceNotes(e.target.value)}
                          className="w-full border border-slate-200 rounded p-2 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                        />
                      </div>
                    </div>

                    <div className="pt-1 flex justify-end">
                      <button
                        onClick={handleAcceptAssignment}
                        disabled={submitting}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-slate-900 text-white font-semibold text-xs hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? 'Confirming...' : 'Accept Assignment & Start Journey'}
                        <ArrowRight className="w-4 h-4 text-emerald-400" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ========================================================
                STAGE 2: VENDOR AREA (PICKUP & DOCUMENT COLLECTION)
            ======================================================== */}
            {currentStage === 2 && (
              <div className="card-clean p-6 rounded-md space-y-5 animate-scaleUp border border-purple-200 bg-white">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 uppercase tracking-wider">
                      Stage 2 of 4 • Breeder Kennel Pickup
                    </span>
                    <h2 className="text-lg font-extrabold text-slate-900 mt-1 flex items-center">
                      <Store className="w-5 h-5 text-purple-600 mr-2" />
                      Breeder Kennel Pickup & Document Collection
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Verify 15-digit microchip, tick all physical screening points, and upload genuine compliance documents to secure storage.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckAllPoints}
                    className="inline-flex items-center text-[11px] font-bold px-3 py-1.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer self-start sm:self-auto"
                  >
                    <CheckSquare className="w-3.5 h-3.5 mr-1" /> Check All 10 Points
                  </button>
                </div>

                {/* Microchip Physical Verification Box */}
                <div className="p-4 bg-slate-50 rounded-md border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-emerald-600" />
                      15-Digit RFID Microchip Physical Scanner Verification
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      Mandatory ISO 11784/11785
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        15-Digit Microchip Number
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 956000001234567"
                        value={microchipNumber}
                        onChange={(e) => setMicrochipNumber(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                      />
                    </div>
                    <div className="flex items-end">
                      <label
                        onClick={() => setMicrochipVerified(!microchipVerified)}
                        className={`w-full p-2.5 rounded-md border text-xs font-bold cursor-pointer flex items-center gap-2 transition ${
                          microchipVerified
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        {microchipVerified ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 flex-shrink-0" />
                        )}
                        <span>Microchip Scanned & Verified on Pet</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* 10-Point Interactive Health Screen */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      10-Point Physical Health Screening Checklist
                    </span>
                    {(() => {
                      const tickedIndices = checklistMapToIndices(checklist);
                      const tickedCount = tickedIndices.length;
                      const latestPetInsp = Array.isArray(selectedOrder?.inspections)
                        ? selectedOrder.inspections.find(
                            (i: any) => !selectedOrder?.petId || !i.petId || i.petId === selectedOrder.petId
                          )
                        : null;
                      const savedIndices = latestPetInsp ? parseChecklistArray(latestPetInsp.checklist) : [];
                      const isUnsaved = Boolean(latestPetInsp) && tickedIndices.join(',') !== savedIndices.join(',');
                      return (
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            isUnsaved
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : tickedCount > 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          }`}
                        >
                          {tickedCount}/{INSPECTION_POINTS.length} ticked{isUnsaved ? ' · Tap Update to save' : ''}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {INSPECTION_POINTS.map((item, idx) => {
                      const isChecked = Boolean(checklist[idx]);
                      return (
                        <div
                          key={idx}
                          onClick={() => handleToggleChecklist(idx)}
                          className={`p-2.5 rounded-md border text-xs cursor-pointer flex items-start gap-2.5 transition ${
                            isChecked
                              ? 'bg-emerald-50/40 border-emerald-200 text-slate-800'
                              : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          <div className="mt-0.5">
                            {isChecked ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <span className="text-[11px] leading-tight font-medium">{item}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Document Collection Uploads Section */}
                <div className="p-4 bg-slate-50/70 rounded-md border border-slate-200/80 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-indigo-600" />
                      Breeder Kennel Compliance Documents & Pickup Proof Upload
                    </span>
                    <div className="flex items-center gap-3">
                      {(pickupPhotoUrl || vaccinationCardUrl || dewormingRecordUrl || pedigreeDocUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPickupPhotoUrl('');
                            setVaccinationCardUrl('');
                            setVaccinationCardName('');
                            setDewormingRecordUrl('');
                            setDewormingRecordName('');
                            setPedigreeDocUrl('');
                            setPedigreeDocName('');
                          }}
                          className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Clear Uploads
                        </button>
                      )}
                      <span className="text-[10px] font-semibold text-slate-400">
                        Encrypted document upload
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    {/* 1. Pet Pickup Photo */}
                    <div className="bg-white p-3.5 rounded-md border border-slate-200">
                      <AgentCameraPhotoUpload
                        label="1. Pet Pickup Proof Photo"
                        required
                        value={pickupPhotoUrl}
                        onChange={setPickupPhotoUrl}
                        folder="orders/inspections"
                        description="Direct camera capture or photo upload of pet at breeder kennel"
                        badge="Camera / Photo"
                      />
                    </div>

                    {/* 2. Vaccination Card */}
                    <div className="bg-white p-3.5 rounded-md border border-slate-200">
                      <AgentDocumentUpload
                        label="2. Kennel Vaccination Card Document (Optional)"
                        value={vaccinationCardUrl}
                        fileName={vaccinationCardName}
                        onChange={(url, name) => {
                          setVaccinationCardUrl(url);
                          if (name) setVaccinationCardName(name);
                        }}
                        folder="orders/documents"
                        description="Physical vaccination card with breeder/vet stamp (Optional)"
                      />
                    </div>

                    {/* 3. Deworming Record */}
                    <div className="bg-white p-3.5 rounded-md border border-slate-200">
                      <AgentDocumentUpload
                        label="3. Deworming Proof Document (Optional)"
                        value={dewormingRecordUrl}
                        fileName={dewormingRecordName}
                        onChange={(url, name) => {
                          setDewormingRecordUrl(url);
                          if (name) setDewormingRecordName(name);
                        }}
                        folder="orders/documents"
                        description="Kennel deworming certification schedule record (Optional)"
                      />
                    </div>

                    {/* 4. Pedigree Certificate */}
                    <div className="bg-white p-3.5 rounded-md border border-slate-200">
                      <AgentDocumentUpload
                        label="4. KCI / Pedigree Certificate Document (Optional)"
                        value={pedigreeDocUrl}
                        fileName={pedigreeDocName}
                        onChange={(url, name) => {
                          setPedigreeDocUrl(url);
                          if (name) setPedigreeDocName(name);
                        }}
                        folder="orders/documents"
                        description="Official Kennel Club of India / pedigree certificate (Optional)"
                      />
                    </div>
                  </div>
                </div>

                {/* Field Notes & Observations (Optional) */}
                <div className="space-y-3.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Physical Condition Assessment (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Normal, healthy, energetic posture"
                      value={physicalCondition}
                      onChange={(e) => setPhysicalCondition(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Pickup Agent Notes & Observations (Optional)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Optional notes regarding kennel handover, temperament, or transport preparation..."
                      value={pickupNotes}
                      onChange={(e) => setPickupNotes(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div className="border-t border-slate-100 pt-3 space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Failure Reason (Only required if rejecting pickup)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Signs of lethargy, skin irritation, or physical mismatch"
                      value={pickupFailureReason}
                      onChange={(e) => setPickupFailureReason(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-rose-500"
                    />
                  </div>

                  {/* Accept vs Fail Action Buttons */}
                  <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-end gap-2.5">
                    <button
                      onClick={() => handleInspection('FAIL')}
                      disabled={submitting}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 rounded-md text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200/80 hover:bg-rose-100 transition disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1.5" /> Fail Inspection (Return to Vendor)
                    </button>

                    <button
                      onClick={() => handleInspection('ACCEPT')}
                      disabled={submitting}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-emerald-400" />
                      {tripMaxStage >= 3
                        ? 'Update & Continue to Stage 3 →'
                        : 'Complete Pickup & Collect All Documents'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
                STAGE 3: MEDICAL CENTER (VET CLEARANCE & DOCUMENTS)
            ======================================================== */}
            {currentStage === 3 && (
              <div className="card-clean p-6 rounded-md space-y-5 animate-scaleUp border border-indigo-200 bg-white">
                <div className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 uppercase tracking-wider">
                      Stage 3 of 4 • Partner Medical Center
                    </span>
                    <h2 className="text-lg font-extrabold text-slate-900 mt-1 flex items-center">
                      <Stethoscope className="w-5 h-5 text-indigo-600 mr-2" />
                      Veterinary Medical Center Examination &amp; Clearance
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Conduct mandatory viral antigen tests (Parvo, Corona, Distemper) and upload stamped Veterinary Fitness Certificate &amp; Pickup Photo.
                    </p>
                  </div>
                  {tripMaxStage >= 2 && (
                    <button
                      type="button"
                      onClick={() => setActiveStageTab(2)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold shrink-0 self-start cursor-pointer"
                    >
                      &larr; Stage 2 Docs
                    </button>
                  )}
                </div>

                {selectedOrder.status === 'DELIVERY_COMPLETED' && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
                    <Info className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>This order is delivered and closed — Stage 3 medical documents are view-only.</span>
                  </div>
                )}

                {/* Unified Veterinary Clinic Details & Navigation */}
                <div className="p-4 bg-teal-50/70 rounded border border-teal-200/80 space-y-2 text-xs text-teal-950">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 block">
                        Assigned Veterinary Hospital & Medical Hub
                      </span>
                      <strong className="text-slate-900 text-sm block">
                        {selectedOrder.vetClinicName || selectedOrder.clinic?.name || vetClinicName || 'Partner Veterinary Hospital'}
                      </strong>
                      <div className="text-slate-600 text-[11px] mt-0.5">
                        {selectedOrder.clinicAddress || selectedOrder.clinic?.address || 'Veterinary Facility on file'}
                      </div>
                      <div className="text-slate-500 text-[11px] mt-0.5">
                        Doctor: <strong>{selectedOrder.vetDoctorName || selectedOrder.clinic?.doctorName || vetDoctorName || 'Select clinic preset below'}</strong>
                      </div>
                    </div>

                    {(selectedOrder.clinicMapUrl || selectedOrder.clinic?.mapUrl || selectedOrder.clinicAddress) && (
                      <a
                        href={
                          selectedOrder.clinicMapUrl ||
                          selectedOrder.clinic?.mapUrl ||
                          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            selectedOrder.clinicAddress || selectedOrder.vetClinicName || ''
                          )}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-teal-700 text-white font-bold text-xs hover:bg-teal-800 transition shrink-0 self-start sm:self-auto cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Navigate in Google Maps 📍</span>
                        <ExternalLink className="w-3 h-3 ml-0.5" />
                      </a>
                    )}
                  </div>
                </div>

                {selectedOrder.status === 'PICKUP_ACCEPTED' && (
                  <div className="p-4 rounded-md bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-extrabold text-indigo-950 block">
                        Arrived at Veterinary Hospital?
                      </span>
                      <span className="text-[11px] text-indigo-800">
                        Check in the companion at the partner clinic before conducting medical screening.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleArriveAtClinic}
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-md bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs transition shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      <span>{submitting ? 'Checking In...' : 'Confirm Check-In at Clinic →'}</span>
                    </button>
                  </div>
                )}

                {selectedOrder.status === 'MEDICAL_FAILED' && (
                  <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-rose-950 text-xs space-y-1">
                    <span className="font-extrabold text-rose-900 block flex items-center gap-1.5 text-sm">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      Medical Examination Failed • Pet Quarantined
                    </span>
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      This pet has been evaluated by the veterinary hospital and declared unfit for doorstep handover. The pet is quarantined and scheduled for care or return.
                    </p>
                  </div>
                )}

                {/* Clinical Form Fields */}
                <div className="space-y-4 text-xs">
                  {!Boolean(selectedOrder?.clinicId || selectedOrder?.vetClinicName) && availableClinics.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        Select Approved Partner Clinic Preset
                      </label>
                      <select
                        value={selectedClinicId}
                        onChange={(e) => {
                          const cid = e.target.value;
                          setSelectedClinicId(cid);
                          const c = availableClinics.find((item) => item.id === cid);
                          if (c) {
                            setVetClinicName(c.name || '');
                            setVetDoctorName(c.doctorName || '');
                          }
                        }}
                        className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:border-slate-900"
                      >
                        <option value="">-- Choose Registered Veterinary Clinic --</option>
                        {availableClinics.map((c: any) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.doctorName ? `(${c.doctorName})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Veterinary Clinic / Hospital Name *
                        </label>
                        {Boolean(selectedOrder?.clinicId || selectedOrder?.vetClinicName) && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                            Assigned by Admin HQ
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={vetClinicName}
                        onChange={(e) => setVetClinicName(e.target.value)}
                        readOnly={Boolean(selectedOrder?.clinicId || selectedOrder?.vetClinicName)}
                        className={`w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium focus:outline-none ${
                          Boolean(selectedOrder?.clinicId || selectedOrder?.vetClinicName)
                            ? 'bg-slate-50 text-slate-600 cursor-not-allowed'
                            : 'text-slate-800 focus:border-slate-900'
                        }`}
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        Licensed Vet Surgeon & Reg No. *
                      </label>
                      <input
                        type="text"
                        value={vetDoctorName}
                        onChange={(e) => setVetDoctorName(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                        required
                      />
                    </div>
                  </div>

                  {/* Viral Tests */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-md border border-slate-200 bg-white space-y-1.5 flex flex-col justify-between">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                        Parvovirus (CPV)
                      </label>
                      <select
                        value={parvoTestResult}
                        onChange={(e) => setParvoTestResult(e.target.value as any)}
                        className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:border-slate-900 cursor-pointer"
                      >
                        <option value="NEGATIVE">NEGATIVE (Clear)</option>
                        <option value="POSITIVE">POSITIVE (Infected)</option>
                      </select>
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 bg-white space-y-1.5 flex flex-col justify-between">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                        Distemper (CDV)
                      </label>
                      <select
                        value={distemperTestResult}
                        onChange={(e) => setDistemperTestResult(e.target.value as any)}
                        className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:border-slate-900 cursor-pointer"
                      >
                        <option value="NEGATIVE">NEGATIVE (Clear)</option>
                        <option value="POSITIVE">POSITIVE (Infected)</option>
                      </select>
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 bg-white space-y-1.5 flex flex-col justify-between">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                        Coronavirus (CCV)
                      </label>
                      <select
                        value={coronaTestResult}
                        onChange={(e) => setCoronaTestResult(e.target.value as any)}
                        className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:border-slate-900 cursor-pointer"
                      >
                        <option value="NEGATIVE">NEGATIVE (Clear)</option>
                        <option value="POSITIVE">POSITIVE (Infected)</option>
                      </select>
                    </div>
                  </div>

                  {/* Medical Documents Upload */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div
                      className={`p-3.5 rounded-md border ${
                        medicalValidationError && !medicalCertUrl.trim()
                          ? 'bg-rose-50/40 border-rose-400'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <AgentDocumentUpload
                        label="Official Stamped Vet Fitness Certificate"
                        required
                        value={medicalCertUrl}
                        fileName={medicalCertName}
                        onChange={(url, name) => {
                          setMedicalCertUrl(url);
                          if (name !== undefined) setMedicalCertName(name);
                          if (url && medicalValidationError) setMedicalValidationError('');
                        }}
                        folder="orders/medical"
                        description="Official physical stamped fitness-for-travel veterinary certificate"
                      />
                    </div>

                    <div
                      className={`p-3.5 rounded-md border ${
                        medicalValidationError && !antigenPhotoUrl.trim()
                          ? 'bg-rose-50/40 border-rose-400'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <AgentCameraPhotoUpload
                        label="Pickup Photo"
                        required
                        value={antigenPhotoUrl}
                        onChange={(url) => {
                          setAntigenPhotoUrl(url);
                          if (url && medicalValidationError) setMedicalValidationError('');
                        }}
                        folder="orders/medical"
                        description="Photo of the pet at the veterinary clinic checkup / pickup"
                        badge="Camera / Photo"
                      />
                    </div>
                  </div>

                  {/* Additional Named Medical Documents (Unlimited Optional Uploads) */}
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                          Additional Medical Documents (Optional)
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Upload extra lab reports, prescriptions, test kit photos, or X-rays with custom names.
                        </span>
                      </div>
                      {selectedOrder.status !== 'DELIVERY_COMPLETED' && (
                        <button
                          type="button"
                          onClick={() =>
                            setExtraMedicalDocs((prev) => [
                              ...prev,
                              { id: `extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: '', url: '' },
                            ])
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Document</span>
                        </button>
                      )}
                    </div>

                    {extraMedicalDocs.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        No extra medical documents added yet. Click &ldquo;Add Document&rdquo; to attach more files with a name.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {extraMedicalDocs.map((docRow, index) => (
                          <div
                            key={docRow.id}
                            className="p-3 rounded-md border border-slate-200 bg-white space-y-2.5"
                          >
                            <div className="flex items-end gap-2">
                              <div className="flex-1 min-w-0">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                  Document Name #{index + 1} {docRow.url ? '*' : ''}
                                </label>
                                <input
                                  type="text"
                                  value={docRow.name}
                                  readOnly={selectedOrder.status === 'DELIVERY_COMPLETED'}
                                  onChange={(e) => {
                                    const nextName = e.target.value;
                                    setExtraMedicalDocs((prev) =>
                                      prev.map((item) =>
                                        item.id === docRow.id ? { ...item, name: nextName } : item
                                      )
                                    );
                                    if (medicalValidationError) setMedicalValidationError('');
                                  }}
                                  placeholder="e.g. Blood Report, Parvo Test Photo, Vet Prescription"
                                  className="w-full border border-slate-200 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900 bg-white"
                                />
                              </div>
                              {selectedOrder.status !== 'DELIVERY_COMPLETED' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExtraMedicalDocs((prev) => prev.filter((item) => item.id !== docRow.id))
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold shrink-0 cursor-pointer"
                                  title="Remove document"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Remove</span>
                                </button>
                              )}
                            </div>

                            {selectedOrder.status === 'DELIVERY_COMPLETED' ? (
                              docRow.url ? (
                                <a
                                  href={docRow.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>View {docRow.name || 'Document'}</span>
                                </a>
                              ) : null
                            ) : (
                              <AgentDocumentUpload
                                label={docRow.name.trim() || `Extra Document #${index + 1}`}
                                value={docRow.url}
                                fileName={docRow.name.trim() || undefined}
                                onChange={(url, uploadedName) => {
                                  setExtraMedicalDocs((prev) =>
                                    prev.map((item) =>
                                      item.id === docRow.id
                                        ? {
                                            ...item,
                                            url,
                                            name: item.name.trim() ? item.name : uploadedName || '',
                                          }
                                        : item
                                    )
                                  );
                                  if (medicalValidationError) setMedicalValidationError('');
                                }}
                                folder="orders/medical"
                                description="PDF, JPG, PNG, or WebP up to 25MB"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {medicalValidationError && (
                    <div className="p-3 rounded-md bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{medicalValidationError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Veterinarian Clinical Examination Notes
                    </label>
                    <textarea
                      rows={2}
                      value={medicalNotes}
                      onChange={(e) => setMedicalNotes(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                {selectedOrder.status !== 'MEDICAL_FAILED' && selectedOrder.status !== 'DELIVERY_COMPLETED' && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (parvoTestResult === 'POSITIVE') {
                          setMedicalFailReason('Canine Parvovirus (CPV) Positive');
                        } else if (distemperTestResult === 'POSITIVE') {
                          setMedicalFailReason('Canine Distemper (CDV) Positive');
                        } else if (coronaTestResult === 'POSITIVE') {
                          setMedicalFailReason('Canine Coronavirus (CCV) Positive');
                        }
                        if (medicalNotes.trim() && !medicalFailNotes.trim()) {
                          setMedicalFailNotes(medicalNotes.trim());
                        }
                        setIsMedicalFailModalOpen(true);
                      }}
                      disabled={submitting}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 rounded-md text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1.5" /> Fail Medical Check (Quarantine)
                    </button>

                    <button
                      type="button"
                      onClick={() => handleMedicalClearance('APPROVED')}
                      disabled={submitting}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-emerald-400" />
                      {tripMaxStage >= 4
                        ? 'Update & Continue to Stage 4 →'
                        : 'Issue Medical Clearance & Advance to Handover'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ========================================================
                STAGE 4: CUSTOMER AREA (DOORSTEP HANDOVER & QR CODE)
            ======================================================== */}
            {currentStage === 4 && (
              <div className="card-clean p-6 rounded-md space-y-6 animate-scaleUp border border-blue-200 bg-white">
                <div className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 uppercase tracking-wider">
                      Stage 4 of 4 • Customer Doorstep
                    </span>
                    <h2 className="text-lg font-extrabold text-slate-900 mt-1 flex items-center">
                      <QrCode className="w-5 h-5 text-blue-600 mr-2" />
                      Customer Doorstep Handover &amp; QR Code Verification
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Show the live QR code to the customer to scan on their phone. Enter recipient delivery OTP and capture signed handover receipt.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStageTab(3)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold shrink-0 self-start cursor-pointer"
                  >
                    &larr; Stage 3 Clinic Docs
                  </button>
                </div>

                {selectedOrder.status !== 'DELIVERY_COMPLETED' && missingStage3Docs.length > 0 && (
                  <div className="p-4 rounded-md bg-rose-50 border border-rose-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-950">
                    <div className="space-y-0.5">
                      <div className="font-bold flex items-center gap-1.5 text-rose-900">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Mandatory Stage 3 clinic upload missing</span>
                      </div>
                      <p className="text-[11px] text-rose-800">
                        Upload <strong>{missingStage3Docs.join(' and ')}</strong> before sending the Delivery OTP or finishing handover.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveStageTab(3)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold text-xs shrink-0 cursor-pointer"
                    >
                      &larr; Upload in Stage 3
                    </button>
                  </div>
                )}

                {/* Prominent Live Verifiable QR Code Section */}
                <div className="p-5 bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-md flex flex-col md:flex-row items-center gap-6">
                  <div className="bg-white p-3 rounded-md flex-shrink-0 flex items-center justify-center w-44 h-44">
                    {qrImageUrl ? (
                      <img
                        src={qrImageUrl}
                        alt="Customer Handover QR Code"
                        className="w-40 h-40 object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-400 text-center px-2">
                        <QrCode className="w-16 h-16 mb-2 text-slate-500" />
                        <span className="text-[10px] font-semibold">Passport QR active on record link</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 flex-1 text-center md:text-left">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-500/30">
                      <Sparkles className="w-3 h-3 text-emerald-400" />
                      Live Verifiable QR Passport
                    </div>
                    <h3 className="text-base font-extrabold text-white">
                      Show QR Code to Customer at Doorstep
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Customer scans this QR code with their phone camera to instantly inspect the live digital passport: verified microchip number, kennel documents, rapid viral test results, and stamped veterinary fitness certificate!
                    </p>
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 pt-1">
                      <button
                        onClick={handleCopyLink}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-semibold transition"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedLink ? 'Link Copied!' : 'Copy Passport URL'}
                      </button>
                      <Link
                        href={publicRecordUrl || `/records/${selectedOrder.orderId}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 transition"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Preview Customer Screen
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Customer Details Card for Doorstep Handover Verification */}
                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-blue-600" />
                      Customer Details
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedOrder.customerContact && (
                        <a
                          href={`tel:${String(selectedOrder.customerContact).replace(/\s+/g, '')}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold"
                        >
                          <Phone className="w-3 h-3 text-emerald-600" />
                          <span>Call</span>
                        </a>
                      )}
                      {selectedOrder.deliveryAddress && (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedOrder.deliveryAddress)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold"
                        >
                          <MapPin className="w-3 h-3 text-blue-600" />
                          <span>Open Maps</span>
                          <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Customer Name
                      </span>
                      <span className="font-bold text-slate-900 break-words">
                        {selectedOrder.customerName || 'Not provided'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Phone Number
                      </span>
                      <span className="font-mono font-semibold text-slate-800 break-all">
                        {selectedOrder.customerContact || 'Not provided'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Email Address
                      </span>
                      {selectedOrder.customerEmail ? (
                        <span className="font-mono font-semibold text-slate-800 break-all">
                          {selectedOrder.customerEmail}
                        </span>
                      ) : (
                        <span className="text-amber-700 font-semibold">Not on file</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Delivery Address
                      </span>
                      <span className="text-slate-700 font-medium break-words">
                        {selectedOrder.deliveryAddress || 'Not provided'}
                      </span>
                    </div>
                  </div>
                </div>

                {(Number(selectedOrder.totalAmount || 0) > 0 || Number(selectedOrder.advancePaid || 0) > 0) && (() => {
                  const totalAmt = Number(selectedOrder.totalAmount || 0);
                  const paidAmt = Number(selectedOrder.advancePaid || 0);
                  const dueAmt = totalAmt > 0 ? Math.max(0, totalAmt - paidAmt) : 0;
                  const savedBalProof = Array.isArray(selectedOrder.documents)
                    ? selectedOrder.documents.find((d: any) => d.type === 'BALANCE_PAYMENT_PROOF')
                    : null;
                  return (
                    <div className="space-y-3">
                      <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-3 text-slate-700">
                          {totalAmt > 0 && (
                            <span>Full Amount: <strong className="font-mono text-slate-900">₹{totalAmt.toLocaleString('en-IN')}</strong></span>
                          )}
                          <span>Paid: <strong className="font-mono text-emerald-700">₹{paidAmt.toLocaleString('en-IN')}</strong></span>
                          <span className="text-[10px] font-mono text-slate-500">({selectedOrder.paymentMode || 'FULL_PREPAID'})</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {savedBalProof?.fileUrl && (
                            <a
                              href={savedBalProof.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-800 hover:bg-slate-100 text-[11px] font-semibold"
                            >
                              <FileText className="w-3 h-3 text-emerald-600" />
                              <span>Payment Proof</span>
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}
                          {totalAmt > 0 && (
                            <span className={`px-2.5 py-1 rounded font-mono font-bold text-[11px] border ${
                              dueAmt > 0
                                ? 'bg-amber-50 text-amber-900 border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}>
                              {dueAmt > 0
                                ? `Collect Balance: ₹${dueAmt.toLocaleString('en-IN')}`
                                : 'Fully Paid'}
                            </span>
                          )}
                        </div>
                      </div>

                      {selectedOrder.status === 'READY_FOR_DELIVERY' && dueAmt > 0 && (
                        <div className="p-4 rounded-md border border-amber-200 bg-amber-50/40 space-y-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-200/80">
                            <div>
                              <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-950">
                                Collect Remaining Balance Payment
                              </span>
                              <p className="text-[11px] text-amber-800 mt-0.5">
                                Record the balance collected from the customer and attach payment proof (stored for Admin &amp; Customer QR).
                              </p>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-white border border-amber-300 font-mono text-[11px] font-bold text-amber-900">
                              Due: ₹{dueAmt.toLocaleString('en-IN')}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                                Amount Collected (₹)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max={dueAmt}
                                step="any"
                                value={balanceCollectedAmount}
                                onChange={(e) => {
                                  setBalanceCollectedAmount(e.target.value);
                                  if (deliveryError) setDeliveryError('');
                                }}
                                placeholder={`0 – ${dueAmt}`}
                                className={`w-full border rounded-md px-3 py-2 text-xs font-mono font-bold text-slate-900 bg-white focus:outline-none ${
                                  balanceCollectedAmount.trim() !== '' &&
                                  (!Number.isFinite(Number(balanceCollectedAmount)) ||
                                    Number(balanceCollectedAmount) < 0 ||
                                    Number(balanceCollectedAmount) > dueAmt + 0.01)
                                    ? 'border-rose-400 focus:border-rose-600'
                                    : 'border-slate-200 focus:border-slate-900'
                                }`}
                              />
                              {balanceCollectedAmount.trim() !== '' &&
                                (!Number.isFinite(Number(balanceCollectedAmount)) ||
                                  Number(balanceCollectedAmount) < 0) && (
                                  <p className="text-[10px] text-rose-700 font-semibold mt-1">
                                    Amount cannot be negative.
                                  </p>
                                )}
                              {Number(balanceCollectedAmount) > dueAmt + 0.01 && (
                                <p className="text-[10px] text-rose-700 font-semibold mt-1">
                                  Cannot exceed due balance (max ₹{dueAmt.toLocaleString('en-IN')}).
                                </p>
                              )}
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                                Payment Method
                              </label>
                              <select
                                value={balancePaymentMethod}
                                onChange={(e) => setBalancePaymentMethod(e.target.value as any)}
                                className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-900 cursor-pointer"
                              >
                                <option value="UPI">UPI / QR Transfer</option>
                                <option value="CASH">Cash Handover</option>
                                <option value="BANK_TRANSFER">Bank Transfer / NEFT / IMPS</option>
                                <option value="CARD">Card / POS</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                                UTR / Ref # (Optional)
                              </label>
                              <input
                                type="text"
                                value={balancePaymentRef}
                                onChange={(e) => setBalancePaymentRef(e.target.value)}
                                placeholder="e.g. UTR423456789"
                                className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-mono font-medium text-slate-800 bg-white focus:outline-none focus:border-slate-900"
                              />
                            </div>
                          </div>

                          <div className="bg-white p-3.5 rounded-md border border-slate-200 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                              <span className="text-[11px] font-bold text-slate-700">
                                Balance Payment Proof {Number(balanceCollectedAmount || 0) > 0 && <span className="text-rose-500">*</span>}
                              </span>
                              <div className="inline-flex bg-slate-100 p-0.5 rounded text-[11px] font-semibold">
                                <button
                                  type="button"
                                  onClick={() => setBalanceProofInputMode('file')}
                                  className={`px-2.5 py-1 rounded transition cursor-pointer ${
                                    balanceProofInputMode === 'file' ? 'bg-white text-slate-900' : 'text-slate-600'
                                  }`}
                                >
                                  Upload PDF / Image
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBalanceProofInputMode('camera')}
                                  className={`px-2.5 py-1 rounded transition cursor-pointer ${
                                    balanceProofInputMode === 'camera' ? 'bg-white text-slate-900' : 'text-slate-600'
                                  }`}
                                >
                                  Camera Scan
                                </button>
                              </div>
                            </div>

                            {balanceProofInputMode === 'file' ? (
                              <AgentDocumentUpload
                                label="Upload Payment Screenshot or Receipt"
                                required={Number(balanceCollectedAmount || 0) > 0}
                                value={balancePaymentProofUrl}
                                fileName={balancePaymentProofName}
                                onChange={(url, fname) => {
                                  setBalancePaymentProofUrl(url);
                                  setBalancePaymentProofName(fname || '');
                                  if (url && deliveryError) setDeliveryError('');
                                }}
                                folder="orders/payments"
                                description="UPI screenshot, bank transfer slip, or signed cash receipt (PDF, JPG, PNG)"
                                acceptedTypes=".pdf,.jpg,.jpeg,.png,.webp"
                              />
                            ) : (
                              <AgentCameraPhotoUpload
                                label="Snap Photo of Payment Receipt / Cash Handover"
                                required={Number(balanceCollectedAmount || 0) > 0}
                                value={
                                  balancePaymentProofUrl && !/\.pdf(\?|$)/i.test(balancePaymentProofUrl)
                                    ? balancePaymentProofUrl
                                    : ''
                                }
                                onChange={(url) => {
                                  setBalancePaymentProofUrl(url);
                                  setBalancePaymentProofName(url ? `Balance_Payment_Proof_${Date.now()}.jpg` : '');
                                  if (url && deliveryError) setDeliveryError('');
                                }}
                                folder="orders/payments"
                                description="Capture clear photo of UPI confirmation screen or signed cash receipt"
                                badge="Camera Scan"
                              />
                            )}
                          </div>

                          {Number(balanceCollectedAmount || 0) > dueAmt + 0.01 ? (
                            <div className="text-[11px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded px-3 py-1.5">
                              Excessive amount blocked: Delivery agents cannot collect more than the remaining balance of ₹{dueAmt.toLocaleString('en-IN')}.
                            </div>
                          ) : Number(balanceCollectedAmount || 0) > 0 && Number(balanceCollectedAmount || 0) <= dueAmt + 0.01 ? (
                            <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-1.5">
                              After delivery: Total Paid ₹{(paidAmt + Number(balanceCollectedAmount)).toLocaleString('en-IN')} · Remaining ₹{Math.max(0, dueAmt - Number(balanceCollectedAmount)).toLocaleString('en-IN')}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {selectedOrder.status === 'DELIVERY_COMPLETED' ? (
                  <div className="p-5 rounded-md bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <span className="font-extrabold text-emerald-950 text-sm flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        Delivery Handover Completed &amp; POD Locked
                      </span>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        Customer Email OTP, Recipient Government ID, handover photo, and signed receipt have been recorded for{' '}
                        <strong>{selectedOrder.orderId}</strong>. Handover form is read-only.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveStageTab(null)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>View Completion Summary</span>
                    </button>
                  </div>
                ) : selectedOrder.status === 'MEDICAL_APPROVED' ? (
                  <div className="p-5 rounded-md bg-teal-50 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <span className="font-extrabold text-teal-950 text-sm flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-teal-700" />
                        Vet Clearance Approved — Ready to Depart Clinic
                      </span>
                      <p className="text-[11px] text-teal-800 leading-relaxed">
                        Confirm departure from the Veterinary Hospital to mark the companion out for customer delivery and enable doorstep Email OTP handover.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDepartForDelivery}
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      <Truck className="w-4 h-4 text-emerald-400" />
                      <span>{submitting ? 'Updating...' : 'Depart Clinic for Customer Delivery →'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                {/* Doorstep Handover Email OTP Dispatch Box (Sent to Customer + HQ Admin Fallback) */}
                <div className="p-4 rounded-md bg-indigo-50/70 border border-indigo-200 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-indigo-950 flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-indigo-600" />
                        Doorstep Handover Email OTP Verification
                      </div>
                      <p className="text-[11px] text-indigo-800 mt-0.5">
                        Send a 6-digit confirmation OTP to the Customer&apos;s email AND HQ Admin fallback inbox before releasing the companion.
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-indigo-950">Customer Email:</span>
                        {selectedOrder.customerEmail ? (
                          <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-mono font-semibold text-slate-800">
                            {selectedOrder.customerEmail}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold text-amber-800">
                            Not on file — OTP goes to HQ Admin fallback only
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSendDeliveryOtp}
                      disabled={otpSending}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs transition disabled:opacity-50 cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      {otpSending
                        ? 'Dispatching OTP...'
                        : selectedOrder?.hasActiveDeliveryOtp
                        ? 'Resend Delivery OTP'
                        : 'Send Delivery OTP (Customer + Admin)'}
                    </button>
                  </div>
                  {(otpStatusMsg || selectedOrder?.hasActiveDeliveryOtp) && (
                    <div className="px-3 py-2 rounded-md bg-white border border-indigo-200 text-emerald-700 font-semibold text-[11px]">
                      ✓ {otpStatusMsg || (selectedOrder.customerEmail
                        ? `Active 6-digit OTP sent to ${selectedOrder.customerEmail} & HQ Admin fallback.`
                        : 'Active 6-digit OTP sent to HQ Admin fallback (no customer email on file).')}
                    </div>
                  )}
                </div>

                {/* Handover Verification Form */}
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        Customer / Admin 6-Digit Email OTP *
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={deliveryOtp}
                        onChange={(e) => {
                          setDeliveryOtp(e.target.value.replace(/[^0-9]/g, ''));
                          if (deliveryError) setDeliveryError('');
                        }}
                        className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-mono font-bold tracking-widest text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                        placeholder="Enter 6-digit OTP"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          ID Type *
                        </label>
                        <select
                          value={deliveryCustIdType}
                          onChange={(e) => {
                            const nextType = e.target.value as GovIdType;
                            setDeliveryCustIdType(nextType);
                            setDeliveryCustId('');
                            if (deliveryError) setDeliveryError('');
                          }}
                          className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-semibold text-slate-800 focus:outline-none focus:border-slate-900"
                        >
                          {GOV_ID_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        {(() => {
                          const opt = GOV_ID_OPTIONS.find((o) => o.value === deliveryCustIdType) || GOV_ID_OPTIONS[0];
                          const aadhaarDigits = deliveryCustId.replace(/\D/g, '');
                          const liveCheck = deliveryCustId.trim() ? validateGovId(deliveryCustIdType, deliveryCustId) : null;
                          return (
                            <>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                  Recipient Government ID Number *
                                </label>
                                {deliveryCustIdType === 'AADHAAR' && (
                                  <span className="text-[10px] font-mono text-slate-400">{aadhaarDigits.length}/12 digits</span>
                                )}
                              </div>
                              <input
                                type="text"
                                inputMode={deliveryCustIdType === 'AADHAAR' ? 'numeric' : 'text'}
                                maxLength={opt.maxLength}
                                value={deliveryCustId}
                                onChange={(e) => {
                                  setDeliveryCustId(formatGovIdInput(deliveryCustIdType, e.target.value));
                                  if (deliveryError) setDeliveryError('');
                                }}
                                placeholder={opt.placeholder}
                                className={`w-full border rounded-md p-2.5 text-xs font-mono font-bold text-slate-800 focus:outline-none bg-white ${
                                  liveCheck && !liveCheck.valid
                                    ? 'border-rose-400 focus:border-rose-600'
                                    : liveCheck?.valid
                                    ? 'border-emerald-400 focus:border-emerald-600'
                                    : 'border-slate-200 focus:border-slate-900'
                                }`}
                                required
                              />
                              {liveCheck ? (
                                liveCheck.valid ? (
                                  <p className="text-[10px] text-emerald-700 font-semibold mt-1">
                                    ✓ Valid format (verify physical ID) · Saved as {liveCheck.maskedForStorage}
                                  </p>
                                ) : (
                                  <p className="text-[10px] text-rose-700 font-semibold mt-1">{liveCheck.error}</p>
                                )
                              ) : (
                                <p className="text-[10px] text-slate-400 mt-1">{opt.helper}</p>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    <div className="bg-white p-3.5 rounded-md border border-slate-200">
                      <AgentCameraPhotoUpload
                        label="Customer & Pet Handover Photo"
                        required
                        value={deliveryPhoto}
                        onChange={setDeliveryPhoto}
                        folder="orders/deliveries"
                        description="Take a live photo or upload proof of companion handover with customer"
                        badge="Camera / Photo"
                      />
                    </div>

                    <div className="bg-white p-3.5 rounded border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <span className="text-[11px] font-bold text-slate-700">Capture Method</span>
                        <div className="inline-flex bg-slate-100 p-0.5 rounded text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setSignedDocInputMode('file')}
                            className={`px-2.5 py-1 rounded transition cursor-pointer ${
                              signedDocInputMode === 'file' ? 'bg-white text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            Upload PDF / Image
                          </button>
                          <button
                            type="button"
                            onClick={() => setSignedDocInputMode('camera')}
                            className={`px-2.5 py-1 rounded transition cursor-pointer ${
                              signedDocInputMode === 'camera' ? 'bg-white text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            Camera Scan
                          </button>
                        </div>
                      </div>

                      {signedDocInputMode === 'file' ? (
                        <AgentDocumentUpload
                          label="Signed Customer Handover Document"
                          required
                          value={deliverySignature}
                          fileName={deliverySignatureName}
                          onChange={(url, fname) => {
                            setDeliverySignature(url);
                            setDeliverySignatureName(fname || 'Signed_Customer_Handover_Doc');
                          }}
                          folder="orders/signed-reports"
                          description="Upload PDF or photo of customer's physically signed handover receipt"
                          acceptedTypes=".pdf,.jpg,.jpeg,.png,.webp"
                        />
                      ) : (
                        <AgentCameraPhotoUpload
                          label="Snap Camera Photo of Signed Handover Page"
                          required
                          value={
                            deliverySignature && !/\.pdf(\?|$)/i.test(deliverySignature)
                              ? deliverySignature
                              : ''
                          }
                          onChange={(url) => {
                            setDeliverySignature(url);
                            setDeliverySignatureName('Signed_Handover_Camera.jpg');
                          }}
                          folder="orders/signed-reports"
                          description="Smartphone camera capture of signed paper handover form"
                          badge="Camera Scan"
                        />
                      )}
                    </div>
                  </div>

                  {/* Additional Named Handover Documents (Optional) */}
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                          Additional Handover Documents (Optional)
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Attach extra doorstep documents with custom names (e.g. ID copy, consent form, care kit receipt).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExtraDeliveryDocs((prev) => [
                            ...prev,
                            { id: `del-extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: '', url: '' },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Document</span>
                      </button>
                    </div>

                    {extraDeliveryDocs.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        No extra handover documents added yet. Click &ldquo;Add Document&rdquo; to attach more files with a name.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {extraDeliveryDocs.map((docRow, index) => (
                          <div key={docRow.id} className="p-3 rounded-md border border-slate-200 bg-white space-y-2.5">
                            <div className="flex items-end gap-2">
                              <div className="flex-1 min-w-0">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                  Document Name #{index + 1} {docRow.url ? '*' : ''}
                                </label>
                                <input
                                  type="text"
                                  value={docRow.name}
                                  onChange={(e) => {
                                    const nextName = e.target.value;
                                    setExtraDeliveryDocs((prev) =>
                                      prev.map((item) =>
                                        item.id === docRow.id ? { ...item, name: nextName } : item
                                      )
                                    );
                                    if (deliveryError) setDeliveryError('');
                                  }}
                                  placeholder="e.g. Customer ID Copy, Signed Consent, Care Kit Receipt"
                                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900 bg-white"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExtraDeliveryDocs((prev) => prev.filter((item) => item.id !== docRow.id))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold shrink-0 cursor-pointer"
                                title="Remove document"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Remove</span>
                              </button>
                            </div>

                            <AgentDocumentUpload
                              label={docRow.name.trim() || `Extra Handover Document #${index + 1}`}
                              value={docRow.url}
                              fileName={docRow.name.trim() || undefined}
                              onChange={(url, uploadedName) => {
                                setExtraDeliveryDocs((prev) =>
                                  prev.map((item) =>
                                    item.id === docRow.id
                                      ? {
                                          ...item,
                                          url,
                                          name: item.name.trim() ? item.name : uploadedName || '',
                                        }
                                      : item
                                  )
                                );
                                if (deliveryError) setDeliveryError('');
                              }}
                              folder="orders/deliveries"
                              description="PDF, JPG, PNG, or WebP up to 25MB"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Customer Acknowledgement & Receipt Confirmation
                    </label>
                    <textarea
                      rows={2}
                      value={deliveryAck}
                      onChange={(e) => setDeliveryAck(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                      required
                    />
                  </div>

                  {deliveryError && (
                    <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{deliveryError}</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex justify-end">
                    <button
                      onClick={handleCompleteDelivery}
                      disabled={
                        submitting ||
                        (balanceCollectedAmount.trim() !== '' &&
                          (!Number.isFinite(Number(balanceCollectedAmount)) ||
                            Number(balanceCollectedAmount) < 0 ||
                            Number(balanceCollectedAmount) >
                              (Number(selectedOrder.totalAmount || 0) > 0
                                ? Math.max(0, Number(selectedOrder.totalAmount) - Number(selectedOrder.advancePaid || 0))
                                : 0) +
                                0.01))
                      }
                      className="inline-flex items-center px-6 py-3 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                    >
                      {submitting ? 'Registering POD...' : 'Complete Final Delivery & Issue POD'}{' '}
                      <CheckCircle2 className="w-3.5 h-3.5 ml-1.5 text-emerald-400" />
                    </button>
                  </div>
                </div>
                  </>
                )}
              </div>
            )}

            {/* ========================================================
                STAGE 5: DELIVERY COMPLETED
            ======================================================== */}
            {selectedOrder.status === 'DELIVERY_COMPLETED' && (currentStage === 5 || !activeStageTab) && (
              <div className="card-clean p-8 text-center space-y-5 rounded-md bg-white border border-emerald-200">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-lg">
                    Delivery Handover Successfully Completed!
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                    Order <strong>{selectedOrder.orderId}</strong> has been safely delivered and confirmed. The digital provenance passport is active and accessible to customer and admin.
                  </p>
                </div>

                <div className="pt-2 flex flex-wrap justify-center gap-3">
                  <Link
                    href={publicRecordUrl || `/records/${selectedOrder.orderId}`}
                    target="_blank"
                    className="inline-flex items-center px-4 py-2.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition"
                    title="View full customer record with pickup report, vet certificate, and delivery proof"
                  >
                    <QrCode className="w-3.5 h-3.5 mr-1.5 text-emerald-400" /> View Scannable QR Record &rarr;
                  </Link>
                  <Link
                    href={
                      publicRecordUrl?.includes('?t=')
                        ? `/certificate/${selectedOrder.orderId}?t=${encodeURIComponent(publicRecordUrl.split('?t=')[1])}`
                        : `/certificate/${selectedOrder.orderId}`
                    }
                    target="_blank"
                    className="inline-flex items-center px-4 py-2.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 hover:bg-indigo-100 transition"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 mr-1.5" /> Printable Certificate &rarr;
                  </Link>
                </div>
              </div>
            )}

            {/* Stage: Medical Failed View */}
            {selectedOrder.status === 'MEDICAL_FAILED' && currentStage !== 3 && (
              <div className="card-clean p-8 text-center space-y-3 rounded-md bg-rose-50/40 border border-rose-200">
                <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-rose-950 text-base">Veterinary Medical Screening Failed</h3>
                  <p className="text-xs text-rose-700 max-w-lg mx-auto mt-1">
                    Pet failed clinical medical clearance{selectedOrder.medicalRecords?.[0]?.reason ? ` (${selectedOrder.medicalRecords[0].reason})` : ''}. Returned for breeder quarantine; Admin HQ will either request a replacement pet from the breeder or issue a customer refund.
                  </p>
                </div>
              </div>
            )}

            {/* Stage: Inspection Failed View */}
            {selectedOrder.status === 'INSPECTION_FAILED' && (
              <div className="card-clean p-8 text-center space-y-3 rounded-md bg-rose-50/30 border border-rose-100">
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-rose-950 text-base">Pickup Inspection Failed</h3>
                  <p className="text-xs text-rose-700 max-w-md mx-auto mt-1">
                    Animal was rejected during physical screening and retained by vendor. Order has been routed to Admin for pet replacement.
                  </p>
                </div>
              </div>
            )}

            {/* Fallback if status is outside standard 4-stage map */}
            {![
              'VENDOR_ACCEPTED', 'PICKUP_ASSIGNED', 'AGENT_ASSIGNED', 'PET_ASSIGNED',
              'PICKUP_INSPECTION',
              'PICKUP_ACCEPTED', 'MEDICAL_CHECK',
              'READY_FOR_DELIVERY', 'MEDICAL_APPROVED',
              'DELIVERY_COMPLETED',
              'INSPECTION_FAILED', 'MEDICAL_FAILED'
            ].includes(selectedOrder.status) && (
              <div className="card-clean p-8 rounded-md border border-slate-200 text-center space-y-4 bg-white">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                  <Truck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base">Trip Status: {selectedOrder.status}</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                    This order is assigned to your delivery queue. Click below to confirm dispatch and proceed to Stage 2 Kennel Pickup.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAcceptAssignment}
                  disabled={submitting}
                  className="px-6 py-2.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
                >
                  {submitting ? 'Updating...' : 'Accept Assignment & Open Kennel Inspection'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2-Step Confirmation Modal: Medical Check Failure & Quarantine */}
      {isMedicalFailModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={() => setIsMedicalFailModalOpen(false)}
        >
          <div
            className="card-clean max-w-md w-full p-6 space-y-4 rounded-md bg-white border border-rose-200 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 pb-3 border-b border-rose-100">
              <div className="w-10 h-10 rounded-md bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Confirm Medical Failure & Quarantine
                </h3>
                <p className="text-[11px] text-rose-600 font-semibold">
                  Step 2 of 2: High-Severity Protocol Action
                </p>
              </div>
            </div>

            <div className="p-3 bg-rose-50 rounded-md border border-rose-200 text-xs text-rose-950 space-y-1">
              <span className="font-bold block text-rose-900">⚠️ Important Operational Notice:</span>
              <p className="text-[11px] text-rose-800 leading-relaxed">
                Confirming medical failure immediately aborts customer delivery, halts vendor escrow payout, isolates the companion animal in medical quarantine, and flags the incident to Furora HQ Compliance.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Primary Failure Diagnostic Reason *
                </label>
                <select
                  value={medicalFailReason}
                  onChange={(e) => setMedicalFailReason(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-rose-500 cursor-pointer"
                >
                  <option value="Canine Parvovirus (CPV) Positive">Canine Parvovirus (CPV) Positive</option>
                  <option value="Canine Distemper (CDV) Positive">Canine Distemper (CDV) Positive</option>
                  <option value="Canine Coronavirus (CCV) Positive">Canine Coronavirus (CCV) Positive</option>
                  <option value="Severe Respiratory Infection / Pneumonia">Severe Respiratory Infection / Pneumonia</option>
                  <option value="Severe Physical Deformity / Microchip Mismatch">Severe Physical Deformity / Microchip Mismatch</option>
                  <option value="Clinical Unfitness for Doorstep Delivery">Clinical Unfitness for Doorstep Delivery</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Examining Veterinarian Diagnostic Notes *
                </label>
                <textarea
                  rows={2}
                  value={medicalFailNotes}
                  onChange={(e) => setMedicalFailNotes(e.target.value)}
                  placeholder="Enter clinical examination notes, antigen test readings, and vet advice..."
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-rose-500"
                  required
                />
              </div>

              <div className="pt-1 flex items-start gap-2">
                <input
                  type="checkbox"
                  id="confirmMedFail"
                  checked={medicalFailConfirmed}
                  onChange={(e) => setMedicalFailConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-rose-600 focus:border-rose-500 border-slate-300 cursor-pointer"
                />
                <label htmlFor="confirmMedFail" className="text-[11px] font-semibold text-slate-700 cursor-pointer leading-snug">
                  I confirm that the examining veterinarian has physically evaluated this pet and verified it is unfit for delivery.
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setIsMedicalFailModalOpen(false);
                  setMedicalFailConfirmed(false);
                }}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-md text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel (Return)
              </button>
              <button
                type="button"
                disabled={submitting || !medicalFailConfirmed || !medicalFailNotes.trim()}
                onClick={() => handleMedicalClearance('FAILED', `${medicalFailReason}: ${medicalFailNotes}`)}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-md text-xs font-bold transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {submitting ? 'Recording Quarantine...' : 'Confirm Quarantine & Fail Check'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgentOrderWorkflowPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
        </div>
      }
    >
      <AgentOrderWorkflowContent />
    </Suspense>
  );
}
