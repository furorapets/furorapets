'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SessionUser } from '@/types';
import { clearCachedSession } from '@/context/session-context';
import {
  type LucideIcon,
  LayoutGrid,
  Layers,
  ClipboardList,
  ShoppingBag,
  Store,
  Truck,
  HeartHandshake,
  ShieldCheck,
  Users,
  UserCheck,
  LogOut,
  Stethoscope,
  Settings,
} from 'lucide-react';

interface DashboardSidebarProps {
  currentUser: SessionUser | null;
  onNavigate?: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export default function DashboardSidebar({
  currentUser,
  onNavigate,
}: DashboardSidebarProps) {
  const pathname = usePathname();

  const getRoleHomeHref = (): string => {
    if (pathname.startsWith('/sales') || currentUser?.role === 'SALES') return '/sales';
    if (pathname.startsWith('/vendor') || currentUser?.role === 'VENDOR') return '/vendor';
    if (pathname.startsWith('/agent') || currentUser?.role === 'DELIVERY_AGENT') return '/agent';
    if (currentUser?.role === 'CUSTOMER') return '/customer/order';
    return '/admin';
  };

  const getNavItems = (): NavItem[] => {
    // 1. Sales Portal Navigation
    if (pathname.startsWith('/sales') || currentUser?.role === 'SALES') {
      return [
        { label: 'Sales Catalog', href: '/sales', icon: ShoppingBag },
        { label: 'Orders & Bookings', href: '/sales/orders', icon: ClipboardList },
      ];
    }

    // 2. Breeder / Seller Portal Navigation
    if (pathname.startsWith('/vendor') || currentUser?.role === 'VENDOR') {
      return [
        { label: 'Breeder Dashboard', href: '/vendor', icon: LayoutGrid },
        { label: 'My Pets & Inventory', href: '/vendor/pets', icon: Layers },
        { label: 'Dispatch Orders', href: '/vendor/orders', icon: Store },
      ];
    }

    // 3. Delivery Agent Portal Navigation
    if (pathname.startsWith('/agent') || currentUser?.role === 'DELIVERY_AGENT') {
      const items: NavItem[] = [
        { label: 'Operations Dashboard', href: '/agent', icon: LayoutGrid },
        { label: 'Delivery & Inspection', href: '/agent/order', icon: Truck },
      ];
      if (currentUser?.role === 'ADMIN') {
        items.push({ label: 'Return to Admin HQ', href: '/admin', icon: LayoutGrid });
      }
      return items;
    }

    // 4. Customer Portal Navigation
    if (pathname.startsWith('/customer') || currentUser?.role === 'CUSTOMER') {
      return [
        { label: 'My Orders & Tracking', href: '/customer/order', icon: HeartHandshake },
      ];
    }

    if (!currentUser && !pathname.startsWith('/admin')) {
      return [];
    }

    // 5. Admin HQ Navigation
    return [
      { label: 'Command Center', href: '/admin', icon: LayoutGrid },
      { label: 'Category & Pet Inventory', href: '/admin/categories', icon: Layers },
      { label: 'Orders & Dispatch', href: '/admin/orders', icon: ClipboardList },
      { label: 'Customers', href: '/admin/customers', icon: UserCheck },
      { label: 'Breeders & Sellers', href: '/admin/vendors', icon: Store },
      { label: 'Vet Clinics & Hubs', href: '/admin/clinics', icon: Stethoscope },
      { label: 'Staff & Accounts', href: '/admin/users', icon: Users },
    ];
  };

  const navItems = getNavItems();
  const brandHomeHref = getRoleHomeHref();
  const isSettingsActive = pathname === '/settings' || pathname.startsWith('/settings/');

  return (
    <aside className="w-56 h-full bg-white border-r border-slate-200/80 flex flex-col justify-between flex-shrink-0 p-3 select-none">
      {/* Top: Brand + Primary Navigation */}
      <div className="space-y-3 min-h-0">
        <div className="px-2 pb-2.5 pt-1 border-b border-slate-100">
          <Link
            href={brandHomeHref}
            onClick={onNavigate}
            className="inline-flex items-center"
          >
            <img
              src="/logo.png"
              alt="Furora"
              className="h-8 w-auto max-w-[140px] object-contain"
            />
          </Link>
        </div>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isRootRoute =
              item.href === '/admin' ||
              item.href === '/vendor' ||
              item.href === '/agent' ||
              item.href === '/sales';
            const isActive = isRootRoute
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={`group flex items-center gap-2.5 h-9 px-2.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
                  }`}
                  strokeWidth={isActive ? 2 : 1.75}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Settings + Compact User Bar */}
      <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
        <Link
          href="/settings"
          onClick={onNavigate}
          className={`group flex items-center justify-between h-9 px-2.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
            isSettingsActive
              ? 'bg-slate-900 text-white font-semibold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Settings
              className={`w-4 h-4 shrink-0 ${
                isSettingsActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
              }`}
              strokeWidth={isSettingsActive ? 2 : 1.75}
            />
            <span className="truncate">Settings</span>
          </span>
          {currentUser?.twoFactorEnabled && (
            <span
              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isSettingsActive
                  ? 'bg-white/15 text-emerald-200'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
              title="2-Factor Authentication Enabled"
            >
              <ShieldCheck className="w-2.5 h-2.5" />
              2FA
            </span>
          )}
        </Link>

        <div className="flex items-center justify-between gap-2 px-2 py-2 rounded bg-slate-50/90 border border-slate-200/70">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
              {currentUser?.name?.[0] || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-800 truncate leading-tight">
                {currentUser?.name || 'User'}
              </p>
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wide truncate leading-tight mt-0.5">
                {currentUser?.role?.replace('_', ' ') || 'USER'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              clearCachedSession();
              try {
                await fetch('/api/auth/logout', { method: 'POST' });
              } catch (e) {
                console.error('Logout error', e);
              }
              window.location.href = '/login';
            }}
            title="Log Out of Furora"
            aria-label="Log Out"
            className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
