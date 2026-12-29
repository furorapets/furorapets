'use client';

import React, { useEffect, useState } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import Link from 'next/link';
import {
  X,
  Truck,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Phone,
  Mail,
  MapPin,
  Clock,
  ExternalLink,
  Stethoscope,
  RotateCcw,
  FileText,
} from 'lucide-react';
import { useBodyScrollLock } from '@/hooks/use-scroll-lock';

interface DeliveryAgentStatementModalProps {
  agentId: string;
  agentName?: string;
  onClose: () => void;
}

export default function DeliveryAgentStatementModal({
  agentId,
  agentName,
  onClose,
}: DeliveryAgentStatementModalProps) {
  useBodyScrollLock(true);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<any | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'DELIVERED' | 'FAILED' | 'REDELIVERED' | 'ACTIVE'>('ALL');

  const fetchStatement = async (month: string) => {
    setLoading(true);
    setError('');
    try {
      const q = month && month !== 'ALL' ? `?month=${encodeURIComponent(month)}` : '';
      const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}${q}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to load delivery agent statement');
      }
      setData(json.data);
    } catch (err: any) {
      setError(err.message || 'Unable to load statement');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (agentId) fetchStatement(selectedMonth);
  }, [agentId, selectedMonth]);

  const filteredOrders = (data?.orders || []).filter((o: any) => {
    if (outcomeFilter === 'DELIVERED') return o.status === 'DELIVERY_COMPLETED';
    if (outcomeFilter === 'FAILED') {
      return o.status === 'MEDICAL_FAILED' || o.status === 'INSPECTION_FAILED' || o.wasPreviouslyFailed;
    }
    if (outcomeFilter === 'REDELIVERED') return Boolean(o.isFailedThenRedelivered);
    if (outcomeFilter === 'ACTIVE') {
      return !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED', 'MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status);
    }
    return true;
  });

  const summary = data?.summary || {};
  const monthSummary = data?.monthSummary || [];
  const agent = data?.agent;

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center z-[70] p-4 overflow-y-auto overscroll-contain modal-backdrop"
      onClick={onClose}
    >
      <div
        className="card-clean max-w-5xl w-full p-6 space-y-5 rounded-md bg-white max-h-[92vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-md bg-slate-900 text-white flex items-center justify-center font-extrabold text-sm">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600">
                Delivery Agent Complete History &amp; Monthly Ledger
              </span>
              <h2 className="text-lg font-extrabold text-slate-900">
                {agent?.name || agentName || 'Delivery Executive'}
              </h2>
              {agent && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-0.5">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Mail className="w-3 h-3 text-slate-400" /> {agent.email}
                  </span>
                  {agent.phone && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="w-3 h-3 text-slate-400" /> {agent.phone}
                    </span>
                  )}
                  {agent.assignedHub && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400" /> {agent.assignedHub}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
            aria-label="Close delivery agent statement"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Month Calendar & Outcome Filter Toolbar */}
        <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-700 inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" /> Month Filter:
            </span>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || 'ALL')}
              aria-label="Filter delivery trips by month"
              className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <option value="ALL">Select Month (All)</option>
              {Array.from({ length: 12 }, (_, idx) => {
                const d = new Date();
                d.setDate(1);
                d.setMonth(d.getMonth() - idx);
                const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const lbl = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
                return (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={() => setSelectedMonth('ALL')}
              className={`px-3 py-1 rounded-md font-bold transition ${
                selectedMonth === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              All Months
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: 'All Trips' },
              { id: 'DELIVERED', label: 'Delivered' },
              { id: 'FAILED', label: 'With Failures' },
              { id: 'REDELIVERED', label: 'Failed -> Re-delivered' },
              { id: 'ACTIVE', label: 'In Progress' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOutcomeFilter(f.id as any)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                  outcomeFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin" /> Loading full delivery statement...
          </div>
        ) : error ? (
          <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        ) : (
          <>
            {/* Lifetime Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Trips</div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">{summary.totalTrips ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Delivered</div>
                <div className="text-xl font-extrabold text-emerald-900 mt-1">{summary.deliveredCount ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200">
                <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Current Failed</div>
                <div className="text-xl font-extrabold text-rose-900 mt-1">
                  {(summary.pickupFailedCount || 0) + (summary.medicalFailedCount || 0)}
                </div>
                <div className="text-[10px] text-rose-700">
                  {summary.medicalFailedCount || 0} Medical • {summary.pickupFailedCount || 0} Pickup
                </div>
              </div>
              <div className="p-3.5 rounded-md bg-blue-50 border border-blue-200">
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Failed &rarr; Re-delivered</div>
                <div className="text-xl font-extrabold text-blue-900 mt-1">{summary.failedThenRedeliveredCount ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Active / Transit</div>
                <div className="text-xl font-extrabold text-amber-900 mt-1">{summary.inProgressCount ?? 0}</div>
              </div>
            </div>

            {/* Month-Wise Performance Breakdown */}
            {monthSummary.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Month-Wise Delivery Breakdown (Click row to filter)
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 px-3">Month</th>
                        <th className="py-2.5 px-3 text-center">Trips</th>
                        <th className="py-2.5 px-3 text-center text-emerald-700">Delivered</th>
                        <th className="py-2.5 px-3 text-center text-rose-700">Pickup Fail</th>
                        <th className="py-2.5 px-3 text-center text-rose-700">Medical Fail</th>
                        <th className="py-2.5 px-3 text-center text-blue-700">Re-Delivered</th>
                        <th className="py-2.5 px-3 text-center">In Progress</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthSummary.map((m: any) => (
                        <tr
                          key={m.month}
                          onClick={() => setSelectedMonth(selectedMonth === m.month ? 'ALL' : m.month)}
                          className={`cursor-pointer transition ${
                            selectedMonth === m.month ? 'bg-blue-50 font-bold' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-3 font-semibold text-slate-900">{m.label}</td>
                          <td className="py-2 px-3 text-center font-mono">{m.total}</td>
                          <td className="py-2 px-3 text-center font-mono text-emerald-700 font-bold">{m.delivered}</td>
                          <td className="py-2 px-3 text-center font-mono text-rose-700">{m.pickupFailed}</td>
                          <td className="py-2 px-3 text-center font-mono text-rose-700">{m.medicalFailed}</td>
                          <td className="py-2 px-3 text-center font-mono text-blue-700 font-bold">{m.failedThenRedelivered}</td>
                          <td className="py-2 px-3 text-center font-mono text-amber-700">{m.inProgress}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Complete Order Ledger */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Detailed Trip History ({filteredOrders.length})
                </h3>
                {selectedMonth !== 'ALL' && (
                  <span className="text-[11px] font-bold text-blue-700">Filtered Month: {selectedMonth}</span>
                )}
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-3">Order &amp; Date</th>
                      <th className="py-2.5 px-3">Pet &amp; Clinic</th>
                      <th className="py-2.5 px-3">Customer Destination</th>
                      <th className="py-2.5 px-3">Outcome / Failure Trace</th>
                      <th className="py-2.5 px-3 text-right">Records</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          No trips match the selected month/outcome filter.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((o: any) => (
                        <tr key={o.id} className="hover:bg-slate-50/70 align-top">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-slate-900">{o.orderId}</div>
                            <div className="text-[10px] text-slate-500">
                              {new Date(o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-800">{o.breed?.name || 'Pet'}</div>
                            {o.pet?.petId && (
                              <div className="text-[10px] font-mono text-blue-700">{o.pet.petId}</div>
                            )}
                            {o.vetClinicName && (
                              <div className="text-[10px] text-blue-700 flex items-center gap-1 mt-0.5">
                                <Stethoscope className="w-3 h-3" /> {o.vetClinicName}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 max-w-[210px]">
                            <div className="font-semibold text-slate-800">{o.customerName}</div>
                            <div className="text-[10px] text-slate-500 line-clamp-2">{o.deliveryAddress}</div>
                          </td>

                          <td className="py-2.5 px-3 space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                                o.status === 'DELIVERY_COMPLETED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : o.status === 'MEDICAL_FAILED' || o.status === 'INSPECTION_FAILED'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : o.status === 'CANCELLED_REFUNDED'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {getOrderStatusMeta(o.status).label}
                            </span>

                            {o.isFailedThenRedelivered && (
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 ml-1">
                                <RotateCcw className="w-2.5 h-2.5" /> Failed &rarr; Re-delivered
                              </div>
                            )}

                            {o.latestFailReason && (
                              <div className="text-[10px] text-rose-700 bg-rose-50/80 border border-rose-200/70 rounded px-2 py-1 max-w-[260px]">
                                <AlertTriangle className="w-3 h-3 inline mr-1" />
                                Prior Fail Reason: {o.latestFailReason}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                            {o.deliveryRecord?.signedDeliveryReport && (
                              <a
                                href={o.deliveryRecord.signedDeliveryReport}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold"
                                title="View signed handover document"
                              >
                                <FileText className="w-3 h-3" /> Signed Doc
                              </a>
                            )}
                            <Link
                              href={`/admin/orders?q=${encodeURIComponent(o.orderId)}`}
                              onClick={onClose}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold"
                            >
                              <span>Inspect</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
