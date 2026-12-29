'use client';

import React, { useEffect, useState } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  QrCode,
  ShieldCheck,
  Store,
  DollarSign,
  Stethoscope,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  FileText,
  ExternalLink,
  Printer,
  ArrowLeft,
  RotateCcw,
  Camera,
  MapPin,
  Layers,
} from 'lucide-react';

export default function BreederQrRecordPage() {
  const params = useParams();
  const rawId = decodeURIComponent(String(params?.id || ''));

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [record, setRecord] = useState<any | null>(null);
  const [confirmingReturn, setConfirmingReturn] = useState(false);

  const loadRecord = async () => {
    if (!rawId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/vendor/qr-record/${encodeURIComponent(rawId)}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Unable to load breeder verification record.');
      }
      setRecord(json.data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load breeder QR pass.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecord();
  }, [rawId]);

  const handleConfirmReturn = async () => {
    if (!record?.pet?.id) return;
    setConfirmingReturn(true);
    try {
      const res = await fetch(`/api/pets/${encodeURIComponent(record.pet.id)}/return-ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'Confirmed physical return to breeder facility via Breeder QR verification pass.' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not confirm return.');
      }
      await loadRecord();
    } catch (err: any) {
      alert(err.message || 'Return confirmation failed.');
    } finally {
      setConfirmingReturn(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center space-y-3">
        <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-semibold text-slate-500">Loading Breeder Verification Record...</p>
      </div>
    );
  }

  if (errorMsg || !record) {
    return (
      <div className="max-w-xl mx-auto py-12 card-clean p-6 text-center space-y-4">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-extrabold text-slate-900">Record Unavailable</h2>
        <p className="text-xs text-slate-600">{errorMsg || 'Breeder QR record could not be located.'}</p>
        <Link
          href="/vendor"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white text-xs font-bold"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Breeder Overview
        </Link>
      </div>
    );
  }

  const pay = record.payment || {};
  const pet = record.pet;
  const med = record.medicalCheck || {};
  const ret = record.failedPetReturn || {};

  return (
    <div className="max-w-5xl mx-auto pb-14 space-y-5 text-xs">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/vendor?tab=qr"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white border border-slate-200 text-slate-700 font-bold hover:bg-slate-50 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Breeder Dashboard</span>
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white font-bold hover:bg-slate-800 transition cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Print Breeder QR Sheet</span>
        </button>
      </div>

      {/* Main Header + QR Card */}
      <div className="card-clean p-6 bg-white border border-slate-200 rounded-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2.5 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-50 text-blue-800 border border-blue-200 font-extrabold text-[10px]">
              <QrCode className="w-3.5 h-3.5" />
              BREEDER-SIDE VERIFICATION QR PASS
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
              <ShieldCheck className="w-3 h-3 text-emerald-600" />
              Medical Area Cutoff • No Customer Data
            </span>
          </div>

          <h1 className="text-xl font-extrabold text-slate-900 font-mono">
            {record.order?.orderId || record.code} {pet?.petId ? `• ${pet.petId}` : ''}
          </h1>
          <p className="text-slate-500">
            Breeder: <strong className="text-slate-800">{record.breeder?.name || 'Verified Kennel'}</strong>
            {record.breeder?.kennelRegNumber ? ` • Reg: ${record.breeder.kennelRegNumber}` : ''} &bull; Month:{' '}
            <strong className="text-slate-800">{record.monthLabel}</strong>
          </p>
        </div>

        {record.qrCodeDataUrl && (
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-center shrink-0">
            <img src={record.qrCodeDataUrl} alt={`Breeder QR ${record.code}`} className="w-32 h-32 mx-auto object-contain" />
            <span className="text-[10px] font-mono font-bold text-slate-600 block mt-1">{record.code}</span>
          </div>
        )}
      </div>

      {/* Per-Order Payment Card */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="card-clean p-4 bg-white border border-slate-200 rounded-md">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Agreed Pet Amount</span>
          <strong className="text-lg font-extrabold text-slate-900 mt-1 block">₹{Number(pay.discussedAmount || 0).toLocaleString('en-IN')}</strong>
          <span className="text-[10px] text-slate-500">Order Status: {record.order?.status ? getOrderStatusMeta(record.order.status).label : 'N/A'}</span>
        </div>
        <div className="card-clean p-4 bg-emerald-50/70 border border-emerald-200 rounded-md">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">Payment Received</span>
          <strong className="text-lg font-extrabold text-emerald-800 mt-1 block">₹{Number(pay.receivedAmount || 0).toLocaleString('en-IN')}</strong>
          <span className="text-[10px] text-emerald-700 font-semibold">
            {pay.ref ? `UTR: ${pay.ref}` : pay.status === 'SETTLED' ? 'Settled' : 'Not disbursed yet'}
          </span>
        </div>
        <div className="card-clean p-4 bg-amber-50/70 border border-amber-200 rounded-md">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">Still Pending</span>
          <strong className="text-lg font-extrabold text-amber-900 mt-1 block">₹{Number(pay.pendingAmount || 0).toLocaleString('en-IN')}</strong>
          <span className="text-[10px] text-amber-800 font-semibold">
            {pay.isVoided ? 'Voided (Failed/Declined)' : pay.status?.replace(/_/g, ' ') || 'Escrow'}
          </span>
        </div>
        <div
          className={`card-clean p-4 rounded-md border ${
            med.outcome === 'APPROVED'
              ? 'bg-emerald-50/60 border-emerald-200'
              : med.outcome === 'FAILED'
              ? 'bg-rose-50/70 border-rose-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Medical Result</span>
          <strong className="text-lg font-extrabold text-slate-900 mt-1 block">
            {med.outcome === 'APPROVED' ? 'COMPLETED / PASS' : med.outcome === 'FAILED' ? 'FAILED CHECK' : 'PENDING CHECK'}
          </strong>
          <span className="text-[10px] text-slate-600">{record.clinicInfo?.name || 'Awaiting Clinic Assignment'}</span>
        </div>
      </div>

      {/* Failed Pet Return Alert Banner if Applicable */}
      {ret.isFailed && (
        <div
          className={`p-4 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            ret.physicallyReturnedToBreeder
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="space-y-1">
            <div className="font-extrabold flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4" />
              <span>
                Failed Pet Return Status:{' '}
                {ret.physicallyReturnedToBreeder
                  ? 'Physically Returned to Breeder Area'
                  : 'Marked Failed / Returned — Pending Physical Handover Back'}
              </span>
            </div>
            {med.reason && <p className="text-[11px]">Failure Reason: {med.reason}</p>}
            {ret.physicallyReturnedToBreeder && (
              <p className="text-[11px] font-semibold">
                Confirmed at {new Date(ret.returnConfirmedAt).toLocaleString('en-IN')} by {ret.returnConfirmedBy}
              </p>
            )}
          </div>
          {!ret.physicallyReturnedToBreeder && pet?.id && (
            <button
              type="button"
              disabled={confirmingReturn}
              onClick={handleConfirmReturn}
              className="px-4 py-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs cursor-pointer shrink-0 disabled:opacity-50"
            >
              {confirmingReturn ? 'Confirming...' : 'Confirm Pet Returned to Breeder Area'}
            </button>
          )}
        </div>
      )}

      {/* 3 Detail Cards: Pet, Pickup Inspection, Medical Clinic */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Pet Specs */}
        <div className="card-clean p-4 bg-white border border-slate-200 rounded-md space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <span>Pet Profile &amp; Microchip</span>
          </div>
          {pet ? (
            <div className="space-y-1.5">
              <p><span className="text-slate-500">Pet ID:</span> <strong className="font-mono">{pet.petId}</strong></p>
              <p><span className="text-slate-500">Breed:</span> <strong>{pet.category?.name} • {pet.breed?.name}</strong></p>
              <p><span className="text-slate-500">Sex / Colour:</span> <strong>{pet.sex} • {pet.colour}</strong></p>
              <p><span className="text-slate-500">Age:</span> <strong>{pet.age || 'Recorded'}</strong></p>
              <p><span className="text-slate-500">Microchip:</span> <strong className="font-mono">{pet.microchipNumber || 'N/A'}</strong></p>
              <p><span className="text-slate-500">Status (Medical Cap):</span> <strong className="text-blue-700">{pet.status}</strong></p>
            </div>
          ) : (
            <p className="text-slate-400 italic">No pet linked to this order yet.</p>
          )}
        </div>

        {/* Pickup Inspection */}
        <div className="card-clean p-4 bg-white border border-slate-200 rounded-md space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <Camera className="w-4 h-4 text-amber-600" />
            <span>Kennel Pickup Inspection</span>
          </div>
          {record.pickupInspection ? (
            <div className="space-y-1.5">
              <p>
                <span className="text-slate-500">Result:</span>{' '}
                <strong className={record.pickupInspection.result === 'FAIL' ? 'text-rose-700' : 'text-emerald-700'}>
                  {record.pickupInspection.result}
                </strong>
              </p>
              {record.pickupInspection.physicalCondition && (
                <p><span className="text-slate-500">Condition:</span> {record.pickupInspection.physicalCondition}</p>
              )}
              {record.pickupInspection.failureReason && (
                <p className="text-rose-700 font-semibold">
                  <span>Failure Reason:</span> {record.pickupInspection.failureReason}
                </p>
              )}
              {record.pickupInspection.agent?.name && (
                <p><span className="text-slate-500">Pickup Agent:</span> {record.pickupInspection.agent.name}</p>
              )}
              {record.pickupInspection.notes && (
                <p className="text-slate-600 italic">{record.pickupInspection.notes}</p>
              )}
              {record.pickupInspection.petPhotoAtPickup && (
                <a
                  href={record.pickupInspection.petPhotoAtPickup}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 font-bold hover:underline"
                >
                  View Pickup Photo <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          ) : (
            <p className="text-slate-400 italic">Kennel pickup inspection not recorded yet.</p>
          )}
        </div>

        {/* Medical Clinic */}
        <div className="card-clean p-4 bg-white border border-slate-200 rounded-md space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <Stethoscope className="w-4 h-4 text-blue-600" />
            <span>Veterinary Medical Area</span>
          </div>
          <div className="space-y-1.5">
            <p><span className="text-slate-500">Clinic:</span> <strong>{record.clinicInfo?.name || 'Pending Assignment'}</strong></p>
            {record.clinicInfo?.doctorName && (
              <p><span className="text-slate-500">Vet Doctor:</span> {record.clinicInfo.doctorName}</p>
            )}
            {record.clinicInfo?.address && (
              <p className="text-slate-500">{record.clinicInfo.address}</p>
            )}
            {record.clinicInfo?.mapUrl && (
              <a
                href={record.clinicInfo.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 font-bold hover:underline"
              >
                <MapPin className="w-3 h-3" /> Clinic Map <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {Array.isArray(med.proofDocs) && med.proofDocs.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {med.proofDocs.map((url: string, idx: number) => (
                  <a
                    key={`${url}-${idx}`}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[10px]"
                  >
                    <FileText className="w-3 h-3" /> Medical Proof {idx + 1}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Documents List (Non-Customer Only) */}
      {Array.isArray(record.documents) && record.documents.length > 0 && (
        <div className="card-clean p-4 bg-white border border-slate-200 rounded-md space-y-2">
          <span className="font-bold text-slate-900 block">Kennel &amp; Medical Documents ({record.documents.length})</span>
          <div className="flex flex-wrap gap-2">
            {record.documents.map((doc: any) => (
              <a
                key={doc.id}
                href={doc.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-50 border border-slate-200 hover:bg-blue-50 font-semibold text-slate-800"
              >
                <FileText className="w-3.5 h-3.5 text-blue-600" />
                <span>{doc.fileName || doc.type}</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
