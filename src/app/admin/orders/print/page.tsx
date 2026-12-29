'use client';

import React, { useEffect, useMemo, useState, Suspense } from 'react';
import { getOrderStatusMeta } from '@/lib/order-stages';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Printer,
  ArrowLeft,
  Loader2,
  ShieldAlert,
  FileText,
  ExternalLink,
  Calendar,
  Filter,
  FolderOpen,
  Film,
  CheckSquare,
  Square,
} from 'lucide-react';
import OrderDossierFullDetails, {
  DOC_CATEGORY_META,
  type DocCategoryKey,
  collectOrderDocumentsFlat,
  countAllOrderDocuments,
  formatDate,
} from '@/components/admin/OrderDossierFullDetails';
import { useSession } from '@/context/session-context';

const ALL_DOC_KEYS: DocCategoryKey[] = DOC_CATEGORY_META.map((c) => c.key);

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

function parseDocKeysParam(raw: string | null): DocCategoryKey[] {
  if (!raw || !raw.trim()) return [...ALL_DOC_KEYS];
  if (raw.trim() === 'none') return [];
  const valid = new Set(ALL_DOC_KEYS);
  const picked = raw
    .split(',')
    .map((s) => s.trim() as DocCategoryKey)
    .filter((k) => valid.has(k));
  return picked.length > 0 ? Array.from(new Set(picked)) : [...ALL_DOC_KEYS];
}

const SCOPE_LABELS: Record<string, string> = {
  completed: 'Completed Orders',
  all: 'All Orders',
  active: 'Active / In Progress',
  failed: 'Failed / Cancelled',
};

function PrintOrdersContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { currentUser, loading: sessionLoading } = useSession();

  const idParam = searchParams.get('id')?.trim() || '';
  const idsParam = searchParams.get('ids')?.trim() || '';
  const initialScope = (searchParams.get('scope')?.trim() || (idParam || idsParam ? '' : 'completed')).toLowerCase();
  const initialMonth = searchParams.get('month')?.trim() || '';
  const initialDocs = parseDocKeysParam(searchParams.get('docs'));
  const initialFullDocs = searchParams.get('fullDocs') !== '0';
  const initialSummary = searchParams.get('summary') !== '0';
  const initialAudit = searchParams.get('audit') !== '0';

  const [scopeFilter, setScopeFilter] = useState(initialScope || 'completed');
  const [monthFilter, setMonthFilter] = useState(initialMonth);
  const [selectedDocs, setSelectedDocs] = useState<DocCategoryKey[]>(initialDocs);
  const [includeSummary, setIncludeSummary] = useState(initialSummary);
  const [includeFullSizeDocs, setIncludeFullSizeDocs] = useState(initialFullDocs);
  const [includeAuditTimeline, setIncludeAuditTimeline] = useState(initialAudit);
  const [embedImagesInSummary, setEmbedImagesInSummary] = useState(true);
  const [embedPdfPreviews, setEmbedPdfPreviews] = useState(false);

  const [orders, setOrders] = useState<any[]>([]);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
        const params = new URLSearchParams();
        if (idParam) {
          params.set('id', idParam);
        } else if (idsParam) {
          params.set('ids', idsParam);
        } else {
          params.set('scope', scopeFilter || 'completed');
          if (monthFilter) params.set('month', monthFilter);
        }
        const res = await fetch(`/api/admin/orders-dossier?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load printable dossier.');
        }
        if (!cancelled) {
          setOrders(Array.isArray(json.data) ? json.data : []);
          setAvailableMonths(Array.isArray(json.availableMonths) ? json.availableMonths : []);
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
  }, [currentUser, sessionLoading, idParam, idsParam, scopeFilter, monthFilter]);

  const isSingleOrder = Boolean(idParam);
  const isCustomIds = Boolean(idsParam);

  const orderDocLists = useMemo(() => {
    return orders.map((order) => ({
      order,
      docs: collectOrderDocumentsFlat(order, selectedDocs),
    }));
  }, [orders, selectedDocs]);

  const docCountsByCategory = useMemo(() => {
    const counts: Record<DocCategoryKey, number> = {
      breeder: 0,
      pet: 0,
      pickup: 0,
      medical: 0,
      delivery: 0,
      payout: 0,
      vault: 0,
    };
    orders.forEach((order) => {
      collectOrderDocumentsFlat(order).forEach((d) => {
        counts[d.category] += 1;
      });
    });
    return counts;
  }, [orders]);

  const allSelectedDocsFlat = useMemo(
    () => orderDocLists.flatMap(({ order, docs }) => docs.map((d) => ({ ...d, orderIdLabel: order.orderId }))),
    [orderDocLists]
  );
  const pdfDocsFlat = useMemo(() => allSelectedDocsFlat.filter((d) => d.isPdf), [allSelectedDocsFlat]);

  const toggleDocCategory = (key: DocCategoryKey) => {
    setSelectedDocs((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleOpenAllPdfs = () => {
    pdfDocsFlat.forEach((doc) => {
      window.open(doc.url, '_blank', 'noopener,noreferrer');
    });
  };

  const updateQueryAndFetch = (nextScope: string, nextMonth: string) => {
    setScopeFilter(nextScope);
    setMonthFilter(nextMonth);
    const params = new URLSearchParams();
    params.set('scope', nextScope);
    if (nextMonth) params.set('month', nextMonth);
    if (selectedDocs.length > 0 && selectedDocs.length < ALL_DOC_KEYS.length) {
      params.set('docs', selectedDocs.join(','));
    } else if (selectedDocs.length === 0) {
      params.set('docs', 'none');
    }
    if (!includeFullSizeDocs) params.set('fullDocs', '0');
    if (!includeSummary) params.set('summary', '0');
    if (!includeAuditTimeline) params.set('audit', '0');
    router.replace(`/admin/orders/print?${params.toString()}`, { scroll: false });
  };

  if (sessionLoading || loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-white text-slate-600 text-sm">
        <Loader2 className="w-6 h-6 animate-spin text-slate-900" />
        <span>Preparing printable order dossier &amp; full-size documents&hellip;</span>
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

  const totalProcurement = orders.reduce((s, o) => s + Number(o.procurementCost || 0), 0);
  const totalAdvance = orders.reduce((s, o) => s + Number(o.advancePaid || 0), 0);
  const totalDocsAll = orders.reduce((s, o) => s + countAllOrderDocuments(o), 0);
  const reportTitle = isSingleOrder
    ? `Order Dossier: ${orders[0]?.orderId || idParam}`
    : isCustomIds
    ? `Selected Orders Report (${orders.length})`
    : `${SCOPE_LABELS[scopeFilter] || 'Orders'} Report${monthFilter ? ` — ${formatMonthLabel(monthFilter)}` : ''} (${orders.length})`;

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      {/* Non-Print Control Panel */}
      <div className="print:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3">
        <div className="max-w-5xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href="/admin/orders"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </Link>
              <div className="min-w-0">
                <h1 className="text-sm font-extrabold text-slate-900 truncate">{reportTitle}</h1>
                <p className="text-[10px] text-slate-500">
                  {orders.length} order(s) • {allSelectedDocsFlat.length} selected document(s) ready
                  {pdfDocsFlat.length > 0 ? ` (${pdfDocsFlat.length} PDF)` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pdfDocsFlat.length > 0 && (
                <button
                  type="button"
                  onClick={handleOpenAllPdfs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                  title="Open every attached PDF in a new tab for native PDF printing"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-slate-600" />
                  <span>Open All PDFs ({pdfDocsFlat.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                disabled={orders.length === 0 || (!includeSummary && !includeFullSizeDocs)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save as PDF</span>
              </button>
            </div>
          </div>

          {/* Filter & Document Selection Row */}
          <div className="pt-2.5 border-t border-slate-100 flex flex-col gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {!isSingleOrder && !isCustomIds && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <Filter className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={scopeFilter}
                      onChange={(e) => updateQueryAndFetch(e.target.value, '')}
                      className="border border-slate-200 rounded-md px-3 py-2 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                    >
                      <option value="completed">Completed Orders</option>
                      <option value="all">All Orders</option>
                      <option value="active">Active / In Progress</option>
                      <option value="failed">Failed / Cancelled</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={monthFilter}
                      onChange={(e) => updateQueryAndFetch(scopeFilter, e.target.value)}
                      className="border border-slate-200 rounded-md px-3 py-2 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                    >
                      <option value="">All Months</option>
                      {availableMonths.map((m) => (
                        <option key={m} value={m}>
                          {formatMonthLabel(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              <div className="flex flex-wrap items-center gap-3 ml-auto">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeSummary}
                    onChange={(e) => setIncludeSummary(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Order Summary</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeFullSizeDocs}
                    onChange={(e) => setIncludeFullSizeDocs(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Separate Full-Size Docs</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={embedImagesInSummary}
                    onChange={(e) => setEmbedImagesInSummary(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Thumbnails in Summary</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAuditTimeline}
                    onChange={(e) => setIncludeAuditTimeline(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Audit Timeline</span>
                </label>
              </div>
            </div>

            {/* Choose Exact Document Categories to Print */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                <FolderOpen className="w-3 h-3" />
                Docs to Print:
              </span>
              {DOC_CATEGORY_META.map(({ key, label }) => {
                const active = selectedDocs.includes(key);
                const count = docCountsByCategory[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleDocCategory(key)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {active ? <CheckSquare className="w-3 h-3 text-emerald-400" /> : <Square className="w-3 h-3 text-slate-400" />}
                    <span>{label}</span>
                    <span className={active ? 'text-slate-300' : 'text-slate-400'}>({count})</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedDocs(selectedDocs.length === ALL_DOC_KEYS.length ? [] : [...ALL_DOC_KEYS])}
                className="text-[10px] font-semibold text-slate-500 hover:text-slate-900 underline ml-1 cursor-pointer"
              >
                {selectedDocs.length === ALL_DOC_KEYS.length ? 'Clear all' : 'Select all'}
              </button>
              {pdfDocsFlat.length > 0 && (
                <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 ml-auto cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={embedPdfPreviews}
                    onChange={(e) => setEmbedPdfPreviews(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Preview PDFs Inline</span>
                </label>
              )}
            </div>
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
            <h2 className="text-sm font-bold text-slate-800">No Matching Orders Found</h2>
            <p className="text-xs text-slate-500">
              Try choosing a different scope or selecting &ldquo;All Months&rdquo;.
            </p>
          </div>
        )}

        {!error && orders.length > 0 && !includeSummary && !includeFullSizeDocs && (
          <div className="bg-amber-50 border border-amber-200 rounded-md p-6 text-center text-xs font-semibold text-amber-900">
            Enable &ldquo;Order Summary&rdquo; or &ldquo;Separate Full-Size Docs&rdquo; above to preview and print.
          </div>
        )}

        {/* Executive Summary Cover Page for Batch Reports */}
        {!isSingleOrder && includeSummary && orders.length > 0 && (
          <section className="bg-white border border-slate-200 print:border-0 rounded-md p-5 print:p-0 space-y-4">
            <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Furora Admin HQ • Batch Archival Report
                </div>
                <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">{reportTitle}</h2>
                <p className="text-[11px] text-slate-500">
                  Generated: {formatDate(new Date(), true)} • Filter: {SCOPE_LABELS[scopeFilter] || scopeFilter}
                  {monthFilter ? ` • Month: ${formatMonthLabel(monthFilter)}` : ''}
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-700 space-y-0.5">
                <div>Total Orders: <strong>{orders.length}</strong></div>
                <div>Selected Docs: <strong>{allSelectedDocsFlat.length}</strong> (All: {totalDocsAll})</div>
                <div>Customer Paid: <strong>₹{totalAdvance.toLocaleString('en-IN')}</strong></div>
                <div>Breeder Quotes: <strong>₹{totalProcurement.toLocaleString('en-IN')}</strong></div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-300 text-slate-600 uppercase">
                    <th className="py-2 px-2">Order #</th>
                    <th className="py-2 px-2">Date</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2">Customer</th>
                    <th className="py-2 px-2">Breed / Pet</th>
                    <th className="py-2 px-2">Breeder</th>
                    <th className="py-2 px-2 text-right">Paid / Full</th>
                    <th className="py-2 px-2 text-right">Quote</th>
                    <th className="py-2 px-2">Payout / UTR</th>
                    <th className="py-2 px-2 text-center">Docs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {orderDocLists.map(({ order: o, docs }) => (
                    <tr key={o.id}>
                      <td className="py-1.5 px-2 font-mono font-bold text-slate-900 whitespace-nowrap">{o.orderId}</td>
                      <td className="py-1.5 px-2 whitespace-nowrap text-slate-600">
                        {formatDate(o.deliveryRecord?.dateTime || o.createdAt)}
                      </td>
                      <td className="py-1.5 px-2 text-[9px] font-semibold text-slate-700 whitespace-nowrap">
                        {getOrderStatusMeta(String(o.status || '')).label}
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
                      <td className="py-1.5 px-2 text-center font-bold text-slate-800">{docs.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Per-Order Summary Dossier + Separate Full-Size Printable Document Pages */}
        {orderDocLists.map(({ order, docs }, orderIdx) => (
          <React.Fragment key={order.id}>
            {includeSummary && (
              <section
                className={`bg-white border border-slate-200 print:border-0 rounded-md p-5 print:p-0 ${
                  !isSingleOrder || orderIdx > 0 ? 'print-page-break' : ''
                }`}
              >
                <OrderDossierFullDetails
                  order={order}
                  printMode
                  includeAuditTimeline={includeAuditTimeline}
                  embedImages={embedImagesInSummary}
                  selectedDocCategories={selectedDocs}
                />
              </section>
            )}

            {/* Separate Full-Size Printable Document Appendix Pages */}
            {includeFullSizeDocs && docs.length > 0 && docs.map((doc, docIdx) => (
              <section
                key={`${order.id}-${doc.url}-${docIdx}`}
                className={`bg-white border border-slate-200 print:border-0 rounded-md p-5 print:p-0 space-y-3 ${
                  includeSummary || docIdx > 0 || orderIdx > 0 ? 'print-page-break' : ''
                }`}
              >
                <div className="border-b border-slate-900 pb-2 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      {order.orderId} • {doc.categoryLabel} • Document {docIdx + 1} of {docs.length}
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 mt-0.5 break-words">
                      {doc.label}
                    </h3>
                    {doc.meta && (
                      <p className="text-[10px] text-slate-500 mt-0.5">{doc.meta}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 print:hidden shrink-0">
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{doc.isPdf ? 'Open PDF to Print' : 'Open Original'}</span>
                    </a>
                  </div>
                </div>

                {doc.isImage ? (
                  <div className="w-full flex items-center justify-center bg-slate-50/40 print:bg-white border border-slate-200 print:border-0 rounded-md p-2 print:p-0">
                    <img
                      src={doc.url}
                      alt={doc.label}
                      className="w-full max-h-[240mm] object-contain mx-auto"
                    />
                  </div>
                ) : doc.isPdf ? (
                  <div className="space-y-3">
                    <div className="p-5 rounded-md border border-slate-200 bg-slate-50 text-center space-y-2">
                      <FileText className="w-8 h-8 text-slate-700 mx-auto" />
                      <div className="text-sm font-bold text-slate-900">{doc.label}</div>
                      <p className="text-xs text-slate-600 max-w-lg mx-auto">
                        This attachment is a PDF file. Use <strong>Open PDF to Print</strong> (or <strong>Open All PDFs</strong> above) to print it cleanly at full resolution in your browser&apos;s native PDF viewer.
                      </p>
                      <div className="pt-1 print:hidden">
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open PDF in New Tab</span>
                        </a>
                      </div>
                      <p className="text-[9px] font-mono text-slate-400 break-all pt-1">{doc.url}</p>
                    </div>

                    {embedPdfPreviews && (
                      <div className="print:hidden border border-slate-200 rounded-md overflow-hidden bg-white">
                        <iframe
                          src={doc.url}
                          title={doc.label}
                          className="w-full h-[650px]"
                        />
                      </div>
                    )}
                  </div>
                ) : doc.isVideo ? (
                  <div className="p-5 rounded-md border border-slate-200 bg-slate-50 text-center space-y-2">
                    <Film className="w-8 h-8 text-slate-600 mx-auto" />
                    <div className="text-sm font-bold text-slate-900">{doc.label}</div>
                    <p className="text-xs text-slate-500">Video attachment cannot be printed on paper.</p>
                    <p className="text-[9px] font-mono text-slate-400 break-all">{doc.url}</p>
                  </div>
                ) : (
                  <div className="p-5 rounded-md border border-slate-200 bg-slate-50 text-center space-y-2">
                    <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                    <div className="text-sm font-bold text-slate-900">{doc.label}</div>
                    <p className="text-[9px] font-mono text-slate-400 break-all">{doc.url}</p>
                  </div>
                )}

                <div className="text-[9px] font-mono text-slate-400 break-all pt-1 border-t border-slate-100">
                  Source: {doc.url}
                </div>
              </section>
            ))}
          </React.Fragment>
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
