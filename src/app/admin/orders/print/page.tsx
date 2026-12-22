'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Printer, ArrowLeft, Loader2, ShieldAlert, FileText } from 'lucide-react';
import OrderDossierFullDetails, {
  countAllOrderDocuments,
  formatDate,
} from '@/components/admin/OrderDossierFullDetails';
import { useSession } from '@/context/session-context';

function PrintOrdersContent() {
  const searchParams = useSearchParams();
  const { currentUser, loading: sessionLoading } = useSession();

  const idParam = searchParams.get('id')?.trim() || '';
  const scopeParam = searchParams.get('scope')?.trim() || (idParam ? '' : 'completed');

  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [includeAuditTimeline, setIncludeAuditTimeline] = useState(true);
  const [embedImages, setEmbedImages] = useState(true);

  useEffect(() => {
    if (sessionLoading) return;
    if (!currentUser || currentUser.role !== 'ADMIN') {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const qs = idParam
          ? `id=${encodeURIComponent(idParam)}`
          : `scope=${encodeURIComponent(scopeParam || 'completed')}`;
        const res = await fetch(`/api/admin/orders-dossier?${qs}`, { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load printable dossier.');
        }
        if (!cancelled) {
          setOrders(Array.isArray(json.data) ? json.data : []);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Unable to load orders for printing.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [currentUser, sessionLoading, idParam, scopeParam]);

  if (sessionLoading || loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-white text-slate-600 text-sm">
        <Loader2 className="w-6 h-6 animate-spin text-slate-900" />
        <span>Preparing complete printable order dossier&hellip;</span>
      </div>
    );
  }

  if (!currentUser || currentUser.role !== 'ADMIN') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-md p-6 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-base font-extrabold text-slate-900">Admin Access Required</h1>
          <p className="text-xs text-slate-500">
            Only Furora Administrators can view or print full order dossiers with user, breeder, and clinic documents.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  const isCompletedBatch = !idParam && scopeParam === 'completed';
  const totalProcurement = orders.reduce((s, o) => s + Number(o.procurementCost || 0), 0);
  const totalAdvance = orders.reduce((s, o) => s + Number(o.advancePaid || 0), 0);
  const totalDocs = orders.reduce((s, o) => s + countAllOrderDocuments(o), 0);

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      {/* Non-Print Control Toolbar */}
      <div className="print:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin/orders"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </Link>
            <div>
              <h1 className="text-sm font-extrabold text-slate-900">
                {isCompletedBatch
                  ? `Completed Orders Report (${orders.length})`
                  : `Printable Order Dossier: ${orders[0]?.orderId || idParam}`}
              </h1>
              <p className="text-[10px] text-slate-500">
                Includes full Breeder, Pet, Agent, Clinic, Customer, Payment Proof, and Vault documents.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={embedImages}
                onChange={(e) => setEmbedImages(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Image Previews</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeAuditTimeline}
                onChange={(e) => setIncludeAuditTimeline(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Audit Timeline</span>
            </label>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={orders.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save as PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Printable Document Sheet */}
      <div className="max-w-5xl mx-auto p-4 sm:p-6 print:p-0 space-y-6">
        {error && (
          <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            {error}
          </div>
        )}

        {!error && orders.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-md p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <h2 className="text-sm font-bold text-slate-800">
              {isCompletedBatch ? 'No Completed Orders Found' : 'Order Not Found'}
            </h2>
            <p className="text-xs text-slate-500">
              {isCompletedBatch
                ? 'Orders marked DELIVERY COMPLETED will appear here for batch printing.'
                : 'Please return to Orders & Dispatch and try again.'}
            </p>
          </div>
        )}

        {/* Executive Summary Cover Page for Completed Orders Batch */}
        {isCompletedBatch && orders.length > 0 && (
          <section className="bg-white border border-slate-200 print:border-0 rounded-md p-5 print:p-0 space-y-4">
            <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Furora Admin HQ • Batch Archival Report
                </div>
                <h2 className="text-xl font-black text-slate-900 mt-0.5">
                  All Completed Orders Report
                </h2>
                <p className="text-[11px] text-slate-500">
                  Generated: {formatDate(new Date(), true)} • Status Filter: DELIVERY COMPLETED
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-700 space-y-0.5">
                <div>Total Orders: <strong>{orders.length}</strong></div>
                <div>Total Documents: <strong>{totalDocs}</strong></div>
                <div>Customer Advances: <strong>₹{totalAdvance.toLocaleString('en-IN')}</strong></div>
                <div>Breeder Quotes: <strong>₹{totalProcurement.toLocaleString('en-IN')}</strong></div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-300 text-slate-600 uppercase">
                    <th className="py-2 px-2">Order #</th>
                    <th className="py-2 px-2">Delivered</th>
                    <th className="py-2 px-2">Customer</th>
                    <th className="py-2 px-2">Breed / Pet</th>
                    <th className="py-2 px-2">Breeder</th>
                    <th className="py-2 px-2">Clinic / Agent</th>
                    <th className="py-2 px-2 text-right">Advance</th>
                    <th className="py-2 px-2 text-right">Quote</th>
                    <th className="py-2 px-2">Payout / UTR</th>
                    <th className="py-2 px-2 text-center">Docs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-1.5 px-2 font-mono font-bold text-slate-900 whitespace-nowrap">{o.orderId}</td>
                      <td className="py-1.5 px-2 whitespace-nowrap text-slate-600">
                        {formatDate(o.deliveryRecord?.dateTime || o.updatedAt)}
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="font-semibold text-slate-900">{o.customerName}</div>
                        <div className="text-slate-500 font-mono">{o.customerContact}</div>
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="font-semibold text-slate-800">{o.breed?.name || o.category?.name}</div>
                        <div className="font-mono text-slate-500">{o.pet?.petId || '—'}</div>
                      </td>
                      <td className="py-1.5 px-2 text-slate-800">{o.vendor?.name || 'HQ Stock'}</td>
                      <td className="py-1.5 px-2 text-slate-600">
                        <div>{o.vetClinicName || o.clinic?.name || '—'}</div>
                        <div className="text-[9px] text-slate-400">{o.agent?.name || '—'}</div>
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800">
                        {o.advancePaid ? `₹${Number(o.advancePaid).toLocaleString('en-IN')}` : '—'}
                        {o.totalAmount ? <div className="text-[9px] text-slate-500">Full ₹{Number(o.totalAmount).toLocaleString('en-IN')}</div> : null}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800">
                        {o.procurementCost ? `₹${Number(o.procurementCost).toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="font-bold text-slate-800">{o.vendorPayoutStatus || '—'}</div>
                        {o.vendorPayoutRef && <div className="font-mono text-[9px] text-slate-500">{o.vendorPayoutRef}</div>}
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-slate-800">{countAllOrderDocuments(o)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Complete Per-Order Printable Dossiers */}
        {orders.map((order) => (
          <section
            key={order.id}
            className={`bg-white border border-slate-200 print:border-0 rounded-md p-5 print:p-0 ${
              isCompletedBatch ? 'print-page-break' : ''
            }`}
          >
            <OrderDossierFullDetails
              order={order}
              printMode
              includeAuditTimeline={includeAuditTimeline}
              embedImages={embedImages}
            />
          </section>
        ))}
      </div>
    </div>
  );
}

export default function AdminOrdersPrintPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-white text-slate-600 text-xs">
          Loading print view&hellip;
        </div>
      }
    >
      <PrintOrdersContent />
    </Suspense>
  );
}
