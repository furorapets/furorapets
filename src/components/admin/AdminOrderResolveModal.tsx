'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import {
  X,
  RefreshCw,
  DollarSign,
  Store,
  Search,
  AlertTriangle,
  CheckCircle2,
  Repeat,
  Truck,
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';

interface AdminOrderResolveModalProps {
  order: any;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

/**
 * Admin Order Recovery Console: Reassign Replacement Pet/Vendor OR Issue Documented Customer Refund.
 * Designed for MEDICAL_FAILED, INSPECTION_FAILED, or Admin order recovery.
 */
export default function AdminOrderResolveModal({
  order,
  onClose,
  onSuccess,
}: AdminOrderResolveModalProps) {
  const [mode, setMode] = useState<'REASSIGN' | 'CANCEL_REFUND'>('REASSIGN');
  const [assignStrategy, setAssignStrategy] = useState<'PET' | 'VENDOR_ONLY'>(
    order?.vendorId ? 'VENDOR_ONLY' : 'PET'
  );

  const [availablePets, setAvailablePets] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [petSearch, setPetSearch] = useState('');

  const [selectedPetId, setSelectedPetId] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState(order?.vendorId || '');
  const [selectedAgentId, setSelectedAgentId] = useState(order?.agentId || '');
  const [procurementCost, setProcurementCost] = useState(
    order?.procurementCost ? String(order.procurementCost) : ''
  );
  const [reassignNotes, setReassignNotes] = useState('');

  // Refund form fields
  const [refundAmount, setRefundAmount] = useState(
    order?.advancePaid ? String(order.advancePaid) : '0'
  );
  const [refundRef, setRefundRef] = useState('');
  const [refundReason, setRefundReason] = useState(
    order?.medicalRecords?.[0]?.reason ||
      order?.inspections?.[0]?.failureReason ||
      'Medical / Physical Inspection criteria not met — Customer refunded cleanly'
  );
  const [refundProofUrl, setRefundProofUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    const loadResources = async () => {
      try {
        setLoadingOptions(true);
        const [petsRes, vendorsRes, agentsRes] = await Promise.all([
          fetch('/api/pets?status=AVAILABLE'),
          fetch('/api/vendors'),
          fetch('/api/users?role=DELIVERY_AGENT'),
        ]);
        const [petsData, vendorsData, agentsData] = await Promise.all([
          petsRes.json(),
          vendorsRes.json(),
          agentsRes.json(),
        ]);
        if (petsData.success) setAvailablePets(petsData.data || []);
        if (vendorsData.success) {
          setVendors(
            (vendorsData.data || []).filter(
              (v: any) => v.onboardingStatus === 'APPROVED' && !v.compliance?.hasExpiredCert
            )
          );
        }
        if (agentsData.success) setAgents(agentsData.data || []);
      } catch (e) {
        console.error('Failed loading reassignment options:', e);
      } finally {
        setLoadingOptions(false);
      }
    };
    loadResources();
  }, []);

  const filteredPets = useMemo(() => {
    const list = availablePets.filter((p) => p.id !== order?.petId);
    if (!petSearch.trim()) return list;
    const q = petSearch.toLowerCase().trim();
    return list.filter(
      (p) =>
        p.petId?.toLowerCase().includes(q) ||
        p.breed?.name?.toLowerCase().includes(q) ||
        p.colour?.toLowerCase().includes(q) ||
        p.vendor?.name?.toLowerCase().includes(q) ||
        p.sex?.toLowerCase().includes(q)
    );
  }, [availablePets, petSearch, order?.petId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const isAlreadyFailedState = ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(
      order.status
    );

    if (mode === 'REASSIGN') {
      if (assignStrategy === 'PET' && !selectedPetId) {
        setErrorMsg('Please select an available replacement pet.');
        return;
      }
      if (assignStrategy === 'VENDOR_ONLY' && !selectedVendorId) {
        setErrorMsg('Please select an alternate approved breeder / seller.');
        return;
      }
    } else {
      if (!refundReason.trim()) {
        setErrorMsg('Please provide a refund reason.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload: any = {
        orderId: order.id,
        decision: mode,
        forceRecovery: !isAlreadyFailedState,
      };

      if (mode === 'REASSIGN') {
        if (assignStrategy === 'PET') {
          payload.newPetId = selectedPetId;
          const petObj = availablePets.find((p) => p.id === selectedPetId);
          if (selectedVendorId) payload.newVendorId = selectedVendorId;
          else if (petObj?.vendorId) payload.newVendorId = petObj.vendorId;
        } else {
          payload.newVendorId = selectedVendorId;
        }
        payload.newAgentId = selectedAgentId || null;
        if (procurementCost.trim()) payload.procurementCost = Number(procurementCost);
        payload.notes = reassignNotes.trim() || 'Admin reassigned replacement companion';
      } else {
        payload.refundAmount = Number(refundAmount || 0);
        payload.refundRef = refundRef.trim() || null;
        payload.refundProofUrl = refundProofUrl || null;
        payload.notes = refundReason.trim();
      }

      const res = await fetch('/api/medical/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to resolve order');
      }

      setSuccessMsg(
        mode === 'CANCEL_REFUND'
          ? 'Customer refund processed and confirmation queued cleanly.'
          : 'Order reassigned cleanly! Replacement flow active.'
      );
      await onSuccess();
      setTimeout(() => onClose(), 800);
    } catch (err: any) {
      setErrorMsg(err.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-[60] p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="card-clean max-w-2xl w-full p-6 space-y-4 rounded-md bg-white max-h-[92vh] overflow-y-auto my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> Admin Recovery &amp; Resolution Console
            </span>
            <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
              Order {order.orderId} &bull; {order.customerName}
            </h3>
            <p className="text-xs text-slate-500">
              Current Status: <strong className="text-slate-800">{getOrderStatusMeta(order.status).label}</strong> &bull; Requested: {order.breed?.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(order.medicalRecords?.[0]?.reason || order.inspections?.[0]?.failureReason) && (
          <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-900">
            <strong className="block text-[10px] uppercase tracking-wider text-rose-700 mb-0.5">
              Reported Failure / Rejection Reason
            </strong>
            <span>{order.medicalRecords?.[0]?.reason || order.inspections?.[0]?.failureReason}</span>
          </div>
        )}

        {/* Decision Tabs */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-md text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setMode('REASSIGN');
              setErrorMsg('');
            }}
            className={`py-2.5 px-3 rounded-md transition flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'REASSIGN'
                ? 'bg-white text-slate-900'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Repeat className="w-4 h-4 text-emerald-600" />
            Reassign Another Pet / Breeder
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('CANCEL_REFUND');
              setErrorMsg('');
            }}
            className={`py-2.5 px-3 rounded-md transition flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'CANCEL_REFUND'
                ? 'bg-white text-rose-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <DollarSign className="w-4 h-4 text-rose-600" />
            Issue Customer Refund
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mode === 'REASSIGN' ? (
            <div className="space-y-4">
              {/* Reassignment Strategy */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAssignStrategy('PET')}
                  className={`p-3 rounded-md border text-left transition cursor-pointer ${
                    assignStrategy === 'PET'
                      ? 'border-emerald-500 bg-emerald-50/50 border-2 border-emerald-500'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900">Select Available Pet Directly</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Pick a ready pet from any Vendor and restart dispatch cleanly.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setAssignStrategy('VENDOR_ONLY')}
                  className={`p-3 rounded-md border text-left transition cursor-pointer ${
                    assignStrategy === 'VENDOR_ONLY'
                      ? 'border-blue-500 bg-blue-50/50 border-2 border-blue-500'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900">Return / Reassign to Breeder for New Pet</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Return failed pet &amp; send replacement order back to this or another Breeder.
                  </p>
                </button>
              </div>

              {loadingOptions ? (
                <div className="py-6 flex items-center justify-center gap-2 text-slate-400">
                  <RefreshCw className="w-4 h-4 animate-spin" /> Loading available pets and approved vendors...
                </div>
              ) : assignStrategy === 'PET' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Available Replacement Pets Across All Vendors ({filteredPets.length})
                    </label>
                    <div className="relative w-56">
                      <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={petSearch}
                        onChange={(e) => setPetSearch(e.target.value)}
                        placeholder="Search breed, pet ID, vendor..."
                        className="w-full pl-7 pr-2.5 py-1.5 border border-slate-200 rounded text-[11px]"
                      />
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {filteredPets.length === 0 ? (
                      <div className="p-6 text-center border border-dashed border-slate-200 rounded-md text-slate-400">
                        No available replacement pets match your filter. Try &ldquo;Assign Another Vendor First&rdquo;.
                      </div>
                    ) : (
                      filteredPets.map((p) => {
                        const isChosen = selectedPetId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSelectedPetId(p.id);
                              if (p.vendorId) setSelectedVendorId(p.vendorId);
                            }}
                            className={`w-full p-2.5 rounded-md border flex items-center justify-between text-left transition cursor-pointer ${
                              isChosen
                                ? 'border-emerald-600 bg-emerald-50/70 border-2 border-emerald-500'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-11 h-11 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-400">
                                {p.photos?.[0] ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={p.photos[0]}
                                    alt={p.petId}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  'PET'
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <span className="font-mono">{p.petId}</span>
                                  <span>&bull; {p.breed?.name}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {p.sex} &bull; {p.colour} &bull; Age: {p.age || 'N/A'}
                                </div>
                                <div className="text-[10px] font-semibold text-blue-700 mt-0.5 flex items-center gap-1">
                                  <Store className="w-3 h-3" />
                                  Vendor: {p.vendor?.name || 'Furora In-House Inventory'}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded text-[10px] font-bold shrink-0 ${
                                isChosen
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isChosen ? 'Selected' : 'Choose'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Select Approved Vendor / Kennel *
                  </label>
                  <select
                    value={selectedVendorId}
                    onChange={(e) => setSelectedVendorId(e.target.value)}
                    required
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white font-semibold"
                  >
                    <option value="">-- Choose Approved Kennel Partner --</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.email}) {v.id === order.vendorId ? '[Current]' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1">
                    <Truck className="w-3 h-3 text-slate-400" /> Delivery Agent (Only after Breeder Accepts)
                  </label>
                  <select
                    value={selectedAgentId}
                    onChange={(e) => setSelectedAgentId(e.target.value)}
                    disabled={assignStrategy === 'VENDOR_ONLY'}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">-- Unassigned / Assign After Breeder Accepts --</option>
                    {assignStrategy === 'PET' &&
                      agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.assignedHub || a.email})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Vendor Settlement Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={procurementCost}
                    onChange={(e) => setProcurementCost(e.target.value)}
                    placeholder="e.g. 25000"
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Admin Reassignment Notes
                </label>
                <input
                  type="text"
                  value={reassignNotes}
                  onChange={(e) => setReassignNotes(e.target.value)}
                  placeholder="Optional internal note for replacement pet allocation"
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                Issuing a refund sets Order status to <strong>CANCELLED_REFUNDED</strong>, sets payment status to{' '}
                <strong>REFUNDED</strong>, releases any failed pet back to the breeder, and sends a Furora Refund Email to the customer.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Refund Amount (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Bank UTR / Gateway Refund Ref
                  </label>
                  <input
                    type="text"
                    value={refundRef}
                    onChange={(e) => setRefundRef(e.target.value)}
                    placeholder="e.g. rfnd_Pqr9876 / UTR12345"
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Refund Reason / Audit Note *
                </label>
                <textarea
                  rows={2}
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>

              <FileUploadField
                label="Refund Payment Proof (Optional)"
                badge="Admin Proof"
                badgeColor="bg-slate-100 text-slate-700"
                description="Upload payment gateway or bank transfer screenshot/PDF"
                value={refundProofUrl}
                onChange={(url) => setRefundProofUrl(url)}
                folder="refunds"
                required={false}
              />
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-5 py-2 text-white rounded-md text-xs font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer ${
                mode === 'CANCEL_REFUND'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {submitting
                ? 'Processing...'
                : mode === 'CANCEL_REFUND'
                ? 'Confirm Customer Refund'
                : 'Confirm Reassignment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
