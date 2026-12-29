'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import {
  X,
  Store,
  DollarSign,
  Stethoscope,
  Calendar,
  Search,
  Download,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  FileText,
  ExternalLink,
  MapPin,
  Phone,
  Mail,
  ChevronDown,
  ChevronUp,
  Edit2,
  Award,
  RefreshCw,
} from 'lucide-react';

interface BreederStatementModalProps {
  vendorId: string;
  onClose: () => void;
  onOpenOverwrite?: (vendor: any) => void;
  onOpenCertRenewal?: (vendorId: string) => void;
}

export default function BreederStatementModal({
  vendorId,
  onClose,
  onOpenOverwrite,
  onOpenCertRenewal,
}: BreederStatementModalProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [breederData, setBreederData] = useState<any | null>(null);

  const [activeTab, setActiveTab] = useState<'ORDERS' | 'PAYMENTS' | 'CERTIFICATES'>('ORDERS');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [payoutFilter, setPayoutFilter] = useState('ALL');
  const [medicalFilter, setMedicalFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const loadStatement = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(vendorId)}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load breeder history');
      }
      setBreederData(data.data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not load breeder statement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatement();
  }, [vendorId]);

  const filteredOrders = useMemo(() => {
    const orders = breederData?.vendorOrders || [];
    return orders.filter((o: any) => {
      if (monthFilter !== 'ALL' && o.monthKey !== monthFilter) return false;
      if (payoutFilter === 'PAID' && o.vendorPayoutStatus !== 'SETTLED') return false;
      if (payoutFilter === 'UNPAID' && (o.vendorPayoutStatus === 'SETTLED' || o.isVoided)) return false;
      if (payoutFilter === 'VOIDED' && !o.isVoided) return false;
      if (medicalFilter !== 'ALL' && o.medicalOutcome !== medicalFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          o.orderId?.toLowerCase().includes(q) ||
          o.breed?.name?.toLowerCase().includes(q) ||
          o.pet?.petId?.toLowerCase().includes(q) ||
          o.clinicInfo?.vetClinicName?.toLowerCase().includes(q) ||
          o.vendorPayoutRef?.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [breederData, monthFilter, payoutFilter, medicalFilter, searchQuery]);

  const handleExportCsv = () => {
    if (!breederData) return;
    const headers = [
      'Order ID',
      'Month',
      'Date & Time (IST)',
      'Breed',
      'Pet ID',
      'Order Status',
      'Clinic',
      'Medical Outcome',
      'Medical Reason',
      'Discussed Amount (INR)',
      'Paid Amount (INR)',
      'Unpaid Amount (INR)',
      'Payout Status',
      'Bank UTR / Ref',
      'Paid At',
    ];
    const rows = filteredOrders.map((o: any) => [
      o.orderId,
      o.monthLabel,
      new Date(o.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      o.breed?.name || '',
      o.pet?.petId || '',
      o.status,
      o.clinicInfo?.vetClinicName || '',
      o.medicalOutcome,
      o.latestMedical?.reason || '',
      o.discussedAmount || 0,
      o.paidAmount || 0,
      o.unpaidAmount || 0,
      o.vendorPayoutStatus || '',
      o.vendorPayoutRef || '',
      o.vendorPayoutAt ? new Date(o.vendorPayoutAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '',
    ]);

    const csvContent =
      [headers, ...rows]
        .map((row) => row.map((v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Breeder-Statement-${breederData.name.replace(/[^a-zA-Z0-9]/g, '_')}-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fs = breederData?.financialSummary || {
    totalDiscussed: 0,
    totalActiveDiscussed: 0,
    totalPaid: 0,
    totalUnpaid: 0,
    totalEscrowHold: 0,
    totalEligibleForPayout: 0,
    voidedAmount: 0,
    settledOrdersCount: 0,
    unpaidOrdersCount: 0,
    totalOrders: 0,
    medicalApprovedCount: 0,
    medicalFailedCount: 0,
    pendingMedicalCount: 0,
  };

  const comp = breederData?.compliance || { hasExpiredCert: false, hasExpiringSoonCert: false, certificates: [] };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-md w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-900 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-md bg-amber-500/20 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold tracking-tight break-words">
                  {breederData?.name || 'Breeder / Seller Complete Statement'}
                </h2>
                {comp.hasExpiredCert ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-500 text-white whitespace-nowrap">
                    CERT EXPIRED (BLOCKED)
                  </span>
                ) : comp.hasExpiringSoonCert ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-400 text-slate-950 whitespace-nowrap">
                    CERT EXPIRING SOON
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 whitespace-nowrap">
                    COMPLIANCE ACTIVE
                  </span>
                )}
              </div>
              {breederData && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 mt-1">
                  <span className="flex items-center gap-1 break-all">
                    <Mail className="w-3 h-3 text-slate-400 shrink-0" /> {breederData.email}
                  </span>
                  {breederData.phone && (
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" /> {breederData.phone}
                    </span>
                  )}
                  {breederData.kennelRegNumber && (
                    <span className="font-mono text-amber-300 break-all">Reg: {breederData.kennelRegNumber}</span>
                  )}
                  {breederData.address && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" /> {breederData.address}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap shrink-0">
            {breederData && onOpenCertRenewal && (
              <button
                type="button"
                onClick={() => onOpenCertRenewal(breederData.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" />
                <span>Renew Certificates</span>
              </button>
            )}
            {breederData && onOpenOverwrite && (
              <button
                type="button"
                onClick={() => onOpenOverwrite(breederData)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer border border-white/15"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer border border-white/15"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5 text-xs bg-[#fafbfc]">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 space-y-2">
              <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
              <span className="font-semibold">Loading complete breeder / seller ledger &amp; history...</span>
            </div>
          ) : errorMsg ? (
            <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {errorMsg}
            </div>
          ) : (
            <>
              {/* Financial & Medical Summary KPI Strip */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="p-4 rounded-md bg-white border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Total Discussed Quote
                  </span>
                  <span className="text-xl font-extrabold text-slate-900 mt-1 block">
                    ₹{fs.totalDiscussed.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Active: ₹{fs.totalActiveDiscussed.toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="p-4 rounded-md bg-emerald-50/70 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                    Total Amount Paid
                  </span>
                  <span className="text-xl font-extrabold text-emerald-800 mt-1 block">
                    ₹{fs.totalPaid.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700">
                    {fs.settledOrdersCount} Settled Payout(s)
                  </span>
                </div>

                <div className="p-4 rounded-md bg-amber-50/70 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                    Total Amount Unpaid
                  </span>
                  <span className="text-xl font-extrabold text-amber-900 mt-1 block">
                    ₹{fs.totalUnpaid.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[10px] font-semibold text-amber-800">
                    Ready: ₹{fs.totalEligibleForPayout.toLocaleString('en-IN')} • Escrow: ₹{fs.totalEscrowHold.toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="p-4 rounded-md bg-white border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Medical Clinic Results
                  </span>
                  <span className="text-xl font-extrabold text-slate-900 mt-1 block">
                    {fs.medicalApprovedCount} Passed / {fs.medicalFailedCount} Failed
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {fs.pendingMedicalCount} Pending Check &bull; {fs.totalOrders} Total Orders
                  </span>
                </div>

                <div className="p-4 rounded-md bg-white border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Voided / Failed Orders
                  </span>
                  <span className="text-xl font-extrabold text-rose-700 mt-1 block">
                    ₹{fs.voidedAmount.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Declined or failed checks (non-payable)
                  </span>
                </div>
              </div>

              {/* Monthly Summary Strip */}
              {breederData.monthlySummary && breederData.monthlySummary.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-blue-600" />
                      Month-by-Month Orders &amp; Financials (Click Month to Filter)
                    </span>
                    {monthFilter !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => setMonthFilter('ALL')}
                        className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        Reset Month Filter
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setMonthFilter('ALL')}
                      className={`px-3 py-1.5 rounded-md border text-left shrink-0 cursor-pointer transition ${
                        monthFilter === 'ALL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="font-bold block text-[11px]">All Months ({fs.totalOrders})</span>
                      <span className="text-[10px] opacity-80">₹{fs.totalPaid.toLocaleString('en-IN')} Paid</span>
                    </button>
                    {breederData.monthlySummary.map((m: any) => (
                      <button
                        key={m.monthKey}
                        type="button"
                        onClick={() => setMonthFilter(monthFilter === m.monthKey ? 'ALL' : m.monthKey)}
                        className={`px-3 py-1.5 rounded-md border text-left shrink-0 cursor-pointer transition ${
                          monthFilter === m.monthKey
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        <span className="font-bold block text-[11px]">
                          {m.monthLabel} ({m.orderCount})
                        </span>
                        <span className="text-[10px] opacity-90">
                          Discussed ₹{m.discussed.toLocaleString('en-IN')} • Paid ₹{m.paid.toLocaleString('en-IN')} • Due ₹{m.unpaid.toLocaleString('en-IN')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tabs */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                {[
                  { id: 'ORDERS', label: `All Orders & Medical History (${filteredOrders.length})` },
                  { id: 'PAYMENTS', label: `Paid & Unpaid Financial Ledger (${breederData.paymentLedger?.length || 0})` },
                  { id: 'CERTIFICATES', label: `Certificates & Compliance (${comp.certificates?.length || 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id as any)}
                    className={`px-3.5 py-2 rounded-md font-bold text-xs cursor-pointer transition ${
                      activeTab === t.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {activeTab === 'ORDERS' && (
                <div className="space-y-3">
                  {/* Filters */}
                  <div className="flex flex-wrap items-center gap-2.5 bg-white p-3 rounded-md border border-slate-200">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search Order ID, Pet ID, Breed, Clinic, or UTR..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-200 text-xs"
                      />
                    </div>
                    <select
                      value={payoutFilter}
                      onChange={(e) => setPayoutFilter(e.target.value)}
                      className="px-3 py-2 rounded-md border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
                    >
                      <option value="ALL">All Payouts</option>
                      <option value="PAID">Paid Only</option>
                      <option value="UNPAID">Unpaid / Balance Due</option>
                      <option value="VOIDED">Voided / Failed</option>
                    </select>
                    <select
                      value={medicalFilter}
                      onChange={(e) => setMedicalFilter(e.target.value)}
                      className="px-3 py-2 rounded-md border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
                    >
                      <option value="ALL">All Medical Outcomes</option>
                      <option value="APPROVED">Medical Passed</option>
                      <option value="FAILED">Medical Failed</option>
                      <option value="PENDING">Medical Pending</option>
                    </select>
                  </div>

                  {/* Chronological Orders & Full Detail List */}
                  {filteredOrders.length === 0 ? (
                    <div className="p-8 text-center bg-white border border-dashed border-slate-200 rounded-md text-slate-400">
                      No orders found for the selected filters.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredOrders.map((o: any) => {
                        const isExpanded = expandedOrderId === o.id;
                        return (
                          <div key={o.id} className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono font-extrabold text-sm text-slate-900">{o.orderId}</span>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                    {o.monthLabel}
                                  </span>
                                  <span className="text-[11px] text-slate-500 font-mono">
                                    {new Date(o.createdAt).toLocaleString('en-IN', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                      timeZone: 'Asia/Kolkata',
                                    })} IST
                                  </span>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    {getOrderStatusMeta(o.status).label}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-700 font-semibold flex flex-wrap items-center gap-2">
                                  <span>{o.breed?.name} ({o.category?.name})</span>
                                  {o.pet && (
                                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                      Pet: {o.pet.petId} • {o.pet.sex} • {o.pet.colour}
                                      {o.pet.microchipNumber ? ` • Chip ${o.pet.microchipNumber}` : ''}
                                    </span>
                                  )}
                                  {o.createdByRole && (
                                    <span className="text-[10px] text-slate-400">
                                      Created by: {o.createdByName || o.createdByRole} ({o.createdByRole})
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Financial Pills per Order */}
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <div className="px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-right">
                                  <span className="text-[9px] uppercase font-bold text-slate-400 block">Discussed</span>
                                  <span className="font-mono font-bold text-slate-900">
                                    ₹{Number(o.discussedAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <div className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-right">
                                  <span className="text-[9px] uppercase font-bold text-emerald-700 block">Paid</span>
                                  <span className="font-mono font-bold text-emerald-800">
                                    ₹{Number(o.paidAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <div
                                  className={`px-2.5 py-1 rounded-md border text-right ${
                                    o.unpaidAmount > 0 ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'
                                  }`}
                                >
                                  <span className="text-[9px] uppercase font-bold text-slate-500 block">
                                    {o.isVoided ? 'Voided' : 'Unpaid Due'}
                                  </span>
                                  <span className="font-mono font-bold text-slate-900">
                                    ₹{Number(o.unpaidAmount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                                  className="px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>{isExpanded ? 'Hide Details' : 'Medical & Timeline'}</span>
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </div>

                            {/* Quick Summary Strip: Medical & Payout */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-[11px]">
                              <div className="p-2.5 rounded-md bg-slate-50 border border-slate-100">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                                  Medical Clinic Check
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5 font-bold">
                                  {o.medicalOutcome === 'APPROVED' ? (
                                    <span className="text-emerald-700 flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5" /> APPROVED
                                    </span>
                                  ) : o.medicalOutcome === 'FAILED' ? (
                                    <span className="text-rose-700 flex items-center gap-1">
                                      <XCircle className="w-3.5 h-3.5" /> FAILED
                                    </span>
                                  ) : (
                                    <span className="text-amber-700 flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5" /> PENDING CLINIC
                                    </span>
                                  )}
                                  <span className="text-slate-600 font-medium truncate">
                                    {o.clinicInfo?.vetClinicName ? `• ${o.clinicInfo.vetClinicName}` : ''}
                                  </span>
                                </div>
                                {o.latestMedical?.reason && (
                                  <p className="text-rose-700 mt-0.5 italic">Reason: {o.latestMedical.reason}</p>
                                )}
                                {o.petReturnInfo?.hasFailure && (
                                  <div className="mt-1 pt-1 border-t border-slate-200/70 flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                                        o.petReturnInfo.physicallyReturnedToBreeder
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-rose-100 text-rose-800'
                                      }`}
                                    >
                                      {o.petReturnInfo.physicallyReturnedToBreeder
                                        ? '✓ Pet Returned to Breeder'
                                        : '⚠ Pending Return to Breeder'}
                                    </span>
                                    {!o.petReturnInfo.physicallyReturnedToBreeder && o.pet?.id && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            const r = await fetch(`/api/pets/${encodeURIComponent(o.pet.id)}/return-ack`, {
                                              method: 'POST',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({ notes: 'Admin confirmed failed pet physically returned to breeder area.' }),
                                            });
                                            const data = await r.json().catch(() => ({}));
                                            if (!r.ok) {
                                              throw new Error(data.error || 'Failed to confirm failed pet return.');
                                            }
                                            await loadStatement();
                                          } catch (err: any) {
                                            alert(err?.message || 'Error confirming failed pet return.');
                                          }
                                        }}
                                        className="px-2 py-0.5 rounded bg-rose-700 hover:bg-rose-800 text-white text-[9px] font-bold cursor-pointer"
                                      >
                                        Confirm Returned
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="p-2.5 rounded-md bg-slate-50 border border-slate-100">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                                  Kennel Pickup &amp; Agent
                                </span>
                                <p className="font-semibold text-slate-800 mt-0.5">
                                  {o.agent ? `${o.agent.name} (${o.agent.phone || 'Agent'})` : 'No delivery agent assigned'}
                                </p>
                                {o.latestInspection && (
                                  <p className="text-slate-500 mt-0.5">
                                    Inspection: <strong>{o.latestInspection.result}</strong> (
                                    {new Date(o.latestInspection.timestamp).toLocaleString('en-IN', {
                                      day: '2-digit',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      timeZone: 'Asia/Kolkata',
                                    })})
                                  </p>
                                )}
                              </div>

                              <div className="p-2.5 rounded-md bg-slate-50 border border-slate-100">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                                  Settlement Reference
                                </span>
                                <p className="font-semibold text-slate-800 mt-0.5">
                                  {o.vendorPayoutStatus}
                                  {o.vendorPayoutRef ? ` • UTR: ${o.vendorPayoutRef}` : ''}
                                </p>
                                {o.vendorPayoutAt && (
                                  <p className="text-emerald-700 font-mono text-[10px] mt-0.5">
                                    Settled: {new Date(o.vendorPayoutAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                                  </p>
                                )}
                                {o.vendorPayoutProofUrl && (
                                  <a
                                    href={o.vendorPayoutProofUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-emerald-700 hover:underline"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span>View Payment Proof</span>
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                              </div>
                            </div>

                            {/* Expanded Medical Proofs, Docs & Complete Step-by-Step Timeline */}
                            {isExpanded && (
                              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
                                {/* Documents & Medical Proofs */}
                                <div className="space-y-2">
                                  <h5 className="font-bold text-slate-900 uppercase text-[10px] tracking-wider">
                                    Medical Certificates &amp; Order Documents ({(o.documents?.length || 0) + (o.medicalDocs?.length || 0)})
                                  </h5>
                                  <div className="space-y-1.5">
                                    {o.medicalDocs?.map((url: string, idx: number) => (
                                      <a
                                        key={`med_${idx}`}
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex items-center justify-between p-2 rounded-md bg-blue-50 border border-blue-200 text-blue-900 hover:bg-blue-100 transition"
                                      >
                                        <span className="font-bold flex items-center gap-1.5">
                                          <Stethoscope className="w-3.5 h-3.5" /> Medical Report / Certificate #{idx + 1}
                                        </span>
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </a>
                                    ))}
                                    {o.documents?.map((d: any) => (
                                      <a
                                        key={d.id}
                                        href={d.fileUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex items-center justify-between p-2 rounded-md bg-slate-50 border border-slate-200 text-slate-800 hover:bg-slate-100 transition"
                                      >
                                        <span className="font-semibold truncate flex items-center gap-1.5">
                                          <FileText className="w-3.5 h-3.5 text-slate-500" />
                                          {d.fileName} ({d.type})
                                        </span>
                                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                      </a>
                                    ))}
                                  </div>
                                </div>

                                {/* Step-by-Step Timestamps */}
                                <div className="space-y-2">
                                  <h5 className="font-bold text-slate-900 uppercase text-[10px] tracking-wider">
                                    Exact Date &amp; Time Event Trail
                                  </h5>
                                  {(!o.milestones || o.milestones.length === 0) ? (
                                    <p className="text-slate-400 italic">No granular audit timestamps logged.</p>
                                  ) : (
                                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                                      {o.milestones.map((ev: any) => (
                                        <div key={ev.id} className="p-2 rounded-md bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                                          <div>
                                            <span className="font-bold text-slate-800 block">{ev.action.replace(/_/g, ' ')}</span>
                                            {(ev.fromState || ev.toState) && (
                                              <span className="text-[10px] text-slate-500">
                                                {ev.fromState || 'START'} &rarr; {ev.toState || ''}
                                              </span>
                                            )}
                                          </div>
                                          <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                            {new Date(ev.timestamp).toLocaleString('en-IN', {
                                              day: '2-digit',
                                              month: 'short',
                                              year: 'numeric',
                                              hour: '2-digit',
                                              minute: '2-digit',
                                              timeZone: 'Asia/Kolkata',
                                            })}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'PAYMENTS' && (
                <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400">
                        <tr>
                          <th className="py-3 px-4">Order / Date</th>
                          <th className="py-3 px-4">Breed &amp; Pet</th>
                          <th className="py-3 px-4 text-right">Discussed Quote</th>
                          <th className="py-3 px-4 text-right">Paid</th>
                          <th className="py-3 px-4 text-right">Unpaid Balance</th>
                          <th className="py-3 px-4">Status &amp; UTR</th>
                          <th className="py-3 px-4">Paid At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(breederData.paymentLedger || []).length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-slate-400">
                              No procurement quotes or payouts recorded yet.
                            </td>
                          </tr>
                        ) : (
                          breederData.paymentLedger.map((p: any) => (
                            <tr key={p.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <span className="font-mono font-bold text-slate-900 block">{p.orderId}</span>
                                <span className="text-[10px] text-slate-400">
                                  {p.monthLabel} • {new Date(p.createdAt).toLocaleDateString('en-IN')}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <span className="font-semibold text-slate-800">{p.breedName}</span>
                                {p.petId && <span className="font-mono text-[10px] text-slate-500 block">{p.petId}</span>}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold">
                                ₹{Number(p.discussedAmount || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                                ₹{Number(p.paidAmount || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-amber-800">
                                ₹{Number(p.unpaidAmount || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-4">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800">
                                  {p.status}
                                </span>
                                {p.ref && <span className="font-mono text-[10px] text-slate-500 block mt-0.5">UTR: {p.ref}</span>}
                                {p.proofUrl && (
                                  <a
                                    href={p.proofUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:underline mt-0.5"
                                  >
                                    <FileText className="w-2.5 h-2.5" />
                                    <span>View Payment Proof</span>
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                                {p.notes && <span className="text-[10px] text-slate-400 italic block">{p.notes}</span>}
                              </td>
                              <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                                {p.settledAt ? new Date(p.settledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'CERTIFICATES' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {comp.certificates.map((cert: any) => (
                      <div key={cert.key} className="p-4 rounded-md bg-white border border-slate-200 flex items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{cert.label}</span>
                            <span
                              className={`text-[10px] font-extrabold px-2 py-0.5 rounded ${
                                cert.status === 'EXPIRED'
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : cert.status === 'EXPIRING_SOON'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : cert.status === 'VALID'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {cert.status === 'EXPIRED'
                                ? 'EXPIRED'
                                : cert.status === 'EXPIRING_SOON'
                                ? `EXPIRING IN ${cert.daysRemaining}D`
                                : cert.status === 'VALID'
                                ? `VALID (${cert.daysRemaining}D LEFT)`
                                : 'NO EXPIRY DATE'}
                            </span>
                          </div>
                          {cert.number && <p className="font-mono text-[11px] text-slate-600">Reg #: {cert.number}</p>}
                          {cert.expiryDate && (
                            <p className="text-[11px] text-slate-500">
                              Expiry Date: <strong>{cert.expiryDate}</strong>
                            </p>
                          )}
                        </div>
                        {cert.docUrl && (
                          <a
                            href={cert.docUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                          >
                            <span>View File</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-white flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-400">
            Bank Account: {breederData?.bankName || 'N/A'} {breederData?.bankAccountNumber ? `• ${breederData.bankAccountNumber}` : ''} {breederData?.bankIfsc ? `• ${breederData.bankIfsc}` : ''}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-md bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
          >
            Close Statement
          </button>
        </div>
      </div>
    </div>
  );
}
