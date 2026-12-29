'use client';

import React from 'react';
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
  Clock,
  FolderOpen,
} from 'lucide-react';

interface DocItem {
  label: string;
  url: string;
  meta?: string;
}

function getChronologicalInspections(inspections: any[] | undefined): any[] {
  if (!Array.isArray(inspections)) return [];
  return [...inspections].sort((a, b) => {
    const tA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
    return tA - tB;
  });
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
        ? String(item.type).replace(/_/g, ' ')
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
  getChronologicalInspections(order.inspections).forEach((insp: any, iIdx: number) => {
    const photos = safeParseList(insp.photos);
    photos.forEach((p, pIdx) => {
      const url = typeof p === 'string' ? p : p?.url;
      if (url && url !== order.petPhotoAtPickup) {
        pickup.push({
          label: `Inspection #${iIdx + 1} Photo #${pIdx + 1}`,
          url,
          meta: `${insp.result} • ${formatDate(insp.timestamp)}`,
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
  (order.medicalRecords || []).forEach((m: any, mIdx: number) => {
    normalizeDocItems(m.proofDocs, `Medical Record #${mIdx + 1} Proof`).forEach((d) => {
      if (d.url !== order.medicalCertUrl) {
        medical.push({ ...d, meta: `${m.result} • ${formatDate(m.timestamp)}` });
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
      label: d.fileName || String(d.type || 'Order Document').replace(/_/g, ' '),
      url: d.fileUrl,
      meta: `${String(d.type || 'DOC').replace(/_/g, ' ')} • ${String(d.visibility || 'INTERNAL').replace(/_/g, ' ')}${d.uploadedBy?.name ? ` • by ${d.uploadedBy.name}` : ''}`,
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
      <div className={`grid gap-1.5 ${printMode ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {items.map((doc, idx) => {
          const isImg = isImageUrl(doc.url);
          const isVid = isVideoUrl(doc.url);
          return (
            <a
              key={`${doc.url}-${idx}`}
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-1.5 rounded bg-white border border-slate-200 hover:border-slate-300 text-slate-800 transition break-inside-avoid"
            >
              {embedImages && isImg ? (
                <img
                  src={doc.url}
                  alt={doc.label}
                  className="w-11 h-11 rounded object-cover border border-slate-200 shrink-0 bg-slate-50"
                />
              ) : (
                <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className={`text-[10px] font-bold text-slate-900 ${printMode ? 'break-words leading-snug' : 'truncate'}`}>{doc.label}</div>
                <div className="text-[9px] text-slate-500 truncate">
                  {doc.meta ? `${doc.meta} • ` : ''}
                  {isVid ? 'Video File' : isImg ? 'Image' : 'Document / PDF'}
                </div>
                {printMode && (
                  <div className="text-[8px] font-mono text-slate-400 break-all leading-tight mt-0.5 line-clamp-1">
                    {doc.url}
                  </div>
                )}
              </div>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 print:hidden" />
            </a>
          );
        })}
      </div>
    </div>
  );
}

export interface OrderDossierFullDetailsProps {
  order: any;
  printMode?: boolean;
  includeAuditTimeline?: boolean;
  embedImages?: boolean;
  selectedDocCategories?: DocCategoryKey[];
  copiedBankField?: string | null;
  onCopy?: (val: string, fieldKey: string) => void;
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
  copiedBankField,
  onCopy,
  onEditClinic,
  onOpenQuote,
  onPayBreeder,
}: OrderDossierFullDetailsProps) {
  const allowCat = (k: DocCategoryKey) =>
    !selectedDocCategories || selectedDocCategories.includes(k);

  const vendorDocs: DocItem[] = [];
  if (order.vendor && allowCat('breeder')) {
    if (order.vendor.kennelRegDoc) vendorDocs.push({ label: 'AWBI Registration Certificate', url: order.vendor.kennelRegDoc });
    if (order.vendor.govIdDoc) vendorDocs.push({ label: 'Breeder Government ID', url: order.vendor.govIdDoc });
    if (order.vendor.tradeLicenseDoc) vendorDocs.push({ label: 'Municipal / Trade License', url: order.vendor.tradeLicenseDoc });
    if (order.vendor.vetAffiliationDoc) vendorDocs.push({ label: 'Vet Doctor Affiliation Certificate', url: order.vendor.vetAffiliationDoc });
    if (order.vendor.bankDetailsDoc) vendorDocs.push({ label: 'Bank Passbook / Cancelled Cheque', url: order.vendor.bankDetailsDoc });
    vendorDocs.push(...normalizeDocItems(order.vendor.otherDocs, 'Additional Compliance Doc'));
    vendorDocs.push(...normalizeDocItems(order.vendor.staffDocs, 'Breeder Admin Doc'));
  }

  const petDocs: DocItem[] = [];
  if (order.pet && allowCat('pet')) {
    safeParseList(order.pet.photos).forEach((u, i) => {
      if (u) petDocs.push({ label: `Pet Photo #${i + 1}`, url: String(u) });
    });
    safeParseList(order.pet.videos).forEach((u, i) => {
      if (u) petDocs.push({ label: `Pet Video #${i + 1}`, url: String(u) });
    });
    if (order.pet.fatherPhoto) petDocs.push({ label: 'Sire (Father) Photo', url: order.pet.fatherPhoto });
    if (order.pet.fatherVideo) petDocs.push({ label: 'Sire (Father) Video', url: order.pet.fatherVideo });
    petDocs.push(...normalizeDocItems(order.pet.fatherDocs, 'Sire Document'));
    if (order.pet.motherPhoto) petDocs.push({ label: 'Dam (Mother) Photo', url: order.pet.motherPhoto });
    if (order.pet.motherVideo) petDocs.push({ label: 'Dam (Mother) Video', url: order.pet.motherVideo });
    petDocs.push(...normalizeDocItems(order.pet.motherDocs, 'Dam Document'));
    petDocs.push(...normalizeDocItems(order.pet.kciDocuments, 'KCI Registration Doc'));
  }

  const agentDocs: DocItem[] = [];
  if (order.agent && allowCat('pickup')) {
    if (order.agent.govIdDoc) agentDocs.push({ label: 'Agent Government ID', url: order.agent.govIdDoc });
    agentDocs.push(...normalizeDocItems(order.agent.staffDocs, 'Agent Compliance / Staff Doc'));
  }

  const inspectionDocs: DocItem[] = [];
  if (allowCat('pickup') && order.petPhotoAtPickup) {
    inspectionDocs.push({ label: 'Kennel Pickup Photo Evidence', url: order.petPhotoAtPickup });
  }
  if (allowCat('pickup')) getChronologicalInspections(order.inspections).forEach((insp: any, iIdx: number) => {
    const photos = safeParseList(insp.photos);
    photos.forEach((p, pIdx) => {
      const url = typeof p === 'string' ? p : p?.url;
      if (url && url !== order.petPhotoAtPickup) {
        inspectionDocs.push({
          label: `Inspection #${iIdx + 1} Photo #${pIdx + 1}`,
          url,
          meta: `${insp.result} • ${formatDate(insp.timestamp)}`,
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

  const clinicDocs: DocItem[] = allowCat('medical') ? normalizeDocItems(order.clinic?.documents, 'Clinic Compliance Doc') : [];
  const medicalDocs: DocItem[] = [];
  if (allowCat('medical') && order.medicalCertUrl) {
    medicalDocs.push({ label: 'Signed Vet Health Fitness Certificate', url: order.medicalCertUrl });
  }
  if (allowCat('medical')) (order.medicalRecords || []).forEach((m: any, mIdx: number) => {
    normalizeDocItems(m.proofDocs, `Medical Record #${mIdx + 1} Proof`).forEach((d) => {
      if (d.url !== order.medicalCertUrl) {
        medicalDocs.push({ ...d, meta: `${m.result} • ${formatDate(m.timestamp)}` });
      }
    });
  });

  const customerDocs: DocItem[] = allowCat('vault') ? normalizeDocItems(order.customer?.staffDocs, 'Customer Account Doc') : [];
  const deliveryDocs: DocItem[] = [];
  if (allowCat('delivery') && order.deliveryRecord) {
    if (order.deliveryRecord.photo) deliveryDocs.push({ label: 'Handover Photo (POD)', url: order.deliveryRecord.photo });
    if (order.deliveryRecord.photoWithCustomer) deliveryDocs.push({ label: 'Photo with Customer', url: order.deliveryRecord.photoWithCustomer });
    if (order.deliveryRecord.video) deliveryDocs.push({ label: 'Delivery Handover Video', url: order.deliveryRecord.video });
    if (order.deliveryRecord.signedDeliveryReport) deliveryDocs.push({ label: 'Signed Customer Delivery Document', url: order.deliveryRecord.signedDeliveryReport });
  }
  if (allowCat('delivery') && order.refundProofUrl) {
    deliveryDocs.push({ label: 'Customer Refund Payment Proof', url: order.refundProofUrl });
  }
  if (allowCat('delivery')) (order.documents || [])
    .filter((d: any) => d.type === 'BALANCE_PAYMENT_PROOF' || d.type === 'DELIVERY_EXTRA_DOCUMENT')
    .forEach((d: any) => {
      deliveryDocs.push({
        label: d.fileName || (d.type === 'BALANCE_PAYMENT_PROOF' ? 'Balance Payment Proof' : 'Additional Handover Document'),
        url: d.fileUrl,
        meta: d.uploadedAt ? formatDate(d.uploadedAt) : undefined,
      });
    });

  const orderVaultDocs: DocItem[] = allowCat('vault')
    ? (order.documents || []).map((d: any) => ({
        label: d.fileName || String(d.type || 'Order Document').replace(/_/g, ' '),
        url: d.fileUrl,
        meta: `${String(d.type || 'DOC').replace(/_/g, ' ')} • ${String(d.visibility || 'INTERNAL').replace(/_/g, ' ')}${d.uploadedBy?.name ? ` • by ${d.uploadedBy.name}` : ''}`,
      }))
    : [];

  const isPayoutReady =
    order.vendorId &&
    order.vendorPayoutStatus !== 'SETTLED' &&
    order.status !== 'CANCELLED_REFUNDED' &&
    (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ||
      order.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
      order.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT');

  return (
    <div className={`space-y-4 text-xs ${printMode ? 'text-[11px]' : ''}`}>
      {/* Print Header Banner */}
      {printMode && (
        <div className="border-b-2 border-slate-900 pb-2.5 flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Furora Admin HQ • Complete Companion Order Dossier
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 font-mono mt-0.5">
              {order.orderId}
            </h2>
            <p className="text-[10px] text-slate-600">
              Created: {formatDate(order.createdAt, true)} • Updated: {formatDate(order.updatedAt, true)}
              {order.certificate?.certificateId ? ` • Cert: ${order.certificate.certificateId}` : ''}
            </p>
          </div>
          <div className="text-right space-y-1">
            <span className="inline-block px-2 py-0.5 rounded border border-slate-900 text-[10px] font-extrabold uppercase text-slate-900">
              {getOrderStatusMeta(String(order.status || '')).label}
            </span>
            <div className="text-[10px] font-semibold text-slate-600">
              {order.category?.name} • {order.breed?.name}
            </div>
            <div className="text-[10px] text-slate-500">
              Total Attached Docs: <strong>{countAllOrderDocuments(order)}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Stepper Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 p-2.5 rounded-md bg-slate-50 border border-slate-200 select-none">
        <div className="p-2 rounded bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[10px] font-bold text-amber-700 uppercase">
            <span>1. Origin</span>
            <Store className="w-3 h-3 text-amber-600" />
          </div>
          <div className="font-extrabold text-slate-900 truncate mt-0.5">
            {order.vendor?.name || 'Furora Direct HQ'}
          </div>
        </div>
        <div className="p-2 rounded bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[10px] font-bold text-blue-700 uppercase">
            <span>2. Agent Custody</span>
            <Truck className="w-3 h-3 text-blue-600" />
          </div>
          <div className="font-extrabold text-slate-900 truncate mt-0.5">
            {order.agent?.name || 'Agent Pending'}
          </div>
        </div>
        <div className="p-2 rounded bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[10px] font-bold text-blue-700 uppercase">
            <span>3. Medical Center</span>
            <Stethoscope className="w-3 h-3 text-blue-600" />
          </div>
          <div className="font-extrabold text-slate-900 truncate mt-0.5">
            {order.vetClinicName || order.clinic?.name || 'Clinic Pending'}
          </div>
        </div>
        <div className="p-2 rounded bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[10px] font-bold text-emerald-700 uppercase">
            <span>4. Destination</span>
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
          </div>
          <div className="font-extrabold text-slate-900 truncate mt-0.5">
            {order.customerName}
          </div>
        </div>
      </div>

      {/* 4 Detailed Custody Sections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* 1. Origin: Breeder & Pet */}
        <div className="p-3.5 rounded-md border border-amber-200 bg-amber-50/15 space-y-2.5 break-inside-avoid">
          <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-amber-600" />
              1. Origin: Breeder Kennel &amp; Pet Details
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
              {order.vendor ? 'Breeder Consignment' : 'HQ Stock'}
            </span>
          </div>

          <div className="space-y-1.5 text-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Kennel / Breeder:</span>
              <strong className="text-slate-900 text-right">{order.vendor?.name || 'Furora Direct HQ (In-House Stock)'}</strong>
            </div>
            {order.vendor?.phone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Phone:</span>
                <span className="font-mono text-slate-800">{order.vendor.phone}</span>
              </div>
            )}
            {order.vendor?.email && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Email:</span>
                <span className="text-slate-800 break-all text-right">{order.vendor.email}</span>
              </div>
            )}
            {order.vendor?.address && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Pickup Address:</span>
                <div className="text-right max-w-[230px]">
                  <span className="text-slate-800 block">{order.vendor.address}</span>
                  {order.vendor.mapUrl && (
                    <a href={order.vendor.mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 hover:underline">
                      <MapPin className="w-2.5 h-2.5" /> Map Link
                    </a>
                  )}
                  {order.vendor.secondaryAddress && (
                    <div className="text-[10px] text-slate-500 mt-0.5">Alt: {order.vendor.secondaryAddress}</div>
                  )}
                </div>
              </div>
            )}
            {order.vendor?.kennelRegNumber && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">AWBI Reg #:</span>
                <span className="font-mono text-slate-800 bg-amber-100/60 px-1.5 rounded text-[10px]">
                  {order.vendor.kennelRegNumber}
                  {order.vendor.kennelRegExpiry ? ` (Exp: ${formatDate(order.vendor.kennelRegExpiry)})` : ''}
                </span>
              </div>
            )}
            {order.vendor?.tradeLicenseNumber && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Municipal Lic #:</span>
                <span className="font-mono text-slate-800 text-[10px]">
                  {order.vendor.tradeLicenseNumber}
                  {order.vendor.tradeLicenseExpiry ? ` (Exp: ${formatDate(order.vendor.tradeLicenseExpiry)})` : ''}
                </span>
              </div>
            )}
            {order.vendor?.onboardingStatus && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Compliance Status:</span>
                <span className="text-[10px] font-bold text-slate-800">{order.vendor.onboardingStatus}</span>
              </div>
            )}
          </div>

          <DocGallery title="Breeder / Seller Documents" items={vendorDocs} embedImages={embedImages} printMode={printMode} />

          {/* Allocated Pet */}
          <div className="p-2.5 rounded bg-white border border-amber-200/70 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-900">
                {order.pet?.petId ? `Pet: ${order.pet.petId}` : 'Pet Allocation Pending'}
              </span>
              <span className="font-semibold text-slate-500">
                {order.breed?.name || order.category?.name}
              </span>
            </div>
            {order.pet && (
              <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-600 pt-1 border-t border-slate-100">
                <div>Sex: <strong>{order.pet.sex || 'N/A'}</strong></div>
                <div>Colour: <strong>{order.pet.colour || 'N/A'}</strong></div>
                <div>DOB: <strong>{formatDate(order.pet.dob)}</strong></div>
                <div>KCI Reg: <strong>{order.pet.kciRegistered ? 'Yes' : 'No'}</strong></div>
                <div className="col-span-2">
                  Microchip: <strong className="font-mono text-emerald-700">{order.pet.microchipNumber || 'Pending'}</strong>
                </div>
                {order.pet.fatherName && <div className="col-span-2">Sire: <strong>{order.pet.fatherName}</strong></div>}
                {order.pet.motherName && <div className="col-span-2">Dam: <strong>{order.pet.motherName}</strong></div>}
                {order.pet.otherDetails && <div className="col-span-2">Notes: {order.pet.otherDetails}</div>}
                {order.pet.returnConfirmedAt && (
                  <div className="col-span-2 text-rose-700 font-semibold">
                    Returned to Breeder: {formatDate(order.pet.returnConfirmedAt, true)}
                  </div>
                )}
              </div>
            )}
          </div>

          <DocGallery title="Pet & Pedigree Documents / Media" items={petDocs} embedImages={embedImages} printMode={printMode} />
        </div>

        {/* 2. Transit: Agent & Pickup Inspection */}
        <div className="p-3.5 rounded-md border border-blue-200 bg-blue-50/15 space-y-2.5 break-inside-avoid">
          <div className="flex items-center justify-between border-b border-blue-100 pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-blue-600" />
              2. Transit &amp; Custody: Delivery Ops Agent
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
              {order.agent ? 'Agent Assigned' : 'Unassigned'}
            </span>
          </div>

          <div className="space-y-1.5 text-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Agent Name:</span>
              <strong className="text-slate-900">{order.agent?.name || 'Agent Not Assigned Yet'}</strong>
            </div>
            {order.agent?.phone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Agent Phone:</span>
                <span className="font-mono text-slate-800">{order.agent.phone}</span>
              </div>
            )}
            {order.agent?.email && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Agent Email:</span>
                <span className="text-slate-800 break-all text-right">{order.agent.email}</span>
              </div>
            )}
            {order.agent?.assignedHub && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Assigned Hub:</span>
                <span className="text-slate-800">{order.agent.assignedHub}</span>
              </div>
            )}
            {order.agent?.address && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Address:</span>
                <span className="text-slate-800 text-right max-w-[230px]">{order.agent.address}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Last Updated:</span>
              <span className="text-slate-700">{formatDate(order.updatedAt || order.createdAt, true)}</span>
            </div>
          </div>

          <DocGallery title="Delivery Agent Profile & Compliance Docs" items={agentDocs} embedImages={embedImages} printMode={printMode} />

          {/* All Pickup Inspection Records (oldest -> newest so #1 is first attempt) */}
          <div className="space-y-1.5">
            {(() => {
              const chronologicalInspections = getChronologicalInspections(order.inspections);
              if (chronologicalInspections.length === 0) {
                return (
                  <div className="p-2.5 rounded bg-white border border-blue-200/70 text-[10px] text-slate-500">
                    Kennel Physical Pickup Check: <strong>{order.petPhotoAtPickup ? 'Photo Recorded' : 'Pending Check'}</strong>
                  </div>
                );
              }
              return chronologicalInspections.map((insp: any, idx: number) => {
                const isLatest = idx === chronologicalInspections.length - 1;
                return (
                  <div key={insp.id || idx} className="p-2.5 rounded bg-white border border-blue-200/70 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-slate-900">Pickup Inspection #{idx + 1}</span>
                        {isLatest && chronologicalInspections.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[9px] font-semibold leading-none">
                            Latest
                          </span>
                        )}
                      </div>
                      <span className={`font-bold px-1.5 py-0.5 rounded ${insp.result === 'ACCEPT' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                        {insp.result}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Condition: <strong className="text-slate-700">{insp.physicalCondition || '—'}</strong> • {formatDate(insp.timestamp, true)}
                    </div>
                    {insp.notes && <p className="text-[10px] text-slate-600 italic">&quot;{insp.notes}&quot;</p>}
                    {insp.failureReason && <p className="text-[10px] text-rose-700 font-semibold">Failure: {insp.failureReason}</p>}
                  </div>
                );
              });
            })()}
          </div>

          <DocGallery title="Pickup Inspection Photos & Video" items={inspectionDocs} embedImages={embedImages} printMode={printMode} />
        </div>

        {/* 3. Veterinary Clinic & Medical Records */}
        <div className="p-3.5 rounded-md border border-blue-200 bg-blue-50/15 space-y-2.5 break-inside-avoid">
          <div className="flex items-center justify-between border-b border-blue-100 pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
              <Stethoscope className="w-3.5 h-3.5 text-blue-600" />
              3. Medical Location: Veterinary Center
            </span>
            {!printMode && onEditClinic && (
              <button
                type="button"
                onClick={() => onEditClinic(order)}
                className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 hover:bg-blue-200 transition cursor-pointer print:hidden"
              >
                Edit Clinic
              </button>
            )}
          </div>

          <div className="space-y-1.5 text-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Designated Clinic:</span>
              <strong className="text-slate-900 text-right">{order.vetClinicName || order.clinic?.name || 'Not assigned yet'}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Registered Doctor:</span>
              <span className="font-semibold text-slate-800 text-right">{order.vetDoctorName || order.clinic?.doctorName || 'Not recorded'}</span>
            </div>
            {order.clinic?.licenseNumber && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Clinic License #:</span>
                <span className="font-mono text-slate-800 text-[10px]">{order.clinic.licenseNumber}</span>
              </div>
            )}
            {order.clinic?.phone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Clinic Phone:</span>
                <span className="font-mono text-slate-800">{order.clinic.phone}</span>
              </div>
            )}
            {(order.clinicAddress || order.clinic?.address) && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Clinic Address:</span>
                <span className="text-slate-800 text-right max-w-[230px]">{order.clinicAddress || order.clinic?.address}</span>
              </div>
            )}
            {order.clinic?.notes && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Clinic Notes:</span>
                <span className="text-slate-700 italic text-right max-w-[230px]">{order.clinic.notes}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Viral Screening:</span>
              {order.status === 'MEDICAL_FAILED' ? (
                <span className="font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded text-[10px]">Failed Medical Screen</span>
              ) : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ? (
                <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded text-[10px]">Parvo / Distemper Negative</span>
              ) : (
                <span className="font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded text-[10px]">Pending Veterinary Check</span>
              )}
            </div>
          </div>

          {(order.medicalRecords || []).length > 0 && (
            <div className="space-y-1">
              {order.medicalRecords.map((m: any, idx: number) => (
                <div key={m.id || idx} className="p-2 rounded bg-white border border-blue-200/70 text-[10px] space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">Medical Screening #{idx + 1}</span>
                    <span className={`font-bold px-1.5 py-0.5 rounded ${m.result === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                      {m.result}
                    </span>
                  </div>
                  <div className="text-slate-500">{formatDate(m.timestamp, true)}</div>
                  {m.reason && <div className="text-slate-700">{m.reason}</div>}
                </div>
              ))}
            </div>
          )}

          <DocGallery title="Clinic Accreditation & Compliance Docs" items={clinicDocs} embedImages={embedImages} printMode={printMode} />
          <DocGallery title="Vet Fitness Certificates & Medical Lab Proofs" items={medicalDocs} embedImages={embedImages} printMode={printMode} />
        </div>

        {/* 4. Destination: Customer & Handover POD */}
        <div className="p-3.5 rounded-md border border-emerald-200 bg-emerald-50/15 space-y-2.5 break-inside-avoid">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              4. Destination: Customer Delivery Handover
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
              {order.status === 'DELIVERY_COMPLETED'
                ? 'Delivered'
                : order.paymentMode === 'ADVANCE_COD' && order.paymentStatus === 'PAID'
                ? 'Advance Paid (COD Bal.)'
                : order.paymentStatus}
            </span>
          </div>

          <div className="space-y-1.5 text-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Customer Name:</span>
              <strong className="text-slate-900 text-right">{order.customerName}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Phone:</span>
              <span className="font-mono text-slate-800">{order.customerContact}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Email:</span>
              <span className="text-slate-800 break-all text-right">
                {order.customerEmail || order.customer?.email || <span className="text-slate-400 italic">Not provided</span>}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Address:</span>
              <span className="text-right text-slate-800 max-w-[230px]">{order.deliveryAddress}</span>
            </div>
            {(order.preferredGender || order.preferredColour) && (
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 font-semibold">Preferences:</span>
                <div className="flex items-center gap-1">
                  {order.preferredGender && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">{order.preferredGender}</span>}
                  {order.preferredColour && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-100">{order.preferredColour}</span>}
                </div>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Package:</span>
              <span className="text-slate-800 text-right">{order.productOrPackage}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-semibold">Mode / Source:</span>
              <span className="font-mono text-[10px] text-slate-800">{order.paymentMode || 'FULL_PREPAID'} • {order.orderSource || 'WEBSITE'}</span>
            </div>
            {Number(order.totalAmount || 0) > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Full Order Amount:</span>
                <span className="font-mono font-bold text-slate-900">₹{Number(order.totalAmount).toLocaleString('en-IN')}</span>
              </div>
            )}
            {Number(order.advancePaid || 0) > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Advance Paid:</span>
                <span className="font-mono font-bold text-emerald-700">₹{Number(order.advancePaid).toLocaleString('en-IN')}</span>
              </div>
            )}
            {Number(order.totalAmount || 0) > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">Balance Due:</span>
                <span className={`font-mono font-bold ${Math.max(0, Number(order.totalAmount) - Number(order.advancePaid || 0)) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  ₹{Math.max(0, Number(order.totalAmount) - Number(order.advancePaid || 0)).toLocaleString('en-IN')}
                </span>
              </div>
            )}
            {order.refundAmount > 0 && (
              <div className="p-2 rounded bg-rose-50 border border-rose-200 text-[10px] text-rose-900">
                <strong>Refunded:</strong> ₹{Number(order.refundAmount).toLocaleString('en-IN')}
                {order.refundRef ? ` • UTR: ${order.refundRef}` : ''}
                {order.refundReason ? ` • ${order.refundReason}` : ''}
              </div>
            )}
            {order.internalNotes && (
              <div className="p-2 rounded bg-amber-50/70 border border-amber-200 text-[10px] text-amber-950">
                <strong className="block text-amber-900">Admin HQ Notes:</strong>
                <span>{order.internalNotes}</span>
              </div>
            )}
          </div>

          {order.deliveryRecord && (
            <div className="p-2.5 rounded bg-white border border-emerald-200/70 text-[10px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Handover Proof (POD)</span>
                <span className="text-emerald-700 font-mono font-bold">
                  {order.deliveryOtpVerifiedAt ? 'OTP Verified' : order.deliveryRecord.status}
                </span>
              </div>
              <div>Handover at: <strong>{formatDate(order.deliveryRecord.dateTime, true)}</strong></div>
              <div>Recipient ID: <strong className="font-mono">{order.deliveryRecord.customerIdCaptured || '—'}</strong></div>
              {order.deliveryRecord.customerAcknowledgement && (
                <div>Acknowledgement: <span className="italic">{order.deliveryRecord.customerAcknowledgement}</span></div>
              )}
            </div>
          )}

          <DocGallery title="Customer Account Documents" items={customerDocs} embedImages={embedImages} printMode={printMode} />
          <DocGallery title="Delivery Handover Proof & Signed Docs" items={deliveryDocs} embedImages={embedImages} printMode={printMode} />
        </div>

        {/* 5. Financial Settlement & Payment Proof */}
        <div className="col-span-1 md:col-span-2 p-3.5 rounded-md border border-emerald-200 bg-emerald-50/20 space-y-2.5 break-inside-avoid">
          <div className="flex items-center justify-between border-b border-emerald-100 pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
              5. Breeder / Seller Financial Settlement &amp; Payment Proof
            </span>
            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded ${
              order.vendorPayoutStatus === 'SETTLED'
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                : isPayoutReady
                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}>
              {order.vendorPayoutStatus === 'SETTLED'
                ? 'SETTLED (Verified Transfer)'
                : isPayoutReady
                ? 'READY FOR PAYOUT'
                : order.vendorPayoutStatus === 'REFUNDED'
                ? 'VOIDED / REFUNDED'
                : 'HELD IN ESCROW'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-700">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 font-semibold">Agreed Procurement Cost:</span>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-slate-900 text-sm">
                    {order.procurementCost ? `₹${Number(order.procurementCost).toLocaleString('en-IN')}` : 'Pending Admin Quote'}
                  </span>
                  {!printMode && onOpenQuote && order.vendorId && order.vendorPayoutStatus !== 'SETTLED' && order.status !== 'CANCELLED_REFUNDED' && (
                    <button
                      type="button"
                      onClick={() => onOpenQuote(order)}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer print:hidden"
                    >
                      {order.procurementCost ? 'Edit Quote' : 'Quote Price'}
                    </button>
                  )}
                </div>
              </div>
              {order.vendorPayoutRef && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-semibold">Bank UTR / Ref:</span>
                  <div className="flex items-center gap-1.5">
                    <code className="font-mono font-bold text-emerald-800 bg-emerald-100/70 px-1.5 py-0.5 rounded text-[10px]">
                      {order.vendorPayoutRef}
                    </code>
                    {!printMode && onCopy && (
                      <button
                        type="button"
                        onClick={() => onCopy(order.vendorPayoutRef, 'dossierUtr')}
                        className="p-0.5 rounded hover:bg-emerald-100 text-emerald-700 cursor-pointer print:hidden"
                      >
                        {copiedBankField === 'dossierUtr' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-slate-500" />}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {order.vendorPayoutAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Disbursal Timestamp:</span>
                  <span className="font-mono text-[10px] text-slate-800">{formatDate(order.vendorPayoutAt, true)}</span>
                </div>
              )}
              {order.vendorPayoutNotes && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Settlement Notes:</span>
                  <span className="text-slate-800 italic text-right max-w-[230px] text-[10px]">{order.vendorPayoutNotes}</span>
                </div>
              )}
              {allowCat('payout') && order.vendorPayoutProofUrl && (
                <DocGallery
                  title="Payment Proof"
                  items={[{ label: 'Breeder Payout Payment Proof', url: order.vendorPayoutProofUrl }]}
                  embedImages={embedImages}
                  printMode={printMode}
                />
              )}
            </div>

            <div className="p-2.5 rounded bg-white border border-emerald-100 text-[10px] space-y-1">
              <div className="font-bold text-slate-900 text-[11px] mb-1">Breeder Payout Bank Account</div>
              <div className="flex justify-between"><span className="text-slate-500">Beneficiary:</span><span className="font-semibold text-slate-800">{order.vendor?.bankAccountName || order.vendor?.name || 'N/A'}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Bank Name:</span><span className="text-slate-800">{order.vendor?.bankName || '—'}</span></div>
              <div className="flex justify-between">
                <span className="text-slate-500">Account #:</span>
                <span className="font-mono text-slate-800">
                  {order.vendor?.bankAccountNumber
                    ? printMode
                      ? order.vendor.bankAccountNumber
                      : `••••${String(order.vendor.bankAccountNumber).slice(-4)}`
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between"><span className="text-slate-500">IFSC:</span><span className="font-mono font-bold text-slate-800">{order.vendor?.bankIfsc || '—'}</span></div>
              <div className="flex justify-between">
                <span className="text-slate-500">Verification:</span>
                <span className={order.vendor?.bankVerified ? 'font-bold text-emerald-700' : 'text-slate-500'}>
                  {order.vendor?.bankVerified ? 'Admin Verified' : 'Unverified'}
                </span>
              </div>
            </div>
          </div>

          {!printMode && onPayBreeder && isPayoutReady && (
            <div className="pt-2 border-t border-emerald-100 flex justify-end print:hidden">
              <button
                type="button"
                onClick={() => onPayBreeder(order)}
                className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>Disburse &amp; Record Payout Now</span>
              </button>
            </div>
          )}
        </div>

        {/* 6. Complete Order Documents Vault */}
        {orderVaultDocs.length > 0 && (
          <div className="col-span-1 md:col-span-2 p-3.5 rounded-md border border-slate-200 bg-slate-50/50 space-y-2 break-inside-avoid">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-slate-600" />
                6. All Attached Order Documents Vault ({orderVaultDocs.length})
              </span>
            </div>
            <DocGallery title="Uploaded Records" items={orderVaultDocs} embedImages={embedImages} printMode={printMode} />
          </div>
        )}

        {/* 7. Audit Timeline */}
        {includeAuditTimeline && (order.auditLogs || []).length > 0 && (
          <div className="col-span-1 md:col-span-2 p-3.5 rounded-md border border-slate-200 bg-white space-y-2 break-inside-avoid">
            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                {orderVaultDocs.length > 0 ? '7.' : '6.'} Order Event &amp; Custody Audit Timeline ({order.auditLogs.length})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[10px]">
                <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-1 px-2">Timestamp</th>
                    <th className="py-1 px-2">Action</th>
                    <th className="py-1 px-2">Transition</th>
                    <th className="py-1 px-2">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {order.auditLogs.map((log: any) => (
                    <tr key={log.id}>
                      <td className="py-1 px-2 font-mono text-slate-500 whitespace-nowrap">{formatDate(log.timestamp, true)}</td>
                      <td className="py-1 px-2 font-bold text-slate-800">{String(log.action || '').replace(/_/g, ' ')}</td>
                      <td className="py-1 px-2 text-slate-600">{log.fromState || '—'} → {log.toState || '—'}</td>
                      <td className="py-1 px-2 text-slate-700">{log.user?.name || 'System'} ({log.user?.role || 'SYS'})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
