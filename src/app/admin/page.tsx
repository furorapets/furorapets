'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Layers,
  ClipboardList,
  Store,
  RefreshCw,
  CheckCircle2,
  ArrowRight,
  AlertTriangle,
  User,
  Truck,
  Users,
  FileText,
  Coins,
} from 'lucide-react';
import { getOrderStatusMeta, getOverviewNextStep } from '@/lib/order-stages';

interface ActiveOrderRow {
  id: string;
  orderId: string;
  status: string;
  petId?: string | null;
  vendorId?: string | null;
  vendorAccepted?: boolean | null;
  agentId?: string | null;
  vendorPayoutStatus?: string | null;
  estimatedDeliveryTime?: string | null;
  breedName: string;
  ownerName: string | null;
}

interface SummaryStats {
  petsCount: number;
  availablePets: number;
  activeOrders: number;
  awaitingPickup: number;
  needsAttention: number;
  unassignedOrders: number;
  readyForAgentDispatch: number;
  pendingVendors: number;
  certAlerts: number;
  unsettledPayouts: number;
}

const INITIAL_STATS: SummaryStats = {
  petsCount: 0,
  availablePets: 0,
  activeOrders: 0,
  awaitingPickup: 0,
  needsAttention: 0,
  unassignedOrders: 0,
  readyForAgentDispatch: 0,
  pendingVendors: 0,
  certAlerts: 0,
  unsettledPayouts: 0,
};

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeOrders, setActiveOrders] = useState<ActiveOrderRow[]>([]);
  const [stats, setStats] = useState<SummaryStats>(INITIAL_STATS);

  const loadMetrics = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const res = await fetch('/api/admin/summary', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        if (d.success && d.data) {
          setStats(d.data.stats || INITIAL_STATS);
          setActiveOrders(d.data.activeOrders || []);
        }
      }
    } catch (err) {
      console.error('Error loading admin overview stats', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadMetrics(true);
  }, [loadMetrics]);

  const kpiCards = [
    {
      label: 'Active Orders',
      value: stats.activeOrders,
      cta: 'View active orders',
      href: '/admin/orders?stage=ACTIVE',
      icon: Layers,
      iconBox: 'bg-blue-50 border-blue-200/70 text-blue-700',
      ctaClass: 'text-blue-700 group-hover:text-blue-900',
    },
    {
      label: 'Awaiting Pickup',
      value: stats.awaitingPickup,
      cta: 'View pickups',
      href: '/admin/orders?stage=AWAITING_PICKUP',
      icon: ClipboardList,
      iconBox: 'bg-amber-50 border-amber-200/70 text-amber-700',
      ctaClass: 'text-amber-700 group-hover:text-amber-900',
    },
    {
      label: 'Needs Attention',
      value: stats.needsAttention,
      cta: 'View flagged orders',
      href: '/admin/orders?stage=NEEDS_ATTENTION',
      icon: AlertTriangle,
      iconBox: 'bg-rose-50 border-rose-200/70 text-rose-700',
      ctaClass: 'text-rose-700 group-hover:text-rose-900',
    },
    {
      label: 'Available Stock',
      value: stats.availablePets,
      cta: 'View available pets',
      href: '/admin/categories?status=AVAILABLE',
      icon: Store,
      iconBox: 'bg-emerald-50 border-emerald-200/70 text-emerald-700',
      ctaClass: 'text-emerald-700 group-hover:text-emerald-900',
    },
  ];

  const actionQueue = [
    {
      label: 'Resolve failed checks',
      count: stats.needsAttention,
      href: '/admin/orders?stage=NEEDS_ATTENTION',
      icon: AlertTriangle,
      iconClass: 'text-rose-600',
      badgeTone: 'rose' as const,
    },
    {
      label: 'Assign breeder',
      count: stats.unassignedOrders,
      href: '/admin/orders?status=ORDER_RECEIVED',
      icon: User,
      iconClass: 'text-slate-500',
      badgeTone: 'slate' as const,
    },
    {
      label: 'Assign agent & clinic',
      count: stats.readyForAgentDispatch,
      href: '/admin/orders?dispatch=READY',
      icon: Truck,
      iconClass: 'text-slate-500',
      badgeTone: 'slate' as const,
    },
    {
      label: 'Review breeders',
      count: stats.pendingVendors,
      href: '/admin/vendors?status=PENDING',
      icon: Users,
      iconClass: 'text-slate-500',
      badgeTone: 'slate' as const,
    },
    {
      label: 'Check expiring documents',
      count: stats.certAlerts,
      href: '/admin/vendors?compliance=ALERT',
      icon: FileText,
      iconClass: 'text-amber-600',
      badgeTone: 'amber' as const,
    },
    {
      label: 'Review payouts',
      count: stats.unsettledPayouts,
      href: '/admin/vendors?payout=READY#payouts',
      icon: Coins,
      iconClass: 'text-slate-500',
      badgeTone: 'slate' as const,
    },
  ];

  const totalPendingActions = actionQueue.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="w-full space-y-4 pb-10">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Orders, dispatch and inventory at a glance.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadMetrics(false)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-semibold transition"
          >
            <span>Open Orders</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* 4 Compact Operational KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              href={card.href}
              className="group bg-white border border-slate-200/80 hover:border-slate-300 rounded-md p-3.5 flex flex-col justify-between gap-2 transition"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 leading-tight">
                  {card.label}
                </span>
                <span
                  className={`w-7 h-7 rounded border flex items-center justify-center shrink-0 ${card.iconBox}`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.9} />
                </span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 leading-none tabular-nums">
                {loading ? (
                  <span className="inline-block w-9 h-6 rounded bg-slate-100 animate-pulse" />
                ) : (
                  card.value
                )}
              </div>
              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${card.ctaClass}`}>
                <span>{card.cta}</span>
                <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          );
        })}
      </div>

      {/* Two Balanced Panels: Action Required + Active Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        {/* Left: Action Required */}
        <section className="card-clean lg:col-span-4 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              {totalPendingActions > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span>Action Required</span>
            </h2>
            {!loading && totalPendingActions > 0 && (
              <span className="text-[10.5px] font-semibold text-slate-500 tabular-nums">
                {totalPendingActions} pending
              </span>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {actionQueue.map((item) => {
              const Icon = item.icon;
              const badgeClass =
                item.count === 0
                  ? 'bg-slate-100 text-slate-500 border-slate-200'
                  : item.badgeTone === 'rose'
                    ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                    : item.badgeTone === 'amber'
                      ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                      : 'bg-slate-100 text-slate-700 border-slate-200';
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs hover:bg-slate-50 transition"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconClass}`} strokeWidth={1.85} />
                    <span className="text-slate-700 font-medium truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span
                      className={`min-w-[24px] text-center text-[11px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${badgeClass}`}
                    >
                      {loading ? '–' : item.count}
                    </span>
                    <ArrowRight className="w-3 h-3 text-slate-400" />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Right: Active Orders */}
        <section className="card-clean lg:col-span-8 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-slate-900">Active Orders</h2>
            <Link
              href="/admin/orders?stage=ACTIVE"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {loading ? (
            <div className="p-4 space-y-2.5">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-7 rounded bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : activeOrders.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" />
              <p className="text-xs font-medium text-slate-600">
                All orders are delivered or closed.
              </p>
              <Link
                href="/admin/orders"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline"
              >
                <span>View completed history</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto lg:overflow-x-visible">
              <table className="w-full min-w-[540px] lg:min-w-0 lg:table-fixed text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-100 text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2 pl-3.5 pr-2 w-[23%] whitespace-nowrap">Order</th>
                    <th className="py-2 px-2 w-[20%] whitespace-nowrap">Breed</th>
                    <th className="py-2 px-2 w-[21%] whitespace-nowrap">Status</th>
                    <th className="py-2 px-2 w-[19%] whitespace-nowrap">Next Step</th>
                    <th className="py-2 pl-2 pr-3.5 w-[17%] whitespace-nowrap">Owner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeOrders.map((ord) => {
                    const statusMeta = getOrderStatusMeta(ord.status, ord);
                    const nextStep = getOverviewNextStep(ord);
                    const orderHref = `/admin/orders?q=${encodeURIComponent(ord.orderId)}`;
                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pl-3.5 pr-2 align-middle min-w-0">
                          <Link
                            href={orderHref}
                            className="font-mono font-bold text-slate-900 hover:text-blue-700 hover:underline truncate block"
                            title={ord.orderId}
                          >
                            {ord.orderId}
                          </Link>
                        </td>
                        <td className="py-2.5 px-2 align-middle min-w-0 text-slate-700 font-medium">
                          <span className="truncate block" title={ord.breedName}>
                            {ord.breedName}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 align-middle min-w-0">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight border max-w-full truncate ${statusMeta.bg} ${statusMeta.text}`}
                            title={statusMeta.label}
                          >
                            {statusMeta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 align-middle min-w-0">
                          <Link
                            href={orderHref}
                            className={`text-[11px] font-semibold hover:underline truncate block ${nextStep.toneClass}`}
                          >
                            {nextStep.label}
                          </Link>
                        </td>
                        <td className="py-2.5 pl-2 pr-3.5 align-middle min-w-0">
                          {ord.ownerName ? (
                            <span className="text-slate-600 truncate block" title={ord.ownerName}>
                              {ord.ownerName}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic truncate block">Unassigned</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
