'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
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
import PetSexBadge from '@/components/ui/PetSexBadge';

export default function AgentDashboardPage() {
  const { currentUser } = useSession();
  const [orders, setOrders] = useState<any[]>([]);
  const [statementData, setStatementData] = useState<any | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'ACTIVE' | 'DELIVERED' | 'FAILED' | 'REDELIVERED'>('ALL');
  const [loading, setLoading] = useState(true);
  const hasLoadedOnceRef = useRef(false);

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
          hasLoadedOnceRef.current = true;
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

    loadAgentOrders(hasLoadedOnceRef.current);
    const onFocus = () => loadAgentOrders(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadAgentOrders(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [currentUser?.id, currentUser?.role, selectedMonth]);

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

  const monthOptions = useMemo(() => {
    const keys = new Set<string>();
    const baseTrips = Array.isArray(statementData?.orders) ? statementData.orders : orders;
    baseTrips.forEach((o: any) => {
      if (o.monthKey && /^\d{4}-\d{2}$/.test(o.monthKey)) {
        keys.add(o.monthKey);
      } else {
        const d = new Date(o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt);
        if (!Number.isNaN(d.getTime())) {
          keys.add(
            new Intl.DateTimeFormat('en-CA', {
              timeZone: 'Asia/Kolkata',
              year: 'numeric',
              month: '2-digit',
            })
              .format(d)
              .slice(0, 7)
          );
        }
      }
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
  }, [statementData, orders]);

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
    <div className="space-y-4 select-none max-w-7xl mx-auto pb-10">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              {currentUser?.name || 'Field Delivery Overview'}
            </h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              <MapPin className="w-3 h-3 text-blue-600" />
              {currentUser?.assignedHub || 'Regional Field Hub'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Assigned kennel pickups, clinic check-ins, and OTP customer deliveries.
          </p>
        </div>

        <Link
          href="/agent/order"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition shrink-0"
        >
          <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
          <span>Open Field Portal</span>
        </Link>
      </div>

      {/* Compact 4-Card KPI Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Trips</span>
            <Truck className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900">
            {loading ? <span className="inline-block w-7 h-6 rounded bg-slate-200 animate-pulse" /> : activeOrders.length}
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">Requiring field action</p>
        </div>

        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Pending Pickups</span>
            <Store className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-amber-600">
            {loading ? <span className="inline-block w-7 h-6 rounded bg-amber-100 animate-pulse" /> : pendingPickups.length}
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">At breeder kennels</p>
        </div>

        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Vet Clearances</span>
            <FileCheck2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-indigo-600">
            {loading ? <span className="inline-block w-7 h-6 rounded bg-indigo-100 animate-pulse" /> : pendingMedical.length}
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">At clinic checks</p>
        </div>

        <div className="card-clean p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Completed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-emerald-600">
            {loading ? <span className="inline-block w-7 h-6 rounded bg-emerald-100 animate-pulse" /> : completedDeliveries.length}
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">OTP handed over</p>
        </div>
      </div>

      {/* Active Trip Queue & Month-Wise Complete History */}
      <div className="card-clean overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-600" />
              <span>Delivery Trips &amp; Monthly History</span>
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="Filter delivery history by month"
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer pr-1"
              >
                <option value="ALL">Select Month</option>
                {monthOptions.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setSelectedMonth('ALL')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                selectedMonth === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Months
            </button>
          </div>
        </div>

        {/* Clean Outcome Filter Pills */}
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-1.5 text-xs">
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
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                historyFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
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
                  <div className="w-12 h-12 rounded-md bg-slate-50 text-slate-400 flex items-center justify-center mx-auto">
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
                  const isInspection =
                    order.status === 'PICKUP_INSPECTION' ||
                    (order.status === 'PICKUP_ASSIGNED' && order.estimatedDeliveryTime === 'ARRIVED_AT_KENNEL');
                  const isAgentAccepted =
                    order.status === 'PICKUP_ASSIGNED' &&
                    (order.estimatedDeliveryTime === 'EN_ROUTE_TO_BREEDER' ||
                      (Array.isArray(order.auditLogs) &&
                        order.auditLogs.some((l: any) => l.action === 'AGENT_ASSIGNMENT_ACCEPTED')));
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
                            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-tight whitespace-nowrap ${
                              isCompleted
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : isFailed
                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                : isCancelled
                                ? 'bg-violet-50 border-violet-200 text-violet-700'
                                : isReadyForDelivery
                                ? 'bg-blue-50 border-blue-200 text-blue-700'
                                : isMedicalApproved
                                ? 'bg-teal-50 border-teal-200 text-teal-700'
                                : isMedical
                                ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                                : isInspection
                                ? 'bg-purple-50 border-purple-200 text-purple-700'
                                : isAgentAccepted
                                ? 'bg-sky-50 border-sky-200 text-sky-700'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {isCompleted
                              ? 'Delivered'
                              : isFailed
                              ? order.status === 'MEDICAL_FAILED'
                                ? 'Medical Failed'
                                : 'Pickup Failed'
                              : isCancelled
                              ? 'Refunded'
                              : isReadyForDelivery
                              ? 'Out for Delivery'
                              : isMedicalApproved
                              ? 'Medical Cleared'
                              : isMedical
                              ? 'At Clinic'
                              : isInspection
                              ? 'At Pickup'
                              : isAgentAccepted
                              ? 'Accepted'
                              : 'Awaiting Accept'}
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
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-800">Pet:</span>{' '}
                            <span>{order.category?.name || 'Pet'} • {order.breed?.name || 'Breed'}</span>
                            <PetSexBadge sex={order.pet?.sex || order.preferredGender} showAny />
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
                          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2.5 py-1 inline-flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Failure Note: {order.latestFailReason}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 flex-shrink-0">
                        {order.currentlyAssignedToMe !== false && !isCancelled && (
                          <Link
                            href={`/agent/order?orderId=${order.id}`}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-bold transition ${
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
                                : isAgentAccepted
                                ? 'bg-sky-600 hover:bg-sky-700 text-white'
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
                                : isAgentAccepted
                                ? 'Proceed to Kennel Pickup'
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
    </div>
  );
}
