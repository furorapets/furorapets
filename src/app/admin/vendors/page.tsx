'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Store,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Calendar,
  AlertTriangle,
  XCircle,
  FileText,
  ExternalLink,
  ShieldCheck,
  Send,
  Building,
  Phone,
  Mail,
  MapPin,
  X,
  Sparkles,
  ArrowRight,
  ArrowUpRight,
  Filter,
  Check,
  Eye,
  RefreshCw,
  Layers,
  ClipboardList,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  FileWarning,
  Edit2,
  Award,
  Bell,
  Trash2,
  Coins,
  Landmark,
  Wallet,
  Lock,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import FileUploadField from '@/components/FileUploadField';
import MultiDocumentUpload, { type UploadedDocItem } from '@/components/MultiDocumentUpload';
import AdminVendorOverwriteModal from '@/components/admin/AdminVendorOverwriteModal';
import BreederStatementModal from '@/components/admin/BreederStatementModal';
import BreederCertRenewalModal from '@/components/vendor/BreederCertRenewalModal';
import SettleBreederPayoutModal from '@/components/admin/SettleBreederPayoutModal';
import RowActionMenu from '@/components/ui/RowActionMenu';
import {
  isValidAccountNumber,
  isValidIfsc,
  getAccountNumberValidationError,
  getIfscValidationError,
  sanitizeAccountNumberInput,
  normalizeIfsc,
} from '@/lib/bank-validation';
import {
  parseDocReviewStatus,
  getFlaggedDocKeys,
  getOtherDocKey,
  type DocReviewMap,
} from '@/lib/doc-review';
import { isReadyForBreederPayout } from '@/lib/order-stages';

const LIST_BATCH_SIZE = 15;
const VOIDED_PAYOUT_STATUSES = new Set([
  'INSPECTION_FAILED',
  'MEDICAL_FAILED',
  'CANCELLED_REFUNDED',
  'VENDOR_REJECTED',
]);

type PayoutBucket = 'READY' | 'ESCROW' | 'SETTLED';

function getOrderPayoutBucket(order: any): PayoutBucket {
  if (order?.vendorPayoutStatus === 'SETTLED') return 'SETTLED';
  if (isReadyForBreederPayout(order)) return 'READY';
  return 'ESCROW';
}

function getMonthKeyIst(dateInput: string | Date): string {
  const dt = new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  })
    .format(dt)
    .slice(0, 7);
}

function VendorsContent() {
  const searchParams = useSearchParams();
  const queryParam = searchParams.get('q') || '';
  const statusParam = searchParams.get('status') || '';
  const complianceParam = searchParams.get('compliance') || '';
  const payoutParam = (searchParams.get('payout') || '').toUpperCase();
  const payoutOrderParam = searchParams.get('payoutOrder') || '';

  const { currentUser, refreshSession } = useSession();
  const [vendors, setVendors] = useState<any[]>([]);
  const [allCategories, setAllCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter & Search states
  const [statusFilter, setStatusFilter] = useState(statusParam || 'ALL');
  const [complianceFilter, setComplianceFilter] = useState<'ALL' | 'ALERT'>(
    complianceParam === 'ALERT' ? 'ALERT' : 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState(queryParam);

  useEffect(() => {
    if (queryParam) setSearchQuery(queryParam);
    if (statusParam) setStatusFilter(statusParam);
    if (complianceParam === 'ALERT') setComplianceFilter('ALERT');
  }, [queryParam, statusParam, complianceParam]);

  // Modal states
  const [isOnboardModalOpen, setIsOnboardModalOpen] = useState(false);
  const [reviewingVendor, setReviewingVendor] = useState<any | null>(null);
  const [deletingVendor, setDeletingVendor] = useState<any | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteNotice, setDeleteNotice] = useState('');

  // Compliance Documents Inspection Modal & In-App Document Viewer states
  const [inspectingVendorDocs, setInspectingVendorDocs] = useState<any | null>(null);
  const [viewingDocument, setViewingDocument] = useState<{ title: string; url: string } | null>(null);
  const [docZoom, setDocZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [docImageLoading, setDocImageLoading] = useState(true);
  const [docImageError, setDocImageError] = useState(false);
  const [viewModeOverride, setViewModeOverride] = useState<'auto' | 'pdf' | 'image'>('auto');

  // Reset viewer state whenever viewingDocument changes
  useEffect(() => {
    if (viewingDocument) {
      setDocZoom(1);
      setPanOffset({ x: 0, y: 0 });
      setIsPanning(false);
      setDocImageLoading(true);
      setDocImageError(false);
      setViewModeOverride('auto');
    }
  }, [viewingDocument]);

  // Handle Escape key to close document viewer or drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewingDocument) {
          setViewingDocument(null);
        } else if (inspectingVendorDocs) {
          setInspectingVendorDocs(null);
        } else if (deletingVendor && !deleteSubmitting) {
          setDeletingVendor(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingDocument, inspectingVendorDocs, deletingVendor, deleteSubmitting]);

  const isPdfDocument = (url?: string) => {
    if (!url) return false;
    const clean = url.split('?')[0].toLowerCase();
    return clean.endsWith('.pdf') || clean.includes('/pdf') || clean.includes('application/pdf');
  };

  // Vendor Pets Inspect Modal state
  const [inspectingVendorPets, setInspectingVendorPets] = useState<any | null>(null);
  const [vendorPetsList, setVendorPetsList] = useState<any[]>([]);
  const [vendorPetsLoading, setVendorPetsLoading] = useState(false);
  const [vendorPetsError, setVendorPetsError] = useState('');

  const openVendorPetsModal = async (v: any) => {
    setInspectingVendorPets(v);
    setVendorPetsLoading(true);
    setVendorPetsError('');
    try {
      const res = await fetch(`/api/pets?vendorId=${encodeURIComponent(v.id)}`);
      const data = await res.json();
      if (data.success) {
        setVendorPetsList(data.data || []);
      } else {
        setVendorPetsError(data.error || 'Failed to fetch vendor pets');
      }
    } catch (e: any) {
      setVendorPetsError(e.message || 'Error fetching vendor pets');
    } finally {
      setVendorPetsLoading(false);
    }
  };

  // Assign Categories Modal state
  const [assigningVendor, setAssigningVendor] = useState<any | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [assignSuccess, setAssignSuccess] = useState('');

  // Review & Feedback action states
  const [feedbackAction, setFeedbackAction] = useState<'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'>('APPROVE');
  const [feedbackNotes, setFeedbackNotes] = useState('');
  const [reviewAssignedCategories, setReviewAssignedCategories] = useState<string[]>([]);
  const [docFlags, setDocFlags] = useState<{ [key: string]: { status: 'VERIFIED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW' | 'NONE'; reason?: string } }>({});
  const [activeFlaggingDoc, setActiveFlaggingDoc] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewSuccess, setReviewSuccess] = useState('');
  const [bankCheckConfirmed, setBankCheckConfirmed] = useState(false);
  const [directIfscInfo, setDirectIfscInfo] = useState<{ state: 'IDLE' | 'LOADING' | 'VERIFIED' | 'NOT_FOUND' | 'UNAVAILABLE'; text: string }>({ state: 'IDLE', text: '' });

  // Direct Onboarding & Complete Statement / Cert Renewal States
  const [overwritingVendor, setOverwritingVendor] = useState<any | null>(null);
  const [statementVendorId, setStatementVendorId] = useState<string | null>(null);
  const [renewCertVendorId, setRenewCertVendorId] = useState<string | null>(null);
  const [alertSweeping, setAlertSweeping] = useState(false);
  const [alertSweepToast, setAlertSweepToast] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    mapUrl: '',
    secondaryAddress: '',
    secondaryMapUrl: '',
    kennelRegNumber: '',
    kennelRegExpiry: '',
    kciExpiryDate: '',
    tradeLicenseNumber: '',
    tradeLicenseExpiry: '',
    kennelRegDoc: '',
    govIdDoc: '',
    tradeLicenseDoc: '',
    vetAffiliationDoc: '',
    otherDocs: [] as UploadedDocItem[],
    bankDetailsDoc: '',
    bankAccountName: '',
    bankName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankVerifiedConfirmed: false,
    onboardingStatus: 'APPROVED',
    assignedCategories: [] as string[],
  });
  const [onboardSubmitting, setOnboardSubmitting] = useState(false);
  const [onboardError, setOnboardError] = useState('');

  // Breeder Payments & Payouts (backed by existing GET /api/orders + direct UTR settlement modal)
  const [payoutOrders, setPayoutOrders] = useState<any[]>([]);
  const [payoutLoading, setPayoutLoading] = useState(true);
  const [payoutTimeRange, setPayoutTimeRange] = useState<'ALL' | 'THIS_MONTH' | 'LAST_30_DAYS'>('ALL');
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<'ALL' | PayoutBucket>(
    payoutParam === 'READY' || payoutParam === 'ESCROW' || payoutParam === 'SETTLED'
      ? payoutParam
      : 'ALL'
  );
  const [payoutSearch, setPayoutSearch] = useState(payoutOrderParam);
  const [settlingPayoutOrder, setSettlingPayoutOrder] = useState<any | null>(null);
  const payoutSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (payoutParam === 'READY' || payoutParam === 'ESCROW' || payoutParam === 'SETTLED') {
      setPayoutStatusFilter(payoutParam);
    }
    if (payoutOrderParam) {
      setPayoutSearch(payoutOrderParam);
    }
  }, [payoutParam, payoutOrderParam]);

  useEffect(() => {
    if (payoutLoading) return;
    if (
      payoutParam ||
      payoutOrderParam ||
      (typeof window !== 'undefined' && window.location.hash === '#payouts')
    ) {
      payoutSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [payoutLoading, payoutParam, payoutOrderParam]);

  // Search-safe lazy loading for both tables
  const [visibleVendorsCount, setVisibleVendorsCount] = useState(LIST_BATCH_SIZE);
  const vendorSentinelRef = useRef<HTMLDivElement | null>(null);
  const [visiblePayoutsCount, setVisiblePayoutsCount] = useState(LIST_BATCH_SIZE);
  const payoutSentinelRef = useRef<HTMLDivElement | null>(null);

  const loadPayoutOrders = async (silent = false) => {
    if (!silent) setPayoutLoading(true);
    try {
      const oRes = await fetch('/api/orders', { cache: 'no-store' });
      const oData = oRes.ok ? await oRes.json() : null;
      if (oData?.success && Array.isArray(oData.data)) {
        setPayoutOrders(oData.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setPayoutLoading(false);
    }
  };

  const loadVendors = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [vRes, cRes] = await Promise.all([
        fetch('/api/vendors', { cache: 'no-store' }),
        fetch('/api/categories?all=true&compact=true', { cache: 'no-store' }),
      ]);
      const [vData, cData] = await Promise.all([vRes.json(), cRes.json()]);
      if (vData.success) {
        setVendors(vData.data);
      }
      if (cData.success) {
        setAllCategories(cData.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoading(false);
    }
    if (!silent) {
      void loadPayoutOrders(false);
    }
  };

  useEffect(() => {
    loadVendors();
    const onFocus = () => loadVendors(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadVendors(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, []);

  const fetchFreshVendor = async (vendorId: string) => {
    try {
      const res = await fetch(`/api/vendors?id=${encodeURIComponent(vendorId)}`, { cache: 'no-store' });
      const data = await res.json();
      const fresh = data?.success && Array.isArray(data.data) ? data.data[0] : null;
      if (fresh) {
        setVendors((prev) => prev.map((item) => (item.id === fresh.id ? fresh : item)));
      }
      return fresh;
    } catch {
      return null;
    }
  };

  // Compute Metrics
  const metrics = useMemo(() => {
    const total = vendors.length;
    const draft = vendors.filter((v) => v.onboardingStatus === 'DRAFT').length;
    const pending = vendors.filter((v) => v.onboardingStatus === 'PENDING').length;
    const changes = vendors.filter((v) => v.onboardingStatus === 'CHANGES_REQUESTED').length;
    const approved = vendors.filter((v) => v.onboardingStatus === 'APPROVED').length;
    const rejected = vendors.filter((v) => v.onboardingStatus === 'REJECTED').length;
    return { total, draft, pending, changes, approved, rejected };
  }, [vendors]);

  // Compute Expiry Alerts across all tracked certificates (KCI, AWBI, Trade License, Supporting Certs)
  const expiryAlerts = useMemo(() => {
    const expired = vendors.filter((v) => v.compliance?.hasExpiredCert || (v.kennelRegExpiry && new Date(v.kennelRegExpiry) <= new Date()));
    const expiringSoon = vendors.filter((v) => !expired.some((e) => e.id === v.id) && Boolean(v.compliance?.hasExpiringSoonCert));
    return { expired, expiringSoon };
  }, [vendors]);

  const handleTriggerExpiryAlerts = async () => {
    setAlertSweeping(true);
    setAlertSweepToast('');
    try {
      const res = await fetch('/api/alerts/breeder-certificates', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setAlertSweepToast(data.message || 'Checked breeder certificate expiries.');
      } else {
        setAlertSweepToast(data.error || 'Failed to check alerts.');
      }
    } catch {
      setAlertSweepToast('Network error checking certificate expiry alerts.');
    } finally {
      setAlertSweeping(false);
    }
  };

  // Filter vendors
  const filteredVendors = useMemo(() => {
    return vendors.filter((v) => {
      if (complianceFilter === 'ALERT') {
        const isApproved = v.onboardingStatus === 'APPROVED';
        const hasAlert = Boolean(v.compliance?.hasExpiredCert || v.compliance?.hasExpiringSoonCert);
        if (!isApproved || !hasAlert) return false;
      }
      if (statusFilter !== 'ALL' && v.onboardingStatus !== statusFilter) return false;
      if (categoryFilter !== 'ALL') {
        let assignedIds: string[] = [];
        try {
          if (v.assignedCategories) assignedIds = JSON.parse(v.assignedCategories);
        } catch {
          assignedIds = [];
        }
        // Strict category enforcement: unassigned vendors ("[]") only match no specific category filter
        if (!assignedIds.includes(categoryFilter)) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = v.name?.toLowerCase().includes(q);
        const matchEmail = v.email?.toLowerCase().includes(q);
        const matchPhone = v.phone?.toLowerCase().includes(q);
        const matchAddress = v.address?.toLowerCase().includes(q);
        const matchReg = v.kennelRegNumber?.toLowerCase().includes(q);
        return matchName || matchEmail || matchPhone || matchAddress || matchReg;
      }
      return true;
    });
  }, [vendors, statusFilter, complianceFilter, categoryFilter, searchQuery]);

  // Reset vendor lazy-load window on filter or search changes (search runs across all vendors)
  useEffect(() => {
    setVisibleVendorsCount(LIST_BATCH_SIZE);
  }, [statusFilter, complianceFilter, categoryFilter, searchQuery]);

  const displayedVendors = useMemo(
    () => filteredVendors.slice(0, visibleVendorsCount),
    [filteredVendors, visibleVendorsCount]
  );

  useEffect(() => {
    const sentinel = vendorSentinelRef.current;
    if (!sentinel || visibleVendorsCount >= filteredVendors.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleVendorsCount((prev) => Math.min(prev + LIST_BATCH_SIZE, filteredVendors.length));
        }
      },
      { threshold: 0.1, rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleVendorsCount, filteredVendors.length, loading]);

  // Read-only Breeder Payments & Payouts calculations (reuses existing order data)
  const timeFilteredPayoutOrders = useMemo(() => {
    const currentMonthKey = getMonthKeyIst(new Date());
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return payoutOrders.filter((o) => {
      if (!o?.vendorId) return false;
      if (o.vendorPayoutStatus === 'REFUNDED' || VOIDED_PAYOUT_STATUSES.has(o.status)) return false;
      if (payoutTimeRange === 'THIS_MONTH') {
        return getMonthKeyIst(o.createdAt) === currentMonthKey;
      }
      if (payoutTimeRange === 'LAST_30_DAYS') {
        const ts = new Date(o.createdAt).getTime();
        return Number.isFinite(ts) && ts >= thirtyDaysAgoMs;
      }
      return true;
    });
  }, [payoutOrders, payoutTimeRange]);

  const payoutSummary = useMemo(() => {
    let totalProcurement = 0;
    let totalCount = 0;
    let settledAmount = 0;
    let settledCount = 0;
    let readyAmount = 0;
    let readyCount = 0;
    let escrowAmount = 0;
    let escrowCount = 0;

    timeFilteredPayoutOrders.forEach((o) => {
      const cost = o.procurementCost ? Number(o.procurementCost) : 0;
      if (cost <= 0) return;
      totalProcurement += cost;
      totalCount += 1;
      const bucket = getOrderPayoutBucket(o);
      if (bucket === 'SETTLED') {
        settledAmount += cost;
        settledCount += 1;
      } else if (bucket === 'READY') {
        readyAmount += cost;
        readyCount += 1;
      } else {
        escrowAmount += cost;
        escrowCount += 1;
      }
    });

    return {
      totalProcurement,
      totalCount,
      settledAmount,
      settledCount,
      readyAmount,
      readyCount,
      escrowAmount,
      escrowCount,
    };
  }, [timeFilteredPayoutOrders]);

  const filteredPayoutRows = useMemo(() => {
    const rank: Record<PayoutBucket, number> = { READY: 0, ESCROW: 1, SETTLED: 2 };
    const q = payoutSearch.trim().toLowerCase();
    return timeFilteredPayoutOrders
      .filter((o) => {
        if (payoutStatusFilter !== 'ALL' && getOrderPayoutBucket(o) !== payoutStatusFilter) {
          return false;
        }
        if (q) {
          const matchOrder = o.orderId?.toLowerCase().includes(q);
          const matchVendor = o.vendor?.name?.toLowerCase().includes(q);
          const matchRef = o.vendorPayoutRef?.toLowerCase().includes(q);
          const matchBreed = o.breed?.name?.toLowerCase().includes(q);
          return matchOrder || matchVendor || matchRef || matchBreed;
        }
        return true;
      })
      .slice()
      .sort((a, b) => {
        const rDiff = rank[getOrderPayoutBucket(a)] - rank[getOrderPayoutBucket(b)];
        if (rDiff !== 0) return rDiff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [timeFilteredPayoutOrders, payoutStatusFilter, payoutSearch]);

  useEffect(() => {
    setVisiblePayoutsCount(LIST_BATCH_SIZE);
  }, [payoutTimeRange, payoutStatusFilter, payoutSearch]);

  const displayedPayoutRows = useMemo(
    () => filteredPayoutRows.slice(0, visiblePayoutsCount),
    [filteredPayoutRows, visiblePayoutsCount]
  );

  useEffect(() => {
    const sentinel = payoutSentinelRef.current;
    if (!sentinel || visiblePayoutsCount >= filteredPayoutRows.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisiblePayoutsCount((prev) => Math.min(prev + LIST_BATCH_SIZE, filteredPayoutRows.length));
        }
      },
      { threshold: 0.1, rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visiblePayoutsCount, filteredPayoutRows.length, loading, payoutLoading]);

  // Direct Onboarding Submit
  const handleDirectOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setOnboardSubmitting(true);
    setOnboardError('');

    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to onboard vendor');

      setIsOnboardModalOpen(false);
      setFormData({
        name: '',
        email: '',
        phone: '',
        address: '',
        mapUrl: '',
        secondaryAddress: '',
        secondaryMapUrl: '',
        kennelRegNumber: '',
        kennelRegExpiry: '',
        kciExpiryDate: '',
        tradeLicenseNumber: '',
        tradeLicenseExpiry: '',
        kennelRegDoc: '',
        govIdDoc: '',
        tradeLicenseDoc: '',
        vetAffiliationDoc: '',
        otherDocs: [],
        bankDetailsDoc: '',
        bankAccountName: '',
        bankName: '',
        bankAccountNumber: '',
        bankIfsc: '',
        bankVerifiedConfirmed: false,
        onboardingStatus: 'APPROVED',
        assignedCategories: [],
      });
      loadVendors();
    } catch (err: any) {
      setOnboardError(err.message);
    } finally {
      setOnboardSubmitting(false);
    }
  };

  const hasFlaggedReviewDocs = useMemo(
    () => getFlaggedDocKeys(docFlags as DocReviewMap).length > 0,
    [docFlags]
  );

  const parseVendorOtherDocs = (vendor: any): Array<{ id?: string; name?: string; url?: string; fileUrl?: string; category?: string; expiryDate?: string; uploadedAt?: string }> => {
    if (!vendor?.otherDocs) return [];
    try {
      const parsed = typeof vendor.otherDocs === 'string' ? JSON.parse(vendor.otherDocs) : vendor.otherDocs;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const getVendorComplianceDocRows = (vendor: any) => {
    const rows: Array<{
      title: string;
      key: string;
      url?: string;
      desc: string;
      badge?: string;
      optional?: boolean;
      meta?: string;
      isOther?: boolean;
      expiryDate?: string;
    }> = [
      {
        title: '1. AWBI Registration Certificate',
        key: 'kennelRegDoc',
        url: vendor.kennelRegDoc,
        desc: 'Official Animal Welfare Board of India / breeder registration certificate',
        badge: 'Accreditation',
        meta: vendor.kennelRegNumber ? `Reg #${vendor.kennelRegNumber}` : undefined,
      },
      {
        title: '2. Breeder Govt Identity Proof',
        key: 'govIdDoc',
        url: vendor.govIdDoc,
        desc: 'Aadhaar Card or PAN Card of the primary facility proprietor',
        badge: 'Identity Proof',
      },
      {
        title: '3. Municipal / AWBI Trade License',
        key: 'tradeLicenseDoc',
        url: vendor.tradeLicenseDoc,
        desc: 'Municipal Trade License and pet breeding / retail establishment permit',
        badge: 'Trade Permit',
      },
      {
        title: '4. Bank Account Proof / Canceled Cheque',
        key: 'bankDetailsDoc',
        url: vendor.bankDetailsDoc,
        desc: 'Bank payout proof for settlement of completed puppy orders',
        badge: 'Bank Settlement',
      },
    ];

    let nextIndex = 5;
    if (vendor.vetAffiliationDoc) {
      rows.push({
        title: `${nextIndex}. Registered Vet Clinic Tie-up / Healthcare MoU`,
        key: 'vetAffiliationDoc',
        url: vendor.vetAffiliationDoc,
        desc: 'Uploaded healthcare agreement with a licensed veterinary clinic',
        badge: 'Vet MoU',
        optional: true,
      });
      nextIndex += 1;
    }

    const extraDocs = parseVendorOtherDocs(vendor);
    extraDocs.forEach((d, idx) => {
      const displayName = (d?.name || '').trim() || `Supporting Document ${idx + 1}`;
      rows.push({
        title: `${nextIndex}. ${displayName}`,
        key: getOtherDocKey(d, idx),
        url: d?.url || d?.fileUrl || '',
        desc: d?.expiryDate ? `Supporting document · Expires ${d.expiryDate}` : 'Supporting document uploaded by breeder',
        badge: 'Supporting Document',
        optional: true,
        isOther: true,
        expiryDate: d?.expiryDate,
      });
      nextIndex += 1;
    });

    return rows;
  };

  const reviewingCanApprove = Boolean(
    reviewingVendor &&
      reviewingVendor.kennelRegNumber &&
      reviewingVendor.kennelRegDoc &&
      reviewingVendor.govIdDoc &&
      reviewingVendor.tradeLicenseDoc &&
      reviewingVendor.bankDetailsDoc &&
      !hasFlaggedReviewDocs
  );

  // Handle Review Action (Approve, Request Changes, Reject)
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingVendor) return;

    setReviewSubmitting(true);
    setReviewError('');
    setReviewSuccess('');

    try {
      const res = await fetch(`/api/vendors/${reviewingVendor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: feedbackAction,
          onboardingNotes: feedbackNotes,
          assignedCategories: reviewAssignedCategories,
          docFlags,
          ...(feedbackAction === 'APPROVE' ? { bankVerifiedConfirmed: bankCheckConfirmed } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403) {
          await refreshSession();
          throw new Error(
            'Your active browser session switched to a non-Admin account (for example in another tab). Sign in as Admin again to verify breeders.'
          );
        }
        throw new Error(data.error || 'Failed to update vendor status');
      }

      setReviewSuccess(data.message || 'Breeder / Seller verification status updated successfully.');
      setTimeout(() => {
        setReviewingVendor(null);
        setReviewSuccess('');
        setFeedbackNotes('');
        loadVendors();
      }, 1000);
    } catch (err: any) {
      setReviewError(err.message);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const openDeleteVendorModal = (vendor: any) => {
    setDeletingVendor(vendor);
    setDeleteStep(1);
    setDeleteConfirmText('');
    setDeleteError('');
  };

  const handleConfirmDeleteVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingVendor || deleteConfirmText.trim() !== 'DELETE') return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(deletingVendor.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete breeder / seller');
      }
      const deletedName = deletingVendor.name;
      setVendors((prev) => prev.filter((item) => item.id !== deletingVendor.id));
      setDeletingVendor(null);
      setDeleteConfirmText('');
      setDeleteNotice(data.message || `Deleted "${deletedName}" permanently.`);
      setTimeout(() => setDeleteNotice(''), 5000);
      await loadVendors(true);
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete breeder / seller');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const openAssignCategoriesModal = (vendor: any) => {
    setAssigningVendor(vendor);
    let currentAssigned: string[] = [];
    try {
      if (vendor.assignedCategories) {
        currentAssigned = JSON.parse(vendor.assignedCategories);
      }
    } catch (e) {
      currentAssigned = [];
    }
    setSelectedCategories(Array.isArray(currentAssigned) ? currentAssigned : []);
    setAssignError('');
    setAssignSuccess('');
  };

  const handleSaveAssignedCategories = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningVendor) return;

    setAssignSubmitting(true);
    setAssignError('');
    setAssignSuccess('');

    try {
      const res = await fetch(`/api/vendors/${assigningVendor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignedCategories: selectedCategories,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update assigned categories');

      setAssignSuccess('Assigned categories saved successfully.');
      setTimeout(() => {
        setAssigningVendor(null);
        setAssignSuccess('');
        loadVendors();
      }, 700);
    } catch (err: any) {
      setAssignError(err.message);
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleFlagDoc = (docKey: string, docTitle: string, reason: string) => {
    const updated = {
      ...docFlags,
      [docKey]: { status: 'NEEDS_UPDATE' as const, reason },
    };
    setDocFlags(updated);
    setActiveFlaggingDoc(null);
    setFeedbackAction('REQUEST_CHANGES');
    rebuildFeedbackNotes(updated);
  };

  const handleVerifyDoc = (docKey: string) => {
    const updated = {
      ...docFlags,
      [docKey]: { status: 'VERIFIED' as const },
    };
    setDocFlags(updated);
    if (activeFlaggingDoc === docKey) setActiveFlaggingDoc(null);
    rebuildFeedbackNotes(updated);
  };

  const handleClearDocFlag = (docKey: string) => {
    const updated = { ...docFlags };
    delete updated[docKey];
    setDocFlags(updated);
    rebuildFeedbackNotes(updated);
  };

  const rebuildFeedbackNotes = (
    flags: { [key: string]: { status: 'VERIFIED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW' | 'NONE'; reason?: string } },
    vendorForNames?: any
  ) => {
    const docTitles: { [k: string]: string } = {
      kennelRegDoc: 'AWBI Registration Certificate',
      govIdDoc: 'Breeder Govt Identity Proof (Aadhaar/PAN)',
      tradeLicenseDoc: 'Municipal / AWBI Trade License',
      vetAffiliationDoc: 'Registered Vet Clinic Tie-up / Healthcare MoU',
      bankDetailsDoc: 'Bank Account Proof / Canceled Cheque',
    };
    const activeVendor = vendorForNames || reviewingVendor;
    if (activeVendor) {
      parseVendorOtherDocs(activeVendor).forEach((d, idx) => {
        const key = getOtherDocKey(d, idx);
        docTitles[key] = (d?.name || '').trim() || `Supporting Document ${idx + 1}`;
      });
    }

    const flaggedItems = Object.entries(flags).filter(([_, v]) => v.status === 'NEEDS_UPDATE');
    if (flaggedItems.length === 0) {
      setFeedbackNotes('');
      return;
    }

    const lines = flaggedItems.map(([k, v]) => `• ${docTitles[k] || k}: ${v.reason || 'Needs update or re-upload'}`);
    const noteText = `Please update the following flagged documents:\n${lines.join('\n')}\nEnsure documents are clear, current, and officially stamped.`;
    setFeedbackNotes(noteText);
  };

  const applyVendorToReviewModal = (vendor: any) => {
    setReviewingVendor(vendor);
    const persistedFlags = parseDocReviewStatus(vendor.docReviewStatus);
    setDocFlags(persistedFlags);
    const hasPersistedFlags = getFlaggedDocKeys(persistedFlags).length > 0;
    const hasMandatory = Boolean(
      vendor.kennelRegNumber &&
      vendor.kennelRegDoc &&
      vendor.govIdDoc &&
      vendor.tradeLicenseDoc &&
      vendor.bankDetailsDoc
    );
    setFeedbackAction(
      hasPersistedFlags
        ? 'REQUEST_CHANGES'
        : vendor.onboardingStatus === 'APPROVED' || (vendor.onboardingStatus === 'PENDING' && hasMandatory)
        ? 'APPROVE'
        : 'REQUEST_CHANGES'
    );
    setFeedbackNotes(vendor.onboardingNotes || '');
    let currentAssigned: string[] = [];
    try {
      if (vendor.assignedCategories) {
        currentAssigned = JSON.parse(vendor.assignedCategories);
      }
    } catch (e) {
      currentAssigned = [];
    }
    setReviewAssignedCategories(Array.isArray(currentAssigned) ? currentAssigned : []);
  };

  const openReviewModal = (vendor: any) => {
    applyVendorToReviewModal(vendor);
    setActiveFlaggingDoc(null);
    setBankCheckConfirmed(Boolean(vendor.bankVerified));
    setReviewError('');
    setReviewSuccess('');
    fetchFreshVendor(vendor.id).then((fresh) => {
      if (fresh) {
        setReviewingVendor((curr: any | null) => {
          if (!curr || curr.id !== fresh.id) return curr;
          applyVendorToReviewModal(fresh);
          setBankCheckConfirmed(Boolean(fresh.bankVerified));
          return fresh;
        });
      }
    });
  };

  const openDocsModal = (vendor: any) => {
    setInspectingVendorDocs(vendor);
    fetchFreshVendor(vendor.id).then((fresh) => {
      if (fresh) {
        setInspectingVendorDocs((curr: any | null) => (curr && curr.id === fresh.id ? fresh : curr));
      }
    });
  };

  const openOverwriteModal = (vendor: any) => {
    setOverwritingVendor(vendor);
    fetchFreshVendor(vendor.id).then((fresh) => {
      if (fresh) {
        setOverwritingVendor((curr: any | null) => (curr && curr.id === fresh.id ? fresh : curr));
      }
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'APPROVED':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
            <CheckCircle2 className="w-2.5 h-2.5 mr-1 text-emerald-600 shrink-0" /> Approved
          </span>
        );
      case 'PENDING':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
            <Clock className="w-2.5 h-2.5 mr-1 text-amber-600 shrink-0" /> Pending
          </span>
        );
      case 'DRAFT':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
            <Sparkles className="w-2.5 h-2.5 mr-1 text-blue-600 shrink-0" /> Draft
          </span>
        );
      case 'CHANGES_REQUESTED':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
            <AlertTriangle className="w-2.5 h-2.5 mr-1 text-amber-600 shrink-0" /> Changes Needed
          </span>
        );
      case 'REJECTED':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
            <XCircle className="w-2.5 h-2.5 mr-1 text-rose-600 shrink-0" /> Rejected
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-slate-50 text-slate-700 border border-slate-200 whitespace-nowrap">
            {status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4 pb-16">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Breeders &amp; Sellers
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify kennel partners, assign breed categories, and monitor compliance &amp; payouts.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => loadVendors(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
            title="Refresh live breeder list"
          >
            <RefreshCw className="w-3.5 h-3.5 text-slate-500" /> Refresh
          </button>
          <button
            type="button"
            onClick={handleTriggerExpiryAlerts}
            disabled={alertSweeping}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200/80 text-amber-800 rounded-md text-xs font-semibold hover:bg-amber-100 transition cursor-pointer disabled:opacity-50"
            title="Check 7-day pre-expiry and expired certificates & send emails to Admin and Breeders"
          >
            <Bell className="w-3.5 h-3.5 text-amber-600" />
            <span>{alertSweeping ? 'Checking...' : 'Expiry Alerts'}</span>
          </button>
          <Link
            href="/partner/onboard"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 transition"
          >
            <ExternalLink className="w-3.5 h-3.5 text-slate-500" /> Onboarding Form
          </Link>
          <button
            onClick={() => setIsOnboardModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white rounded-md text-xs font-semibold hover:bg-slate-800 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Onboard Breeder
          </button>
        </div>
      </div>

      {alertSweepToast && (
        <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-semibold flex items-center justify-between">
          <span>{alertSweepToast}</span>
          <button type="button" onClick={() => setAlertSweepToast('')} className="text-emerald-600 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Kennel License Expiration Alerts Banner */}
      {(expiryAlerts.expired.length > 0 || expiryAlerts.expiringSoon.length > 0) && (
        <div className="px-3 py-2.5 rounded-md bg-rose-50/70 border border-rose-200/80 text-xs flex items-start sm:items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-rose-100/80 border border-rose-200/70 text-rose-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
              <span>Certificate Expiry Alerts</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200/80">
                {expiryAlerts.expired.length + expiryAlerts.expiringSoon.length} attention needed
              </span>
            </div>
            <p className="text-[11px] text-rose-900/90 mt-0.5 leading-snug">
              {expiryAlerts.expired.length > 0 && (
                <span className="font-semibold text-rose-700 block sm:inline">
                  Blocked (Expired):{' '}
                  {expiryAlerts.expired.map((v) => `${v.name} (${v.compliance?.expiredCerts?.[0]?.label || 'Cert'}: ${v.compliance?.expiredCerts?.[0]?.expiryDate || ''})`).join(', ')}
                </span>
              )}
              {expiryAlerts.expiringSoon.length > 0 && (
                <span className="font-medium text-amber-800 ml-0 sm:ml-2 block sm:inline">
                  Expiring in &le; 7 Days:{' '}
                  {expiryAlerts.expiringSoon.map((v) => `${v.name} (${v.compliance?.expiringSoonCerts?.[0]?.daysRemaining}d)`).join(', ')}
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* 6 Flat Clickable Status KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {(
          [
            {
              key: 'ALL',
              label: 'Total Breeders',
              count: metrics.total,
              hint: 'All accounts',
              icon: Building,
              labelCls: 'text-slate-500',
              hintCls: 'text-slate-500',
              iconBox: 'bg-slate-100 border-slate-200/70 text-slate-600',
            },
            {
              key: 'DRAFT',
              label: 'New Registered',
              count: metrics.draft,
              hint: 'In onboarding',
              icon: Sparkles,
              labelCls: 'text-blue-700',
              hintCls: 'text-blue-600',
              iconBox: 'bg-blue-50 border-blue-200/70 text-blue-600',
            },
            {
              key: 'PENDING',
              label: 'Pending Review',
              count: metrics.pending,
              hint: 'Docs submitted',
              icon: Clock,
              labelCls: 'text-amber-700',
              hintCls: 'text-amber-600',
              iconBox: 'bg-amber-50 border-amber-200/70 text-amber-600',
            },
            {
              key: 'CHANGES_REQUESTED',
              label: 'Changes Req.',
              count: metrics.changes,
              hint: 'Action pending',
              icon: AlertTriangle,
              labelCls: 'text-amber-700',
              hintCls: 'text-amber-600',
              iconBox: 'bg-amber-50 border-amber-200/70 text-amber-600',
            },
            {
              key: 'APPROVED',
              label: 'Approved',
              count: metrics.approved,
              hint: 'Active partners',
              icon: CheckCircle2,
              labelCls: 'text-emerald-700',
              hintCls: 'text-emerald-600',
              iconBox: 'bg-emerald-50 border-emerald-200/70 text-emerald-600',
            },
            {
              key: 'REJECTED',
              label: 'Rejected',
              count: metrics.rejected,
              hint: 'Not qualified',
              icon: XCircle,
              labelCls: 'text-rose-700',
              hintCls: 'text-rose-600',
              iconBox: 'bg-rose-50 border-rose-200/70 text-rose-600',
            },
          ] as const
        ).map((card) => {
          const Icon = card.icon;
          const isActive = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key)}
              aria-pressed={isActive}
              className={`p-3 rounded-md border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                isActive
                  ? 'bg-slate-50/90 border-slate-900'
                  : 'bg-white border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/40'
              }`}
            >
              <div className="min-w-0">
                <p className={`text-[9.5px] font-bold uppercase tracking-wider truncate ${card.labelCls}`}>
                  {card.label}
                </p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 leading-none tabular-nums">
                  {card.count}
                </p>
                <span className={`text-[10px] font-medium block mt-1 truncate ${card.hintCls}`}>
                  {card.hint}
                </span>
              </div>
              <div className={`w-7 h-7 rounded border flex items-center justify-center shrink-0 ${card.iconBox}`}>
                <Icon className="w-3.5 h-3.5" strokeWidth={1.9} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Single-Row Clean Filter Toolbar */}
      <div className="card-clean p-2 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by kennel name, owner, phone, email, or AWBI Reg #"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-7 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {allCategories.length > 0 && (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter breeders by category"
            className="px-3 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 shrink-0 cursor-pointer"
          >
            <option value="ALL">All Categories</option>
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        {complianceFilter === 'ALERT' && (
          <button
            type="button"
            onClick={() => setComplianceFilter('ALL')}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-amber-200 bg-amber-50 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 transition cursor-pointer shrink-0"
            title="Clear expiring / expired documents filter"
          >
            <span>Doc alerts</span>
            <X className="w-3 h-3" />
          </button>
        )}

        <div className="text-[11px] text-slate-500 font-medium shrink-0 px-1 tabular-nums whitespace-nowrap">
          <strong className="text-slate-900">{displayedVendors.length}</strong> of{' '}
          <strong className="text-slate-900">{filteredVendors.length}</strong> partners
        </div>
      </div>

      {/* Compact 5-Column Zero-Scroll Breeders Table */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto lg:overflow-x-visible">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[9.5px] font-bold uppercase tracking-wider text-slate-500 select-none">
                <th className="py-2 pl-3 pr-2 w-[23%] whitespace-nowrap">Breeder / Seller</th>
                <th className="py-2 px-2 w-[23%] whitespace-nowrap">Contact &amp; Location</th>
                <th className="py-2 px-2 w-[17%] whitespace-nowrap">Categories &amp; Stock</th>
                <th className="py-2 px-2 w-[22%] whitespace-nowrap">Status &amp; Compliance</th>
                <th className="py-2 pl-2 pr-3 w-[15%] text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedVendors.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400 text-xs">
                    No breeders or sellers match your search or filter.
                  </td>
                </tr>
              ) : (
                displayedVendors.map((v) => {
                  const uploadedMandatoryCount = [
                    v.kennelRegDoc,
                    v.govIdDoc,
                    v.tradeLicenseDoc,
                    v.bankDetailsDoc,
                  ].filter(Boolean).length;
                  const hasAllDocs = Boolean(
                    v.kennelRegDoc && v.govIdDoc && v.tradeLicenseDoc && v.bankDetailsDoc
                  );
                  let assignedIds: string[] = [];
                  try {
                    if (v.assignedCategories) assignedIds = JSON.parse(v.assignedCategories);
                  } catch {
                    assignedIds = [];
                  }
                  const assignedNames = allCategories
                    .filter((c) => assignedIds.includes(c.id))
                    .map((c) => c.name);

                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. Breeder / Seller */}
                      <td className="py-2.5 pl-3 pr-2 min-w-0 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded flex items-center justify-center font-bold text-xs flex-shrink-0 border ${
                              v.onboardingStatus === 'DRAFT'
                                ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                : 'bg-amber-50 text-amber-700 border-amber-200/80'
                            }`}
                          >
                            <Store className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => setStatementVendorId(v.id)}
                                className="font-semibold text-slate-900 hover:text-blue-700 hover:underline leading-tight text-[11px] truncate text-left cursor-pointer"
                                title={`Open complete statement & payout ledger for ${v.name}`}
                              >
                                {v.name}
                              </button>
                              {v.compliance?.hasExpiredCert && (
                                <span className="inline-flex items-center px-1 py-0.5 rounded text-[8.5px] font-bold bg-rose-600 text-white whitespace-nowrap shrink-0 leading-none">
                                  EXP
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-400 min-w-0">
                              <span className="font-mono truncate">{v.kennelRegNumber || v.id}</span>
                              {v.createdAt && (
                                <span className="whitespace-nowrap shrink-0">
                                  · {new Date(v.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Contact & Location */}
                      <td className="py-2.5 px-2 min-w-0 align-middle">
                        <div className="text-[11px] min-w-0">
                          <div className="flex items-center text-slate-700 font-medium min-w-0">
                            <Mail className="w-3 h-3 mr-1 text-slate-400 flex-shrink-0" />
                            <span className="truncate" title={v.email}>{v.email}</span>
                          </div>
                          {(v.phone || v.address) && (
                            <div className="flex items-center text-slate-500 text-[10px] mt-0.5 gap-1 min-w-0">
                              {v.phone && (
                                <span className="inline-flex items-center whitespace-nowrap shrink-0">
                                  <Phone className="w-2.5 h-2.5 mr-0.5 text-slate-400 flex-shrink-0" />
                                  <span>{v.phone}</span>
                                </span>
                              )}
                              {v.address && (
                                <span className="truncate text-slate-400" title={v.address}>
                                  · {v.address}
                                </span>
                              )}
                              {(v.mapUrl || v.address) && (
                                <a
                                  href={v.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address || '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-emerald-700 hover:underline font-semibold shrink-0"
                                  title="Open location in Google Maps"
                                >
                                  Maps
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 3. Categories & Stock */}
                      <td className="py-2.5 px-2 min-w-0 align-middle">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1 max-w-[135px]">
                            {assignedNames.length > 0 ? (
                              assignedNames.slice(0, 3).map((name) => (
                                <span
                                  key={name}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                                >
                                  {name}
                                </span>
                              ))
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                None Assigned
                              </span>
                            )}
                            {assignedNames.length > 3 && (
                              <span className="text-[9px] text-slate-400 font-semibold">
                                +{assignedNames.length - 3}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openVendorPetsModal(v)}
                              className="font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              {v._count?.vendorPets || 0} Pets
                            </button>
                            <span className="text-slate-300">•</span>
                            <Link
                              href={`/admin/orders?vendor=${v.id}&q=${encodeURIComponent(v.name)}`}
                              className="hover:text-slate-800 hover:underline"
                            >
                              {v._count?.vendorOrders || 0} Orders
                            </Link>
                          </div>
                        </div>
                      </td>

                      {/* 4. Status & Compliance */}
                      <td className="py-2.5 px-2.5">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            {getStatusBadge(v.onboardingStatus)}
                            <button
                              type="button"
                              onClick={() => openDocsModal(v)}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border transition cursor-pointer ${
                                v.onboardingStatus === 'DRAFT'
                                  ? 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200'
                                  : hasAllDocs
                                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                              }`}
                              title="Inspect uploaded compliance documents"
                            >
                              <FileText className="w-2.5 h-2.5" />
                              <span>{uploadedMandatoryCount}/4 Docs</span>
                            </button>
                          </div>
                          {v.kennelRegExpiry && (() => {
                            const exp = new Date(v.kennelRegExpiry);
                            const now = new Date();
                            const isExp = exp < now;
                            const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                            const formattedDate = exp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                            return (
                              <span
                                className={`inline-block text-[9px] font-semibold px-1.5 py-0.5 rounded border ${
                                  isExp
                                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                                    : diffDays <= 30
                                    ? 'text-amber-800 bg-amber-50 border-amber-200'
                                    : 'text-slate-600 bg-slate-50 border-slate-200'
                                }`}
                              >
                                {isExp ? `Expired ${formattedDate}` : diffDays <= 30 ? `Exp in ${diffDays}d` : `Valid til ${formattedDate}`}
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      {/* 5. Clean Primary CTA + Overflow Menu */}
                      <td className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap align-middle">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReviewModal(v)}
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded text-[11px] font-semibold transition cursor-pointer ${
                              v.onboardingStatus === 'DRAFT'
                                ? 'bg-slate-900 hover:bg-slate-800 text-white'
                                : 'bg-slate-900 hover:bg-slate-800 text-white'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            <span className="hidden xl:inline">{v.onboardingStatus === 'DRAFT' ? 'Inspect' : 'Review'}</span>
                          </button>
                          <RowActionMenu
                            label={`Actions for ${v.name}`}
                            items={[
                              {
                                label: 'Statement & Ledger',
                                icon: <ClipboardList className="w-3.5 h-3.5 text-blue-600" />,
                                onClick: () => setStatementVendorId(v.id),
                              },
                              {
                                label: 'Inspect Documents',
                                icon: <FileText className="w-3.5 h-3.5 text-slate-600" />,
                                onClick: () => openDocsModal(v),
                              },
                              {
                                label: 'Renew Certificates',
                                icon: <Award className="w-3.5 h-3.5 text-amber-600" />,
                                onClick: () => setRenewCertVendorId(v.id),
                              },
                              {
                                label: 'Assign Categories',
                                icon: <Layers className="w-3.5 h-3.5 text-slate-600" />,
                                onClick: () => openAssignCategoriesModal(v),
                              },
                              {
                                label: 'View Kennel Pets',
                                icon: <Store className="w-3.5 h-3.5 text-blue-600" />,
                                onClick: () => openVendorPetsModal(v),
                              },
                              {
                                label: 'Edit / Overwrite',
                                icon: <Edit2 className="w-3.5 h-3.5 text-amber-600" />,
                                tone: 'amber',
                                onClick: () => openOverwriteModal(v),
                              },
                              {
                                label: 'Delete Breeder / Seller',
                                icon: <Trash2 className="w-3.5 h-3.5 text-rose-600" />,
                                tone: 'danger',
                                onClick: () => openDeleteVendorModal(v),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Lazy-Load Footer for Breeders Table */}
        <div
          ref={vendorSentinelRef}
          className="px-3 py-2 border-t border-slate-100 bg-slate-50/40 flex items-center justify-center text-[11px] text-slate-500 tabular-nums"
        >
          {visibleVendorsCount < filteredVendors.length ? (
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full border-2 border-slate-400 border-t-transparent animate-spin inline-block" />
              <span>
                Showing <strong className="text-slate-800">{displayedVendors.length}</strong> of{' '}
                <strong className="text-slate-800">{filteredVendors.length}</strong> partners
              </span>
              <button
                type="button"
                onClick={() =>
                  setVisibleVendorsCount((prev) => Math.min(prev + LIST_BATCH_SIZE, filteredVendors.length))
                }
                className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Load {Math.min(LIST_BATCH_SIZE, filteredVendors.length - visibleVendorsCount)} more
              </button>
            </div>
          ) : (
            <span>
              Showing all <strong className="text-slate-800">{filteredVendors.length}</strong>{' '}
              {filteredVendors.length === 1 ? 'partner' : 'partners'}
            </span>
          )}
        </div>
      </div>

      {/* Breeder Payments & Payouts Section (Direct UTR Settlement) */}
      <section id="payouts" ref={payoutSectionRef} className="space-y-3 pt-2 scroll-mt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
              Breeder Payments &amp; Payouts
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={payoutSearch}
                onChange={(e) => setPayoutSearch(e.target.value)}
                placeholder="Filter order, breeder, UTR..."
                aria-label="Filter breeder payouts"
                className="w-48 pl-8 pr-7 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
              {payoutSearch && (
                <button
                  type="button"
                  onClick={() => setPayoutSearch('')}
                  aria-label="Clear payout filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <select
              aria-label="Filter payouts by time range"
              value={payoutTimeRange}
              onChange={(e) => setPayoutTimeRange(e.target.value as 'ALL' | 'THIS_MONTH' | 'LAST_30_DAYS')}
              className="px-3 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              <option value="ALL">All time</option>
              <option value="THIS_MONTH">This month</option>
              <option value="LAST_30_DAYS">Last 30 days</option>
            </select>
            <select
              aria-label="Filter payouts by status"
              value={payoutStatusFilter}
              onChange={(e) => setPayoutStatusFilter(e.target.value as 'ALL' | PayoutBucket)}
              className="px-3 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              <option value="ALL">All payout statuses</option>
              <option value="READY">Ready</option>
              <option value="ESCROW">In escrow</option>
              <option value="SETTLED">Settled</option>
            </select>
          </div>
        </div>

        {/* 4 Flat Clickable Financial KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              {
                key: 'ALL' as const,
                label: 'Total Procurement',
                amount: payoutSummary.totalProcurement,
                hint: `${payoutSummary.totalCount} assigned ${payoutSummary.totalCount === 1 ? 'order' : 'orders'}`,
                icon: Coins,
                iconBox: 'bg-blue-50 border-blue-200/70 text-blue-700',
                hintCls: 'text-blue-700',
              },
              {
                key: 'SETTLED' as const,
                label: 'Settled to Breeders',
                amount: payoutSummary.settledAmount,
                hint: `${payoutSummary.settledCount} paid with bank UTR`,
                icon: Landmark,
                iconBox: 'bg-emerald-50 border-emerald-200/70 text-emerald-700',
                hintCls: 'text-emerald-700',
              },
              {
                key: 'READY' as const,
                label: 'Ready for Disbursal',
                amount: payoutSummary.readyAmount,
                hint: `${payoutSummary.readyCount} ready to pay`,
                icon: Wallet,
                iconBox: 'bg-amber-50 border-amber-200/70 text-amber-700',
                hintCls: 'text-amber-700',
              },
              {
                key: 'ESCROW' as const,
                label: 'In Escrow Hold',
                amount: payoutSummary.escrowAmount,
                hint: `${payoutSummary.escrowCount} awaiting pickup`,
                icon: Lock,
                iconBox: 'bg-slate-100 border-slate-200/70 text-slate-600',
                hintCls: 'text-slate-600',
              },
            ]
          ).map((card) => {
            const Icon = card.icon;
            const isActive = payoutStatusFilter === card.key && card.key !== 'ALL';
            return (
              <button
                key={card.label}
                type="button"
                onClick={() =>
                  setPayoutStatusFilter((prev) =>
                    card.key === 'ALL' ? 'ALL' : prev === card.key ? 'ALL' : card.key
                  )
                }
                aria-pressed={isActive}
                className={`group p-3.5 rounded-md border flex items-center gap-3 text-left transition cursor-pointer ${
                  isActive
                    ? 'bg-slate-50/90 border-slate-900'
                    : 'bg-white border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/40'
                }`}
              >
                <div className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${card.iconBox}`}>
                  <Icon className="w-4 h-4" strokeWidth={1.85} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-slate-600 truncate">{card.label}</p>
                  <p className="text-xl font-extrabold text-slate-900 leading-tight tabular-nums mt-0.5 truncate">
                    {payoutLoading ? '—' : `₹${card.amount.toLocaleString('en-IN')}`}
                  </p>
                  <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold mt-0.5 ${card.hintCls}`}>
                    <span className="truncate">{card.hint}</span>
                    <ArrowRight className="w-3 h-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Compact 8-Column Payout Ledger Table */}
        <div className="card-clean overflow-hidden">
          <div className="overflow-x-auto lg:overflow-x-visible">
            <table className="w-full min-w-[740px] lg:min-w-0 lg:table-fixed text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-100 text-[9.5px] font-bold uppercase tracking-wider text-slate-500 select-none">
                  <th className="py-2 pl-3 pr-2 w-[17%] whitespace-nowrap">Breeder</th>
                  <th className="py-2 px-2 w-[15%] whitespace-nowrap">Order</th>
                  <th className="py-2 px-2 w-[11%] whitespace-nowrap">Agreed Amt</th>
                  <th className="py-2 px-2 w-[11%] whitespace-nowrap">Payout Status</th>
                  <th className="py-2 px-2 w-[10%] whitespace-nowrap">Amount Paid</th>
                  <th className="py-2 px-2 w-[13%] whitespace-nowrap">Reference</th>
                  <th className="py-2 px-2 w-[10%] whitespace-nowrap">Proof</th>
                  <th className="py-2 pl-2 pr-3 w-[13%] text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payoutLoading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                      Loading breeder payouts...
                    </td>
                  </tr>
                ) : displayedPayoutRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                      No breeder payout records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  displayedPayoutRows.map((o) => {
                    const bucket = getOrderPayoutBucket(o);
                    const cost = o.procurementCost ? Number(o.procurementCost) : 0;
                    const breederName = o.vendor?.name || 'Breeder';
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pl-3 pr-2 min-w-0 align-middle">
                          <button
                            type="button"
                            onClick={() => setStatementVendorId(o.vendorId)}
                            className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                            title={breederName}
                          >
                            {breederName}
                          </button>
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle">
                          <Link
                            href={`/admin/orders?q=${encodeURIComponent(o.orderId)}`}
                            className="inline-flex items-center gap-0.5 font-mono font-semibold text-blue-600 hover:text-blue-800 hover:underline max-w-full text-[10.5px]"
                            title={o.orderId}
                          >
                            <span className="truncate">{o.orderId}</span>
                            <ArrowUpRight className="w-2.5 h-2.5 shrink-0" />
                          </Link>
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle tabular-nums font-medium text-slate-800">
                          {cost > 0 ? `₹${cost.toLocaleString('en-IN')}` : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle">
                          {bucket === 'READY' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 whitespace-nowrap">
                              <Clock className="w-2.5 h-2.5 shrink-0" /> Ready
                            </span>
                          ) : bucket === 'SETTLED' ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 whitespace-nowrap">
                              <CheckCircle2 className="w-2.5 h-2.5 shrink-0" /> Settled
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                              <Lock className="w-2.5 h-2.5 shrink-0" /> In escrow
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle tabular-nums text-slate-700 font-medium">
                          {bucket === 'SETTLED' && cost > 0 ? `₹${cost.toLocaleString('en-IN')}` : '₹0'}
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle">
                          {o.vendorPayoutRef ? (
                            <span className="font-mono text-[10px] text-slate-700 truncate block" title={o.vendorPayoutRef}>
                              {o.vendorPayoutRef}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 min-w-0 align-middle">
                          {o.vendorPayoutProofUrl ? (
                            <a
                              href={o.vendorPayoutProofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:text-blue-800 hover:underline font-semibold whitespace-nowrap"
                            >
                              View proof
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap align-middle">
                          {bucket === 'READY' ? (
                            <button
                              type="button"
                              onClick={() => setSettlingPayoutOrder(o)}
                              className="inline-flex items-center justify-center px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-semibold transition cursor-pointer"
                            >
                              Pay Breeder
                            </button>
                          ) : bucket === 'SETTLED' ? (
                            <button
                              type="button"
                              onClick={() => setStatementVendorId(o.vendorId)}
                              className="text-[10.5px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                            >
                              View details
                            </button>
                          ) : (
                            <Link
                              href={`/admin/orders?q=${encodeURIComponent(o.orderId)}`}
                              className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              <span>View order</span>
                              <ArrowUpRight className="w-2.5 h-2.5" />
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Lazy-Load Footer for Payouts Table */}
          <div
            ref={payoutSentinelRef}
            className="px-3 py-2 border-t border-slate-100 bg-slate-50/40 flex items-center justify-center text-[11px] text-slate-500 tabular-nums"
          >
            {visiblePayoutsCount < filteredPayoutRows.length ? (
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full border-2 border-slate-400 border-t-transparent animate-spin inline-block" />
                <span>
                  Showing <strong className="text-slate-800">{displayedPayoutRows.length}</strong> of{' '}
                  <strong className="text-slate-800">{filteredPayoutRows.length}</strong> payouts
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setVisiblePayoutsCount((prev) => Math.min(prev + LIST_BATCH_SIZE, filteredPayoutRows.length))
                  }
                  className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Load {Math.min(LIST_BATCH_SIZE, filteredPayoutRows.length - visiblePayoutsCount)} more
                </button>
              </div>
            ) : filteredPayoutRows.length > 0 ? (
              <span>
                Showing all <strong className="text-slate-800">{filteredPayoutRows.length}</strong>{' '}
                {filteredPayoutRows.length === 1 ? 'payout record' : 'payout records'}
              </span>
            ) : (
              <span>No payout records</span>
            )}
          </div>
        </div>
      </section>

      {/* Review & Verification Modal */}
      {reviewingVendor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-md max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-100">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-amber-100 text-amber-800 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Breeder / Seller Compliance Verification
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {reviewingVendor.name} ({reviewingVendor.email || reviewingVendor.id})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setReviewingVendor(null)}
                className="w-7 h-7 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {reviewError && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {reviewError}
                </div>
              )}
              {reviewSuccess && (
                <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                  {reviewSuccess}
                </div>
              )}

              {/* Informational Banner for DRAFT applicants */}
              {reviewingVendor.onboardingStatus === 'DRAFT' && (
                <div className="p-3.5 rounded-md bg-blue-50 border border-blue-200 text-blue-950 text-xs flex items-start gap-3">
                  <div className="w-8 h-8 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                  </div>
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-extrabold text-blue-950 text-xs">Landing Page Registration (Draft Mode)</p>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-200/80 text-blue-900 border border-blue-300">
                        <CheckCircle2 className="w-2.5 h-2.5 mr-1 text-blue-700" /> Email OTP Verified
                      </span>
                    </div>
                    <p className="text-[11px] text-blue-800 leading-relaxed">
                      This partner registered on the public landing page (<code>/partner/onboard</code>) and verified their email with a 6-digit OTP. Their account is securely created in the database and they are currently filling their kennel facility details and uploading compliance documents. Once submitted, their application will automatically move to <strong>Pending Review</strong>.
                    </p>
                    <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-blue-900 border-t border-blue-200/60 mt-1">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3 h-3 text-blue-600" /> {reviewingVendor.email}
                      </span>
                      {reviewingVendor.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-blue-600" /> {reviewingVendor.phone}
                        </span>
                      )}
                      {reviewingVendor.address && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-blue-600" /> {reviewingVendor.address}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Status Header Bar */}
              <div className="flex items-center justify-between p-3 rounded-md bg-slate-50 border border-slate-100">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Current Status</span>
                  <div className="mt-0.5">{getStatusBadge(reviewingVendor.onboardingStatus)}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block text-right">AWBI Reg</span>
                  <span className="font-mono text-xs font-bold text-slate-800">
                    {reviewingVendor.kennelRegNumber || (reviewingVendor.onboardingStatus === 'DRAFT' ? 'Awaiting Wizard' : 'N/A')}
                  </span>
                </div>
              </div>

              {/* Facility Address & Navigation Links */}
              <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <Store className="w-3.5 h-3.5 text-amber-600" /> Primary Kennel Address
                  </span>
                  {(reviewingVendor.mapUrl || reviewingVendor.address) && (
                    <a
                      href={reviewingVendor.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(reviewingVendor.address || '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
                    >
                      <MapPin className="w-3 h-3 text-emerald-600" /> Open in Google Maps 📍
                    </a>
                  )}
                </div>
                <div className="font-semibold text-slate-800 text-xs">
                  {reviewingVendor.address || 'Address not registered'}
                </div>

                {reviewingVendor.secondaryAddress && (
                  <div className="pt-2 border-t border-slate-200/60 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Alternative Facility Location
                      </span>
                      {reviewingVendor.secondaryMapUrl && (
                        <a
                          href={reviewingVendor.secondaryMapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-700 hover:underline"
                        >
                          <MapPin className="w-2.5 h-2.5 text-blue-600" /> Alt Maps 📍
                        </a>
                      )}
                    </div>
                    <div className="text-slate-600 text-[11px]">{reviewingVendor.secondaryAddress}</div>
                  </div>
                )}
              </div>

              {/* Compliance Verification Documents (shows only uploaded optional/supporting docs with exact user-given names) */}
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  Compliance Verification Documents
                </h4>
                <div className="space-y-2">
                  {getVendorComplianceDocRows(reviewingVendor).map((doc, idx) => {
                    const flag = docFlags[doc.key];
                    const isFlaggingThis = activeFlaggingDoc === doc.key;

                    return (
                      <div
                        key={doc.key || idx}
                        className={`p-3 rounded-md border transition text-xs space-y-2 ${
                          flag?.status === 'NEEDS_UPDATE'
                            ? 'border-amber-300 bg-amber-50/30'
                            : flag?.status === 'PENDING_REVIEW'
                            ? 'border-amber-300 bg-amber-50/30'
                            : flag?.status === 'VERIFIED'
                            ? 'border-emerald-200 bg-emerald-50/20'
                            : 'border-slate-200/80 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <FileText className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                              <span className="font-bold text-slate-900">{doc.title}</span>
                              {doc.isOther && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  Supporting Document
                                </span>
                              )}
                              {flag?.status === 'NEEDS_UPDATE' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                  Action Required: {flag.reason}
                                </span>
                              ) : flag?.status === 'PENDING_REVIEW' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  <Clock className="w-2.5 h-2.5 text-amber-600" />
                                  Pending Admin Check
                                </span>
                              ) : flag?.status === 'VERIFIED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                  Verified OK
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">{doc.desc}</p>
                          </div>

                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            {doc.url ? (
                              <button
                                type="button"
                                onClick={() => setViewingDocument({ title: doc.title, url: doc.url! })}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[11px] font-bold transition cursor-pointer"
                                title="Open in-app document viewer"
                              >
                                <Eye className="w-3 h-3 text-slate-600" /> View Doc
                              </button>
                            ) : reviewingVendor.onboardingStatus === 'DRAFT' ? (
                              <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                Awaiting Wizard Upload
                              </span>
                            ) : doc.optional ? (
                              <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                Optional
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-rose-500 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                                Missing
                              </span>
                            )}

                            {/* Verify Button */}
                            <button
                              type="button"
                              onClick={() => handleVerifyDoc(doc.key)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                                flag?.status === 'VERIFIED'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                              }`}
                              title="Mark document verified and compliant"
                            >
                              <Check className="w-3 h-3" /> Verify
                            </button>

                            {/* Flag Issue Button */}
                            <button
                              type="button"
                              onClick={() => setActiveFlaggingDoc(isFlaggingThis ? null : doc.key)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                                flag?.status === 'NEEDS_UPDATE' || isFlaggingThis
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200'
                              }`}
                              title="Flag issue on this specific document"
                            >
                              <AlertTriangle className="w-3 h-3" /> Flag Issue
                            </button>

                            {flag && (
                              <button
                                type="button"
                                onClick={() => handleClearDocFlag(doc.key)}
                                className="p-1 text-slate-400 hover:text-slate-600 rounded transition cursor-pointer"
                                title="Reset status"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Inline Issue Picker when Admin clicks 'Flag Issue' */}
                        {isFlaggingThis && (
                          <div className="p-3 bg-white rounded-md border border-amber-200 space-y-2 mt-2 animate-in fade-in">
                            <span className="font-extrabold text-[10px] uppercase text-amber-800 tracking-wider block">
                              Select issue with {doc.title}:
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                'Blurry / Unreadable scan',
                                'Expired / Needs 2026 renewal',
                                'Missing municipal seal / official stamp',
                                'Incorrect document uploaded',
                                'Name or address does not match applicant',
                                'Incomplete document (missing pages)',
                              ].map((reason, rIdx) => (
                                <button
                                  key={rIdx}
                                  type="button"
                                  onClick={() => handleFlagDoc(doc.key, doc.title, reason)}
                                  className="px-2.5 py-1 rounded text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/80 transition"
                                >
                                  + {reason}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Authorized Categories Section */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-slate-500" />
                    Authorized Pet Categories
                  </h4>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setReviewAssignedCategories(allCategories.map((c) => c.id))}
                      className="text-[10px] font-bold text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => setReviewAssignedCategories([])}
                      className="text-[10px] font-bold text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Breeder / Seller cannot add any pets until at least one category is assigned here.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {allCategories.map((cat) => {
                    const isChecked = reviewAssignedCategories.includes(cat.id);
                    return (
                      <button
                        type="button"
                        key={cat.id}
                        onClick={() => {
                          setReviewAssignedCategories((prev) =>
                            isChecked ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                          );
                        }}
                        className={`p-2.5 rounded-md border text-left transition flex items-center justify-between ${
                          isChecked
                            ? 'border-emerald-300 bg-emerald-50/60 border-emerald-200'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <p className="font-bold text-slate-900 text-xs">{cat.name}</p>
                          <p className="text-[10px] text-slate-400">
                            {cat.breeds?.filter((b: any) => b.active).length || 0} breeds
                          </p>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-md flex items-center justify-center border text-white text-[10px] ${
                            isChecked ? 'bg-emerald-600 border-emerald-600' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3 text-white" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Certificate Expiries, Bank Settlement, and Supporting Documents */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                {allCategories.length === 0 && (
                  <div className="p-2.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] text-blue-900">
                    No pet categories created yet. Create categories under{' '}
                    <strong>Catalog &rarr; Categories</strong> and assign them here before the breeder can add pets.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Certificate Expiry Summary */}
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200/80 space-y-1.5 text-[11px]">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-amber-600" />
                      <span>Certificate Validity &amp; Expiries</span>
                    </div>
                    {reviewingVendor.onboardingStatus === 'DRAFT' &&
                    !reviewingVendor.kennelRegExpiry &&
                    !reviewingVendor.tradeLicenseNumber &&
                    !reviewingVendor.kciExpiryDate &&
                    !reviewingVendor.tradeLicenseExpiry ? (
                      <p className="text-[11px] text-slate-500 italic">
                        Pending Step 1 onboarding upload — breeder has not submitted certificate expiry dates yet.
                      </p>
                    ) : (
                      <>
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>AWBI Reg Expiry:</span>
                          <strong className={`text-right ${reviewingVendor.kennelRegExpiry && new Date(reviewingVendor.kennelRegExpiry) <= new Date() ? 'text-rose-700' : 'text-slate-900'}`}>
                            {reviewingVendor.kennelRegExpiry ? (
                              <>
                                {new Date(reviewingVendor.kennelRegExpiry).toLocaleDateString('en-IN')}
                                {new Date(reviewingVendor.kennelRegExpiry) <= new Date() && (
                                  <span className="ml-1.5 px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                    EXPIRED
                                  </span>
                                )}
                              </>
                            ) : (
                              'Not set'
                            )}
                          </strong>
                        </div>
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>Municipal License #:</span>
                          <strong className="text-right text-slate-900 font-mono">
                            {reviewingVendor.tradeLicenseNumber || 'Not provided'}
                          </strong>
                        </div>
                        {reviewingVendor.kciExpiryDate && (
                          <div className="flex justify-between gap-2 text-slate-600">
                            <span>Legacy Cert Expiry:</span>
                            <strong className={`text-right ${new Date(reviewingVendor.kciExpiryDate) <= new Date() ? 'text-rose-700' : 'text-slate-900'}`}>
                              {new Date(reviewingVendor.kciExpiryDate).toLocaleDateString('en-IN')}
                              {new Date(reviewingVendor.kciExpiryDate) <= new Date() && (
                                <span className="ml-1.5 px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                  EXPIRED
                                </span>
                              )}
                            </strong>
                          </div>
                        )}
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>Trade License Expiry:</span>
                          <strong className={`text-right ${reviewingVendor.tradeLicenseExpiry && new Date(reviewingVendor.tradeLicenseExpiry) <= new Date() ? 'text-rose-700' : 'text-slate-900'}`}>
                            {reviewingVendor.tradeLicenseExpiry ? (
                              <>
                                {new Date(reviewingVendor.tradeLicenseExpiry).toLocaleDateString('en-IN')}
                                {new Date(reviewingVendor.tradeLicenseExpiry) <= new Date() && (
                                  <span className="ml-1.5 px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                                    EXPIRED
                                  </span>
                                )}
                              </>
                            ) : (
                              'Not set'
                            )}
                          </strong>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Bank Settlement Account */}
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200/80 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <ShieldCheck className={`w-3.5 h-3.5 ${reviewingVendor.bankVerified ? 'text-emerald-600' : 'text-amber-600'}`} />
                        <span>Bank Settlement Account</span>
                      </div>
                      {reviewingVendor.bankVerified ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold">
                          Bank Verified
                          {reviewingVendor.bankVerifiedAt
                            ? ` · ${new Date(reviewingVendor.bankVerifiedAt).toLocaleDateString('en-IN')}`
                            : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold">
                          Unverified
                        </span>
                      )}
                    </div>
                    {reviewingVendor.onboardingStatus === 'DRAFT' &&
                    !reviewingVendor.bankAccountName &&
                    !reviewingVendor.bankName &&
                    !reviewingVendor.bankAccountNumber &&
                    !reviewingVendor.bankIfsc ? (
                      <p className="text-[11px] text-slate-500 italic">
                        Pending Step 2 onboarding upload — breeder has not submitted bank settlement details yet.
                      </p>
                    ) : (
                      <>
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>Beneficiary:</span>
                          <strong className="text-slate-900 truncate">{reviewingVendor.bankAccountName || 'Not provided'}</strong>
                        </div>
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>Bank:</span>
                          <strong className="text-slate-900 truncate">{reviewingVendor.bankName || 'Not provided'}</strong>
                        </div>
                        <div className="flex justify-between gap-2 text-slate-600">
                          <span>Account / IFSC:</span>
                          <strong className="text-slate-900 font-mono text-right break-all">
                            {reviewingVendor.bankAccountNumber || reviewingVendor.bankIfsc
                              ? `${reviewingVendor.bankAccountNumber || 'Via cheque'}${reviewingVendor.bankIfsc ? ` · ${reviewingVendor.bankIfsc}` : ''}`
                              : 'Via cheque'}
                          </strong>
                        </div>
                        {reviewingVendor.bankAccountNumber && !isValidAccountNumber(reviewingVendor.bankAccountNumber) && (
                          <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold flex items-center gap-1.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>INVALID ACCOUNT # — {getAccountNumberValidationError(reviewingVendor.bankAccountNumber)}</span>
                          </div>
                        )}
                        {reviewingVendor.bankIfsc && !isValidIfsc(reviewingVendor.bankIfsc) && (
                          <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold flex items-center gap-1.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              INVALID IFSC ({normalizeIfsc(reviewingVendor.bankIfsc).length} chars) — Must be 11 characters (e.g. IDFB0080101).
                            </span>
                          </div>
                        )}
                        {reviewingVendor.bankDetailsDoc && (
                          <div className="pt-1.5 border-t border-slate-200/70">
                            <button
                              type="button"
                              onClick={() =>
                                setViewingDocument({
                                  title: 'Bank Account Proof / Canceled Cheque',
                                  url: reviewingVendor.bankDetailsDoc,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[10px] font-bold transition cursor-pointer"
                            >
                              <Eye className="w-3 h-3 text-slate-600" />
                              <span>View Cheque / Passbook Proof</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Form */}
              <form onSubmit={handleReviewSubmit} className="pt-3 border-t border-slate-100 space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Admin Verification Action
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={!reviewingCanApprove}
                      onClick={() => setFeedbackAction('APPROVE')}
                      title={
                        reviewingCanApprove
                          ? 'Approve breeder account'
                          : 'Locked until AWBI Reg #, Certificate, Govt ID & Bank Proof are uploaded'
                      }
                      className={`p-2.5 rounded-md border text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                        feedbackAction === 'APPROVE'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve Breeder / Seller
                    </button>

                    <button
                      type="button"
                      onClick={() => setFeedbackAction('REQUEST_CHANGES')}
                      className={`p-2.5 rounded-md border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        feedbackAction === 'REQUEST_CHANGES'
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Request Changes
                    </button>

                    <button
                      type="button"
                      onClick={() => setFeedbackAction('REJECT')}
                      className={`p-2.5 rounded-md border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                        feedbackAction === 'REJECT'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                  {!reviewingCanApprove && (
                    <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {hasFlaggedReviewDocs ? (
                          <>
                            <strong>Approval locked:</strong> One or more documents are flagged for revision. Click <strong>Verify</strong> (or clear the flag) after reviewing, or click <strong>Request Changes</strong> to notify the breeder.
                          </>
                        ) : (
                          <>
                            <strong>Approval locked:</strong> The breeder must upload their AWBI Reg #, AWBI Certificate, Govt ID, Trade License, and Bank Proof before approval. Use <strong>Request Changes</strong> or wait for the breeder&apos;s onboarding submission.
                          </>
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {/* Feedback Notes (Mandatory for Request Changes & Reject) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    {feedbackAction === 'REQUEST_CHANGES'
                      ? 'Re-submission Feedback for Breeder / Seller (Mandatory) *'
                      : feedbackAction === 'REJECT'
                      ? 'Rejection Reason *'
                      : 'Approval Remarks (Optional)'}
                  </label>
                  <textarea
                    rows={3}
                    required={feedbackAction === 'REQUEST_CHANGES' || feedbackAction === 'REJECT'}
                    placeholder={
                      feedbackAction === 'REQUEST_CHANGES'
                        ? 'e.g. Govt ID photo is blurry and Vet MoU expired on October 2026. Please upload clear, updated copies through your partner onboarding link.'
                        : 'e.g. All documents verified according to Furora compliance standards.'
                    }
                    value={feedbackNotes}
                    onChange={(e) => setFeedbackNotes(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                  />
                  {feedbackAction === 'REQUEST_CHANGES' && (
                    <p className="text-[10px] text-amber-600 mt-1">
                      This feedback will be presented to the vendor partner when they visit the onboarding landing page or attempt to log in to re-submit their files.
                    </p>
                  )}
                </div>

                {/* Mandatory Bank Proof Verification Checkbox on Approve */}
                {feedbackAction === 'APPROVE' && (
                  <div className={`p-3 rounded-md border text-[11px] space-y-2 ${
                    (reviewingVendor.bankIfsc && !isValidIfsc(reviewingVendor.bankIfsc)) ||
                    (reviewingVendor.bankAccountNumber && !isValidAccountNumber(reviewingVendor.bankAccountNumber))
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-amber-50/70 border-amber-200 text-amber-950'
                  }`}>
                    {reviewingVendor.bankIfsc && !isValidIfsc(reviewingVendor.bankIfsc) && (
                      <p className="font-bold text-rose-700 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Warning: IFSC &ldquo;{reviewingVendor.bankIfsc}&rdquo; is {normalizeIfsc(reviewingVendor.bankIfsc).length} characters (must be 11). Consider using <strong>Request Changes</strong> or <strong>Edit / Overwrite</strong> before approving.
                        </span>
                      </p>
                    )}
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={bankCheckConfirmed}
                        onChange={(e) => setBankCheckConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
                      />
                      <span className="font-semibold">
                        I verified Account #, IFSC &amp; Beneficiary Name match the uploaded Cancelled Cheque / Passbook.
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setReviewingVendor(null)}
                    className="px-3.5 py-1.5 rounded-md text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reviewSubmitting || (feedbackAction === 'APPROVE' && (!reviewingCanApprove || !bankCheckConfirmed))}
                    className={`px-4 py-1.5 rounded-md text-xs font-bold text-white transition flex items-center gap-1.5 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${
                      feedbackAction === 'APPROVE'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : feedbackAction === 'REQUEST_CHANGES'
                        ? 'bg-amber-500 hover:bg-amber-600'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {reviewSubmitting ? (
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Confirm {feedbackAction === 'APPROVE' ? 'Approval' : feedbackAction === 'REQUEST_CHANGES' ? 'Feedback' : 'Rejection'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Assign Categories Modal */}
      {assigningVendor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-md max-w-lg w-full flex flex-col overflow-hidden border border-slate-100">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Assign Pet Categories
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {assigningVendor.name} ({assigningVendor.email})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAssigningVendor(null)}
                className="w-7 h-7 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignedCategories} className="p-5 space-y-4">
              {assignError && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {assignError}
                </div>
              )}
              {assignSuccess && (
                <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                  {assignSuccess}
                </div>
              )}

              <div className="space-y-1">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Select which pet categories this vendor is permitted to list pets under. The vendor will only see and be able to add pets in the selected categories.
                </p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Available Categories ({allCategories.length})
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedCategories(allCategories.map((c) => c.id))}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => setSelectedCategories([])}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Clear All
                    </button>
                  </div>
                </div>
              </div>

              {/* Category Checkboxes List */}
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {allCategories.map((cat) => {
                  const isChecked = selectedCategories.includes(cat.id);
                  const activeBreeds = cat.breeds?.filter((b: any) => b.active) || [];

                  return (
                    <div
                      key={cat.id}
                      onClick={() => {
                        setSelectedCategories((prev) =>
                          isChecked ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                        );
                      }}
                      className={`flex items-center justify-between p-3 rounded-md border cursor-pointer transition select-none ${
                        isChecked
                          ? 'border-emerald-300 bg-emerald-50/50 border-emerald-200'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-4 h-4 rounded-md flex items-center justify-center border text-white text-[10px] ${
                            isChecked ? 'bg-emerald-600 border-emerald-600' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3 text-white" />}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">{cat.name}</p>
                          <p className="text-[10px] text-slate-400">
                            {activeBreeds.length} active {activeBreeds.length === 1 ? 'breed' : 'breeds'}
                          </p>
                        </div>
                      </div>

                      {isChecked ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                          <Check className="w-2.5 h-2.5" /> Assigned
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">Not Assigned</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Summary */}
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200/60 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                  Assignment Summary
                </span>
                <p className="text-slate-700 text-[11px]">
                  <strong>{assigningVendor.name}</strong> will be authorized to add pets under{' '}
                  <strong className="text-emerald-700">{selectedCategories.length}</strong> of{' '}
                  <strong>{allCategories.length}</strong> categories
                  {selectedCategories.length > 0 && (
                    <span>
                      : {allCategories.filter((c) => selectedCategories.includes(c.id)).map((c) => c.name).join(', ')}
                    </span>
                  )}
                  .
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssigningVendor(null)}
                  className="px-3.5 py-1.5 rounded-md text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assignSubmitting}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition flex items-center gap-1.5 active:scale-95"
                >
                  {assignSubmitting ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Save Assigned Categories</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Direct Onboard Modal */}
      {isOnboardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-md max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-100">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-amber-600" />
                <h3 className="font-extrabold text-sm text-slate-900">Direct Breeder / Seller Onboarding (Admin)</h3>
              </div>
              <button
                onClick={() => setIsOnboardModalOpen(false)}
                className="w-7 h-7 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleDirectOnboard} className="p-5 overflow-y-auto space-y-4">
              {onboardError && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {onboardError}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Kennel / Breeder Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Royal Paws Kennel & Breeding Facility"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Contact Email Address *
                </label>
                <input
                  type="email"
                  required
                  placeholder="e.g. partner@royalpaws.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Contact Phone *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="+91 9876543210"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Facility Location / City *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Whitefield, Bangalore"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Google Maps Pin Link (Primary Facility)
                </label>
                <input
                  type="url"
                  placeholder="https://maps.google.com/?q=... or https://maps.app.goo.gl/..."
                  value={formData.mapUrl}
                  onChange={(e) => setFormData({ ...formData, mapUrl: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-md border border-slate-200/80">
                <div className="col-span-2 text-[10px] font-bold uppercase text-slate-500">
                  Optional Secondary / Alternative Facility Location
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Alt Facility Address
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Branch 2, Pune"
                    value={formData.secondaryAddress}
                    onChange={(e) => setFormData({ ...formData, secondaryAddress: e.target.value })}
                    className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs bg-white text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Alt Maps Pin Link
                  </label>
                  <input
                    type="url"
                    placeholder="https://maps.app.goo.gl/..."
                    value={formData.secondaryMapUrl}
                    onChange={(e) => setFormData({ ...formData, secondaryMapUrl: e.target.value })}
                    className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-xs bg-white text-slate-800 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    AWBI Registration Number *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. AWBI-TN-2026-9982"
                    value={formData.kennelRegNumber}
                    onChange={(e) => setFormData({ ...formData, kennelRegNumber: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    AWBI Registration Expiry Date
                  </label>
                  <input
                    type="date"
                    value={formData.kennelRegExpiry}
                    onChange={(e) => setFormData({ ...formData, kennelRegExpiry: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Municipal / Trade License Number (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. MUN-TL-2026-1234"
                    value={formData.tradeLicenseNumber}
                    onChange={(e) => setFormData({ ...formData, tradeLicenseNumber: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Trade License Expiry Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={formData.tradeLicenseExpiry}
                    onChange={(e) => setFormData({ ...formData, tradeLicenseExpiry: e.target.value })}
                    className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* 4 Mandatory + Optional Compliance Docs */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 block">4 Mandatory Compliance Documents (+ Optional Docs) *</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ⚡ Secure Encrypted Storage
                  </span>
                </div>

                <FileUploadField
                  label="1. Kennel Club / AWBI Registration Certificate"
                  description="Official registration certificate or accreditation paper"
                  value={formData.kennelRegDoc}
                  onChange={(url) => setFormData((prev) => ({ ...prev, kennelRegDoc: url }))}
                  folder="compliance/kennel"
                  required={true}
                  badge="Accreditation"
                />

                <FileUploadField
                  label="2. Breeder Government ID (Aadhaar / PAN)"
                  description="Identity proof of proprietor"
                  value={formData.govIdDoc}
                  onChange={(url) => setFormData((prev) => ({ ...prev, govIdDoc: url }))}
                  folder="compliance/govid"
                  required={true}
                  badge="Identity Proof"
                />

                <FileUploadField
                  label="3. Municipal / AWBI Trade License"
                  description="Valid municipal trade license or local authority permit"
                  value={formData.tradeLicenseDoc}
                  onChange={(url) => setFormData((prev) => ({ ...prev, tradeLicenseDoc: url }))}
                  folder="compliance/license"
                  required={true}
                  badge="Trade Permit"
                />

                <FileUploadField
                  label="5. Registered Vet Clinic Tie-up / MoU (Optional)"
                  description="(Optional) Signed medical affiliation letter or retainer MOU with a licensed vet"
                  value={formData.vetAffiliationDoc}
                  onChange={(url) => setFormData((prev) => ({ ...prev, vetAffiliationDoc: url }))}
                  folder="compliance/vet"
                  required={false}
                  badge="Optional"
                />

                <FileUploadField
                  label="4. Bank Proof / Canceled Cheque"
                  description="Canceled cheque or bank statement showing account number and IFSC"
                  value={formData.bankDetailsDoc}
                  onChange={(url) => setFormData((prev) => ({ ...prev, bankDetailsDoc: url }))}
                  folder="compliance/bank"
                  required={true}
                  badge="Bank Settlement"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md bg-slate-50 border border-slate-200/80">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Beneficiary Account Name</label>
                    <input
                      type="text"
                      placeholder="Account holder name"
                      value={formData.bankAccountName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, bankAccountName: e.target.value }))}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Bank Name</label>
                    <input
                      type="text"
                      placeholder="e.g. HDFC Bank"
                      value={formData.bankName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, bankName: e.target.value }))}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-slate-700">Account Number</label>
                      <span className="text-[10px] font-mono text-slate-400">
                        {formData.bankAccountNumber.replace(/\D/g, '').length}/9–18
                      </span>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={18}
                      placeholder="e.g. 50200088991122"
                      value={formData.bankAccountNumber}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, bankAccountNumber: sanitizeAccountNumberInput(e.target.value) }))
                      }
                      className={`w-full border rounded-md px-3 py-2 text-xs bg-white text-slate-800 font-mono focus:outline-none ${
                        formData.bankAccountNumber && !isValidAccountNumber(formData.bankAccountNumber)
                          ? 'border-rose-400 focus:border-rose-600'
                          : 'border-slate-200 focus:border-slate-900'
                      }`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-slate-700">IFSC Code</label>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-slate-400">
                          {normalizeIfsc(formData.bankIfsc).length}/11
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const clean = normalizeIfsc(formData.bankIfsc);
                            const err = getIfscValidationError(clean);
                            if (err) {
                              setDirectIfscInfo({ state: 'NOT_FOUND', text: err });
                              return;
                            }
                            setDirectIfscInfo({ state: 'LOADING', text: 'Checking IFSC...' });
                            try {
                              const r = await fetch(`/api/bank/verify-ifsc?ifsc=${encodeURIComponent(clean)}`, { cache: 'no-store' });
                              const j = await r.json();
                              if (r.ok && j.success && j.data) {
                                setDirectIfscInfo({
                                  state: 'VERIFIED',
                                  text: `${j.data.bank} — ${j.data.branch}, ${j.data.city}`,
                                });
                                if (!formData.bankName.trim()) {
                                  setFormData((prev) => ({ ...prev, bankName: j.data.bank }));
                                }
                              } else {
                                setDirectIfscInfo({ state: r.status === 404 ? 'NOT_FOUND' : 'UNAVAILABLE', text: j.error || 'IFSC lookup failed' });
                              }
                            } catch {
                              setDirectIfscInfo({ state: 'UNAVAILABLE', text: 'Lookup temporarily unavailable.' });
                            }
                          }}
                          className="text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                        >
                          Verify
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      maxLength={11}
                      placeholder="e.g. HDFC0001234"
                      value={formData.bankIfsc}
                      onChange={(e) => {
                        setDirectIfscInfo({ state: 'IDLE', text: '' });
                        setFormData((prev) => ({ ...prev, bankIfsc: normalizeIfsc(e.target.value).slice(0, 11) }));
                      }}
                      className={`w-full border rounded-md px-3 py-2 text-xs bg-white text-slate-800 font-mono uppercase focus:outline-none ${
                        formData.bankIfsc && !isValidIfsc(formData.bankIfsc)
                          ? 'border-rose-400 focus:border-rose-600'
                          : 'border-slate-200 focus:border-slate-900'
                      }`}
                    />
                    {directIfscInfo.state !== 'IDLE' && (
                      <p className={`text-[10px] mt-1 font-semibold ${
                        directIfscInfo.state === 'VERIFIED'
                          ? 'text-emerald-700'
                          : directIfscInfo.state === 'NOT_FOUND'
                          ? 'text-rose-600'
                          : 'text-slate-500'
                      }`}>
                        {directIfscInfo.text}
                      </p>
                    )}
                  </div>
                  <label className="sm:col-span-2 flex items-start gap-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formData.bankVerifiedConfirmed}
                      onChange={(e) => setFormData((prev) => ({ ...prev, bankVerifiedConfirmed: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
                    />
                    <span className="text-[11px] text-slate-700">
                      Confirm bank details verified against the uploaded Cancelled Cheque / Passbook.
                    </span>
                  </label>
                </div>

                <MultiDocumentUpload
                  label="Other Supporting Documents (Optional)"
                  description="Pedigree papers, show certificates, facility photos, or extra licenses"
                  documents={formData.otherDocs}
                  onChange={(docs) => setFormData((prev) => ({ ...prev, otherDocs: docs }))}
                  folder="other-docs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsOnboardModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-md text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={onboardSubmitting}
                  className="px-4 py-1.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition flex items-center gap-1.5 active:scale-95"
                >
                  {onboardSubmitting ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <span>Onboard & Approve Partner</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* VENDOR PETS INSPECT MODAL */}
      {inspectingVendorPets && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-md max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden border border-slate-200">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Pets Listed by {inspectingVendorPets.name}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    Breeder ID: {inspectingVendorPets.id} • {vendorPetsList.length} Pet{vendorPetsList.length === 1 ? '' : 's'} Registered
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingVendorPets(null)}
                className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {vendorPetsLoading ? (
                <div className="py-12 flex flex-col items-center justify-center space-y-2 text-slate-500 text-xs">
                  <div className="w-7 h-7 rounded-full border-2 border-slate-900 border-t-transparent animate-spin" />
                  <span>Loading vendor pets...</span>
                </div>
              ) : vendorPetsError ? (
                <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {vendorPetsError}
                </div>
              ) : vendorPetsList.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-md bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Layers className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800">No Pets Registered Yet</h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      This vendor partner has not listed any pets yet under their assigned categories.
                    </p>
                  </div>
                </div>
              ) : (
                vendorPetsList.map((pet) => (
                  <div
                    key={pet.id}
                    className="p-4 rounded-md border border-slate-200 bg-white hover:border-slate-300 transition space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {pet.photos && pet.photos.length > 0 ? (
                          <img
                            src={pet.photos[0]}
                            alt={pet.petId}
                            className="w-14 h-14 rounded-md object-cover border border-slate-100 shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-md bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                            <Layers className="w-6 h-6" />
                          </div>
                        )}
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 text-xs">
                              {pet.petId}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {pet.status}
                            </span>
                          </div>
                          <h4 className="text-xs font-extrabold text-slate-800">
                            {pet.category?.name} • {pet.breed?.name}
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            {pet.sex} • {pet.colour} • Age: <strong className="text-slate-800 font-semibold">{pet.age}</strong>
                          </p>
                        </div>
                      </div>

                      {pet.microchipNumber && (
                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-bold text-slate-400 block uppercase">Microchip</span>
                          <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md">
                            {pet.microchipNumber}
                          </span>
                        </div>
                      )}
                    </div>

                    {(pet.fatherName || pet.motherName) && (
                      <div className="p-2.5 rounded-md bg-slate-50 border border-slate-100 text-[11px] text-slate-600 flex items-center justify-between">
                        <span>Sire (Father): <strong className="text-slate-800">{pet.fatherName || 'Not recorded'}</strong></span>
                        <span>Dam (Mother): <strong className="text-slate-800">{pet.motherName || 'Not recorded'}</strong></span>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                      <Link
                        href={`/pets/${pet.petId}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                      >
                        <span>Customer Page</span>
                        <ExternalLink className="w-3 h-3 text-slate-500" />
                      </Link>
                      <Link
                        href={`/admin/categories?vendor=${inspectingVendorPets.id}&q=${encodeURIComponent(inspectingVendorPets.name)}`}
                        onClick={() => setInspectingVendorPets(null)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition"
                      >
                        <span>Manage in Category Inventory</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
              <span className="text-slate-500 text-[11px]">
                Showing pets listed under vendor consignment
              </span>
              <button
                type="button"
                onClick={() => setInspectingVendorPets(null)}
                className="px-4 py-1.5 rounded-md font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMPLIANCE DOCUMENTS INSTANT INSPECTION DRAWER / MODAL */}
      {inspectingVendorDocs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-md max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-amber-100 text-amber-800 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-amber-700" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-sm text-slate-900">
                      Compliance & Accreditation Documents
                    </h3>
                    {getStatusBadge(inspectingVendorDocs.onboardingStatus)}
                  </div>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    Kennel: <strong className="text-slate-800">{inspectingVendorDocs.name}</strong> • ID: {inspectingVendorDocs.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingVendorDocs(null)}
                className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 flex items-center justify-center transition"
                title="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Compliance Summary Banner */}
              <div className="p-4 rounded-md bg-slate-50 border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Accreditation Status Overview
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-sm font-extrabold text-slate-900">
                      {[
                        inspectingVendorDocs.kennelRegDoc,
                        inspectingVendorDocs.govIdDoc,
                        inspectingVendorDocs.tradeLicenseDoc,
                        inspectingVendorDocs.bankDetailsDoc,
                      ].filter(Boolean).length}{' '}
                      of 4 Mandatory Documents Uploaded
                    </span>
                    {[
                      inspectingVendorDocs.kennelRegDoc,
                      inspectingVendorDocs.govIdDoc,
                      inspectingVendorDocs.tradeLicenseDoc,
                      inspectingVendorDocs.bankDetailsDoc,
                    ].every(Boolean) ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />{' '}
                        {inspectingVendorDocs.onboardingStatus === 'APPROVED'
                          ? 'Verified & Approved'
                          : '4/4 Docs Uploaded'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                        <AlertTriangle className="w-3 h-3 text-amber-600" /> Pending Uploads
                      </span>
                    )}
                  </div>
                  {inspectingVendorDocs.kennelRegNumber && (
                    <p className="text-[11px] text-slate-500 font-mono mt-1">
                      Kennel Registration #: <strong className="text-slate-800">{inspectingVendorDocs.kennelRegNumber}</strong>
                    </p>
                  )}
                  {inspectingVendorDocs.kennelRegExpiry && (() => {
                    const exp = new Date(inspectingVendorDocs.kennelRegExpiry);
                    const now = new Date();
                    const isExp = exp < now;
                    const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                    const formattedDate = exp.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                    return (
                      <p className="text-[11px] text-slate-600 mt-1">
                        AWBI Expiry:{' '}
                        {isExp ? (
                          <strong className="text-rose-700 font-bold bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                            ⚠️ Expired {formattedDate}
                          </strong>
                        ) : diffDays <= 30 ? (
                          <strong className="text-amber-800 font-bold bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                            ⏰ Expiring in {diffDays} days ({formattedDate})
                          </strong>
                        ) : (
                          <strong className="text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            ✓ Valid until {formattedDate}
                          </strong>
                        )}
                      </p>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectingVendorDocs;
                      setInspectingVendorDocs(null);
                      openOverwriteModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-xs font-bold transition active:scale-95 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Overwrite / Replace Docs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectingVendorDocs;
                      setInspectingVendorDocs(null);
                      openReviewModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition active:scale-95 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                    <span>Verification & Review Flow</span>
                  </button>
                </div>
              </div>

              {/* Compliance & Supporting Documents List */}
              <div className="space-y-2.5">
                {getVendorComplianceDocRows(inspectingVendorDocs).map((doc, idx) => {
                  const hasDoc = Boolean(doc.url);
                  const isDocPdf = hasDoc && isPdfDocument(doc.url);
                  const rowStatus = parseDocReviewStatus(inspectingVendorDocs.docReviewStatus)[doc.key]?.status;

                  return (
                    <div
                      key={doc.key || idx}
                      className={`p-3.5 rounded-md border transition text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        hasDoc
                          ? 'border-slate-200 bg-white hover:border-slate-300'
                          : 'border-dashed border-amber-200 bg-amber-50/20'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-xs">{doc.title}</span>
                          {doc.badge && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {doc.badge}
                            </span>
                          )}
                          {rowStatus === 'PENDING_REVIEW' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              Pending Admin Check
                            </span>
                          )}
                          {rowStatus === 'NEEDS_UPDATE' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              Needs Update
                            </span>
                          )}
                          {rowStatus === 'VERIFIED' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Verified
                            </span>
                          )}
                          {hasDoc && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 uppercase font-mono">
                              {isDocPdf ? 'PDF' : 'IMAGE'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 leading-snug">{doc.desc}</p>
                        {doc.meta && (
                          <span className="inline-block text-[10px] font-mono font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                            {doc.meta}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                        {hasDoc ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setViewingDocument({ title: doc.title, url: doc.url! })}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition active:scale-95 cursor-pointer"
                              title="Inspect document preview in full viewer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Inspect Document</span>
                            </button>
                            <a
                              href={doc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition border border-slate-200"
                              title="Open file in new tab"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-50 text-amber-700 rounded-md text-xs font-semibold border border-amber-200">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            <span>Not Uploaded</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
              <span className="text-slate-400 text-[11px]">
                Admins can inspect breeder compliance documents anytime without modifying onboarding status.
              </span>
              <button
                type="button"
                onClick={() => setInspectingVendorDocs(null)}
                className="px-4 py-1.5 rounded-md font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP DOCUMENT VIEWER MODAL */}
      {viewingDocument && (() => {
        const currentDocIsPdf =
          viewModeOverride === 'pdf'
            ? true
            : viewModeOverride === 'image'
            ? false
            : isPdfDocument(viewingDocument.url);

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150">
            <div className="bg-slate-900 text-white rounded-md max-w-5xl w-full h-[90vh] flex flex-col overflow-hidden border border-slate-700">
              {/* Viewer Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-900/90">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-md bg-slate-800 border border-slate-700 text-amber-400 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-extrabold text-sm text-slate-100 truncate max-w-sm sm:max-w-md">
                        {viewingDocument.title}
                      </h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 uppercase font-mono">
                        {currentDocIsPdf ? 'PDF Document' : 'Image Preview'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono truncate max-w-md">
                      {viewingDocument.url || 'No URL provided'}
                    </p>
                  </div>
                </div>

                {/* Header Actions / Controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {/* Zoom controls for Image */}
                  {!currentDocIsPdf && viewingDocument.url && !docImageError && (
                    <div className="flex items-center gap-1 bg-slate-800/80 rounded-md p-1 border border-slate-700 mr-1">
                      <button
                        type="button"
                        onClick={() => setDocZoom((prev) => Math.max(0.5, Number((prev - 0.25).toFixed(2))))}
                        className="w-7 h-7 rounded hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
                        title="Zoom Out"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDocZoom(1);
                          setPanOffset({ x: 0, y: 0 });
                        }}
                        className="px-2 h-7 rounded hover:bg-slate-700 text-[11px] font-mono text-slate-300 hover:text-white flex items-center justify-center transition"
                        title="Reset Zoom (100%)"
                      >
                        {Math.round(docZoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() => setDocZoom((prev) => Math.min(3.5, Number((prev + 0.25).toFixed(2))))}
                        className="w-7 h-7 rounded hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
                        title="Zoom In"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDocZoom(1);
                          setPanOffset({ x: 0, y: 0 });
                        }}
                        className="w-7 h-7 rounded hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
                        title="Reset Position"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {/* Fallback / View Mode toggle */}
                  {viewingDocument.url && (
                    <button
                      type="button"
                      onClick={() => setViewModeOverride((prev) => (prev === 'pdf' ? 'image' : 'pdf'))}
                      className="text-[11px] font-semibold text-slate-400 hover:text-slate-200 px-2 py-1.5 rounded hover:bg-slate-800 transition hidden sm:inline-block"
                      title="Toggle between PDF iframe and Image viewer"
                    >
                      {currentDocIsPdf ? 'Switch to Image' : 'Switch to PDF'}
                    </button>
                  )}

                  {/* Download button */}
                  {viewingDocument.url && (
                    <a
                      href={viewingDocument.url}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-md text-xs font-bold border border-slate-700 transition"
                      title="Download Document"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Download</span>
                    </a>
                  )}

                  {/* Open external button */}
                  {viewingDocument.url && (
                    <a
                      href={viewingDocument.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-8 h-8 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center border border-slate-700 transition"
                      title="Open in new window"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}

                  {/* Close button */}
                  <button
                    type="button"
                    onClick={() => setViewingDocument(null)}
                    className="w-8 h-8 rounded-md bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-200 flex items-center justify-center border border-slate-700 hover:border-rose-700 transition"
                    title="Close viewer (Esc)"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Viewer Content Area */}
              <div className="flex-1 relative overflow-hidden bg-slate-950 flex items-center justify-center">
                {!viewingDocument.url || viewingDocument.url.trim() === '' || viewingDocument.url === '#' ? (
                  /* Safe Fallback: Empty URL */
                  <div className="p-8 text-center max-w-md space-y-4">
                    <div className="w-16 h-16 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                      <FileWarning className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-base font-bold text-white">No Document File Uploaded</h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        This compliance document does not have an attached file URL or is waiting for partner submission.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewingDocument(null)}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-bold transition"
                    >
                      Close Viewer
                    </button>
                  </div>
                ) : currentDocIsPdf ? (
                  /* PDF Viewer via clean full-height iframe */
                  <div className="w-full h-full bg-slate-900 relative">
                    <iframe
                      src={viewingDocument.url}
                      className="w-full h-full border-0 bg-white"
                      title={viewingDocument.title}
                    />
                  </div>
                ) : docImageError ? (
                  /* Safe Fallback: Image failed to render */
                  <div className="p-8 text-center max-w-md space-y-4">
                    <div className="w-16 h-16 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
                      <FileWarning className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-base font-bold text-white">Preview Cannot Be Rendered as Image</h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        The file may be a formatted PDF, private S3 object, or unsupported format. You can try viewing it as a PDF or opening it directly in a new tab.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setViewModeOverride('pdf')}
                        className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-bold transition"
                      >
                        Switch to PDF View
                      </button>
                      <a
                        href={viewingDocument.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-xs font-bold transition inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in New Tab</span>
                      </a>
                    </div>
                  </div>
                ) : (
                  /* Interactive Image Viewer with Zoom & Pan */
                  <div
                    className={`w-full h-full overflow-hidden flex items-center justify-center select-none ${
                      docZoom > 1 ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
                    }`}
                    onMouseDown={(e) => {
                      if (docZoom > 1) {
                        setIsPanning(true);
                        setDragStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
                      }
                    }}
                    onMouseMove={(e) => {
                      if (isPanning && docZoom > 1) {
                        setPanOffset({
                          x: e.clientX - dragStart.x,
                          y: e.clientY - dragStart.y,
                        });
                      }
                    }}
                    onMouseUp={() => setIsPanning(false)}
                    onMouseLeave={() => setIsPanning(false)}
                  >
                    {docImageLoading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center space-y-2 text-slate-400 text-xs z-10 bg-slate-950/60">
                        <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
                        <span>Loading document preview...</span>
                      </div>
                    )}
                    <img
                      src={viewingDocument.url}
                      alt={viewingDocument.title}
                      onLoad={() => setDocImageLoading(false)}
                      onError={() => {
                        setDocImageLoading(false);
                        setDocImageError(true);
                      }}
                      style={{
                        transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${docZoom})`,
                        transformOrigin: 'center center',
                        transition: isPanning ? 'none' : 'transform 0.15s ease-out',
                      }}
                      className="max-h-[80vh] max-w-full object-contain pointer-events-auto rounded"
                      draggable={false}
                    />
                  </div>
                )}
              </div>

              {/* Viewer Footer */}
              <div className="px-5 py-2.5 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between text-xs text-slate-400">
                <span className="text-[11px]">
                  Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px] text-slate-300">Esc</kbd> to close viewer
                  {!currentDocIsPdf && docZoom > 1 && ' • Drag to pan zoomed image'}
                </span>
                <button
                  type="button"
                  onClick={() => setViewingDocument(null)}
                  className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* COMPLETE BREEDER / SELLER HISTORY & FINANCIAL STATEMENT MODAL */}
      {statementVendorId && (
        <BreederStatementModal
          vendorId={statementVendorId}
          onClose={() => setStatementVendorId(null)}
          onOpenOverwrite={(v) => {
            setStatementVendorId(null);
            setOverwritingVendor(v);
          }}
          onOpenCertRenewal={(vid) => {
            setRenewCertVendorId(vid);
          }}
        />
      )}

      {/* ADMIN CERTIFICATE RENEWAL MODAL */}
      {renewCertVendorId && (
        <BreederCertRenewalModal
          vendorId={renewCertVendorId}
          blocking={false}
          onClose={() => setRenewCertVendorId(null)}
          onSuccess={loadVendors}
        />
      )}

      {/* ADMIN OVERWRITE VENDOR MODAL */}
      {overwritingVendor && (
        <AdminVendorOverwriteModal
          key={`${overwritingVendor.id}-${overwritingVendor.updatedAt || ''}`}
          vendor={overwritingVendor}
          categories={allCategories}
          onClose={() => setOverwritingVendor(null)}
          onSuccess={loadVendors}
        />
      )}

      {/* 2-STEP DELETE BREEDER / SELLER CONFIRMATION MODAL */}
      {deletingVendor && (() => {
        const linkedOrders = deletingVendor._count?.vendorOrders ?? 0;
        const linkedPets = deletingVendor._count?.vendorPets ?? 0;
        const hasOperationalRecords = linkedOrders > 0 || linkedPets > 0;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
            onClick={() => {
              if (!deleteSubmitting) setDeletingVendor(null);
            }}
          >
            <div
              className="bg-white rounded-md border border-slate-200 max-w-md w-full overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-rose-100 bg-rose-50/70">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <Trash2 className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Delete Breeder / Seller</h3>
                    <p className="text-[11px] text-rose-700 font-semibold">
                      Step {deleteStep} of 2 &middot; {deleteStep === 1 ? 'Review Impact' : 'Final Confirmation'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deleteSubmitting}
                  onClick={() => setDeletingVendor(null)}
                  className="w-7 h-7 rounded text-slate-400 hover:text-slate-700 hover:bg-rose-100/60 flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {deleteStep === 1 ? (
                <div className="p-4 space-y-3 text-xs">
                  <div className="p-3 rounded border border-slate-200 bg-slate-50 space-y-1">
                    <p className="font-bold text-slate-900">{deletingVendor.name}</p>
                    <p className="text-slate-600">{deletingVendor.email || deletingVendor.id}</p>
                    <p className="text-[11px] text-slate-500">
                      Status: <strong className="text-slate-800">{deletingVendor.onboardingStatus}</strong> &middot;{' '}
                      {linkedPets} Pets &middot; {linkedOrders} Orders
                    </p>
                  </div>

                  {hasOperationalRecords ? (
                    <div className="p-3 rounded border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        This breeder has <strong>{linkedOrders} order(s)</strong> and <strong>{linkedPets} pet(s)</strong>. Reassign or remove linked records first, or mark the breeder as <strong>Rejected</strong>.
                      </span>
                    </div>
                  ) : (
                    <div className="p-3 rounded border border-amber-200 bg-amber-50 text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        This permanently deletes the breeder account and any standalone onboarding documents. This action cannot be undone.
                      </span>
                    </div>
                  )}

                  {deleteError && (
                    <div className="p-2.5 rounded border border-rose-200 bg-rose-50 text-rose-700 font-semibold">
                      {deleteError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setDeletingVendor(null)}
                      className="px-3.5 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={hasOperationalRecords}
                      onClick={() => {
                        setDeleteError('');
                        setDeleteConfirmText('');
                        setDeleteStep(2);
                      }}
                      className="px-3.5 py-2 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Continue to Step 2 &rarr;
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmDeleteVendor} className="p-4 space-y-3 text-xs">
                  <p className="text-slate-700 leading-relaxed">
                    To permanently remove <strong className="text-slate-900">{deletingVendor.name}</strong> ({deletingVendor.email || deletingVendor.id}), type{' '}
                    <code className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-mono font-bold">
                      DELETE
                    </code>{' '}
                    below.
                  </p>

                  <input
                    type="text"
                    autoFocus
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type DELETE to confirm"
                    className="w-full px-3 py-2 rounded border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-rose-600"
                  />

                  {deleteError && (
                    <div className="p-2.5 rounded border border-rose-200 bg-rose-50 text-rose-700 font-semibold">
                      {deleteError}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={deleteSubmitting}
                      onClick={() => {
                        setDeleteError('');
                        setDeleteStep(1);
                      }}
                      className="px-3 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      &larr; Back
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleteSubmitting}
                        onClick={() => setDeletingVendor(null)}
                        className="px-3.5 py-2 rounded border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={deleteSubmitting || deleteConfirmText.trim() !== 'DELETE'}
                        className="px-3.5 py-2 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {deleteSubmitting ? 'Deleting...' : 'Permanently Delete'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      {settlingPayoutOrder && (
        <SettleBreederPayoutModal
          order={settlingPayoutOrder}
          onClose={() => setSettlingPayoutOrder(null)}
          onSettled={async () => {
            await loadPayoutOrders(false);
            void loadVendors(true);
          }}
        />
      )}

      {deleteNotice && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{deleteNotice}</span>
          <button
            type="button"
            onClick={() => setDeleteNotice('')}
            className="text-emerald-700 hover:text-emerald-950 ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminVendorsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
        </div>
      }
    >
      <VendorsContent />
    </Suspense>
  );
}
