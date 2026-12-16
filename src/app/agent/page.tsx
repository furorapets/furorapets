'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Truck,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  ArrowRight,
  Phone,
  MapPin,
  Store,
  User,
  CheckSquare,
  FileCheck2,
  QrCode,
  Sparkles,
  ChevronRight,
  Calendar,
  Layers,
  Activity,
  HeartHandshake,
} from 'lucide-react';
import { useSession } from '@/context/session-context';

export default function AgentDashboardPage() {
  const { currentUser } = useSession();
  const [orders, setOrders] = useState<any[]>([]);
  const [statementData, setStatementData] = useState<any | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'ACTIVE' | 'DELIVERED' | 'FAILED' | 'REDELIVERED'>('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadAgentOrders(silent = false) {
      if (!silent) setLoading(true);
      try {
        const requests: Promise<Response>[] = [fetch('/api/orders', { cache: 'no-store' })];
        if (currentUser?.id && currentUser?.role === 'DELIVERY_AGENT') {
          const monthQuery = selectedMonth !== 'ALL' ? `?month=${encodeURIComponent(selectedMonth)}` : '';
          requests.push(fetch(`/api/agents/${encodeURIComponent(currentUser.id)}${monthQuery}`, { cache: 'no-store' }));
        }
        const [res, stmtRes] = await Promise.all(requests);
        if (res.ok) {
          const d = await res.json();
          if (Array.isArray(d)) {
            setOrders(d);
          } else if (d.success && Array.isArray(d.data)) {
            setOrders(d.data);
          }
        }
        if (stmtRes && stmtRes.ok) {
          const sd = await stmtRes.json();
          if (sd.success) setStatementData(sd.data);
        }
      } catch (err) {
        console.error('Error loading agent orders:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    }

    loadAgentOrders(orders.length > 0 || statementData !== null);
    const onFocus = () => loadAgentOrders(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadAgentOrders(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [currentUser, selectedMonth]);

  // Derived metrics
  const activeOrders = orders.filter(
    (o) => o.status !== 'DELIVERY_COMPLETED' && o.status !== 'CANCELLED_REFUNDED'
  );
  const pendingPickups = orders.filter(
    (o) =>
      o.status === 'PICKUP_ASSIGNED' ||
      o.status === 'PICKUP_INSPECTION' ||
      o.status === 'VENDOR_ACCEPTED' ||
      o.status === 'PET_ASSIGNED'
  );
  const pendingMedical = orders.filter(
    (o) =>
      o.status === 'PICKUP_ACCEPTED' ||
      o.status === 'MEDICAL_CHECK'
  );
  const outForDelivery = orders.filter(
    (o) => o.status === 'READY_FOR_DELIVERY'
  );
  const completedDeliveries = orders.filter(
    (o) => o.status === 'DELIVERY_COMPLETED'
  );

  const isTripActive = (o: any) =>
    !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED', 'MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status);
  const isTripFailed = (o: any) =>
    o.status === 'MEDICAL_FAILED' || o.status === 'INSPECTION_FAILED' || Boolean(o.wasPreviouslyFailed);

  const sourceTrips = useMemo(() => {
    const baseTrips = Array.isArray(statementData?.orders) ? statementData.orders : orders;
    if (selectedMonth === 'ALL') return baseTrips;
    return baseTrips.filter((o: any) => {
      if (o.monthKey) return o.monthKey === selectedMonth;
      const d = new Date(o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt);
      if (Number.isNaN(d.getTime())) return false;
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      })
        .format(d)
        .slice(0, 7);
      return key === selectedMonth;
    });
  }, [statementData, orders, selectedMonth]);

  return (
    <div className="space-y-8 select-none max-w-7xl mx-auto pb-12">
      {/* Agent Operational Status Banner */}
      <div className="card-clean p-6 md:p-8 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 text-white rounded-3xl shadow-xl relative overflow-hidden">
        {/* Decorative ambient blur */}
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 right-40 -mb-20 w-60 h-60 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 backdrop-blur-md text-emerald-300 border border-emerald-500/30">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Active on Duty • Live Dispatch
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/5 backdrop-blur-md text-slate-300 border border-white/10">
                <MapPin className="w-3.5 h-3.5 text-blue-400" />
                Hub: {currentUser?.assignedHub || 'Regional Field Hub'}
              </span>
            </div>

            <div>
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
                {currentUser?.name || 'Delivery Operations Agent'}
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  Field Logistics
                </span>
              </h1>
              <p className="text-xs md:text-sm text-slate-300 mt-1 max-w-2xl leading-relaxed">
                Conduct on-site 10-point kennel health inspections, microchip verification, vet clinic medical clearances, and secure OTP doorstep handovers.
              </p>
            </div>
          </div>

          {/* Quick Action Button */}
          <div className="flex flex-wrap md:flex-col gap-2.5 flex-shrink-0">
            <Link
              href="/agent/order"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition shadow-lg shadow-emerald-950/40"
            >
              <CheckSquare className="w-4 h-4" />
              <span>Open Field Inspection Portal</span>
            </Link>
          </div>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Active Trips */}
        <div className="card-clean p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Active Trips
            </span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">
              {loading ? <span className="inline-block w-7 h-7 rounded-lg bg-slate-200 animate-pulse align-middle" /> : activeOrders.length}
            </span>
            <span className="text-xs text-slate-400 font-medium">in progress</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Assigned deliveries requiring action
          </p>
        </div>

        {/* Pending Pickups */}
        <div className="card-clean p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Pending Pickups
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Store className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black text-amber-600">
              {loading ? <span className="inline-block w-7 h-7 rounded-lg bg-amber-100 animate-pulse align-middle" /> : pendingPickups.length}
            </span>
            <span className="text-xs text-slate-400 font-medium">at breeder facility</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Requires 10-point checklist & photo
          </p>
        </div>

        {/* Medical Sign-Offs */}
        <div className="card-clean p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Vet Clearances
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <FileCheck2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black text-indigo-600">
              {loading ? <span className="inline-block w-7 h-7 rounded-lg bg-indigo-100 animate-pulse align-middle" /> : pendingMedical.length}
            </span>
            <span className="text-xs text-slate-400 font-medium">clinical checks</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Rapid antigen & clinical inspection
          </p>
        </div>

        {/* Completed Deliveries */}
        <div className="card-clean p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Completed Handover
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-600">
              {loading ? <span className="inline-block w-7 h-7 rounded-lg bg-emerald-100 animate-pulse align-middle" /> : completedDeliveries.length}
            </span>
            <span className="text-xs text-slate-400 font-medium">safe deliveries</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            OTP confirmed by customer
          </p>
        </div>
      </div>

      {/* 3 Step Protocol Overview Card */}
      <div className="card-clean p-6 bg-white border border-slate-200/80 rounded-2xl shadow-sm space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Standard Field Operational Protocol (3-Stage Chain of Custody)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-bold">
                1
              </span>
              <h4 className="text-xs font-bold text-slate-900">Breeder Kennel Pickup</h4>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Verify 15-digit microchip, complete 10-point health checklist, inspect carrier hygiene, and capture physical photo evidence.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">
                2
              </span>
              <h4 className="text-xs font-bold text-slate-900">Vet Medical Clearance</h4>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Bring pet to partner vet clinic. Obtain negative test for Parvo/Corona/Distemper and official veterinarian medical certificate.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold">
                3
              </span>
              <h4 className="text-xs font-bold text-slate-900">Doorstep OTP Handover</h4>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Verify customer identity, enter 6-digit customer delivery OTP, hand over vaccination records and pet welcome kit.
            </p>
          </div>
        </div>
      </div>

      {/* Active Trip Queue & Month-Wise Complete History */}
      <div className="card-clean bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-600" />
              <span>Assigned Delivery Trips &amp; Monthly History</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete log of active dispatches, completed deliveries, medical/pickup failures &amp; re-delivered trips
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <input
                type="month"
                value={selectedMonth === 'ALL' ? '' : selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value || 'ALL')}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                aria-label="Filter delivery history by month"
              />
            </div>
            <button
              type="button"
              onClick={() => setSelectedMonth('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                selectedMonth === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Months
            </button>
            <Link
              href="/agent/order"
              className="text-xs font-bold text-slate-700 hover:text-slate-900 flex items-center gap-1 transition ml-2"
            >
              <span>Open Field Inspection Portal</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Month Summary & Outcome Filter Pills */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: `All (${sourceTrips.length})` },
              { id: 'ACTIVE', label: `Active (${sourceTrips.filter(isTripActive).length})` },
              {
                id: 'DELIVERED',
                label: `Delivered (${sourceTrips.filter((o: any) => o.status === 'DELIVERY_COMPLETED').length})`,
              },
              {
                id: 'FAILED',
                label: `Failed (${sourceTrips.filter(isTripFailed).length})`,
              },
              {
                id: 'REDELIVERED',
                label: `Failed -> Re-delivered (${sourceTrips.filter((o: any) => Boolean(o.isFailedThenRedelivered)).length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id as any)}
                className={`px-3 py-1 rounded-xl font-bold transition ${
                  historyFilter === tab.id
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {Array.isArray(statementData?.monthSummary) && statementData.monthSummary.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {statementData.monthSummary.slice(0, 6).map((m: any) => (
                <button
                  key={m.month}
                  type="button"
                  onClick={() => setSelectedMonth(selectedMonth === m.month ? 'ALL' : m.month)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                    selectedMonth === m.month
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {m.label}: {m.delivered}✓ / {m.pickupFailed + m.medicalFailed}✕
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading assigned trips...</div>
        ) : (
          (() => {
            const visibleTrips = sourceTrips.filter((o: any) => {
              if (historyFilter === 'ACTIVE') return isTripActive(o);
              if (historyFilter === 'DELIVERED') return o.status === 'DELIVERY_COMPLETED';
              if (historyFilter === 'FAILED') return isTripFailed(o);
              if (historyFilter === 'REDELIVERED') return Boolean(o.isFailedThenRedelivered);
              return true;
            });

            if (visibleTrips.length === 0) {
              return (
                <div className="p-8 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center mx-auto">
                    <Truck className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-bold text-slate-700">No trips match this month or filter</p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Try selecting &ldquo;All Months&rdquo; or check new dispatches assigned to your hub territory.
                  </p>
                </div>
              );
            }

            return (
              <div className="divide-y divide-slate-100">
                {visibleTrips.map((order: any) => {
                  const isCompleted = order.status === 'DELIVERY_COMPLETED';
                  const isReadyForDelivery = order.status === 'READY_FOR_DELIVERY';
                  const isMedicalApproved = order.status === 'MEDICAL_APPROVED';
                  const isMedical = order.status === 'MEDICAL_CHECK' || order.status === 'PICKUP_ACCEPTED';
                  const isInspection = order.status === 'PICKUP_INSPECTION';
                  const isFailed = order.status === 'MEDICAL_FAILED' || order.status === 'INSPECTION_FAILED';
                  const isCancelled = order.status === 'CANCELLED_REFUNDED';

                  return (
                    <div
                      key={order.id}
                      className="p-5 hover:bg-slate-50/60 transition flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono font-bold text-xs text-slate-900">
                            {order.orderId || order.orderNumber || order.id.slice(0, 8)}
                          </span>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              isCompleted
                                ? 'bg-emerald-100 text-emerald-800'
                                : isFailed
                                ? 'bg-rose-100 text-rose-800'
                                : isCancelled
                                ? 'bg-violet-100 text-violet-800'
                                : isReadyForDelivery
                                ? 'bg-blue-100 text-blue-800'
                                : isMedicalApproved
                                ? 'bg-teal-100 text-teal-800'
                                : isMedical
                                ? 'bg-indigo-100 text-indigo-800'
                                : isInspection
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isCompleted
                              ? 'Stage 4: Delivered'
                              : isFailed
                              ? order.status.replace(/_/g, ' ')
                              : isCancelled
                              ? 'Refunded & Closed'
                              : isReadyForDelivery
                              ? 'Stage 4: Out for Delivery'
                              : isMedicalApproved
                              ? 'Stage 3: Medical Approved'
                              : isMedical
                              ? 'Stage 3: Vet Medical Center'
                              : isInspection
                              ? 'Stage 2: Kennel Pickup & Docs'
                              : 'Stage 1: Awaiting Acceptance'}
                          </span>
                          {order.isFailedThenRedelivered && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                              Failed &rarr; Re-delivered
                            </span>
                          )}
                          {order.pet?.microchipNumber && (
                            <span className="font-mono text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                              Chip: {order.pet.microchipNumber}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400">
                            {new Date(order.deliveryRecord?.dateTime || order.updatedAt || order.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                          <div>
                            <span className="font-bold text-slate-800">Pet:</span>{' '}
                            {order.category?.name || 'Pet'} • {order.breed?.name || 'Breed'}
                          </div>
                          {order.vendor && (
                            <div className="flex items-center gap-1">
                              <Store className="w-3.5 h-3.5 text-slate-400" />
                              <span>Breeder: {order.vendor.name}</span>
                            </div>
                          )}
                          {(order.deliveryAddress || order.deliveryCity) && (
                            <div className="flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              <span>Destination: {order.deliveryCity || order.deliveryAddress}</span>
                            </div>
                          )}
                        </div>

                        {order.latestFailReason && (
                          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Failure Note: {order.latestFailReason}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 flex-shrink-0">
                        {order.currentlyAssignedToMe !== false && !isCancelled && (
                          <Link
                            href={`/agent/order?orderId=${order.id}`}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm ${
                              isCompleted
                                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                : isFailed
                                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                : isReadyForDelivery
                                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                : isMedicalApproved
                                ? 'bg-teal-600 hover:bg-teal-700 text-white'
                                : isMedical
                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                : isInspection
                                ? 'bg-purple-600 hover:bg-purple-700 text-white'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white animate-pulse'
                            }`}
                          >
                            <CheckSquare className="w-3.5 h-3.5" />
                            <span>
                              {isCompleted
                                ? 'View Verification Log'
                                : isFailed
                                ? 'View Failed Status'
                                : isReadyForDelivery
                                ? 'Verify OTP & Handover'
                                : isMedicalApproved
                                ? 'Depart Clinic & Handover'
                                : isMedical
                                ? 'Submit Vet Sign-Off'
                                : isInspection
                                ? 'Collect Pet & Documents'
                                : 'Accept Delivery Assignment'}
                            </span>
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()
        )}
      </div>

      {/* Fleet Hygiene & Biosecurity Checklist Card */}
      <div className="card-clean p-6 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Transit Vehicle Biosecurity Protocol
            </h4>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
              Every transport vehicle must be disinfected with veterinary-grade Virkon-S between pickups. Temperature inside the carrier compartment must be maintained between 21°C and 25°C at all times.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="text-xs font-semibold text-slate-500">Logistics Helpline:</span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 shadow-sm">
            <Phone className="w-3.5 h-3.5 text-emerald-600" />
            +91 800-TRANSIT-HUB
          </span>
        </div>
      </div>
    </div>
  );
}
