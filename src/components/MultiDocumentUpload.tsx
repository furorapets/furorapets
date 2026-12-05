'use client';

import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  ExternalLink,
  X,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { compressImageClientSide } from '@/lib/client-image-compressor';

export interface UploadedDocItem {
  id: string;
  name: string;
  category?: string;
  url: string;
  fileSize?: number;
  uploadedAt?: string;
}

interface MultiDocumentUploadProps {
  label?: string;
  description?: string;
  documents: UploadedDocItem[];
  onChange: (docs: UploadedDocItem[]) => void;
  folder?: string;
  categories?: string[];
  defaultCategory?: string;
  disabled?: boolean;
  accept?: string;
}

export default function MultiDocumentUpload({
  label = 'Upload Multiple Documents',
  description = 'Select or drag and drop multiple PDFs or images at once.',
  documents,
  onChange,
  folder = 'compliance',
  categories = [
    'Registration Certificate',
    'Doctor Qualification / VCI',
    'Hospital Establishment License',
    'Diagnostic / Lab Accreditation',
    'Healthcare MoU / Contract',
    'Other Supporting Document',
  ],
  defaultCategory,
  disabled = false,
  accept = '.pdf,.jpg,.jpeg,.png,.webp',
}: MultiDocumentUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const uploadSingleFile = async (file: File): Promise<UploadedDocItem> => {
    if (file.size > 20 * 1024 * 1024) {
      throw new Error(`"${file.name}" exceeds the 20MB file limit.`);
    }

    let uploadFile = file;
    if (file.type.startsWith('image/')) {
      try {
        uploadFile = await compressImageClientSide(file);
      } catch {
        // Fallback to original file if compression fails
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
      throw new Error(data.error || `Failed to upload ${file.name}`);
    }

    return {
      id: `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      category: defaultCategory || categories[0] || 'Document',
      url: data.url,
      fileSize: data.fileSize || file.size,
      uploadedAt: new Date().toISOString(),
    };
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || disabled) return;
    setIsUploading(true);
    setErrorMsg('');

    const added: UploadedDocItem[] = [];
    const total = files.length;

    try {
      for (let i = 0; i < total; i++) {
        setUploadProgressText(`Uploading ${i + 1} of ${total}: ${files[i].name}...`);
        const docItem = await uploadSingleFile(files[i]);
        added.push(docItem);
      }
      onChange([...documents, ...added]);
    } catch (err: any) {
      setErrorMsg(err.message || 'Upload failed.');
      if (added.length > 0) {
        onChange([...documents, ...added]);
      }
    } finally {
      setIsUploading(false);
      setUploadProgressText('');
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleReplaceFile = async (file: File | null) => {
    if (!file || replacingIndex === null || disabled) return;
    setIsUploading(true);
    setErrorMsg('');
    setUploadProgressText(`Replacing document with ${file.name}...`);

    try {
      const uploaded = await uploadSingleFile(file);
      const next = [...documents];
      const existing = next[replacingIndex];
      next[replacingIndex] = {
        ...uploaded,
        id: existing?.id || uploaded.id,
        category: existing?.category || uploaded.category,
      };
      onChange(next);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to replace file.');
    } finally {
      setIsUploading(false);
      setUploadProgressText('');
      setReplacingIndex(null);
      if (replaceInputRef.current) replaceInputRef.current.value = '';
    }
  };

  const updateDocField = (idx: number, patch: Partial<UploadedDocItem>) => {
    const next = [...documents];
    next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };

  const removeDoc = (idx: number) => {
    onChange(documents.filter((_, i) => i !== idx));
  };

  const formatSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
            {label} ({documents.length})
          </label>
          {description && <p className="text-[10px] text-slate-400 mt-0.5">{description}</p>}
        </div>
        <button
          type="button"
          disabled={isUploading || disabled}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold transition shadow-2xs cursor-pointer disabled:opacity-50 shrink-0"
        >
          <Plus className="w-3 h-3" />
          <span>Add Files</span>
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      <input
        ref={replaceInputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleReplaceFile(e.target.files[0]);
          }
        }}
      />

      {/* Dropzone */}
      <div
        onClick={() => !isUploading && !disabled && inputRef.current?.click()}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!isUploading && !disabled) handleFilesSelected(e.dataTransfer.files);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        className={`p-3.5 rounded-2xl border-2 border-dashed text-center transition cursor-pointer ${
          isDragging
            ? 'border-teal-600 bg-teal-50/70'
            : 'border-slate-200 bg-slate-50/50 hover:border-slate-400 hover:bg-slate-50'
        } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
      >
        {isUploading ? (
          <div className="flex items-center justify-center gap-2 py-1 text-slate-700 font-semibold">
            <div className="w-4 h-4 rounded-full border-2 border-slate-900 border-t-transparent animate-spin" />
            <span>{uploadProgressText || 'Uploading documents...'}</span>
          </div>
        ) : (
          <div className="space-y-1">
            <Upload className="w-4 h-4 text-slate-500 mx-auto" />
            <p className="text-[11px] font-bold text-slate-700">
              Click to select multiple files or drag &amp; drop here
            </p>
            <p className="text-[10px] text-slate-400">
              PDF, JPG, PNG, WEBP up to 20MB each • Stored securely on Cloudflare R2
            </p>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Uploaded Documents List */}
      {documents.length > 0 && (
        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
          {documents.map((doc, idx) => (
            <div
              key={doc.id || `${doc.url}-${idx}`}
              className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    <FileText className="w-3.5 h-3.5" />
                  </div>
                  <input
                    type="text"
                    value={doc.name}
                    onChange={(e) => updateDocField(idx, { name: e.target.value })}
                    placeholder="Document title"
                    disabled={disabled}
                    className="w-full text-[11px] font-bold text-slate-800 bg-slate-50/70 border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition"
                    title="Open document"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>View</span>
                  </a>
                  <button
                    type="button"
                    disabled={disabled || isUploading}
                    onClick={() => {
                      setReplacingIndex(idx);
                      replaceInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition cursor-pointer"
                    title="Replace uploaded file"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Replace</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => removeDoc(idx)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    title="Remove document"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pl-9 text-[10px]">
                {categories.length > 0 && (
                  <select
                    value={doc.category || categories[0]}
                    onChange={(e) => updateDocField(idx, { category: e.target.value })}
                    disabled={disabled}
                    className="border border-slate-200 rounded-lg px-2 py-0.5 text-[10px] font-semibold text-slate-700 bg-slate-50 focus:outline-none"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex items-center gap-2 text-slate-400">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-2.5 h-2.5" /> Uploaded
                  </span>
                  {doc.fileSize ? <span>• {formatSize(doc.fileSize)}</span> : null}
                  {doc.uploadedAt ? (
                    <span>• {new Date(doc.uploadedAt).toLocaleDateString('en-IN')}</span>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
