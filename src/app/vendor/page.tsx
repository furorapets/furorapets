'use client';

import React, { useEffect, useMemo, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Layers,
  ClipboardList,
  Plus,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  ArrowRight,
  QrCode,
  FileText,
  ExternalLink,
  Award,
  Check,
  Phone,
  Calendar,
  ChevronRight,
  DollarSign,
  Stethoscope,
  RotateCcw,
  Printer,
  Store,
  XCircle,
  Camera,
  MapPin,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import BreederCertRenewalModal from '@/components/vendor/BreederCertRenewalModal';
import { isValidIfsc } from '@/lib/bank-validation';
import PetSexBadge from '@/components/ui/PetSexBadge';
import { hasSexMismatch } from '@/lib/pet-sex';

function VendorDashboardContent() {
  const { currentUser } = useSession();
  const searchParams = useSearchParams();

  const initialTab = searchParams.get('tab');
  const initialQr = searchParams.get('qr') || '';

  const [activeTab, setActiveTab] = useState<'PAYMENTS' | 'MEDICAL' | 'QR'>(
    initialTab === 'medical' ? 'MEDICAL' : initialTab === 'qr' ? 'QR' : 'PAYMENTS'
  );
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [medicalSubFilter, setMedicalSubFilter] = useState<'ALL' | 'COMPLETED' | 'FAILED' | 'PENDING_RETURN' | 'RETURNED'>('ALL');
  const [selectedQrTarget, setSelectedQrTarget] = useState<string>(initialQr);

  const [statement, setStatement] = useState<any | null>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);

  const [qrLoading, setQrLoading] = useState(false);
  const [qrRecord, setQrRecord] = useState<any | null>(null);
  const [qrError, setQrError] = useState('');
  const [confirmingReturnPetId, setConfirmingReturnPetId] = useState<string | null>(null);

  const loadVendorData = async (silent = false) => {
    if (!currentUser?.id) return;
    if (!silent) setLoading(true);
    try {
      const [stmtRes, catRes] = await Promise.allSettled([
        fetch(`/api/vendors/${encodeURIComponent(currentUser.id)}`),
        fetch('/api/categories?compact=true'),
      ]);

      if (stmtRes.status === 'fulfilled' && stmtRes.value.ok) {
        const d = await stmtRes.value.json();
        if (d.success && d.data) {
          setStatement(d.data);
          if (!selectedQrTarget) {
            const firstCode = d.data.vendorOrders?.[0]?.orderId || d.data.vendorPets?.[0]?.petId || '';
            if (firstCode) setSelectedQrTarget(firstCode);
          }
        }
      }

      if (catRes.status === 'fulfilled' && catRes.value.ok) {
        const d = await catRes.value.json();
        if (d.success && Array.isArray(d.data)) {
          setCategories(d.data);
        }
      }
    } catch (err) {
      console.error('Error loading breeder dashboard data:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser?.id) {
      loadVendorData();
    }
    const onFocus = () => loadVendorData(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadVendorData(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [currentUser?.id]);

  // Load selected Breeder-Side QR verification record when tab === QR
  const loadQrRecord = async (targetCode: string) => {
    if (!targetCode) {
      setQrRecord(null);
      return;
    }
    setQrLoading(true);
    setQrError('');
    try {
      const res = await fetch(`/api/vendor/qr-record/${encodeURIComponent(targetCode)}`);
      const d = await res.json();
      if (!res.ok || !d.success) {
        throw new Error(d.error || 'Could not load breeder QR dossier.');
      }
      setQrRecord(d.data);
    } catch (err: any) {
      setQrError(err.message || 'Failed to load QR dossier.');
    } finally {
      setQrLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'QR' && selectedQrTarget) {
      loadQrRecord(selectedQrTarget);
    }
  }, [activeTab, selectedQrTarget]);

  const handleConfirmPetReturned = async (petId: string) => {
    setConfirmingReturnPetId(petId);
    try {
      const res = await fetch(`/api/pets/${encodeURIComponent(petId)}/return-ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'Confirmed received back at breeder facility via Breeder Overview.' }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) {
        throw new Error(d.error || 'Failed to confirm pet return.');
      }
      await loadVendorData(true);
      if (activeTab === 'QR' && selectedQrTarget) {
        await loadQrRecord(selectedQrTarget);
      }
    } catch (err: any) {
      alert(err.message || 'Could not confirm physical return.');
    } finally {
      setConfirmingReturnPetId(null);
    }
  };

  const allOrders: any[] = statement?.vendorOrders || [];
  const allPets: any[] = statement?.vendorPets || [];
  const failedPetRecords: any[] = statement?.failedPetRecords || [];
  const monthlySummary: any[] = statement?.monthlySummary || [];
  const orderMetrics = statement?.orderMetrics || {};

  const monthDropdownOptions = useMemo(() => {
    const keys = new Set<string>();
    (statement?.monthlySummary || []).forEach((m: any) => {
      if (m.monthKey && /^\d{4}-\d{2}$/.test(m.monthKey)) keys.add(m.monthKey);
    });
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15));
      keys.add(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map((key) => {
        const [y, m] = key.split('-').map(Number);
        const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
        return { key, label };
      });
  }, [statement]);

  // Filter orders by selected Month (calendar filter)
  const monthFilteredOrders = useMemo(() => {
    if (selectedMonth === 'ALL') return allOrders;
    return allOrders.filter((o) => o.monthKey === selectedMonth);
  }, [allOrders, selectedMonth]);

  // Month-scoped Payment & Order KPIs
  const filteredMetrics = useMemo(() => {
    let totalQuoted = 0;
    let totalReceived = 0;
    let totalPending = 0;
    let pendingReady = 0;
    let pendingEscrow = 0;
    let settledCount = 0;
    let pendingPayoutCount = 0;

    let assignedCount = 0;
    let notAcceptedCount = 0;
    let acceptedCount = 0;
    let declinedCount = 0;
    let medicalCompletedCount = 0;
    let medicalFailedCount = 0;
    let failedReturnedCount = 0;
    let failedPendingReturnCount = 0;

    monthFilteredOrders.forEach((o) => {
      assignedCount += 1;
      const pendingAccept =
        o.status === 'VENDOR_ASSIGNED' || (o.status === 'PET_ASSIGNED' && !o.vendorAccepted);
      if (pendingAccept) notAcceptedCount += 1;
      else if (o.status === 'VENDOR_REJECTED') declinedCount += 1;
      else if (o.vendorAccepted || o.status !== 'ORDER_RECEIVED') acceptedCount += 1;

      if (!o.isVoided) {
        totalQuoted += Number(o.discussedAmount || 0);
      }
      if (o.vendorPayoutStatus === 'SETTLED') {
        totalReceived += Number(o.paidAmount || o.discussedAmount || 0);
        settledCount += 1;
      } else if (!o.isVoided && Number(o.unpaidAmount || 0) > 0) {
        const due = Number(o.unpaidAmount || 0);
        totalPending += due;
        pendingPayoutCount += 1;
        if (o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' || o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT') {
          pendingReady += due;
        } else {
          pendingEscrow += due;
        }
      }

      if (o.medicalOutcome === 'APPROVED') medicalCompletedCount += 1;
      else if (o.medicalOutcome === 'FAILED') {
        medicalFailedCount += 1;
        if (o.petReturnInfo?.physicallyReturnedToBreeder) failedReturnedCount += 1;
        else failedPendingReturnCount += 1;
      }
    });

    return {
      totalQuoted,
      totalReceived,
      totalPending,
      pendingReady,
      pendingEscrow,
      settledCount,
      pendingPayoutCount,
      assignedCount,
      notAcceptedCount,
      acceptedCount,
      declinedCount,
      medicalCompletedCount,
      medicalFailedCount,
      failedReturnedCount,
      failedPendingReturnCount,
    };
  }, [monthFilteredOrders]);

  // Unified Medical & Failed Return rows (includes standalone failed pets even if order reassigned)
  const medicalRows = useMemo(() => {
    const orderRows = monthFilteredOrders
      .filter(
        (o) =>
          o.medicalOutcome === 'APPROVED' ||
          o.medicalOutcome === 'FAILED' ||
          o.status === 'MEDICAL_CHECK' ||
          o.petReturnInfo?.hasFailure
      )
      .map((o) => ({
        rowKey: `ord_${o.id}`,
        orderId: o.orderId,
        monthKey: o.monthKey,
        monthLabel: o.monthLabel,
        createdAt: o.createdAt,
        breedName: o.breed?.name || 'Pet',
        categoryName: o.category?.name || '',
        pet: o.pet,
        clinicInfo: o.clinicInfo,
        latestMedical: o.latestMedical,
        latestInspection: o.latestInspection,
        medicalDocs: o.medicalDocs || [],
        medicalOutcome: o.medicalOutcome,
        isFailed: o.medicalOutcome === 'FAILED' || Boolean(o.petReturnInfo?.hasFailure),
        physicallyReturnedToBreeder: Boolean(o.petReturnInfo?.physicallyReturnedToBreeder),
        returnConfirmedAt: o.petReturnInfo?.returnConfirmedAt || null,
        returnConfirmedBy: o.petReturnInfo?.returnConfirmedBy || null,
        discussedAmount: o.discussedAmount,
        paidAmount: o.paidAmount,
      }));

    // Add standalone failed pets not already represented on an order row
    const representedPetIds = new Set(orderRows.map((r) => r.pet?.id).filter(Boolean));
    const standaloneFailed = failedPetRecords
      .filter((p) => !representedPetIds.has(p.id))
      .filter((p) => {
        if (selectedMonth === 'ALL') return true;
        const d = p.failedAt ? new Date(p.failedAt) : null;
        if (!d) return false;
        const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        return mKey === selectedMonth;
      })
      .map((p) => ({
        rowKey: `pet_${p.id}`,
        orderId: p.order?.orderId || 'Unlinked / Reassigned Order',
        monthKey: '',
        monthLabel: p.failedAt
          ? new Date(p.failedAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
          : 'History',
        createdAt: p.failedAt || null,
        breedName: p.breed?.name || 'Pet',
        categoryName: p.category?.name || '',
        pet: p,
        clinicInfo: null,
        latestMedical: { result: 'FAILED', reason: p.failedReason, timestamp: p.failedAt },
        latestInspection: null,
        medicalDocs: p.failedProofDocs || [],
        medicalOutcome: 'FAILED',
        isFailed: true,
        physicallyReturnedToBreeder: Boolean(p.returnConfirmedAt),
        returnConfirmedAt: p.returnConfirmedAt || null,
        returnConfirmedBy: p.returnConfirmedBy || null,
        discussedAmount: 0,
        paidAmount: 0,
      }));

    const combined = [...orderRows, ...standaloneFailed];
    return combined.filter((r) => {
      if (medicalSubFilter === 'COMPLETED') return r.medicalOutcome === 'APPROVED' && !r.isFailed;
      if (medicalSubFilter === 'FAILED') return r.isFailed;
      if (medicalSubFilter === 'PENDING_RETURN') return r.isFailed && !r.physicallyReturnedToBreeder;
      if (medicalSubFilter === 'RETURNED') return r.isFailed && r.physicallyReturnedToBreeder;
      return true;
    });
  }, [monthFilteredOrders, failedPetRecords, selectedMonth, medicalSubFilter]);

  const qrSelectorOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();
    allOrders.forEach((o) => {
      if (!seen.has(o.orderId)) {
        seen.add(o.orderId);
        opts.push({
          value: o.orderId,
          label: `${o.orderId} • ${o.breed?.name || 'Pet'}${o.pet?.petId ? ` (${o.pet.petId})` : ''}`,
        });
      }
    });
    allPets.forEach((p) => {
      if (!p.order && !seen.has(p.petId)) {
        seen.add(p.petId);
        opts.push({
          value: p.petId,
          label: `${p.petId} • ${p.breed?.name || 'Pet'} (${p.status})`,
        });
      }
    });
    return opts;
  }, [allOrders, allPets]);

  // Authorized categories pills
  let authorizedCategoryNames: string[] = [];
  if (currentUser?.assignedCategories) {
    try {
      const parsedIds = JSON.parse(currentUser.assignedCategories);
      if (Array.isArray(parsedIds) && parsedIds.length > 0) {
        authorizedCategoryNames = categories.filter((c) => parsedIds.includes(c.id)).map((c) => c.name);
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6 select-none max-w-7xl mx-auto pb-12">
      {/* Compact Clean Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              {currentUser?.name || 'Breeder / Seller Dashboard'}
            </h1>
            {currentUser?.kennelRegNumber && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
                {currentUser.kennelRegNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {authorizedCategoryNames.length > 0
              ? `Categories: ${authorizedCategoryNames.join(', ')} • Per-pet payouts, clinic checks, and breeder QR passes.`
              : 'Per-pet payouts, clinic checks, and breeder QR passes.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/vendor/pets"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-slate-200 text-slate-800 font-bold text-xs hover:bg-slate-50 transition"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-600" />
            <span>Add / Manage Pets</span>
          </Link>
          <Link
            href="/vendor/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Orders ({orderMetrics.awaitingAcceptanceCount || 0} Pending)</span>
          </Link>
          <button
            type="button"
            onClick={() => setIsRenewModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 font-bold text-xs transition cursor-pointer"
          >
            <Award className="w-3.5 h-3.5 text-amber-600" />
            <span>Certificates</span>
          </button>
        </div>
      </div>

      {/* Pending Manual Admin Review Notice Banner */}
      {currentUser?.onboardingStatus === 'PENDING' && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 text-xs">
            <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-amber-950">Account Pending Manual Admin Review</p>
              <p className="text-amber-900 text-[11px] mt-0.5">
                {currentUser.onboardingNotes ||
                  'Your submitted compliance documents are awaiting manual verification by Furora Admin HQ. New order assignments and acceptance remain paused until approved.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsRenewModalOpen(true)}
            className="px-3 py-1.5 rounded-md bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer shrink-0"
          >
            View Certificates
          </button>
        </div>
      )}

      {/* Certificate Expiring Soon Warning Banner */}
      {currentUser?.breederCompliance?.hasExpiringSoonCert && !currentUser?.breederCompliance?.hasExpiredCert && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 text-xs">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-amber-950">Certificate Renewal Due Within 7 Days</p>
              <p className="text-amber-900 text-[11px] mt-0.5">
                {currentUser.breederCompliance.expiringSoonCerts
                  .map((c: any) => `${c.label}: ${c.daysRemaining}d left (${c.expiryDate})`)
                  .join(' • ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsRenewModalOpen(true)}
            className="px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Renew Certificate
          </button>
        </div>
      )}

      {/* Compact Month Filter Bar */}
      <div className="card-clean p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-600 text-[11px]">
            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
            Month:
          </span>
          <select
            aria-label="Filter by month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="border border-slate-200 rounded-md px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-900 cursor-pointer"
          >
            <option value="ALL">Select Month</option>
            {monthDropdownOptions.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSelectedMonth('ALL')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
              selectedMonth === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All ({allOrders.length})
          </button>
          {monthlySummary.slice(0, 3).map((m: any) => (
            <button
              key={m.monthKey}
              type="button"
              onClick={() => setSelectedMonth(m.monthKey)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                selectedMonth === m.monthKey
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {m.monthLabel} ({m.orderCount})
            </button>
          ))}
        </div>

        <span className="text-[11px] text-slate-500 font-medium">
          Period: <strong className="text-slate-900">{selectedMonth === 'ALL' ? 'All History' : selectedMonth}</strong>
        </span>
      </div>

      {/* Compact Payout Bank Status Strip */}
      {!loading && statement && (() => {
        const rawAcc = String(statement.bankAccountNumber || '').replace(/\D/g, '');
        const maskedAcc = rawAcc.length >= 4 ? `••••${rawAcc.slice(-4)}` : null;
        const ifscInvalid = Boolean(statement.bankIfsc && !isValidIfsc(statement.bankIfsc));
        const accInvalid = Boolean(rawAcc && (rawAcc.length < 9 || rawAcc.length > 18));
        const isVerified = Boolean(statement.bankVerified) && !ifscInvalid && !accInvalid;
        return (
          <div className="card-clean px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="font-bold text-slate-700">Payout Bank:</span>
              <span className="text-slate-900 font-semibold truncate">
                {statement.bankName || 'Not set'}
              </span>
              {maskedAcc && (
                <span className="font-mono text-slate-600">{maskedAcc}</span>
              )}
              {statement.bankIfsc && (
                <span className={`font-mono uppercase ${ifscInvalid ? 'text-rose-700 font-bold' : 'text-slate-600'}`}>
                  {statement.bankIfsc}
                </span>
              )}
              {ifscInvalid || accInvalid ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                  Invalid Format
                </span>
              ) : isVerified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Bank Verified
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                  Pending Verification
                </span>
              )}
            </div>
            <Link
              href="/settings?tab=compliance"
              className="text-[11px] font-bold text-slate-700 hover:text-slate-900 hover:underline shrink-0"
            >
              Details &rarr;
            </Link>
          </div>
        );
      })()}

      {/* Focused 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-clean p-3.5 bg-emerald-50/60 border border-emerald-200">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Payment Received</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
          </div>
          <div className="text-xl font-black text-emerald-800 mt-1.5">
            {loading ? '...' : `₹${filteredMetrics.totalReceived.toLocaleString('en-IN')}`}
          </div>
          <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
            {filteredMetrics.settledCount} order(s) settled
          </p>
        </div>

        <div className="card-clean p-3.5 bg-amber-50/60 border border-amber-200">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Payment Pending</span>
            <Clock className="w-3.5 h-3.5 text-amber-700" />
          </div>
          <div className="text-xl font-black text-amber-900 mt-1.5">
            {loading ? '...' : `₹${filteredMetrics.totalPending.toLocaleString('en-IN')}`}
          </div>
          <p className="text-[11px] text-amber-800 font-medium mt-0.5 truncate">
            Ready: ₹{filteredMetrics.pendingReady.toLocaleString('en-IN')} • Escrow: ₹{filteredMetrics.pendingEscrow.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order Activity</span>
            <ClipboardList className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1.5">
            {loading ? '...' : `${filteredMetrics.acceptedCount} / ${filteredMetrics.assignedCount}`}
          </div>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">
            {filteredMetrics.notAcceptedCount} pending • {orderMetrics.unassignedPetsCount ?? 0} stock ready
          </p>
        </div>

        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Medical &amp; Returns</span>
            <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1.5">
            <span className="text-emerald-700">{filteredMetrics.medicalCompletedCount}</span> /{' '}
            <span className="text-rose-700">{filteredMetrics.medicalFailedCount}</span>
          </div>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">
            Passed vs Failed ({orderMetrics.failedPetsPendingReturnCount ?? filteredMetrics.failedPendingReturnCount} pending return)
          </p>
        </div>
      </div>

      {/* Clean Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2.5">
        {[
          {
            id: 'PAYMENTS' as const,
            label: `Per-Pet Payments (${monthFilteredOrders.length})`,
            icon: DollarSign,
          },
          {
            id: 'MEDICAL' as const,
            label: `Medical & Returns (${medicalRows.length})`,
            icon: Stethoscope,
          },
          {
            id: 'QR' as const,
            label: 'Breeder QR Code',
            icon: QrCode,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PER-PET / PER-ORDER PAYMENT LEDGER */}
      {activeTab === 'PAYMENTS' && (
        <div className="card-clean overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading payment breakdown...</div>
          ) : monthFilteredOrders.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Store className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">No pet orders found for this period</p>
              <p className="text-[11px] text-slate-400">
                Switch month filter to All or wait for Furora Admin to assign a new order.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-100 text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Order &amp; Pet</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Agreed (₹)</th>
                    <th className="py-2.5 px-3 text-right text-emerald-700">Received (₹)</th>
                    <th className="py-2.5 px-3 text-right text-amber-800">Pending (₹)</th>
                    <th className="py-2.5 px-3">Payout Ref</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthFilteredOrders.map((o) => {
                    const isPendingAccept =
                      o.status === 'VENDOR_ASSIGNED' || (o.status === 'PET_ASSIGNED' && !o.vendorAccepted);
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/60 transition">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{o.orderId}</span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 flex flex-wrap items-center gap-1">
                            {o.pet ? (
                              <>
                                <strong className="font-mono text-indigo-700">{o.pet.petId}</strong>
                                <span>• {o.breed?.name}</span>
                                <PetSexBadge sex={o.pet.sex} mismatch={hasSexMismatch(o.preferredGender, o.pet.sex)} />
                              </>
                            ) : (
                              <>
                                <span>{o.breed?.name || 'Requested Pet'}</span>
                                <PetSexBadge sex={o.preferredGender} showAny />
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-tight whitespace-nowrap ${
                              isPendingAccept
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : o.medicalOutcome === 'APPROVED'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : o.medicalOutcome === 'FAILED' || o.status === 'INSPECTION_FAILED'
                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                : o.status === 'VENDOR_REJECTED'
                                ? 'bg-slate-50 border-slate-200 text-slate-600'
                                : 'bg-blue-50 border-blue-200 text-blue-700'
                            }`}
                          >
                            {o.medicalOutcome === 'APPROVED'
                              ? 'Medical Cleared'
                              : o.medicalOutcome === 'FAILED'
                              ? 'Medical Failed'
                              : isPendingAccept
                              ? 'Awaiting Accept'
                              : o.status === 'PET_ASSIGNED'
                              ? 'Pet Allocated'
                              : o.status === 'PICKUP_ASSIGNED'
                              ? 'Agent En Route'
                              : o.status === 'PICKUP_INSPECTION'
                              ? 'At Pickup'
                              : o.status === 'PICKUP_ACCEPTED'
                              ? 'Picked Up'
                              : o.status === 'MEDICAL_CHECK'
                              ? 'At Clinic'
                              : o.status === 'VENDOR_REJECTED'
                              ? 'Declined'
                              : o.status.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {o.discussedAmount ? `₹${Number(o.discussedAmount).toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                          {Number(o.paidAmount || 0) > 0 ? `₹${Number(o.paidAmount).toLocaleString('en-IN')}` : '₹0'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-amber-800 whitespace-nowrap">
                          {Number(o.unpaidAmount || 0) > 0 ? `₹${Number(o.unpaidAmount).toLocaleString('en-IN')}` : '₹0'}
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          {o.vendorPayoutStatus === 'SETTLED' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono text-[10px] text-emerald-800 font-semibold">
                                UTR: {o.vendorPayoutRef || 'Settled'}
                              </span>
                              {o.vendorPayoutProofUrl && (
                                <a
                                  href={o.vendorPayoutProofUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:underline w-fit"
                                >
                                  <FileText className="w-2.5 h-2.5" />
                                  <span>Payment Proof</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          ) : o.isVoided ? (
                            <span className="text-rose-700 font-semibold">Voided</span>
                          ) : (
                            <span className="text-slate-500">
                              {o.vendorPayoutStatus?.replace(/_/g, ' ') || 'Escrow Hold'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isPendingAccept ? (
                              <Link
                                href="/vendor/orders"
                                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-bold text-[10px]"
                              >
                                Respond
                              </Link>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedQrTarget(o.orderId);
                                  setActiveTab('QR');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[10px] cursor-pointer"
                              >
                                <QrCode className="w-3 h-3" />
                                <span>QR</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          TAB 2: MEDICAL COMPLETED / FAILED & FAILED PET RETURNS
      ======================================================== */}
      {activeTab === 'MEDICAL' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'ALL' as const, label: 'All Medical & Returns' },
              { id: 'COMPLETED' as const, label: 'Medical Completed' },
              { id: 'FAILED' as const, label: 'Medical Failed' },
              { id: 'PENDING_RETURN' as const, label: 'Pending Return to Breeder' },
              { id: 'RETURNED' as const, label: 'Returned to Breeder Area' },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setMedicalSubFilter(chip.id)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  medicalSubFilter === chip.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="card-clean bg-white border border-slate-200/80 rounded-md overflow-hidden">
            {medicalRows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Stethoscope className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-700">No medical examination or return records in this filter</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {medicalRows.map((row) => (
                  <div key={row.rowKey} className="p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-extrabold text-slate-900">{row.orderId}</span>
                        {row.pet?.petId && (
                          <span className="font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px]">
                            {row.pet.petId}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            row.isFailed
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : row.medicalOutcome === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {row.isFailed
                            ? 'MEDICAL / INSPECTION FAILED'
                            : row.medicalOutcome === 'APPROVED'
                            ? 'MEDICAL COMPLETED • PASS'
                            : 'AT MEDICAL CLINIC'}
                        </span>
                        {row.isFailed && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              row.physicallyReturnedToBreeder
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {row.physicallyReturnedToBreeder
                              ? '✓ Returned to Breeder Area'
                              : '⚠ Pending Return to Breeder Area'}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-700 font-medium">
                        {row.categoryName ? `${row.categoryName} • ` : ''}
                        {row.breedName} &bull; {row.monthLabel}
                        {row.clinicInfo?.vetClinicName ? ` • Clinic: ${row.clinicInfo.vetClinicName}` : ''}
                      </p>

                      {row.latestMedical?.reason && (
                        <p className="text-[11px] text-rose-800 bg-rose-50 px-3 py-1.5 rounded-md border border-rose-200">
                          <strong>Vet Clinical Notes:</strong> {row.latestMedical.reason}
                        </p>
                      )}

                      {row.isFailed && row.physicallyReturnedToBreeder && row.returnConfirmedAt && (
                        <p className="text-[11px] text-emerald-800 font-semibold">
                          Physical Return Confirmed: {new Date(row.returnConfirmedAt).toLocaleString('en-IN')} ({row.returnConfirmedBy})
                        </p>
                      )}

                      {row.medicalDocs.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {row.medicalDocs.map((url: string, idx: number) => (
                            <a
                              key={`${url}-${idx}`}
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[10px] hover:bg-teal-100"
                            >
                              <FileText className="w-3 h-3" /> Medical Proof {idx + 1} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {row.isFailed && !row.physicallyReturnedToBreeder && row.pet?.id && (
                        <button
                          type="button"
                          disabled={confirmingReturnPetId === row.pet.id}
                          onClick={() => handleConfirmPetReturned(row.pet.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {confirmingReturnPetId === row.pet.id
                              ? 'Confirming...'
                              : 'Confirm Pet Returned to Breeder'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedQrTarget(row.pet?.petId || row.orderId);
                          setActiveTab('QR');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>View Breeder QR Tab</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          TAB 3: BREEDER-SIDE QR CODE & LIFECYCLE PASS (ZERO CUSTOMER PII)
      ======================================================== */}
      {activeTab === 'QR' && (
        <div className="space-y-4">
          <div className="card-clean p-4 bg-white border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1">
              <QrCode className="w-5 h-5 text-indigo-600 shrink-0" />
              <div className="flex-1">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                  Select Pet or Assigned Order for Breeder-Side QR Pass
                </label>
                <select
                  value={selectedQrTarget}
                  onChange={(e) => setSelectedQrTarget(e.target.value)}
                  className="w-full max-w-md border border-slate-200 rounded-md px-3 py-2 text-xs font-bold text-slate-900 bg-slate-50"
                >
                  {qrSelectorOptions.length === 0 ? (
                    <option value="">No pets or orders available yet</option>
                  ) : (
                    qrSelectorOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {selectedQrTarget && (
              <Link
                href={`/vendor/qr/${encodeURIComponent(selectedQrTarget)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Open Printable Breeder QR Page</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
          </div>

          {qrLoading ? (
            <div className="card-clean p-12 text-center text-xs text-slate-400">Generating Breeder-Side QR Pass...</div>
          ) : qrError ? (
            <div className="card-clean p-6 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-md">
              {qrError}
            </div>
          ) : !qrRecord ? (
            <div className="card-clean p-10 text-center text-xs text-slate-400">
              Select a pet or order above to inspect its breeder-side QR verification record.
            </div>
          ) : (
            <div className="card-clean p-5 md:p-6 bg-white border border-slate-200 rounded-md space-y-5">
              {/* Top QR Banner */}
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5 pb-5 border-b border-slate-100">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold text-[10px]">
                      BREEDER-SCOPED QR PASS
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                      Zero Customer Identity • Medical Area Cutoff
                    </span>
                  </div>
                  <h3 className="text-lg font-black font-mono text-slate-900">
                    {qrRecord.order?.orderId || qrRecord.code}
                    {qrRecord.pet?.petId ? ` • ${qrRecord.pet.petId}` : ''}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Month: <strong>{qrRecord.monthLabel}</strong> &bull; Pet Status:{' '}
                    <strong className="text-indigo-700">{qrRecord.pet?.status || 'Pending Allocation'}</strong>
                  </p>
                </div>

                {qrRecord.qrCodeDataUrl && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-center shrink-0">
                    <img src={qrRecord.qrCodeDataUrl} alt={`QR ${qrRecord.code}`} className="w-36 h-36 mx-auto" />
                    <span className="text-[10px] font-mono font-bold text-slate-600 block mt-1">{qrRecord.code}</span>
                  </div>
                )}
              </div>

              {/* Payment + Medical + Return Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Agreed Pet Order Quote</span>
                  <strong className="text-base font-black text-slate-900">
                    ₹{Number(qrRecord.payment?.discussedAmount || 0).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">Received for This Pet</span>
                  <strong className="text-base font-black text-emerald-800">
                    ₹{Number(qrRecord.payment?.receivedAmount || 0).toLocaleString('en-IN')}
                  </strong>
                  <span className="text-[10px] text-emerald-700 block">
                    {qrRecord.payment?.ref ? `UTR: ${qrRecord.payment.ref}` : 'Pending settlement'}
                  </span>
                </div>
                <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase text-amber-800 block">Still Pending</span>
                  <strong className="text-base font-black text-amber-900">
                    ₹{Number(qrRecord.payment?.pendingAmount || 0).toLocaleString('en-IN')}
                  </strong>
                  <span className="text-[10px] text-amber-800 block">
                    {qrRecord.payment?.isVoided ? 'Voided on Fail/Decline' : qrRecord.payment?.status?.replace(/_/g, ' ')}
                  </span>
                </div>
                <div
                  className={`p-3.5 rounded-md border ${
                    qrRecord.medicalCheck?.outcome === 'APPROVED'
                      ? 'bg-emerald-50 border-emerald-200'
                      : qrRecord.medicalCheck?.outcome === 'FAILED'
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Medical &amp; Return</span>
                  <strong className="text-base font-black text-slate-900">
                    {qrRecord.medicalCheck?.outcome === 'APPROVED'
                      ? 'COMPLETED / PASS'
                      : qrRecord.medicalCheck?.outcome === 'FAILED'
                      ? 'MEDICAL FAILED'
                      : 'IN PROGRESS'}
                  </strong>
                  {qrRecord.failedPetReturn?.isFailed && (
                    <span className="text-[10px] font-bold text-rose-700 block">
                      {qrRecord.failedPetReturn.physicallyReturnedToBreeder
                        ? '✓ Returned to Breeder'
                        : '⏳ Pending Return'}
                    </span>
                  )}
                </div>
              </div>

              {/* Failed Pet Return Action inside QR Tab */}
              {qrRecord.failedPetReturn?.isFailed && !qrRecord.failedPetReturn?.physicallyReturnedToBreeder && qrRecord.pet?.id && (
                <div className="p-4 rounded-md bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <strong className="text-rose-900 block">Failed Pet Awaiting Return Confirmation</strong>
                    <span className="text-rose-800">
                      Once {qrRecord.pet.petId} physically returns to your facility from clinic/pickup, confirm receipt below.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={confirmingReturnPetId === qrRecord.pet.id}
                    onClick={() => handleConfirmPetReturned(qrRecord.pet.id)}
                    className="px-4 py-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {confirmingReturnPetId === qrRecord.pet.id ? 'Confirming...' : 'Confirm Pet Returned to Breeder'}
                  </button>
                </div>
              )}

              {/* Pickup Inspection + Vet Clinic + Documents */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-amber-600" />
                    <span>Kennel Pickup Inspection</span>
                  </div>
                  {qrRecord.pickupInspection ? (
                    <div className="space-y-1 text-slate-700">
                      <p>
                        Result: <strong>{qrRecord.pickupInspection.result}</strong>
                      </p>
                      {qrRecord.pickupInspection.agent?.name && <p>Agent: {qrRecord.pickupInspection.agent.name}</p>}
                      {qrRecord.pickupInspection.notes && <p className="italic">{qrRecord.pickupInspection.notes}</p>}
                      {qrRecord.pickupInspection.petPhotoAtPickup && (
                        <a
                          href={qrRecord.pickupInspection.petPhotoAtPickup}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-700 font-bold hover:underline"
                        >
                          View Pickup Photo <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-400 italic">Not inspected at kennel yet.</p>
                  )}
                </div>

                <div className="p-4 rounded-md bg-teal-50/40 border border-teal-200 space-y-2">
                  <div className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Stethoscope className="w-4 h-4 text-teal-600" />
                    <span>Medical Clinic Area &amp; Proofs</span>
                  </div>
                  <p>Clinic: <strong>{qrRecord.clinicInfo?.name || 'Pending Assignment'}</strong></p>
                  {qrRecord.clinicInfo?.doctorName && <p>Doctor: {qrRecord.clinicInfo.doctorName}</p>}
                  {qrRecord.clinicInfo?.address && <p className="text-slate-600">{qrRecord.clinicInfo.address}</p>}
                  {qrRecord.medicalCheck?.reason && (
                    <p className="text-rose-700 font-semibold">Clinical Note: {qrRecord.medicalCheck.reason}</p>
                  )}
                  {Array.isArray(qrRecord.medicalCheck?.proofDocs) && qrRecord.medicalCheck.proofDocs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {qrRecord.medicalCheck.proofDocs.map((url: string, idx: number) => (
                        <a
                          key={`${url}-${idx}`}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white text-teal-800 border border-teal-200 font-bold text-[10px]"
                        >
                          <FileText className="w-3 h-3" /> Medical Proof {idx + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {isRenewModalOpen && (
        <BreederCertRenewalModal
          blocking={false}
          onClose={() => setIsRenewModalOpen(false)}
          onSuccess={() => loadVendorData(true)}
        />
      )}
    </div>
  );
}

export default function VendorDashboardPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-400">Loading Breeder Dashboard...</div>}>
      <VendorDashboardContent />
    </Suspense>
  );
}
