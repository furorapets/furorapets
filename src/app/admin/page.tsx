'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Layers,
  ClipboardList,
  Store,
  UserCheck,
  RefreshCw,
  CheckCircle2,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';

interface RecentOrderItem {
  id: string;
  orderId: string;
  customerName: string;
  status: string;
  totalAmount?: number | null;
  createdAt: string;
  breed?: { name?: string | null } | null;
  vendor?: { name?: string | null } | null;
}

const STATUS_BADGE: Record<string, string> = {
  ORDER_RECEIVED: 'bg-amber-50 text-amber-800 border-amber-200',
  VENDOR_ASSIGNED: 'bg-sky-50 text-sky-800 border-sky-200',
  VENDOR_ACCEPTED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  PET_ASSIGNED: 'bg-blue-50 text-blue-800 border-blue-200',
  PICKUP_ASSIGNED: 'bg-purple-50 text-purple-800 border-purple-200',
  PICKUP_INSPECTION: 'bg-purple-50 text-purple-800 border-purple-200',
  PICKUP_ACCEPTED: 'bg-teal-50 text-teal-800 border-teal-200',
  MEDICAL_CHECK: 'bg-teal-50 text-teal-800 border-teal-200',
  MEDICAL_APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  READY_FOR_DELIVERY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  DELIVERY_COMPLETED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  INSPECTION_FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  MEDICAL_FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  CANCELLED_REFUNDED: 'bg-slate-100 text-slate-700 border-slate-200',
  VENDOR_REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
};

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [recentOrders, setRecentOrders] = useState<RecentOrderItem[]>([]);
  const [stats, setStats] = useState({
    petsCount: 0,
    availablePets: 0,
    ordersCount: 0,
    activeOrders: 0,
    completedOrders: 0,
    vendorsCount: 0,
    approvedVendors: 0,
    pendingVendors: 0,
    customersCount: 0,
    unassignedOrders: 0,
    readyForAgentDispatch: 0,
    failedOrders: 0,
    certAlerts: 0,
    unsettledPayouts: 0,
  });

  const loadMetrics = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const [petsRes, ordersRes, vendorsRes, customersRes] = await Promise.allSettled([
        fetch('/api/pets', { cache: 'no-store' }),
        fetch('/api/orders', { cache: 'no-store' }),
        fetch('/api/vendors', { cache: 'no-store' }),
        fetch('/api/customers', { cache: 'no-store' }),
      ]);

      let petsCount = 0;
      let availablePets = 0;
      if (petsRes.status === 'fulfilled' && petsRes.value.ok) {
        const d = await petsRes.value.json();
        if (d.success && Array.isArray(d.data)) {
          petsCount = d.data.length;
          availablePets = d.data.filter((p: any) => p.status === 'AVAILABLE').length;
        }
      }

      let ordersCount = 0;
      let activeOrders = 0;
      let completedOrders = 0;
      let unassignedOrders = 0;
      let readyForAgentDispatch = 0;
      let failedOrders = 0;
      let unsettledPayouts = 0;
      let latestOrders: RecentOrderItem[] = [];

      if (ordersRes.status === 'fulfilled' && ordersRes.value.ok) {
        const d = await ordersRes.value.json();
        if (d.success && Array.isArray(d.data)) {
          const list = d.data as any[];
          ordersCount = list.length;
          activeOrders = list.filter(
            (o) => !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)
          ).length;
          completedOrders = list.filter((o) => o.status === 'DELIVERY_COMPLETED').length;
          unassignedOrders = list.filter((o) => o.status === 'ORDER_RECEIVED').length;
          readyForAgentDispatch = list.filter(
            (o) => ['PET_ASSIGNED', 'VENDOR_ACCEPTED'].includes(o.status) && !o.agentId
          ).length;
          failedOrders = list.filter((o) =>
            ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status)
          ).length;
          unsettledPayouts = list.filter(
            (o) =>
              o.status === 'DELIVERY_COMPLETED' &&
              Number(o.procurementCost || 0) > 0 &&
              o.vendorPayoutStatus !== 'SETTLED'
          ).length;
          latestOrders = list.slice(0, 6);
        }
      }

      let vendorsCount = 0;
      let approvedVendors = 0;
      let pendingVendors = 0;
      let certAlerts = 0;
      if (vendorsRes.status === 'fulfilled' && vendorsRes.value.ok) {
        const d = await vendorsRes.value.json();
        if (d.success && Array.isArray(d.data)) {
          const vendors = d.data as any[];
          vendorsCount = vendors.length;
          approvedVendors = vendors.filter((v) => v.onboardingStatus === 'APPROVED').length;
          pendingVendors = vendors.filter((v) =>
            ['PENDING', 'CHANGES_REQUESTED'].includes(v.onboardingStatus)
          ).length;
          certAlerts = vendors.filter(
            (v) =>
              v.onboardingStatus === 'APPROVED' &&
              (v.compliance?.hasExpiredCert || v.compliance?.hasExpiringSoonCert)
          ).length;
        }
      }

      let customersCount = 0;
      if (customersRes.status === 'fulfilled' && customersRes.value.ok) {
        const d = await customersRes.value.json();
        if (d.success && Array.isArray(d.data)) {
          customersCount = d.data.length;
        }
      }

      setRecentOrders(latestOrders);
      setStats({
        petsCount,
        availablePets,
        ordersCount,
        activeOrders,
        completedOrders,
        vendorsCount,
        approvedVendors,
        pendingVendors,
        customersCount,
        unassignedOrders,
        readyForAgentDispatch,
        failedOrders,
        certAlerts,
        unsettledPayouts,
      });
    } catch (err) {
      console.error('Error loading admin dashboard stats', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadMetrics(true);
  }, [loadMetrics]);

  const actionQueue = [
    {
      label: 'Orders needing breeder assignment',
      count: stats.unassignedOrders,
      href: '/admin/orders',
      tone: 'amber',
    },
    {
      label: 'Orders ready for agent & clinic dispatch',
      count: stats.readyForAgentDispatch,
      href: '/admin/orders',
      tone: 'blue',
    },
    {
      label: 'Medical or pickup failures to resolve',
      count: stats.failedOrders,
      href: '/admin/orders',
      tone: 'rose',
    },
    {
      label: 'Breeder onboarding awaiting review',
      count: stats.pendingVendors,
      href: '/admin/vendors',
      tone: 'amber',
    },
    {
      label: 'Breeders with expired / expiring certs',
      count: stats.certAlerts,
      href: '/admin/vendors',
      tone: 'rose',
    },
    {
      label: 'Completed deliveries awaiting breeder payout',
      count: stats.unsettledPayouts,
      href: '/admin/orders',
      tone: 'emerald',
    },
  ];

  const totalPendingActions = actionQueue.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="p-4 sm:p-5 space-y-4 max-w-7xl mx-auto">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Command Center
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live order, inventory, breeder, and dispatch summary.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadMetrics(false)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-bold transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition"
          >
            <span>Open Orders</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* 4 Clear Numeric KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          href="/admin/categories"
          className="card-clean card-clean-hover p-3.5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Pet Inventory
            </span>
            <div className="w-7 h-7 rounded bg-blue-50 text-blue-700 flex items-center justify-center">
              <Layers className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {loading ? <span className="inline-block w-8 h-6 rounded bg-slate-100 animate-pulse" /> : stats.petsCount}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate">{loading ? 'Loading...' : `${stats.availablePets} available`}</span>
            <span className="text-blue-600 font-bold whitespace-nowrap shrink-0">Manage →</span>
          </div>
        </Link>

        <Link
          href="/admin/orders"
          className="card-clean card-clean-hover p-3.5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Orders
            </span>
            <div className="w-7 h-7 rounded bg-amber-50 text-amber-700 flex items-center justify-center">
              <ClipboardList className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {loading ? <span className="inline-block w-8 h-6 rounded bg-slate-100 animate-pulse" /> : stats.activeOrders}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate">{loading ? 'Loading...' : `${stats.ordersCount} total orders`}</span>
            <span className="text-amber-600 font-bold whitespace-nowrap shrink-0">Track →</span>
          </div>
        </Link>

        <Link
          href="/admin/vendors"
          className="card-clean card-clean-hover p-3.5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Breeders &amp; Sellers
            </span>
            <div className="w-7 h-7 rounded bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <Store className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {loading ? <span className="inline-block w-8 h-6 rounded bg-slate-100 animate-pulse" /> : stats.approvedVendors}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate">
              {loading ? 'Loading...' : `${stats.vendorsCount} total • ${stats.pendingVendors} pending`}
            </span>
            <span className="text-emerald-600 font-bold whitespace-nowrap shrink-0">Review →</span>
          </div>
        </Link>

        <Link
          href="/admin/customers"
          className="card-clean card-clean-hover p-3.5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Customers
            </span>
            <div className="w-7 h-7 rounded bg-purple-50 text-purple-700 flex items-center justify-center">
              <UserCheck className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {loading ? <span className="inline-block w-8 h-6 rounded bg-slate-100 animate-pulse" /> : stats.customersCount}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span className="truncate">{loading ? 'Loading...' : `${stats.completedOrders} completed deliveries`}</span>
            <span className="text-purple-600 font-bold whitespace-nowrap shrink-0">Inspect →</span>
          </div>
        </Link>
      </div>

      {/* Two Actionable Panels: Action Queue + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Needs Attention */}
        <div className="card-clean lg:col-span-2 p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                {totalPendingActions > 0 ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>Action Required</span>
              </h2>
              <span className="text-[11px] font-bold text-slate-500">
                {loading ? '—' : `${totalPendingActions} pending`}
              </span>
            </div>

            <div className="divide-y divide-slate-100 mt-1">
              {actionQueue.map((item) => {
                const countClass =
                  item.count === 0
                    ? 'bg-slate-100 text-slate-500 border-slate-200'
                    : item.tone === 'rose'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : item.tone === 'blue'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : item.tone === 'emerald'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200';
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 -mx-2 px-2 rounded transition"
                  >
                    <span className="text-slate-700 font-medium truncate">{item.label}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`min-w-[24px] text-center text-[11px] font-extrabold px-1.5 py-0.5 rounded border ${countClass}`}
                      >
                        {loading ? '–' : item.count}
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* Recent Orders */}
        <div className="card-clean lg:col-span-3 p-4 flex flex-col">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Recent Orders
            </h2>
            <Link
              href="/admin/orders"
              className="text-[11px] font-bold text-slate-600 hover:text-slate-900"
            >
              View All →
            </Link>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading recent orders...</div>
          ) : recentOrders.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-xs font-medium text-slate-500">No active or recent orders yet.</p>
              <Link
                href="/admin/orders"
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 hover:underline"
              >
                <span>Go to Orders &amp; Dispatch</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto mt-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-2 whitespace-nowrap">Order</th>
                    <th className="py-2 px-2 whitespace-nowrap">Customer</th>
                    <th className="py-2 px-2 whitespace-nowrap">Breed</th>
                    <th className="py-2 px-2 whitespace-nowrap">Status</th>
                    <th className="py-2 pl-2 text-right whitespace-nowrap">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50/70">
                      <td className="py-2 pr-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                        <Link href="/admin/orders" className="hover:underline">
                          {ord.orderId}
                        </Link>
                      </td>
                      <td className="py-2 px-2 text-slate-700 font-medium truncate max-w-[140px]">
                        {ord.customerName}
                      </td>
                      <td className="py-2 px-2 text-slate-600 truncate max-w-[130px]">
                        {ord.breed?.name || '—'}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        <span
                          className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded border ${
                            STATUS_BADGE[ord.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {ord.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-2 pl-2 text-right text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(ord.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
