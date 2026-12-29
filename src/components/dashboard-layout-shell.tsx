'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from '@/context/session-context';
import DashboardSidebar from './dashboard-sidebar';
import BreederCertRenewalModal from './vendor/BreederCertRenewalModal';
import { Menu, X } from 'lucide-react';
import { parseDocReviewStatus, getFlaggedDocKeys } from '@/lib/doc-review';

interface DashboardLayoutShellProps {
  children: React.ReactNode;
}

export default function DashboardLayoutShell({ children }: DashboardLayoutShellProps) {
  const pathname = usePathname();
  const { currentUser } = useSession();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Global automatic body and background scroll lock whenever any modal/popup is open
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkModalState = () => {
      // Detect any active modal, dialog, or drawer
      const modalActive = !!document.querySelector(
        '.fixed.inset-0.z-50, .fixed.inset-0.z-\\[50\\], [data-modal="true"], [role="dialog"], .modal-backdrop'
      );

      if (modalActive) {
        if (!document.body.classList.contains('modal-open')) {
          const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
          if (scrollbarWidth > 0) {
            document.body.style.paddingRight = `${scrollbarWidth}px`;
          }
          document.body.classList.add('modal-open');
        }
      } else {
        if (document.body.classList.contains('modal-open')) {
          document.body.style.paddingRight = '';
          document.body.classList.remove('modal-open');
        }
      }
    };

    checkModalState();

    const observer = new MutationObserver(() => {
      checkModalState();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open']
    });

    return () => {
      observer.disconnect();
      document.body.style.paddingRight = '';
      document.body.classList.remove('modal-open');
    };
  }, []);

  // Standalone public pages (Login, Live Tracking, Public Records, Certificates, Partner Landing, Pet Provenance) render full-page without internal dashboard sidebar
  const isStandalonePage =
    pathname.startsWith('/certificate/') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/track') ||
    pathname.startsWith('/records/') ||
    pathname.startsWith('/pets/') ||
    pathname.startsWith('/partner/onboard') ||
    pathname.startsWith('/admin/orders/print');

  if (isStandalonePage) {
    return <main className="min-h-screen bg-slate-50">{children}</main>;
  }

  return (
    <div className="min-h-screen bg-[#F4F5F9] flex flex-col antialiased text-slate-800">
      {/* Mobile Top Header */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center">
          <img
            src="/logo.png"
            alt="Furora"
            className="h-7 w-auto object-contain"
          />
        </div>

        <div className="flex items-center space-x-2">
          <span
            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap"
          >
            {(() => {
              const roleLabels: Record<string, string> = {
                ADMIN: 'Admin HQ',
                SALES: 'Sales',
                VENDOR: 'Breeder',
                DELIVERY_AGENT: 'Delivery Agent',
                CUSTOMER: 'Customer',
              };
              return currentUser?.role ? roleLabels[currentUser.role] || currentUser.role : 'Signed In';
            })()}
          </span>
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center text-slate-600"
          >
            {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Layout Container */}
      <div className="flex-1 flex w-full min-h-screen">
        {/* Left Sidebar (Desktop) */}
        <div className="hidden lg:block sticky top-0 h-screen z-30 shrink-0">
          <DashboardSidebar currentUser={currentUser} />
        </div>

        {/* Mobile Slide-over Sidebar */}
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <div className="relative z-10 bg-white w-56 h-full border-r border-slate-200 flex flex-col">
              <DashboardSidebar
                currentUser={currentUser}
                onNavigate={() => setIsMobileMenuOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Center Workspace Area */}
        <main className="flex-1 min-w-0 p-3 sm:p-4 lg:p-5 overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Automatic Blocking Certificate Renewal Popup only for Expired or Admin-Flagged Breeder / Seller Accounts */}
      {currentUser?.role === 'VENDOR' &&
        currentUser?.onboardingStatus === 'APPROVED' &&
        (currentUser?.breederCompliance?.hasExpiredCert ||
          getFlaggedDocKeys(parseDocReviewStatus(currentUser?.docReviewStatus)).length > 0) &&
        !pathname.startsWith('/settings') && (
          <BreederCertRenewalModal blocking={true} />
        )}
    </div>
  );
}
