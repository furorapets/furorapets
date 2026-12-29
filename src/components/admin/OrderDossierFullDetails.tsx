'use client';

import React, { useMemo, useState } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import {
  Store,
  Truck,
  Stethoscope,
  CheckCircle2,
  DollarSign,
  FileText,
  ExternalLink,
  MapPin,
  Copy,
  Check,
  FolderOpen,
  ArrowRight,
  User,
} from 'lucide-react';

interface DocItem {
  label: string;
  url: string;
  meta?: string;
}

function getChronologicalRecords(records: any[] | undefined): any[] {
  if (!Array.isArray(records)) return [];
  return [...records].sort((a, b) => {
    const tA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
    return tA - tB;
  });
}

function formatTitleCase(value: unknown, fallback = '—'): string {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export type DocCategoryKey =
  | 'breeder'
  | 'pet'
  | 'pickup'
  | 'medical'
  | 'delivery'
  | 'payout'
  | 'vault';

export const DOC_CATEGORY_META: Array<{ key: DocCategoryKey; label: string }> = [
  { key: 'breeder', label: 'Breeder Docs' },
  { key: 'pet', label: 'Pet & Pedigree' },
  { key: 'pickup', label: 'Agent & Pickup' },
  { key: 'medical', label: 'Clinic & Medical' },
  { key: 'delivery', label: 'Delivery & POD' },
  { key: 'payout', label: 'Payment Proof' },
  { key: 'vault', label: 'Vault / Customer' },
];

export interface CollectedDocItem extends DocItem {
  category: DocCategoryKey;
  categoryLabel: string;
  isImage: boolean;
  isVideo: boolean;
  isPdf: boolean;
}

function safeParseList(val: any): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return val.startsWith('http') || val.startsWith('/') ? [val] : [];
    }
  }
  return [];
}

function normalizeDocItems(rawList: any, fallbackPrefix: string): DocItem[] {
  const arr = safeParseList(rawList);
  const out: DocItem[] = [];
  arr.forEach((item, idx) => {
    if (typeof item === 'string' && item.trim()) {
      out.push({ label: `${fallbackPrefix} ${arr.length > 1 ? `#${idx + 1}` : ''}`.trim(), url: item.trim() });
    } else if (item && typeof item === 'object') {
      const url = String(item.url || item.fileUrl || '').trim();
      if (!url) return;
      const label = String(item.name || item.title || item.label || item.fileName || `${fallbackPrefix} #${idx + 1}`).trim();
      const meta = item.uploadedAt
        ? new Date(item.uploadedAt).toLocaleDateString('en-IN')
        : item.type
        ? formatTitleCase(item.type)
        : undefined;
      out.push({ label, url, meta });
    }
  });
  return out;
}

function isImageUrl(url: string): boolean {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  return /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(clean);
}

function isVideoUrl(url: string): boolean {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  return /\.(mp4|webm|mov|m4v)$/.test(clean);
}

function isPdfUrl(url: string): boolean {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  return /\.pdf$/.test(clean);
}

function collectOrderDocumentsByCategory(order: any): Record<DocCategoryKey, DocItem[]> {
  const breeder: DocItem[] = [];
  if (order.vendor) {
    if (order.vendor.kennelRegDoc) breeder.push({ label: 'AWBI Registration Certificate', url: order.vendor.kennelRegDoc });
    if (order.vendor.govIdDoc) breeder.push({ label: 'Breeder Government ID', url: order.vendor.govIdDoc });
    if (order.vendor.tradeLicenseDoc) breeder.push({ label: 'Municipal / Trade License', url: order.vendor.tradeLicenseDoc });
    if (order.vendor.vetAffiliationDoc) breeder.push({ label: 'Vet Doctor Affiliation Certificate', url: order.vendor.vetAffiliationDoc });
    if (order.vendor.bankDetailsDoc) breeder.push({ label: 'Bank Passbook / Cancelled Cheque', url: order.vendor.bankDetailsDoc });
    breeder.push(...normalizeDocItems(order.vendor.otherDocs, 'Additional Compliance Doc'));
    breeder.push(...normalizeDocItems(order.vendor.staffDocs, 'Breeder Admin Doc'));
  }

  const pet: DocItem[] = [];
  if (order.pet) {
    safeParseList(order.pet.photos).forEach((u, i) => {
      if (u) pet.push({ label: `Pet Photo #${i + 1}`, url: String(u) });
    });
    safeParseList(order.pet.videos).forEach((u, i) => {
      if (u) pet.push({ label: `Pet Video #${i + 1}`, url: String(u) });
    });
    if (order.pet.fatherPhoto) pet.push({ label: 'Sire (Father) Photo', url: order.pet.fatherPhoto });
    if (order.pet.fatherVideo) pet.push({ label: 'Sire (Father) Video', url: order.pet.fatherVideo });
    pet.push(...normalizeDocItems(order.pet.fatherDocs, 'Sire Document'));
    if (order.pet.motherPhoto) pet.push({ label: 'Dam (Mother) Photo', url: order.pet.motherPhoto });
    if (order.pet.motherVideo) pet.push({ label: 'Dam (Mother) Video', url: order.pet.motherVideo });
    pet.push(...normalizeDocItems(order.pet.motherDocs, 'Dam Document'));
    pet.push(...normalizeDocItems(order.pet.kciDocuments, 'KCI Registration Doc'));
  }

  const pickup: DocItem[] = [];
  if (order.agent) {
    if (order.agent.govIdDoc) pickup.push({ label: 'Agent Government ID', url: order.agent.govIdDoc });
    pickup.push(...normalizeDocItems(order.agent.staffDocs, 'Agent Compliance / Staff Doc'));
  }
  if (order.petPhotoAtPickup) {
    pickup.push({ label: 'Kennel Pickup Photo Evidence', url: order.petPhotoAtPickup });
  }
  getChronologicalRecords(order.inspections).forEach((insp: any, iIdx: number) => {
    const photos = safeParseList(insp.photos);
    photos.forEach((p, pIdx) => {
      const url = typeof p === 'string' ? p : p?.url;
      if (url && url !== order.petPhotoAtPickup) {
        pickup.push({
          label: `Inspection #${iIdx + 1} Photo #${pIdx + 1}`,
          url,
          meta: `${insp.result === 'ACCEPT' ? 'Accepted' : 'Failed'} · ${formatDate(insp.timestamp)}`,
        });
      }
    });
    if (insp.video) {
      pickup.push({
        label: `Inspection #${iIdx + 1} Video`,
        url: insp.video,
        meta: formatDate(insp.timestamp),
      });
    }
  });

  const medical: DocItem[] = [...normalizeDocItems(order.clinic?.documents, 'Clinic Compliance Doc')];
  if (order.medicalCertUrl) {
    medical.push({ label: 'Signed Vet Health Fitness Certificate', url: order.medicalCertUrl });
  }
  getChronologicalRecords(order.medicalRecords).forEach((m: any, mIdx: number) => {
    normalizeDocItems(m.proofDocs, `Medical Record #${mIdx + 1} Proof`).forEach((d) => {
      if (d.url !== order.medicalCertUrl) {
        medical.push({ ...d, meta: `${m.result === 'APPROVED' ? 'Approved' : 'Failed'} · ${formatDate(m.timestamp)}` });
      }
    });
  });

  const delivery: DocItem[] = [];
  if (order.deliveryRecord) {
    if (order.deliveryRecord.photo) delivery.push({ label: 'Handover Photo (POD)', url: order.deliveryRecord.photo });
    if (order.deliveryRecord.photoWithCustomer) delivery.push({ label: 'Photo with Customer', url: order.deliveryRecord.photoWithCustomer });
    if (order.deliveryRecord.video) delivery.push({ label: 'Delivery Handover Video', url: order.deliveryRecord.video });
    if (order.deliveryRecord.signedDeliveryReport) delivery.push({ label: 'Signed Customer Delivery Document', url: order.deliveryRecord.signedDeliveryReport });
  }
  if (order.refundProofUrl) {
    delivery.push({ label: 'Customer Refund Payment Proof', url: order.refundProofUrl });
  }
  (order.documents || [])
    .filter((d: any) => d.type === 'BALANCE_PAYMENT_PROOF' || d.type === 'DELIVERY_EXTRA_DOCUMENT')
    .forEach((d: any) => {
      delivery.push({
        label: d.fileName || (d.type === 'BALANCE_PAYMENT_PROOF' ? 'Balance Payment Proof' : 'Additional Handover Document'),
        url: d.fileUrl,
        meta: d.uploadedAt ? formatDate(d.uploadedAt) : undefined,
      });
    });

  const payout: DocItem[] = [];
  if (order.vendorPayoutProofUrl) {
    payout.push({
      label: 'Breeder Payout Payment Proof',
      url: order.vendorPayoutProofUrl,
      meta: order.vendorPayoutRef ? `UTR: ${order.vendorPayoutRef}` : undefined,
    });
  }

  const vault: DocItem[] = [
    ...normalizeDocItems(order.customer?.staffDocs, 'Customer Account Doc'),
    ...(order.documents || []).map((d: any) => ({
      label: d.fileName || formatTitleCase(d.type, 'Order Document'),
      url: d.fileUrl,
      meta: `${formatTitleCase(d.type, 'Document')} · ${formatTitleCase(d.visibility, 'Internal')}${d.uploadedBy?.name ? ` · by ${d.uploadedBy.name}` : ''}`,
    })),
  ];

  return { breeder, pet, pickup, medical, delivery, payout, vault };
}

export function collectOrderDocumentsFlat(
  order: any,
  allowedCategories?: DocCategoryKey[]
): CollectedDocItem[] {
  const byCat = collectOrderDocumentsByCategory(order);
  const allowedSet = allowedCategories ? new Set(allowedCategories) : null;
  const seenUrls = new Set<string>();
  const flat: CollectedDocItem[] = [];
  for (const { key, label: categoryLabel } of DOC_CATEGORY_META) {
    if (allowedSet && !allowedSet.has(key)) continue;
    for (const item of byCat[key]) {
      const cleanUrl = String(item.url || '').trim();
      if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);
      flat.push({
        ...item,
        url: cleanUrl,
        category: key,
        categoryLabel,
        isImage: isImageUrl(cleanUrl),
        isVideo: isVideoUrl(cleanUrl),
        isPdf: isPdfUrl(cleanUrl),
      });
    }
  }
  return flat;
}

export { countAllOrderDocuments, formatDate, isImageUrl, isVideoUrl, isPdfUrl };

function formatDate(d: any, withTime = false): string {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return withTime
    ? dt.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      }) + ' IST'
    : dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      });
}

function countAllOrderDocuments(order: any): number {
  const seen = new Set<string>();
  const add = (url: any) => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (clean) seen.add(clean);
  };
  if (order.vendor) {
    add(order.vendor.kennelRegDoc);
    add(order.vendor.govIdDoc);
    add(order.vendor.tradeLicenseDoc);
    add(order.vendor.vetAffiliationDoc);
    add(order.vendor.bankDetailsDoc);
    normalizeDocItems(order.vendor.otherDocs, 'Doc').forEach((d) => add(d.url));
    normalizeDocItems(order.vendor.staffDocs, 'Staff Doc').forEach((d) => add(d.url));
  }
  if (order.agent) {
    add(order.agent.govIdDoc);
    normalizeDocItems(order.agent.staffDocs, 'Staff Doc').forEach((d) => add(d.url));
  }
  if (order.customer) {
    normalizeDocItems(order.customer.staffDocs, 'Customer Doc').forEach((d) => add(d.url));
  }
  if (order.clinic) {
    normalizeDocItems(order.clinic.documents, 'Clinic Doc').forEach((d) => add(d.url));
  }
  if (order.pet) {
    safeParseList(order.pet.photos).forEach(add);
    safeParseList(order.pet.videos).forEach(add);
    add(order.pet.fatherPhoto);
    add(order.pet.fatherVideo);
    normalizeDocItems(order.pet.fatherDocs, 'Sire Doc').forEach((d) => add(d.url));
    add(order.pet.motherPhoto);
    add(order.pet.motherVideo);
    normalizeDocItems(order.pet.motherDocs, 'Dam Doc').forEach((d) => add(d.url));
    normalizeDocItems(order.pet.kciDocuments, 'KCI Doc').forEach((d) => add(d.url));
  }
  add(order.petPhotoAtPickup);
  (order.inspections || []).forEach((insp: any) => {
    safeParseList(insp.photos).forEach((p) => add(typeof p === 'string' ? p : p?.url));
    add(insp.video);
  });
  add(order.medicalCertUrl);
  (order.medicalRecords || []).forEach((m: any) => {
    normalizeDocItems(m.proofDocs, 'Medical Proof').forEach((d) => add(d.url));
  });
  if (order.deliveryRecord) {
    add(order.deliveryRecord.photo);
    add(order.deliveryRecord.photoWithCustomer);
    add(order.deliveryRecord.video);
    add(order.deliveryRecord.signedDeliveryReport);
  }
  add(order.vendorPayoutProofUrl);
  add(order.refundProofUrl);
  (order.documents || []).forEach((d: any) => add(d?.fileUrl));
  return seen.size;
}

function DocGallery({
  title,
  items,
  embedImages = true,
  printMode = false,
}: {
  title: string;
  items: DocItem[];
  embedImages?: boolean;
  printMode?: boolean;
}) {
  if (!items.length) return null;
  return (
    <div className="pt-2 border-t border-slate-200/70 space-y-1.5 break-inside-avoid">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
        {title} ({items.length})
      </span>
      <div className={`grid gap-1.5 ${printMode ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {items.map((doc, idx) => {
          const isImg = isImageUrl(doc.url);
          const isVid = isVideoUrl(doc.url);
          return (
            <a
              key={`${doc.url}-${idx}`}
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 p-2 rounded-md bg-white border border-slate-200 hover:border-slate-300 text-slate-800 transition break-inside-avoid"
            >
              {embedImages && isImg ? (
                <img
                  src={doc.url}
                  alt={doc.label}
                  className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0 bg-slate-50"
                />
              ) : (
                <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-slate-900 break-words leading-snug">
                  {doc.label}
                </div>
                <div className="text-[10px] text-slate-500">
                  {doc.meta ? `${doc.meta} · ` : ''}
                  {isVid ? 'Video' : isImg ? 'Image' : 'PDF / Doc'}
                </div>
                {printMode && (
                  <div className="text-[8px] font-mono text-slate-400 break-all leading-tight mt-0.5 line-clamp-1">
                    {doc.url}
                  </div>
                )}
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 print:hidden" />
            </a>
          );
        })}
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 last:border-b-0">
      <span className="text-[11px] text-slate-500 shrink-0">{label}</span>
      <span className={`text-[11px] text-slate-900 text-right break-words min-w-0 ${mono ? 'font-mono font-medium' : 'font-medium'}`}>
        {value}
      </span>
    </div>
  );
}

type DossierTab = 'summary' | 'custody' | 'documents' | 'payments' | 'activity';

export interface OrderDossierFullDetailsProps {
  order: any;
  printMode?: boolean;
  includeAuditTimeline?: boolean;
  embedImages?: boolean;
  selectedDocCategories?: DocCategoryKey[];
  copiedBankField?: string | null;
  onCopy?: (value: string, key: string) => void;
  onEditClinic?: (order: any) => void;
  onOpenQuote?: (order: any) => void;
  onPayBreeder?: (order: any) => void;
}

export default function OrderDossierFullDetails({
  order,
  printMode = false,
  includeAuditTimeline = true,
  embedImages = true,
  selectedDocCategories,
  copiedBankField = null,
  onCopy,
  onEditClinic,
  onOpenQuote,
  onPayBreeder,
}: OrderDossierFullDetailsProps) {
  const [activeTab, setActiveTab] = useState<DossierTab>('summary');
  const [docFilter, setDocFilter] = useState<'ALL' | DocCategoryKey>('ALL');

  const allDocsFlat = useMemo(
    () => collectOrderDocumentsFlat(order, selectedDocCategories),
    [order, selectedDocCategories]
  );

  const docsByCategory = useMemo(() => collectOrderDocumentsByCategory(order), [order]);
  const allowCat = (key: DocCategoryKey) => !selectedDocCategories || selectedDocCategories.includes(key);

  const vendorDocs = allowCat('breeder') ? docsByCategory.breeder : [];
  const petDocs = allowCat('pet') ? docsByCategory.pet : [];
  const agentDocs: DocItem[] = [];
  if (allowCat('pickup') && order.agent) {
    if (order.agent.govIdDoc) agentDocs.push({ label: 'Agent Government ID', url: order.agent.govIdDoc });
    agentDocs.push(...normalizeDocItems(order.agent.staffDocs, 'Agent Compliance / Staff Doc'));
  }
  const inspectionDocs: DocItem[] = [];
  if (allowCat('pickup') && order.petPhotoAtPickup) {
    inspectionDocs.push({ label: 'Kennel Pickup Photo Evidence', url: order.petPhotoAtPickup });
  }
  if (allowCat('pickup')) {
    getChronologicalRecords(order.inspections).forEach((insp: any, iIdx: number) => {
      const photos = safeParseList(insp.photos);
      photos.forEach((p, pIdx) => {
        const url = typeof p === 'string' ? p : p?.url;
        if (url && url !== order.petPhotoAtPickup) {
          inspectionDocs.push({
            label: `Inspection #${iIdx + 1} Photo #${pIdx + 1}`,
            url,
            meta: `${insp.result === 'ACCEPT' ? 'Accepted' : 'Failed'} · ${formatDate(insp.timestamp)}`,
          });
        }
      });
      if (insp.video) {
        inspectionDocs.push({
          label: `Inspection #${iIdx + 1} Video`,
          url: insp.video,
          meta: formatDate(insp.timestamp),
        });
      }
    });
  }
  const clinicDocs: DocItem[] = allowCat('medical')
    ? normalizeDocItems(order.clinic?.documents, 'Clinic Compliance Doc')
    : [];
  const medicalDocs: DocItem[] = [];
  if (allowCat('medical') && order.medicalCertUrl) {
    medicalDocs.push({ label: 'Signed Vet Health Fitness Certificate', url: order.medicalCertUrl });
  }
  if (allowCat('medical')) {
    getChronologicalRecords(order.medicalRecords).forEach((m: any, mIdx: number) => {
      normalizeDocItems(m.proofDocs, `Medical Record #${mIdx + 1} Proof`).forEach((d) => {
        if (d.url !== order.medicalCertUrl) {
          medicalDocs.push({ ...d, meta: `${m.result === 'APPROVED' ? 'Approved' : 'Failed'} · ${formatDate(m.timestamp)}` });
        }
      });
    });
  }
  const customerDocs: DocItem[] = allowCat('vault')
    ? normalizeDocItems(order.customer?.staffDocs, 'Customer Account Doc')
    : [];
  const deliveryDocs: DocItem[] = allowCat('delivery') ? docsByCategory.delivery : [];
  const orderVaultDocs: DocItem[] = allowCat('vault')
    ? (order.documents || []).map((d: any) => ({
        label: d.fileName || formatTitleCase(d.type, 'Order Document'),
        url: d.fileUrl,
        meta: `${formatTitleCase(d.type, 'Document')} · ${formatTitleCase(d.visibility, 'Internal')}${d.uploadedBy?.name ? ` · by ${d.uploadedBy.name}` : ''}`,
      }))
    : [];

  const chronologicalInspections = getChronologicalRecords(order.inspections);
  const chronologicalMedical = getChronologicalRecords(order.medicalRecords);
  const latestInspection =
    chronologicalInspections.length > 0
      ? chronologicalInspections[chronologicalInspections.length - 1]
      : null;

  const totalAmount = Number(order.totalAmount || 0);
  const advancePaid = Number(order.advancePaid || 0);
  const balanceDue = totalAmount > 0 ? Math.max(0, totalAmount - advancePaid) : 0;

  const isPayoutReady =
    order.vendorId &&
    order.vendorPayoutStatus !== 'SETTLED' &&
    order.status !== 'CANCELLED_REFUNDED' &&
    (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ||
      order.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
      order.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT');

  const payoutMeta =
    order.vendorPayoutStatus === 'SETTLED'
      ? { label: 'Settled', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : isPayoutReady
      ? { label: 'Ready for payout', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
      : order.vendorPayoutStatus === 'REFUNDED'
      ? { label: 'Voided / Refunded', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
      : { label: 'In escrow', cls: 'bg-slate-100 text-slate-600 border-slate-200' };

  const routeSteps = [
    {
      step: '1. Origin',
      value: order.vendor?.name || 'Furora Direct HQ',
      done: Boolean(order.vendorAccepted || order.petId || latestInspection),
      icon: Store,
    },
    {
      step: '2. Agent',
      value: order.agent?.name || 'Unassigned',
      done: Boolean(latestInspection?.result === 'ACCEPT'),
      icon: Truck,
    },
    {
      step: '3. Clinic',
      value: order.vetClinicName || order.clinic?.name || 'Unassigned',
      done: ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status),
      icon: Stethoscope,
    },
    {
      step: '4. Customer',
      value: order.customerName || '—',
      done: order.status === 'DELIVERY_COMPLETED',
      icon: User,
    },
  ];

  // =========================================================================
  // PRINT MODE: Keep full stacked printable dossier layout intact
  // =========================================================================
  if (printMode) {
    return (
      <div className="space-y-4 text-[11px]">
        <div className="border-b-2 border-slate-900 pb-2.5 flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Furora Admin HQ · Complete Companion Order Dossier
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 font-mono mt-0.5">
              {order.orderId}
            </h2>
            <p className="text-[10px] text-slate-600">
              Created: {formatDate(order.createdAt, true)} · Updated: {formatDate(order.updatedAt, true)}
              {order.certificate?.certificateId ? ` · Cert: ${order.certificate.certificateId}` : ''}
            </p>
          </div>
          <div className="text-right space-y-1">
            <span className="inline-block px-2 py-0.5 rounded border border-slate-900 text-[10px] font-extrabold text-slate-900">
              {getOrderStatusMeta(String(order.status || '')).label}
            </span>
            <div className="text-[10px] font-semibold text-slate-600">
              {order.category?.name} · {order.breed?.name}
            </div>
            <div className="text-[10px] text-slate-500">
              Total Attached Docs: <strong>{countAllOrderDocuments(order)}</strong>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5">
          {/* 1. Origin */}
          <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="text-[11px] font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              1. Origin: Breeder &amp; Pet
            </div>
            <div>
              <InfoRow label="Kennel / Breeder" value={order.vendor?.name || 'Furora Direct HQ'} />
              {order.vendor?.phone && <InfoRow label="Phone" value={order.vendor.phone} mono />}
              {order.vendor?.email && <InfoRow label="Email" value={order.vendor.email} />}
              {order.vendor?.address && <InfoRow label="Address" value={order.vendor.address} />}
              {order.vendor?.kennelRegNumber && (
                <InfoRow
                  label="AWBI Reg #"
                  value={`${order.vendor.kennelRegNumber}${order.vendor.kennelRegExpiry ? ` (Exp: ${formatDate(order.vendor.kennelRegExpiry)})` : ''}`}
                  mono
                />
              )}
              {order.vendor?.tradeLicenseNumber && (
                <InfoRow label="Municipal Lic #" value={order.vendor.tradeLicenseNumber} mono />
              )}
              {order.vendor?.onboardingStatus && (
                <InfoRow label="Compliance" value={formatTitleCase(order.vendor.onboardingStatus)} />
              )}
              {order.pet && (
                <>
                  <InfoRow label="Pet ID" value={order.pet.petId} mono />
                  <InfoRow label="Sex / Colour" value={`${order.pet.sex || '—'} · ${order.pet.colour || '—'}`} />
                  <InfoRow label="Microchip" value={order.pet.microchipNumber || 'Pending'} mono />
                </>
              )}
            </div>
            <DocGallery title="Breeder Documents" items={vendorDocs} embedImages={embedImages} printMode />
            <DocGallery title="Pet & Pedigree" items={petDocs} embedImages={embedImages} printMode />
          </div>

          {/* 2. Agent & Pickup */}
          <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="text-[11px] font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              2. Agent &amp; Pickup Inspections
            </div>
            <div>
              <InfoRow label="Agent" value={order.agent?.name || 'Unassigned'} />
              {order.agent?.phone && <InfoRow label="Phone" value={order.agent.phone} mono />}
              {order.agent?.assignedHub && <InfoRow label="Hub" value={order.agent.assignedHub} />}
              <InfoRow label="Updated" value={formatDate(order.updatedAt || order.createdAt, true)} />
            </div>
            {chronologicalInspections.map((insp: any, idx: number) => (
              <div key={insp.id || idx} className="p-2 rounded bg-slate-50 border border-slate-200 text-[10px]">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Pickup Inspection #{idx + 1}</span>
                  <span>{insp.result === 'ACCEPT' ? 'Accepted' : 'Failed'}</span>
                </div>
                <div className="text-slate-600">{formatDate(insp.timestamp, true)}</div>
                {insp.notes && <div className="italic text-slate-600">{insp.notes}</div>}
                {insp.failureReason && <div className="text-rose-700 font-semibold">{insp.failureReason}</div>}
              </div>
            ))}
            <DocGallery title="Agent Docs" items={agentDocs} embedImages={embedImages} printMode />
            <DocGallery title="Pickup Evidence" items={inspectionDocs} embedImages={embedImages} printMode />
          </div>

          {/* 3. Clinic & Medical */}
          <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="text-[11px] font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              3. Vet Clinic &amp; Medical
            </div>
            <div>
              <InfoRow label="Clinic" value={order.vetClinicName || order.clinic?.name || 'Unassigned'} />
              <InfoRow label="Doctor" value={order.vetDoctorName || order.clinic?.doctorName || '—'} />
              {order.clinic?.phone && <InfoRow label="Phone" value={order.clinic.phone} mono />}
              {(order.clinicAddress || order.clinic?.address) && (
                <InfoRow label="Address" value={order.clinicAddress || order.clinic?.address} />
              )}
            </div>
            {chronologicalMedical.map((m: any, idx: number) => (
              <div key={m.id || idx} className="p-2 rounded bg-slate-50 border border-slate-200 text-[10px]">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Medical Check #{idx + 1}</span>
                  <span>{m.result === 'APPROVED' ? 'Approved' : 'Failed'}</span>
                </div>
                <div className="text-slate-600">{formatDate(m.timestamp, true)}</div>
                {m.reason && <div className="text-slate-700">{m.reason}</div>}
              </div>
            ))}
            <DocGallery title="Clinic Docs" items={clinicDocs} embedImages={embedImages} printMode />
            <DocGallery title="Medical Proofs" items={medicalDocs} embedImages={embedImages} printMode />
          </div>

          {/* 4. Customer & POD */}
          <div className="p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="text-[11px] font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              4. Customer &amp; Delivery POD
            </div>
            <div>
              <InfoRow label="Customer" value={order.customerName} />
              <InfoRow label="Phone" value={order.customerContact} mono />
              <InfoRow label="Email" value={order.customerEmail || order.customer?.email || 'Not provided'} />
              <InfoRow label="Address" value={order.deliveryAddress} />
              <InfoRow label="Package" value={order.productOrPackage} />
            </div>
            {order.deliveryRecord && (
              <div className="p-2 rounded bg-slate-50 border border-slate-200 text-[10px]">
                <div className="font-bold text-slate-900">
                  Handover: {formatDate(order.deliveryRecord.dateTime, true)}
                </div>
                <div>Recipient ID: {order.deliveryRecord.customerIdCaptured || '—'}</div>
              </div>
            )}
            <DocGallery title="Customer Docs" items={customerDocs} embedImages={embedImages} printMode />
            <DocGallery title="Delivery POD Docs" items={deliveryDocs} embedImages={embedImages} printMode />
          </div>

          {/* 5. Payments & Settlement */}
          <div className="col-span-2 p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="flex justify-between items-center border-b border-slate-100 pb-1.5">
              <span className="text-[11px] font-bold text-slate-900">5. Payment &amp; Breeder Settlement</span>
              <span className="text-[10px] font-semibold text-slate-700">{payoutMeta.label}</span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <InfoRow label="Customer Payment" value={formatTitleCase(order.paymentStatus)} />
                <InfoRow label="Full Amount" value={totalAmount > 0 ? `₹${totalAmount.toLocaleString('en-IN')}` : '—'} mono />
                <InfoRow label="Advance Paid" value={advancePaid > 0 ? `₹${advancePaid.toLocaleString('en-IN')}` : '—'} mono />
                <InfoRow label="Balance Due" value={`₹${balanceDue.toLocaleString('en-IN')}`} mono />
              </div>
              <div>
                <InfoRow label="Breeder Quote" value={order.procurementCost ? `₹${Number(order.procurementCost).toLocaleString('en-IN')}` : 'Pending'} mono />
                <InfoRow label="UTR / Ref" value={order.vendorPayoutRef || '—'} mono />
                <InfoRow label="Bank Account" value={order.vendor?.bankAccountNumber || '—'} mono />
                <InfoRow label="IFSC" value={order.vendor?.bankIfsc || '—'} mono />
              </div>
            </div>
          </div>

          {orderVaultDocs.length > 0 && (
            <div className="col-span-2 p-3.5 rounded-md border border-slate-200 bg-white break-inside-avoid">
              <DocGallery title="6. Attached Order Documents Vault" items={orderVaultDocs} embedImages={embedImages} printMode />
            </div>
          )}

          {includeAuditTimeline && (order.auditLogs || []).length > 0 && (
            <div className="col-span-2 p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
              <div className="text-[11px] font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                Audit Timeline ({order.auditLogs.length})
              </div>
              <table className="w-full text-left text-[10px]">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-1 px-2">Timestamp</th>
                    <th className="py-1 px-2">Event</th>
                    <th className="py-1 px-2">Transition</th>
                    <th className="py-1 px-2">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.auditLogs.map((log: any) => (
                    <tr key={log.id}>
                      <td className="py-1 px-2 font-mono text-slate-500 whitespace-nowrap">{formatDate(log.timestamp, true)}</td>
                      <td className="py-1 px-2 font-semibold text-slate-800">{formatTitleCase(log.action)}</td>
                      <td className="py-1 px-2 text-slate-600">{log.fromState || '—'} → {log.toState || '—'}</td>
                      <td className="py-1 px-2 text-slate-700">{log.user?.name || 'System'} ({formatTitleCase(log.user?.role, 'System')})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // INTERACTIVE MODAL VIEW: Calm, flat 5-tab layout
  // =========================================================================
  const filteredDocs =
    docFilter === 'ALL'
      ? allDocsFlat
      : allDocsFlat.filter((d) => d.category === docFilter);

  const openDocsWithCategory = (cat: 'ALL' | DocCategoryKey) => {
    setDocFilter(cat);
    setActiveTab('documents');
  };

  const tabs: Array<{ key: DossierTab; label: string }> = [
    { key: 'summary', label: 'Summary' },
    { key: 'custody', label: 'Custody & Checks' },
    { key: 'documents', label: `Documents (${allDocsFlat.length})` },
    { key: 'payments', label: 'Payments' },
    ...(includeAuditTimeline && (order.auditLogs || []).length > 0
      ? [{ key: 'activity' as const, label: `Activity (${order.auditLogs.length})` }]
      : []),
  ];

  return (
    <div className="space-y-3.5 text-xs">
      {/* Compact 4-Step Route Strip (clickable to jump to Custody & Checks) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {routeSteps.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.step}
              type="button"
              onClick={() => setActiveTab('custody')}
              className="text-left px-3 py-2 rounded-md bg-white border border-slate-200/80 hover:border-slate-300 transition cursor-pointer min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      s.done ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  />
                  {s.step}
                </span>
                <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
              <div className="text-xs font-bold text-slate-900 truncate mt-0.5" title={s.value}>
                {s.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Clean Underline Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {tabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer -mb-px ${
                active
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SUMMARY (Calm at-a-glance overview) */}
      {activeTab === 'summary' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Order & Pet */}
            <div className="card-clean p-4 space-y-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="text-xs font-bold text-slate-900">Order &amp; Pet</h4>
                {order.pet?.petId && (
                  <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {order.pet.petId}
                  </span>
                )}
              </div>
              <div>
                <InfoRow label="Breed" value={order.breed?.name || order.category?.name || '—'} />
                <InfoRow
                  label="Sex / Colour"
                  value={`${order.pet?.sex || order.preferredGender || 'Any'} · ${order.pet?.colour || order.preferredColour || '—'}`}
                />
                <InfoRow
                  label="Microchip"
                  value={order.pet?.microchipNumber || <span className="text-slate-400">Pending</span>}
                  mono={Boolean(order.pet?.microchipNumber)}
                />
                <InfoRow label="Package" value={order.productOrPackage || '—'} />
                <InfoRow label="Customer" value={order.customerName || '—'} />
                <InfoRow label="Phone" value={order.customerContact || '—'} mono />
                <InfoRow
                  label="Email"
                  value={order.customerEmail || order.customer?.email || <span className="text-slate-400 italic">Not provided</span>}
                />
                <InfoRow label="Delivery Address" value={order.deliveryAddress || '—'} />
                <InfoRow
                  label="Source / Mode"
                  value={`${formatTitleCase(order.orderSource, 'Website')} · ${formatTitleCase(order.paymentMode, 'Full prepaid')}`}
                />
              </div>
              {order.internalNotes && (
                <div className="mt-2 p-2.5 rounded bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950">
                  <span className="font-semibold text-amber-900 block mb-0.5">Internal HQ Notes</span>
                  <span>{order.internalNotes}</span>
                </div>
              )}
            </div>

            {/* Custody & Payment Snapshot */}
            <div className="card-clean p-4 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold text-slate-900">Custody &amp; Payment Snapshot</h4>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {formatDate(order.updatedAt || order.createdAt, true)}
                  </span>
                </div>

                <div>
                  <InfoRow
                    label="Breeder"
                    value={
                      <span className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                        <span>{order.vendor?.name || 'Furora Direct HQ'}</span>
                        {order.vendor?.onboardingStatus && (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            order.vendor.onboardingStatus === 'APPROVED'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}>
                            {formatTitleCase(order.vendor.onboardingStatus)}
                          </span>
                        )}
                      </span>
                    }
                  />
                  <InfoRow
                    label="Pickup Inspection"
                    value={
                      latestInspection ? (
                        <span className="inline-flex items-center gap-1.5 justify-end">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            latestInspection.result === 'ACCEPT'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {latestInspection.result === 'ACCEPT' ? 'Accepted' : 'Failed'}
                          </span>
                          <span className="text-slate-500 text-[10px]">{formatDate(latestInspection.timestamp)}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Pending</span>
                      )
                    }
                  />
                  <InfoRow
                    label="Vet Clinic"
                    value={
                      <span className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                        <span>{order.vetClinicName || order.clinic?.name || 'Unassigned'}</span>
                        {order.status === 'MEDICAL_FAILED' ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            Failed
                          </span>
                        ) : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Cleared
                          </span>
                        ) : null}
                      </span>
                    }
                  />
                  <InfoRow
                    label="Handover POD"
                    value={
                      order.deliveryRecord ? (
                        <span className="text-emerald-700 font-semibold">
                          {order.deliveryOtpVerifiedAt ? 'OTP verified' : formatTitleCase(order.deliveryRecord.status)} · {formatDate(order.deliveryRecord.dateTime)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Not delivered yet</span>
                      )
                    }
                  />
                  <InfoRow
                    label="Customer Payment"
                    value={
                      <span className="inline-flex items-center gap-1.5 justify-end flex-wrap tabular-nums">
                        <span className="font-semibold">{formatTitleCase(order.paymentStatus)}</span>
                        {totalAmount > 0 && <span className="text-slate-500">· ₹{totalAmount.toLocaleString('en-IN')}</span>}
                        {balanceDue > 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            Bal ₹{balanceDue.toLocaleString('en-IN')}
                          </span>
                        )}
                      </span>
                    }
                  />
                  <InfoRow
                    label="Breeder Payout"
                    value={
                      <span className="inline-flex items-center gap-1.5 justify-end flex-wrap tabular-nums">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${payoutMeta.cls}`}>
                          {payoutMeta.label}
                        </span>
                        {order.procurementCost ? (
                          <span className="font-semibold text-slate-900">
                            ₹{Number(order.procurementCost).toLocaleString('en-IN')}
                          </span>
                        ) : null}
                      </span>
                    }
                  />
                </div>
              </div>

              <div className="pt-3 mt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openDocsWithCategory('ALL')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>View all {allDocsFlat.length} documents</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
                {onPayBreeder && isPayoutReady && (
                  <button
                    type="button"
                    onClick={() => onPayBreeder(order)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold transition cursor-pointer"
                  >
                    <DollarSign className="w-3 h-3" />
                    <span>Manage payout</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTODY & CHECKS (Uniform white cards, zero rainbow fills) */}
      {activeTab === 'custody' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Origin & Breeder */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-slate-500" />
                1. Origin &amp; Breeder
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {order.vendor ? 'Breeder Consignment' : 'HQ Stock'}
              </span>
            </div>
            <div>
              <InfoRow label="Kennel / Breeder" value={order.vendor?.name || 'Furora Direct HQ'} />
              {order.vendor?.phone && <InfoRow label="Phone" value={order.vendor.phone} mono />}
              {order.vendor?.email && <InfoRow label="Email" value={order.vendor.email} />}
              {order.vendor?.address && (
                <InfoRow
                  label="Pickup Address"
                  value={
                    <div className="space-y-0.5">
                      <div>{order.vendor.address}</div>
                      {order.vendor.mapUrl && (
                        <a
                          href={order.vendor.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-600 hover:underline"
                        >
                          <MapPin className="w-2.5 h-2.5" /> Open map
                        </a>
                      )}
                      {order.vendor.secondaryAddress && (
                        <div className="text-[10px] text-slate-500">Alt: {order.vendor.secondaryAddress}</div>
                      )}
                    </div>
                  }
                />
              )}
              {order.vendor?.kennelRegNumber && (
                <InfoRow
                  label="AWBI Reg #"
                  value={`${order.vendor.kennelRegNumber}${order.vendor.kennelRegExpiry ? ` (Exp: ${formatDate(order.vendor.kennelRegExpiry)})` : ''}`}
                  mono
                />
              )}
              {order.vendor?.tradeLicenseNumber && (
                <InfoRow
                  label="Municipal Lic #"
                  value={`${order.vendor.tradeLicenseNumber}${order.vendor.tradeLicenseExpiry ? ` (Exp: ${formatDate(order.vendor.tradeLicenseExpiry)})` : ''}`}
                  mono
                />
              )}
              {order.vendor?.onboardingStatus && (
                <InfoRow label="Compliance" value={formatTitleCase(order.vendor.onboardingStatus)} />
              )}
              {order.pet && (
                <>
                  <InfoRow label="DOB" value={formatDate(order.pet.dob)} />
                  <InfoRow label="KCI Registered" value={order.pet.kciRegistered ? 'Yes' : 'No'} />
                  {order.pet.fatherName && <InfoRow label="Sire (Father)" value={order.pet.fatherName} />}
                  {order.pet.motherName && <InfoRow label="Dam (Mother)" value={order.pet.motherName} />}
                  {order.pet.otherDetails && <InfoRow label="Pet Notes" value={order.pet.otherDetails} />}
                  {order.pet.returnConfirmedAt && (
                    <InfoRow
                      label="Returned"
                      value={<span className="text-rose-700 font-semibold">{formatDate(order.pet.returnConfirmedAt, true)}</span>}
                    />
                  )}
                </>
              )}
            </div>
            {(vendorDocs.length > 0 || petDocs.length > 0) && (
              <div className="pt-2 border-t border-slate-100 flex items-center gap-3 text-[11px]">
                {vendorDocs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openDocsWithCategory('breeder')}
                    className="font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Breeder docs ({vendorDocs.length}) →
                  </button>
                )}
                {petDocs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openDocsWithCategory('pet')}
                    className="font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Pet &amp; pedigree ({petDocs.length}) →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Agent & Pickup Inspections */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-slate-500" />
                2. Agent &amp; Pickup Checks
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                order.agent
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}>
                {order.agent ? 'Assigned' : 'Unassigned'}
              </span>
            </div>
            <div>
              <InfoRow label="Agent" value={order.agent?.name || 'Not assigned yet'} />
              {order.agent?.phone && <InfoRow label="Phone" value={order.agent.phone} mono />}
              {order.agent?.email && <InfoRow label="Email" value={order.agent.email} />}
              {order.agent?.assignedHub && <InfoRow label="Assigned Hub" value={order.agent.assignedHub} />}
              {order.agent?.address && <InfoRow label="Address" value={order.agent.address} />}
            </div>

            <div className="space-y-1.5 pt-1">
              {chronologicalInspections.length === 0 ? (
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                  Pickup Check: <strong className="text-slate-700">{order.petPhotoAtPickup ? 'Photo recorded' : 'Pending check'}</strong>
                </div>
              ) : (
                chronologicalInspections.map((insp: any, idx: number) => {
                  const isLatest = idx === chronologicalInspections.length - 1;
                  return (
                    <div key={insp.id || idx} className="p-2.5 rounded bg-slate-50 border border-slate-200 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 text-[11px]">Pickup Inspection #{idx + 1}</span>
                          {isLatest && chronologicalInspections.length > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[9px] font-semibold">
                              Latest
                            </span>
                          )}
                        </div>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          insp.result === 'ACCEPT'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {insp.result === 'ACCEPT' ? 'Accepted' : 'Failed'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Condition: <strong className="text-slate-700">{insp.physicalCondition || '—'}</strong> · {formatDate(insp.timestamp, true)}
                      </div>
                      {insp.notes && <p className="text-[10px] text-slate-600 italic">&ldquo;{insp.notes}&rdquo;</p>}
                      {insp.failureReason && <p className="text-[10px] text-rose-700 font-semibold">Failure: {insp.failureReason}</p>}
                    </div>
                  );
                })
              )}
            </div>

            {(agentDocs.length > 0 || inspectionDocs.length > 0) && (
              <div className="pt-2 border-t border-slate-100 text-[11px]">
                <button
                  type="button"
                  onClick={() => openDocsWithCategory('pickup')}
                  className="font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Agent &amp; pickup photos ({agentDocs.length + inspectionDocs.length}) →
                </button>
              </div>
            )}
          </div>

          {/* Vet Clinic & Medical */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-slate-500" />
                3. Vet Clinic &amp; Medical
              </span>
              {onEditClinic && (
                <button
                  type="button"
                  onClick={() => onEditClinic(order)}
                  className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Edit clinic
                </button>
              )}
            </div>
            <div>
              <InfoRow label="Clinic" value={order.vetClinicName || order.clinic?.name || 'Not assigned yet'} />
              <InfoRow label="Doctor" value={order.vetDoctorName || order.clinic?.doctorName || 'Not recorded'} />
              {order.clinic?.licenseNumber && <InfoRow label="License #" value={order.clinic.licenseNumber} mono />}
              {order.clinic?.phone && <InfoRow label="Phone" value={order.clinic.phone} mono />}
              {(order.clinicAddress || order.clinic?.address) && (
                <InfoRow label="Address" value={order.clinicAddress || order.clinic?.address} />
              )}
              {order.clinic?.notes && <InfoRow label="Clinic Notes" value={order.clinic.notes} />}
              <InfoRow
                label="Viral Screening"
                value={
                  order.status === 'MEDICAL_FAILED' ? (
                    <span className="font-semibold text-rose-700">Failed medical screen</span>
                  ) : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ? (
                    <span className="font-semibold text-emerald-700">Parvo / Distemper negative</span>
                  ) : (
                    <span className="text-slate-500">Pending veterinary check</span>
                  )
                }
              />
            </div>

            {chronologicalMedical.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {chronologicalMedical.map((m: any, idx: number) => {
                  const isLatest = idx === chronologicalMedical.length - 1;
                  return (
                    <div key={m.id || idx} className="p-2.5 rounded bg-slate-50 border border-slate-200 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 text-[11px]">Medical Check #{idx + 1}</span>
                          {isLatest && chronologicalMedical.length > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[9px] font-semibold">
                              Latest
                            </span>
                          )}
                        </div>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          m.result === 'APPROVED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {m.result === 'APPROVED' ? 'Approved' : 'Failed'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500">{formatDate(m.timestamp, true)}</div>
                      {m.reason && <div className="text-[10px] text-slate-700">{m.reason}</div>}
                    </div>
                  );
                })}
              </div>
            )}

            {(clinicDocs.length > 0 || medicalDocs.length > 0) && (
              <div className="pt-2 border-t border-slate-100 text-[11px]">
                <button
                  type="button"
                  onClick={() => openDocsWithCategory('medical')}
                  className="font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Clinic &amp; medical docs ({clinicDocs.length + medicalDocs.length}) →
                </button>
              </div>
            )}
          </div>

          {/* Customer & Handover POD */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                4. Customer &amp; Handover POD
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                order.status === 'DELIVERY_COMPLETED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}>
                {order.status === 'DELIVERY_COMPLETED' ? 'Delivered' : 'Pending delivery'}
              </span>
            </div>
            <div>
              <InfoRow label="Customer" value={order.customerName} />
              <InfoRow label="Phone" value={order.customerContact} mono />
              <InfoRow
                label="Email"
                value={order.customerEmail || order.customer?.email || <span className="text-slate-400 italic">Not provided</span>}
              />
              <InfoRow label="Address" value={order.deliveryAddress} />
              <InfoRow label="Package" value={order.productOrPackage} />
            </div>

            {order.deliveryRecord ? (
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">Handover Proof (POD)</span>
                  <span className="text-emerald-700 font-semibold text-[10px]">
                    {order.deliveryOtpVerifiedAt ? 'OTP verified' : formatTitleCase(order.deliveryRecord.status)}
                  </span>
                </div>
                <div className="text-[10px] text-slate-600">
                  Handed over: <strong className="text-slate-800">{formatDate(order.deliveryRecord.dateTime, true)}</strong>
                </div>
                <div className="text-[10px] text-slate-600">
                  Recipient ID: <strong className="font-mono text-slate-800">{order.deliveryRecord.customerIdCaptured || '—'}</strong>
                </div>
                {order.deliveryRecord.customerAcknowledgement && (
                  <div className="text-[10px] text-slate-600 italic">
                    &ldquo;{order.deliveryRecord.customerAcknowledgement}&rdquo;
                  </div>
                )}
              </div>
            ) : (
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                Handover proof will appear once the delivery agent completes doorstep confirmation.
              </div>
            )}

            {deliveryDocs.length > 0 && (
              <div className="pt-2 border-t border-slate-100 text-[11px]">
                <button
                  type="button"
                  onClick={() => openDocsWithCategory('delivery')}
                  className="font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Delivery &amp; POD files ({deliveryDocs.length}) →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DOCUMENTS (Single deduplicated list, full unclipped names) */}
      {activeTab === 'documents' && (
        <div className="card-clean p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDocFilter('ALL')}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition cursor-pointer ${
                docFilter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All ({allDocsFlat.length})
            </button>
            {DOC_CATEGORY_META.map(({ key, label }) => {
              const count = allDocsFlat.filter((d) => d.category === key).length;
              if (count === 0) return null;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDocFilter(key)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition cursor-pointer ${
                    docFilter === key
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>

          {filteredDocs.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-xs">
              No documents found in this category.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md overflow-hidden">
              {filteredDocs.map((doc, idx) => (
                <a
                  key={`${doc.url}-${idx}`}
                  href={doc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 px-3.5 py-2.5 bg-white hover:bg-slate-50/80 transition"
                >
                  {embedImages && doc.isImage ? (
                    <img
                      src={doc.url}
                      alt={doc.label}
                      className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0 bg-slate-50"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 break-words leading-snug">
                      {doc.label}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{doc.categoryLabel}</span>
                      <span>· {doc.isVideo ? 'Video' : doc.isImage ? 'Image' : doc.isPdf ? 'PDF' : 'Document'}</span>
                      {doc.meta && <span>· {doc.meta}</span>}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 shrink-0">
                    Open <ExternalLink className="w-3 h-3" />
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PAYMENTS & PAYOUT */}
      {activeTab === 'payments' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Customer Payment & Refund */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h4 className="text-xs font-bold text-slate-900">Customer Payment</h4>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {formatTitleCase(order.paymentStatus)}
              </span>
            </div>
            <div>
              <InfoRow label="Payment Mode" value={formatTitleCase(order.paymentMode, 'Full prepaid')} />
              <InfoRow label="Full Order Amount" value={totalAmount > 0 ? `₹${totalAmount.toLocaleString('en-IN')}` : '—'} mono />
              <InfoRow label="Advance / Paid" value={advancePaid > 0 ? `₹${advancePaid.toLocaleString('en-IN')}` : '—'} mono />
              <InfoRow
                label="Balance Due"
                value={
                  <span className={balanceDue > 0 ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold'}>
                    ₹{balanceDue.toLocaleString('en-IN')}
                  </span>
                }
                mono
              />
            </div>
            {order.refundAmount > 0 && (
              <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-[11px] text-rose-900 space-y-0.5">
                <div className="font-bold">Refund Issued: ₹{Number(order.refundAmount).toLocaleString('en-IN')}</div>
                {order.refundRef && <div className="font-mono text-[10px]">UTR: {order.refundRef}</div>}
                {order.refundReason && <div className="text-[10px]">{order.refundReason}</div>}
              </div>
            )}
          </div>

          {/* Breeder Settlement & Bank */}
          <div className="card-clean p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h4 className="text-xs font-bold text-slate-900">Breeder Settlement</h4>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${payoutMeta.cls}`}>
                {payoutMeta.label}
              </span>
            </div>
            <div>
              <InfoRow
                label="Agreed Quote"
                value={
                  <span className="inline-flex items-center gap-2 justify-end">
                    <span className="font-bold text-slate-900 font-mono">
                      {order.procurementCost ? `₹${Number(order.procurementCost).toLocaleString('en-IN')}` : 'Pending quote'}
                    </span>
                    {onOpenQuote && order.vendorId && order.vendorPayoutStatus !== 'SETTLED' && order.status !== 'CANCELLED_REFUNDED' && (
                      <button
                        type="button"
                        onClick={() => onOpenQuote(order)}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                      >
                        {order.procurementCost ? 'Edit quote' : 'Quote price'}
                      </button>
                    )}
                  </span>
                }
              />
              {order.vendorPayoutRef && (
                <InfoRow
                  label="Bank UTR / Ref"
                  value={
                    <span className="inline-flex items-center gap-1.5 justify-end">
                      <code className="font-mono font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[10px]">
                        {order.vendorPayoutRef}
                      </code>
                      {onCopy && (
                        <button
                          type="button"
                          onClick={() => onCopy(order.vendorPayoutRef, 'dossierUtr')}
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                          title="Copy UTR"
                        >
                          {copiedBankField === 'dossierUtr' ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </span>
                  }
                />
              )}
              {order.vendorPayoutAt && <InfoRow label="Disbursed At" value={formatDate(order.vendorPayoutAt, true)} mono />}
              {order.vendorPayoutNotes && <InfoRow label="Notes" value={order.vendorPayoutNotes} />}
              <InfoRow label="Beneficiary" value={order.vendor?.bankAccountName || order.vendor?.name || '—'} />
              <InfoRow label="Bank" value={order.vendor?.bankName || '—'} />
              <InfoRow
                label="Account #"
                value={order.vendor?.bankAccountNumber ? `••••${String(order.vendor.bankAccountNumber).slice(-4)}` : '—'}
                mono
              />
              <InfoRow label="IFSC" value={order.vendor?.bankIfsc || '—'} mono />
              <InfoRow
                label="Verification"
                value={
                  order.vendor?.bankVerified ? (
                    <span className="text-emerald-700 font-semibold">Admin verified</span>
                  ) : (
                    <span className="text-slate-500">Unverified</span>
                  )
                }
              />
            </div>

            {allowCat('payout') && order.vendorPayoutProofUrl && (
              <DocGallery
                title="Payment Proof"
                items={[{ label: 'Breeder Payout Payment Proof', url: order.vendorPayoutProofUrl }]}
                embedImages={embedImages}
              />
            )}

            {onPayBreeder && isPayoutReady && (
              <div className="pt-2 border-t border-slate-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => onPayBreeder(order)}
                  className="px-3.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <DollarSign className="w-3.5 h-3.5" />
                  <span>Manage payout in Breeders &amp; Sellers</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: ACTIVITY TIMELINE */}
      {activeTab === 'activity' && includeAuditTimeline && (order.auditLogs || []).length > 0 && (
        <div className="card-clean overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-slate-50/80 text-slate-500 text-[9.5px] font-bold uppercase tracking-wider border-b border-slate-200/80">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Event</th>
                  <th className="py-2 px-3">Transition</th>
                  <th className="py-2 px-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {order.auditLogs.map((log: any) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                      {formatDate(log.timestamp, true)}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-900">
                      {formatTitleCase(log.action)}
                    </td>
                    <td className="py-2 px-3 text-slate-600">
                      {log.fromState ? formatTitleCase(log.fromState) : '—'} → {log.toState ? formatTitleCase(log.toState) : '—'}
                    </td>
                    <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                      {log.user?.name || 'System'}
                      <span className="text-slate-400 ml-1 text-[10px]">({formatTitleCase(log.user?.role, 'System')})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
