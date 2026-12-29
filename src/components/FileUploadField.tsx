'use client';

import React, { useState, useRef, useEffect } from 'react';
import { compressImageClientSide } from '@/lib/client-image-compressor';
import {
  Upload,
  FileText,
  CheckCircle2,
  X,
  ExternalLink,
  AlertCircle,
  AlertTriangle,
  FileCheck,
  Sparkles,
} from 'lucide-react';

export interface FileUploadFieldProps {
  label: string;
  badge?: string;
  badgeColor?: string;
  description?: string;
  value: string; // The uploaded file URL
  fileName?: string;
  onChange: (url: string, fileName?: string) => void;
  required?: boolean;
  sampleUrl?: string;
  sampleName?: string;
  folder?: string;
  complianceStatus?: 'APPROVED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW' | 'NONE';
  complianceFeedback?: string;
  readOnly?: boolean;
  lockedBadgeLabel?: string;
  compact?: boolean;
}

export default function FileUploadField({
  label,
  badge,
  badgeColor = 'bg-slate-100 text-slate-700',
  description,
  value,
  fileName,
  onChange,
  required = true,
  sampleUrl = '',
  sampleName = 'Sample-Document.pdf',
  folder = 'compliance',
  complianceStatus = 'NONE',
  complianceFeedback,
  readOnly = false,
  lockedBadgeLabel,
  compact = false,
}: FileUploadFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [currentFileName, setCurrentFileName] = useState(
    fileName || (value ? value.split('/').pop() || 'Document.pdf' : '')
  );

  useEffect(() => {
    if (fileName) {
      setCurrentFileName(fileName);
    } else if (value) {
      setCurrentFileName(value.split('/').pop() || 'Document.pdf');
    } else {
      setCurrentFileName('');
    }
  }, [fileName, value]);

  const handleFileChange = async (file: File) => {
    if (!file) return;

    // Check size limit: 15MB
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('File size exceeds 15MB limit. Please upload a smaller file.');
      return;
    }

    setIsUploading(true);
    setUploadError('');

    try {
      // 1. Client-side pre-compression for raster images
      let uploadFile = file;
      if (file.type.startsWith('image/')) {
        try {
          uploadFile = await compressImageClientSide(file);
        } catch (compErr) {
          console.warn('Client-side compression fallback:', compErr);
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
      setUploadError(err.message || 'Error uploading file. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (readOnly) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('', '');
    setCurrentFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUseSample = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(sampleUrl, sampleName);
    setCurrentFileName(sampleName);
  };

  return (
    <div className="space-y-1.5 text-xs select-none">
      <div className="flex items-center justify-between">
        <label className="font-bold text-slate-800 text-[11px] flex items-center gap-1.5">
          <span>{label}</span>
          {required && <span className="text-rose-500">*</span>}
        </label>
        <div className="flex items-center gap-1.5">
          {complianceStatus === 'NEEDS_UPDATE' ? (
            <span className="px-2 py-0.5 rounded text-[9px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
              <AlertTriangle className="w-2.5 h-2.5 text-amber-600" /> Action Required: Re-upload
            </span>
          ) : complianceStatus === 'PENDING_REVIEW' ? (
            <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
              <AlertCircle className="w-2.5 h-2.5 text-amber-600" /> Pending Admin Review
            </span>
          ) : readOnly && value ? (
            <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> {lockedBadgeLabel || 'Approved · Locked'}
            </span>
          ) : complianceStatus === 'APPROVED' ? (
            <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> Verified by Admin
            </span>
          ) : (badge ?? (required ? 'Required' : 'Optional')) ? (
            <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${badgeColor}`}>
              {badge ?? (required ? 'Required' : 'Optional')}
            </span>
          ) : null}
        </div>
      </div>

      {description && <p className="text-[10px] text-slate-400">{description}</p>}

      {/* Admin Specific Feedback Callout */}
      {complianceStatus === 'NEEDS_UPDATE' && complianceFeedback && (
        <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <span className="font-extrabold text-[11px] text-amber-900 block">Admin Document Feedback:</span>
            <p className="text-[11px] font-medium text-amber-800 italic mt-0.5">&ldquo;{complianceFeedback}&rdquo;</p>
          </div>
        </div>
      )}

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFileChange(e.target.files[0]);
          }
        }}
      />

      {/* State 1: Already Uploaded File Card */}
      {value && !isUploading ? (
        <div
          className={`${compact ? 'p-2' : 'p-2.5'} rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition ${
            complianceStatus === 'NEEDS_UPDATE'
              ? 'border-amber-300 bg-amber-50/40 border-amber-200'
              : compact
              ? 'border-slate-200 bg-white'
              : 'border-emerald-200 bg-emerald-50/50'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div
              className={`${compact ? 'w-7 h-7' : 'w-8 h-8'} rounded flex items-center justify-center flex-shrink-0 ${
                complianceStatus === 'NEEDS_UPDATE'
                  ? 'bg-amber-100 text-amber-700'
                  : compact
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {complianceStatus === 'NEEDS_UPDATE' ? (
                <AlertTriangle className={compact ? 'w-3.5 h-3.5 stroke-[2.25]' : 'w-4 h-4 stroke-[2.5]'} />
              ) : (
                <FileCheck className={compact ? 'w-3.5 h-3.5 stroke-[2.25]' : 'w-4 h-4 stroke-[2.5]'} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className={`${compact ? 'font-semibold text-[11px]' : 'font-bold text-xs'} text-slate-900 truncate`}>
                {currentFileName || 'Uploaded Document'}
              </p>
              {!compact && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  {complianceStatus === 'NEEDS_UPDATE' ? (
                    <span className="text-[10px] text-amber-800 font-bold flex items-center gap-1 truncate">
                      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" /> Revision Needed
                    </span>
                  ) : complianceStatus === 'PENDING_REVIEW' ? (
                    <span className="text-[10px] text-amber-800 font-semibold flex items-center gap-1 truncate">
                      <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" /> Awaiting manual Admin review
                    </span>
                  ) : readOnly ? (
                    <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 truncate">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" /> Locked until expiry or Admin flag
                    </span>
                  ) : (
                    <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 truncate">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" /> Document Uploaded
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className={`flex items-center ${compact ? 'gap-1' : 'gap-1.5'} flex-shrink-0 self-end sm:self-center`}>
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1 ${compact ? 'px-2 font-semibold' : 'px-2.5 font-bold'} py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[10px] transition`}
            >
              {compact && <ExternalLink className="w-3 h-3 opacity-60" />}
              <span>View</span>
              {!compact && <ExternalLink className="w-3 h-3 opacity-60" />}
            </a>
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`${compact ? 'px-2 font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80' : 'px-2.5 font-bold bg-amber-600 hover:bg-amber-700 text-white'} py-1 rounded text-[10px] transition flex items-center gap-1 cursor-pointer`}
                  title="Replace document with revised file"
                >
                  <Upload className="w-3 h-3" />
                  <span>Replace</span>
                </button>
                <button
                  type="button"
                  onClick={handleRemove}
                  className={`${compact ? 'w-6 h-6' : 'w-7 h-7'} rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition cursor-pointer`}
                  title="Remove document"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      ) : isUploading ? (
        /* State 2: Uploading Progress */
        <div className={`${compact ? 'p-2.5 space-y-1.5 border' : 'p-4 space-y-2 border'} rounded-md border-dashed border-slate-300 bg-slate-50/80 text-center`}>
          <div className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} rounded-full border-2 border-slate-900 border-t-transparent animate-spin mx-auto`}></div>
          <p className="text-[11px] font-semibold text-slate-700">Uploading and securing document...</p>
        </div>
      ) : (
        /* State 3: Upload Dropzone */
        <div
          onClick={() => {
            if (!readOnly) fileInputRef.current?.click();
          }}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`${compact ? 'px-3 py-2.5 border space-y-0.5' : 'p-4 border-2 space-y-1.5'} rounded-md border-dashed transition text-center ${
            readOnly
              ? 'border-slate-200 bg-slate-50/70 opacity-60 cursor-not-allowed'
              : isDragging
              ? 'border-slate-900 bg-slate-100/80 cursor-pointer'
              : compact
              ? 'border-slate-300 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-400 cursor-pointer'
              : 'border-slate-200/90 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-400 cursor-pointer'
          }`}
        >
          <div className={`${compact ? 'w-6 h-6' : 'w-8 h-8'} rounded-md bg-white border border-slate-200 text-slate-600 flex items-center justify-center mx-auto`}>
            <Upload className={compact ? 'w-3 h-3 text-slate-600' : 'w-4 h-4 text-slate-700'} />
          </div>
          {compact ? (
            <>
              <div>
                <span className="font-semibold text-slate-800 text-[11px]">Browse or drop file</span>
              </div>
              <p className="text-[10px] text-slate-400">PDF, JPG, PNG, WEBP · Max 15MB</p>
            </>
          ) : (
            <>
              <div>
                <span className="font-extrabold text-slate-900 text-xs">Click to browse file</span>{' '}
                <span className="text-slate-500 font-normal text-xs">or drag and drop</span>
              </div>
              <p className="text-[10px] text-slate-400">PDF, JPG, PNG or WEBP (Max 15MB)</p>
            </>
          )}
        </div>
      )}

      {uploadError && (
        <div className="text-[11px] text-rose-600 flex items-center gap-1 pt-0.5">
          <AlertCircle className="w-3 h-3 flex-shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}
    </div>
  );
}
