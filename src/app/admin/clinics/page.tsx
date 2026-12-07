'use client';

import React, { useEffect, useState, useMemo, Suspense } from 'react';
import {
  Stethoscope,
  Plus,
  Search,
  MapPin,
  ExternalLink,
  Phone,
  User,
  ShieldCheck,
  CheckCircle2,
  X,
  Edit2,
  Trash2,
  AlertCircle,
  Building2,
  ClipboardList,
  FileText,
  XCircle,
  Clock,
  Download,
  Printer,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  RefreshCw,
  Calendar,
  Filter,
  Store,
  Truck,
  Layers,
  Eye,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import Link from 'next/link';
import MultiDocumentUpload, { UploadedDocItem } from '@/components/MultiDocumentUpload';
import FileUploadField from '@/components/FileUploadField';

interface ClinicStats {
  totalOrders: number;
  totalMedicalChecks: number;
  passedCount: number;
  failedCount: number;
  pendingCount: number;
  docsCount: number;
  lastCheckedAt: string | null;
}

interface Clinic {
  id: string;
  name: string;
  address: string;
  googleMapsUrl?: string | null;
  certificateNum?: string | null;
  doctorName?: string | null;
  phone?: string | null;
  documents?: UploadedDocItem[];
  notes?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    orders: number;
  };
  stats?: ClinicStats;
}

const CLINIC_DOC_CATEGORIES = [
  'VCI / Clinic Registration Certificate',
  'Chief Veterinarian License / Degree',
  'Clinical Establishment License',
  'Diagnostic & Viral Lab Accreditation',
  'Furora Healthcare MoU / Agreement',
  'Facility Hygiene & Inspection Report',
  'Other Supporting Document',
];

function AdminClinicsContent() {
  const { currentUser } = useSession();
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClinic, setEditingClinic] = useState<Clinic | null>(null);
  const [formName, setFormName] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formMapsUrl, setFormMapsUrl] = useState('');
  const [formCertNum, setFormCertNum] = useState('');
  const [formDoctorName, setFormDoctorName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formDocuments, setFormDocuments] = useState<UploadedDocItem[]>([]);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formSyncToOrders, setFormSyncToOrders] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Delete modal state
  const [deletingClinic, setDeletingClinic] = useState<Clinic | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // Complete Clinic Statement Modal State
  const [statementClinic, setStatementClinic] = useState<Clinic | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementError, setStatementError] = useState('');
  const [statementData, setStatementData] = useState<{
    clinic: Clinic;
    summary: {
      totalOrders: number;
      totalMedicalChecks: number;
      passedCount: number;
      failedCount: number;
      pendingCount: number;
      passRate: number | null;
      lastCheckedAt: string | null;
    };
    orders: any[];
    failedOrders: any[];
    checkTimeline: any[];
  } | null>(null);

  // Filters inside Statement Modal
  const [stmtTab, setStmtTab] = useState<'ALL_ORDERS' | 'FAILED_SPOTLIGHT' | 'TIMELINE'>('ALL_ORDERS');
  const [stmtSearch, setStmtSearch] = useState('');
  const [stmtOutcomeFilter, setStmtOutcomeFilter] = useState<'ALL' | 'PASSED' | 'FAILED' | 'PENDING'>('ALL');
  const [stmtStatusFilter, setStmtStatusFilter] = useState('ALL');
  const [stmtDateFrom, setStmtDateFrom] = useState('');
  const [stmtDateTo, setStmtDateTo] = useState('');
  const [stmtSort, setStmtSort] = useState<'NEWEST' | 'OLDEST' | 'FAILED_FIRST'>('NEWEST');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});

  // Admin Overwrite Medical Check Sub-Modal inside Statement
  const [overwritingOrder, setOverwritingOrder] = useState<any | null>(null);
  const [ovResult, setOvResult] = useState<'APPROVED' | 'FAILED'>('APPROVED');
  const [ovReason, setOvReason] = useState('');
  const [ovDoctorName, setOvDoctorName] = useState('');
  const [ovHealthCertUrl, setOvHealthCertUrl] = useState('');
  const [ovProofDocs, setOvProofDocs] = useState<UploadedDocItem[]>([]);
  const [ovTargetOrderStatus, setOvTargetOrderStatus] = useState('');
  const [ovSubmitting, setOvSubmitting] = useState(false);
  const [ovError, setOvError] = useState('');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const fetchClinics = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/clinics');
      const data = await res.json();
      if (data.success) {
        setClinics(data.data || []);
      }
    } catch (err) {
      console.error('Failed to load clinics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClinics();
  }, []);

  const openAddModal = () => {
    setEditingClinic(null);
    setFormName('');
    setFormAddress('');
    setFormMapsUrl('');
    setFormCertNum('');
    setFormDoctorName('');
    setFormPhone('');
    setFormNotes('');
    setFormDocuments([]);
    setFormIsActive(true);
    setFormSyncToOrders(false);
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (clinic: Clinic) => {
    setEditingClinic(clinic);
    setFormName(clinic.name);
    setFormAddress(clinic.address);
    setFormMapsUrl(clinic.googleMapsUrl || '');
    setFormCertNum(clinic.certificateNum || '');
    setFormDoctorName(clinic.doctorName || '');
    setFormPhone(clinic.phone || '');
    setFormNotes(clinic.notes || '');
    setFormDocuments(Array.isArray(clinic.documents) ? clinic.documents : []);
    setFormIsActive(clinic.isActive);
    setFormSyncToOrders(false);
    setFormError('');
    setIsModalOpen(true);
  };

  const openStatementModal = async (clinic: Clinic, initialOutcome: 'ALL' | 'PASSED' | 'FAILED' | 'PENDING' = 'ALL') => {
    setStatementClinic(clinic);
    setStatementLoading(true);
    setStatementError('');
    setStmtTab(initialOutcome === 'FAILED' ? 'FAILED_SPOTLIGHT' : 'ALL_ORDERS');
    setStmtOutcomeFilter(initialOutcome);
    setStmtStatusFilter('ALL');
    setStmtSearch('');
    setStmtDateFrom('');
    setStmtDateTo('');
    setStmtSort('NEWEST');
    setExpandedOrderIds({});

    try {
      const res = await fetch(`/api/clinics/${clinic.id}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load clinic statement');
      }
      setStatementData({
        clinic: data.data,
        summary: data.statement?.summary || {
          totalOrders: 0,
          totalMedicalChecks: 0,
          passedCount: 0,
          failedCount: 0,
          pendingCount: 0,
          passRate: null,
          lastCheckedAt: null,
        },
        orders: data.statement?.orders || [],
        failedOrders: data.statement?.failedOrders || [],
        checkTimeline: data.statement?.checkTimeline || [],
      });
    } catch (err: any) {
      setStatementError(err.message || 'Could not load clinic check statement.');
    } finally {
      setStatementLoading(false);
    }
  };

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formAddress.trim()) {
      setFormError('Clinic name and physical address are required.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const payload = {
        name: formName.trim(),
        address: formAddress.trim(),
        googleMapsUrl: formMapsUrl.trim() || undefined,
        certificateNum: formCertNum.trim() || undefined,
        doctorName: formDoctorName.trim() || undefined,
        phone: formPhone.trim() || undefined,
        documents: formDocuments,
        notes: formNotes.trim() || undefined,
        isActive: formIsActive,
        syncToOrders: editingClinic ? formSyncToOrders : false,
      };

      const url = editingClinic ? `/api/clinics/${editingClinic.id}` : '/api/clinics';
      const method = editingClinic ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save veterinary clinic.');
      }

      showToast(editingClinic ? 'Clinic and documents updated successfully.' : 'Clinic and documents added to dispatch presets.');
      setIsModalOpen(false);
      await fetchClinics();
      if (statementClinic && editingClinic && statementClinic.id === editingClinic.id) {
        await openStatementModal(data.data, stmtOutcomeFilter);
      }
    } catch (err: any) {
      setFormError(err.message || 'An unexpected error occurred.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteClinic = async () => {
    if (!deletingClinic) return;
    setDeleteSubmitting(true);

    try {
      const res = await fetch(`/api/clinics/${deletingClinic.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete clinic');
      }

      showToast('Clinic deleted successfully.');
      setDeletingClinic(null);
      await fetchClinics();
    } catch (err: any) {
      alert(err.message || 'Failed to delete clinic');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const openOverwriteMedicalModal = (order: any) => {
    const latestMed = order.medicalRecords?.[0];
    setOverwritingOrder(order);
    const initialResult: 'APPROVED' | 'FAILED' =
      latestMed?.result === 'FAILED' || order.status === 'MEDICAL_FAILED' ? 'FAILED' : 'APPROVED';
    setOvResult(initialResult);
    setOvReason(latestMed?.reason || order.failureReason || '');
    setOvDoctorName(order.vetDoctorName || statementData?.clinic?.doctorName || '');
    setOvHealthCertUrl(order.medicalCertUrl || '');

    const rawProofs: string[] = Array.isArray(latestMed?.proofDocs) ? latestMed.proofDocs : [];
    const docItems: UploadedDocItem[] = rawProofs.map((url, idx) => ({
      id: `medproof_${idx}_${Date.now()}`,
      name: url.split('/').pop() || `Medical Proof ${idx + 1}`,
      category: 'Diagnostic / Lab Report',
      url,
    }));
    setOvProofDocs(docItems);
    setOvTargetOrderStatus(
      initialResult === 'APPROVED'
        ? order.status === 'DELIVERY_COMPLETED'
          ? 'DELIVERY_COMPLETED'
          : 'READY_FOR_DELIVERY'
        : 'MEDICAL_FAILED'
    );
    setOvError('');
  };

  const handleSubmitMedicalOverwrite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overwritingOrder) return;
    if (ovResult === 'FAILED' && !ovReason.trim()) {
      setOvError('Please provide the veterinary failure reason when marking a medical check as FAILED.');
      return;
    }

    setOvSubmitting(true);
    setOvError('');

    try {
      const proofUrls = Array.from(
        new Set(
          [ovHealthCertUrl, ...ovProofDocs.map((d) => d.url)].filter((u) => Boolean(u && u.trim()))
        )
      );

      const res = await fetch('/api/medical', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: overwritingOrder.id,
          medicalRecordId: overwritingOrder.medicalRecords?.[0]?.id || undefined,
          result: ovResult,
          reason: ovReason.trim() || null,
          vetClinicName: statementData?.clinic?.name || overwritingOrder.vetClinicName,
          vetDoctorName: ovDoctorName.trim() || null,
          clinicId: statementData?.clinic?.id || overwritingOrder.clinicId,
          medicalCertUrl: ovHealthCertUrl.trim() || proofUrls[0] || null,
          proofDocs: proofUrls,
          targetOrderStatus: ovTargetOrderStatus || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to overwrite medical check record.');
      }

      showToast(`Medical record overwritten for ${overwritingOrder.orderId}.`);
      setOverwritingOrder(null);
      if (statementClinic) {
        await openStatementModal(statementClinic, stmtOutcomeFilter);
      }
      await fetchClinics();
    } catch (err: any) {
      setOvError(err.message || 'Failed to save medical overwrite.');
    } finally {
      setOvSubmitting(false);
    }
  };

  const filteredClinics = useMemo(() => {
    if (!searchQuery.trim()) return clinics;
    const q = searchQuery.toLowerCase();
    return clinics.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        c.doctorName?.toLowerCase().includes(q) ||
        c.certificateNum?.toLowerCase().includes(q) ||
        c.phone?.includes(q)
    );
  }, [clinics, searchQuery]);

  const activeCount = useMemo(() => clinics.filter((c) => c.isActive).length, [clinics]);
  const totalOrdersAssigned = useMemo(
    () => clinics.reduce((acc, c) => acc + (c.stats?.totalOrders ?? c._count?.orders ?? 0), 0),
    [clinics]
  );
  const totalPassedAll = useMemo(
    () => clinics.reduce((acc, c) => acc + (c.stats?.passedCount ?? 0), 0),
    [clinics]
  );
  const totalFailedAll = useMemo(
    () => clinics.reduce((acc, c) => acc + (c.stats?.failedCount ?? 0), 0),
    [clinics]
  );

  // Filtered Orders inside Statement Modal
  const filteredStatementOrders = useMemo(() => {
    if (!statementData) return [];
    let list = [...statementData.orders];

    if (stmtOutcomeFilter !== 'ALL') {
      list = list.filter((o) => o.medicalOutcome === stmtOutcomeFilter);
    }

    if (stmtStatusFilter !== 'ALL') {
      list = list.filter((o) => o.status === stmtStatusFilter);
    }

    if (stmtDateFrom) {
      const fromTs = new Date(stmtDateFrom).setHours(0, 0, 0, 0);
      list = list.filter((o) => {
        const refDate = o.checkedAt || o.updatedAt || o.createdAt;
        return new Date(refDate).getTime() >= fromTs;
      });
    }

    if (stmtDateTo) {
      const toTs = new Date(stmtDateTo).setHours(23, 59, 59, 999);
      list = list.filter((o) => {
        const refDate = o.checkedAt || o.updatedAt || o.createdAt;
        return new Date(refDate).getTime() <= toTs;
      });
    }

    if (stmtSearch.trim()) {
      const q = stmtSearch.toLowerCase();
      list = list.filter(
        (o) =>
          o.orderId?.toLowerCase().includes(q) ||
          o.pet?.petId?.toLowerCase().includes(q) ||
          o.pet?.microchipNumber?.toLowerCase().includes(q) ||
          o.breed?.name?.toLowerCase().includes(q) ||
          o.customerName?.toLowerCase().includes(q) ||
          o.vendor?.name?.toLowerCase().includes(q) ||
          o.agent?.name?.toLowerCase().includes(q) ||
          o.vetDoctorName?.toLowerCase().includes(q) ||
          o.failureReason?.toLowerCase().includes(q)
      );
    }

    if (stmtSort === 'OLDEST') {
      list.sort(
        (a, b) =>
          new Date(a.checkedAt || a.createdAt).getTime() - new Date(b.checkedAt || b.createdAt).getTime()
      );
    } else if (stmtSort === 'FAILED_FIRST') {
      list.sort((a, b) => {
        if (a.medicalOutcome === 'FAILED' && b.medicalOutcome !== 'FAILED') return -1;
        if (b.medicalOutcome === 'FAILED' && a.medicalOutcome !== 'FAILED') return 1;
        return new Date(b.checkedAt || b.createdAt).getTime() - new Date(a.checkedAt || a.createdAt).getTime();
      });
    } else {
      list.sort(
        (a, b) =>
          new Date(b.checkedAt || b.createdAt).getTime() - new Date(a.checkedAt || a.createdAt).getTime()
      );
    }

    return list;
  }, [statementData, stmtOutcomeFilter, stmtStatusFilter, stmtDateFrom, stmtDateTo, stmtSearch, stmtSort]);

  const applyDatePreset = (days: number | 'ALL') => {
    if (days === 'ALL') {
      setStmtDateFrom('');
      setStmtDateTo('');
      return;
    }
    const now = new Date();
    const toStr = now.toISOString().split('T')[0];
    const fromDate = new Date(now);
    fromDate.setDate(now.getDate() - (days === 0 ? 0 : days));
    const fromStr = fromDate.toISOString().split('T')[0];
    setStmtDateFrom(fromStr);
    setStmtDateTo(toStr);
  };

  const handleExportCsv = () => {
    if (!statementData) return;
    const headers = [
      'Clinic Name',
      'Order ID',
      'Order Created',
      'Check Timestamp',
      'Pet ID',
      'Breed',
      'Category',
      'Customer',
      'Breeder / Vendor',
      'Delivery Agent',
      'Examining Doctor',
      'Medical Verdict',
      'Failure / Check Reason',
      'Order Status',
      'Health Cert URL',
    ];

    const escapeCsv = (val: any) => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = filteredStatementOrders.map((o) => [
      statementData.clinic.name,
      o.orderId,
      new Date(o.createdAt).toLocaleString('en-IN'),
      o.checkedAt ? new Date(o.checkedAt).toLocaleString('en-IN') : 'Pending',
      o.pet?.petId || 'Unallocated',
      o.breed?.name || '',
      o.category?.name || '',
      o.customerName,
      o.vendor?.name || 'HQ Stock',
      o.agent?.name || 'Unassigned',
      o.vetDoctorName || statementData.clinic.doctorName || '',
      o.medicalOutcome,
      o.failureReason || (o.medicalOutcome === 'PASSED' ? 'Cleared 30-point clinical screening' : ''),
      o.status,
      o.medicalCertUrl || '',
    ]);

    const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Clinic-Statement-${statementData.clinic.name.replace(/[^a-zA-Z0-9]/g, '_')}-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleExpandOrder = (id: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getOutcomeBadge = (outcome: 'PASSED' | 'FAILED' | 'PENDING') => {
    if (outcome === 'PASSED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
          PASSED
        </span>
      );
    }
    if (outcome === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <XCircle className="w-3 h-3 text-rose-600" />
          FAILED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        <Clock className="w-3 h-3 text-amber-600" />
        PENDING
      </span>
    );
  };

  if (currentUser && currentUser.role !== 'ADMIN') {
    return (
      <div className="p-8 text-center text-xs text-slate-500">
        Restricted to Furora HQ Administrators.
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-[70] bg-emerald-600 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-100 shadow-soft">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                Veterinary Clinics & Medical Hubs
              </h1>
              <p className="text-xs text-slate-400 font-medium">
                Manage clinic accreditation docs, live Maps hubs, and click any clinic name for its complete check statement.
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold transition shadow-soft cursor-pointer active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Add Veterinary Clinic</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-soft">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Registered Clinics</span>
            <Building2 className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{clinics.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">{activeCount} active in presets</div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-soft">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Orders Checked</span>
            <ClipboardList className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{totalOrdersAssigned}</div>
          <div className="text-[11px] text-slate-400 mt-1">Across all clinic hubs</div>
        </div>

        <div className="bg-emerald-50/60 p-5 rounded-3xl border border-emerald-200/70 shadow-soft">
          <div className="flex items-center justify-between text-emerald-700 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Medical Passed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">{totalPassedAll}</div>
          <div className="text-[11px] text-emerald-700/80 mt-1">Cleared for customer delivery</div>
        </div>

        <div className="bg-rose-50/60 p-5 rounded-3xl border border-rose-200/70 shadow-soft">
          <div className="flex items-center justify-between text-rose-700 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Medical Failed</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-700">{totalFailedAll}</div>
          <div className="text-[11px] text-rose-700/80 mt-1">Click clinic name for failure reasons</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-100 shadow-soft">
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by clinic name, address, doctor, or certificate #..."
            className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-xs bg-slate-50 focus:bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 transition"
          />
        </div>

        <div className="text-xs text-slate-400 font-medium">
          Showing <strong>{filteredClinics.length}</strong> of {clinics.length} clinics • Click any clinic name to inspect full statement
        </div>
      </div>

      {/* Table of Clinics */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Clinic &amp; Doctor (Click for Statement)</th>
                <th className="py-3.5 px-4">Address &amp; Location</th>
                <th className="py-3.5 px-4">Certificate / VCI Reg</th>
                <th className="py-3.5 px-4">Clinic Documents</th>
                <th className="py-3.5 px-4">Check Statement</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <div className="w-6 h-6 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    <span>Loading veterinary clinics...</span>
                  </td>
                </tr>
              ) : filteredClinics.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Stethoscope className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-700">No clinics found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {searchQuery
                        ? 'Try clearing your search query'
                        : 'Click "Add Veterinary Clinic" to create your first medical hub preset'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredClinics.map((clinic) => {
                  const stats = clinic.stats;
                  const docsCount = clinic.documents?.length ?? stats?.docsCount ?? 0;
                  const totalOrd = stats?.totalOrders ?? clinic._count?.orders ?? 0;

                  return (
                    <tr key={clinic.id} className="hover:bg-slate-50/60 transition">
                      {/* Clickable Clinic Name & Doctor */}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => openStatementModal(clinic)}
                          className="text-left group cursor-pointer"
                          title="Click to view complete clinic data statement, checked orders, passed/failed & why"
                        >
                          <div className="font-bold text-slate-900 group-hover:text-teal-700 leading-tight flex items-center gap-1.5 transition">
                            <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                            <span className="underline decoration-dotted decoration-teal-400 underline-offset-2">
                              {clinic.name}
                            </span>
                            <ExternalLink className="w-3 h-3 opacity-40 group-hover:opacity-100 text-teal-600 transition" />
                          </div>
                          {clinic.doctorName ? (
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <User className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{clinic.doctorName}</span>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">Chief Doctor Pending</span>
                          )}
                        </button>
                      </td>

                      {/* Address & Live Location */}
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="text-slate-700 font-medium text-[11px] line-clamp-2">
                          {clinic.address}
                        </div>
                        <div className="flex items-center gap-2.5 mt-1">
                          {clinic.googleMapsUrl ? (
                            <a
                              href={clinic.googleMapsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              <MapPin className="w-3 h-3 text-blue-500" />
                              <span>Maps ↗</span>
                            </a>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">No Maps link</span>
                          )}
                          {clinic.phone && (
                            <a
                              href={`tel:${clinic.phone}`}
                              className="font-mono text-[10px] text-slate-600 hover:text-blue-600 flex items-center gap-0.5 font-semibold"
                            >
                              <Phone className="w-2.5 h-2.5 text-slate-400" />
                              <span>{clinic.phone}</span>
                            </a>
                          )}
                        </div>
                      </td>

                      {/* Certificate Number */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {clinic.certificateNum ? (
                          <span className="font-mono text-[11px] font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            {clinic.certificateNum}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">—</span>
                        )}
                      </td>

                      {/* Clinic Uploaded Documents */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(clinic)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                            docsCount > 0
                              ? 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-500 border-dashed border-slate-300'
                          }`}
                          title="Click to manage / upload clinic compliance documents"
                        >
                          <FileText className="w-3 h-3" />
                          <span>{docsCount > 0 ? `${docsCount} Doc${docsCount === 1 ? '' : 's'}` : '+ Upload Docs'}</span>
                        </button>
                      </td>

                      {/* Check Outcome Statement Summary */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openStatementModal(clinic, 'ALL')}
                            className="font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2.5 py-0.5 rounded-full text-[11px] cursor-pointer transition"
                            title="Open complete clinic statement"
                          >
                            {totalOrd} Order{totalOrd === 1 ? '' : 's'}
                          </button>
                          {(stats?.passedCount ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => openStatementModal(clinic, 'PASSED')}
                              className="font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] cursor-pointer"
                            >
                              {stats?.passedCount} Passed
                            </button>
                          )}
                          {(stats?.failedCount ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => openStatementModal(clinic, 'FAILED')}
                              className="font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-full text-[10px] cursor-pointer"
                            >
                              {stats?.failedCount} Failed
                            </button>
                          )}
                          {(stats?.pendingCount ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => openStatementModal(clinic, 'PENDING')}
                              className="font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] cursor-pointer"
                            >
                              {stats?.pendingCount} Pending
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Active Status */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {clinic.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Inactive
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openStatementModal(clinic)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                            title="View Complete Clinic Statement & Order Checks"
                          >
                            <ClipboardList className="w-3 h-3" />
                            <span>Statement</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(clinic)}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                            title="Edit / Overwrite Clinic Details & Documents"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingClinic(clinic)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="Delete Clinic"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =====================================================================
          ADD / EDIT CLINIC MODAL WITH MULTIPLE DOCUMENTS UPLOAD
         ===================================================================== */}
      {isModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain animate-fadeIn"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="card-clean max-w-2xl w-full p-6 shadow-2xl space-y-4 rounded-3xl max-h-[92vh] overflow-y-auto overscroll-contain my-auto bg-white border border-slate-200 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {editingClinic ? 'Edit / Overwrite Veterinary Clinic' : 'Add New Veterinary Clinic'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Configure clinical details, Google Maps navigation, and upload multiple accreditation documents.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveClinic} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Clinic / Hospital Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Cessna Lifeline Veterinary Hospital & ICU"
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Physical Address *
                </label>
                <textarea
                  required
                  rows={2}
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="Street, Landmark, City, State, Pincode"
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Google Maps Live Location URL
                  </label>
                  <input
                    type="url"
                    value={formMapsUrl}
                    onChange={(e) => setFormMapsUrl(e.target.value)}
                    placeholder="https://maps.app.goo.gl/..."
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Contact Phone / Emergency Line
                  </label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+91 98450 12345"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Chief Examining Doctor
                  </label>
                  <input
                    type="text"
                    value={formDoctorName}
                    onChange={(e) => setFormDoctorName(e.target.value)}
                    placeholder="e.g. Dr. Aditi Mukherjee, BVSc"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Certificate / VCI Reg #
                  </label>
                  <input
                    type="text"
                    value={formCertNum}
                    onChange={(e) => setFormCertNum(e.target.value)}
                    placeholder="e.g. VCI-2018-9941"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              {/* MULTIPLE DOCUMENTS UPLOADER */}
              <div className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200">
                <MultiDocumentUpload
                  label="Clinic Accreditation & Compliance Documents"
                  description="Upload multiple VCI certificates, hospital licenses, doctor credentials, diagnostic MoUs, etc."
                  documents={formDocuments}
                  onChange={setFormDocuments}
                  folder="clinics/docs"
                  categories={CLINIC_DOC_CATEGORIES}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Admin Notes / Clinical Protocols (Optional)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Timings, parvo kit availability, special diagnostic equipment, or audit remarks..."
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="clinicActive"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-600 focus:ring-teal-500 cursor-pointer"
                  />
                  <label htmlFor="clinicActive" className="text-xs font-semibold text-slate-700 cursor-pointer">
                    Active in Admin Order Dispatch Presets
                  </label>
                </div>

                {editingClinic && (
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="syncToOrders"
                      checked={formSyncToOrders}
                      onChange={(e) => setFormSyncToOrders(e.target.checked)}
                      className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <label htmlFor="syncToOrders" className="text-xs font-semibold text-amber-800 cursor-pointer">
                      Overwrite &amp; sync updated clinic name, address, Maps URL, and doctor to linked existing orders
                    </label>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {submitting ? (
                    <>
                      <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingClinic ? 'Save & Overwrite Clinic' : 'Create Clinic Preset'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          COMPLETE CLINIC DATA STATEMENT & ORDER CHECK AUDIT MODAL
         ===================================================================== */}
      {statementClinic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
          onClick={() => setStatementClinic(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-5 border-b border-slate-100 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
                  <Stethoscope className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-black text-slate-900 truncate">
                      {statementData?.clinic?.name || statementClinic.name}
                    </h2>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-200">
                      Complete Clinic Data Statement
                    </span>
                    {statementClinic.certificateNum && (
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200/70 text-slate-700">
                        {statementClinic.certificateNum}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {statementData?.clinic?.doctorName || statementClinic.doctorName || 'Veterinarian'} •{' '}
                    {statementData?.clinic?.address || statementClinic.address}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const target = statementData?.clinic || statementClinic;
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Clinic &amp; Docs</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={!statementData || filteredStatementOrders.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-2xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatementClinic(null)}
                  className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-5 flex-1 text-xs">
              {statementLoading ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-400 space-y-3">
                  <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
                  <span className="font-semibold">Generating complete veterinary check statement...</span>
                </div>
              ) : statementError ? (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{statementError}</span>
                </div>
              ) : statementData ? (
                <>
                  {/* Clinic Profile & Uploaded Compliance Docs Strip */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
                        {statementData.clinic.phone && (
                          <span className="flex items-center gap-1 font-mono font-semibold text-slate-800">
                            <Phone className="w-3.5 h-3.5 text-teal-600" />
                            {statementData.clinic.phone}
                          </span>
                        )}
                        {statementData.clinic.googleMapsUrl && (
                          <a
                            href={statementData.clinic.googleMapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>Live Google Maps Pin ↗</span>
                          </a>
                        )}
                        {statementData.clinic.notes && (
                          <span className="italic text-slate-500">Notes: {statementData.clinic.notes}</span>
                        )}
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {statementData.clinic.documents?.length || 0} Clinic Documents Attached
                      </span>
                    </div>

                    {statementData.clinic.documents && statementData.clinic.documents.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {statementData.clinic.documents.map((doc, idx) => (
                          <a
                            key={doc.id || idx}
                            href={doc.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 text-slate-800 shadow-2xs transition"
                          >
                            <FileText className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                            <div className="text-left">
                              <span className="font-bold text-[11px] block leading-tight">{doc.name}</span>
                              {doc.category && (
                                <span className="text-[9px] text-slate-400 block">{doc.category}</span>
                              )}
                            </div>
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </a>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic">
                        No accreditation documents uploaded for this clinic yet. Click &ldquo;Edit Clinic &amp; Docs&rdquo; above to upload multiple documents.
                      </div>
                    )}
                  </div>

                  {/* Statement Summary KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStmtTab('ALL_ORDERS');
                        setStmtOutcomeFilter('ALL');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        stmtOutcomeFilter === 'ALL' && stmtTab === 'ALL_ORDERS'
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-70 block">
                        Total Assigned
                      </span>
                      <span className="text-xl font-black mt-0.5 block">{statementData.summary.totalOrders}</span>
                      <span className="text-[10px] opacity-75">
                        {statementData.summary.totalMedicalChecks} logged check{statementData.summary.totalMedicalChecks === 1 ? '' : 's'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStmtTab('ALL_ORDERS');
                        setStmtOutcomeFilter('PASSED');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        stmtOutcomeFilter === 'PASSED'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-emerald-50/70 border-emerald-200 text-emerald-900 hover:bg-emerald-100/70'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                        Orders Passed
                      </span>
                      <span className="text-xl font-black mt-0.5 block">{statementData.summary.passedCount}</span>
                      <span className="text-[10px] opacity-85">
                        {statementData.summary.passRate !== null ? `${statementData.summary.passRate}% Pass Rate` : 'Verified Cleared'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStmtTab('FAILED_SPOTLIGHT');
                        setStmtOutcomeFilter('FAILED');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        stmtOutcomeFilter === 'FAILED' || stmtTab === 'FAILED_SPOTLIGHT'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                          : 'bg-rose-50/70 border-rose-200 text-rose-900 hover:bg-rose-100/70'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                        Orders Failed
                      </span>
                      <span className="text-xl font-black mt-0.5 block">{statementData.summary.failedCount}</span>
                      <span className="text-[10px] opacity-85">Click to view why</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStmtTab('ALL_ORDERS');
                        setStmtOutcomeFilter('PENDING');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                        stmtOutcomeFilter === 'PENDING'
                          ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                          : 'bg-amber-50/70 border-amber-200 text-amber-900 hover:bg-amber-100/70'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                        Pending Checks
                      </span>
                      <span className="text-xl font-black mt-0.5 block">{statementData.summary.pendingCount}</span>
                      <span className="text-[10px] opacity-85">Awaiting vet result</span>
                    </button>

                    <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Last Check Date
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 mt-1 block leading-snug">
                        {statementData.summary.lastCheckedAt
                          ? new Date(statementData.summary.lastCheckedAt).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'No checks yet'}
                      </span>
                    </div>
                  </div>

                  {/* View Switcher Tabs */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStmtTab('ALL_ORDERS')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                          stmtTab === 'ALL_ORDERS'
                            ? 'bg-slate-900 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        All Checked Orders ({statementData.orders.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStmtTab('FAILED_SPOTLIGHT')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          stmtTab === 'FAILED_SPOTLIGHT'
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Failed Orders &amp; Reasons ({statementData.failedOrders.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStmtTab('TIMELINE')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          stmtTab === 'TIMELINE'
                            ? 'bg-teal-600 text-white shadow-2xs'
                            : 'bg-teal-50 text-teal-800 hover:bg-teal-100 border border-teal-200'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Check Audit Timeline ({statementData.checkTimeline.length})</span>
                      </button>
                    </div>
                  </div>

                  {/* TAB 1: ALL ORDERS WITH COMPREHENSIVE FILTERS */}
                  {stmtTab === 'ALL_ORDERS' && (
                    <div className="space-y-4">
                      {/* Multi-Filter Toolbar */}
                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          {/* Search */}
                          <div className="relative lg:col-span-2">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={stmtSearch}
                              onChange={(e) => setStmtSearch(e.target.value)}
                              placeholder="Search Order #, Pet ID, Breed, Customer, Vendor, Doctor, Failure Reason..."
                              className="w-full pl-8 pr-7 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                            {stmtSearch && (
                              <button
                                type="button"
                                onClick={() => setStmtSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Medical Outcome Filter */}
                          <select
                            value={stmtOutcomeFilter}
                            onChange={(e: any) => setStmtOutcomeFilter(e.target.value)}
                            className="border border-slate-200 rounded-xl px-2.5 py-2 text-xs bg-white font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900"
                          >
                            <option value="ALL">Outcome: All Results</option>
                            <option value="PASSED">Outcome: Passed Only</option>
                            <option value="FAILED">Outcome: Failed Only</option>
                            <option value="PENDING">Outcome: Pending Check</option>
                          </select>

                          {/* Order Status Filter */}
                          <select
                            value={stmtStatusFilter}
                            onChange={(e) => setStmtStatusFilter(e.target.value)}
                            className="border border-slate-200 rounded-xl px-2.5 py-2 text-xs bg-white font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900"
                          >
                            <option value="ALL">Order Stage: All</option>
                            <option value="ORDER_RECEIVED">ORDER RECEIVED</option>
                            <option value="VENDOR_ASSIGNED">VENDOR ASSIGNED</option>
                            <option value="VENDOR_ACCEPTED">VENDOR ACCEPTED</option>
                            <option value="PET_ASSIGNED">PET ASSIGNED</option>
                            <option value="PICKUP_ASSIGNED">PICKUP ASSIGNED</option>
                            <option value="PICKUP_INSPECTION">AT KENNEL INSPECTION</option>
                            <option value="PICKUP_ACCEPTED">PICKUP ACCEPTED</option>
                            <option value="MEDICAL_CHECK">AT CLINIC (MEDICAL CHECK)</option>
                            <option value="MEDICAL_APPROVED">MEDICAL APPROVED</option>
                            <option value="MEDICAL_FAILED">MEDICAL FAILED</option>
                            <option value="READY_FOR_DELIVERY">READY FOR DELIVERY</option>
                            <option value="DELIVERY_COMPLETED">DELIVERY COMPLETED</option>
                            <option value="CANCELLED_REFUNDED">CANCELLED REFUNDED</option>
                          </select>

                          {/* Sort */}
                          <select
                            value={stmtSort}
                            onChange={(e: any) => setStmtSort(e.target.value)}
                            className="border border-slate-200 rounded-xl px-2.5 py-2 text-xs bg-white font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900"
                          >
                            <option value="NEWEST">Sort: Newest Checked First</option>
                            <option value="OLDEST">Sort: Oldest First</option>
                            <option value="FAILED_FIRST">Sort: Failed Orders First</option>
                          </select>
                        </div>

                        {/* Date Filter Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                              <Calendar className="w-3 h-3" /> Check Date Range:
                            </span>
                            <input
                              type="date"
                              value={stmtDateFrom}
                              onChange={(e) => setStmtDateFrom(e.target.value)}
                              className="border border-slate-200 rounded-lg px-2 py-1 text-[11px] bg-white text-slate-700"
                            />
                            <span className="text-slate-400">to</span>
                            <input
                              type="date"
                              value={stmtDateTo}
                              onChange={(e) => setStmtDateTo(e.target.value)}
                              className="border border-slate-200 rounded-lg px-2 py-1 text-[11px] bg-white text-slate-700"
                            />
                            <div className="flex items-center gap-1 ml-1">
                              {[
                                { label: 'All', days: 'ALL' as const },
                                { label: 'Today', days: 0 },
                                { label: '7D', days: 7 },
                                { label: '30D', days: 30 },
                              ].map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => applyDatePreset(preset.days)}
                                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[10px] font-bold text-slate-600 cursor-pointer"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span>
                              Showing <strong>{filteredStatementOrders.length}</strong> of {statementData.orders.length} orders
                            </span>
                            {(stmtSearch || stmtOutcomeFilter !== 'ALL' || stmtStatusFilter !== 'ALL' || stmtDateFrom || stmtDateTo) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStmtSearch('');
                                  setStmtOutcomeFilter('ALL');
                                  setStmtStatusFilter('ALL');
                                  setStmtDateFrom('');
                                  setStmtDateTo('');
                                }}
                                className="text-rose-600 font-bold hover:underline cursor-pointer"
                              >
                                Reset Filters
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Orders Statement Table */}
                      {filteredStatementOrders.length === 0 ? (
                        <div className="p-10 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/40 text-slate-400">
                          <ClipboardList className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                          <p className="font-bold text-slate-700">No clinic orders match these filters</p>
                          <p className="text-[11px] mt-1">
                            Assign orders to this clinic from the Admin Orders tab or clear your active filters.
                          </p>
                        </div>
                      ) : (
                        <div className="border border-slate-200 rounded-2xl overflow-hidden">
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                  <th className="py-3 px-3.5">Order &amp; Pet</th>
                                  <th className="py-3 px-3.5">When Checked</th>
                                  <th className="py-3 px-3.5">Customer / Vendor / Agent</th>
                                  <th className="py-3 px-3.5">Verdict &amp; Why</th>
                                  <th className="py-3 px-3.5">Stage &amp; Proof Docs</th>
                                  <th className="py-3 px-3.5 text-right">Details / Overwrite</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {filteredStatementOrders.map((ord) => {
                                  const isExpanded = Boolean(expandedOrderIds[ord.id]);
                                  const latestMed = ord.medicalRecords?.[0];
                                  return (
                                    <React.Fragment key={ord.id}>
                                      <tr className="hover:bg-slate-50/70 transition align-top">
                                        <td className="py-3 px-3.5 whitespace-nowrap">
                                          <div className="font-mono font-extrabold text-slate-900">{ord.orderId}</div>
                                          <div className="text-[11px] font-semibold text-slate-700 mt-0.5">
                                            {ord.breed?.name} ({ord.category?.name})
                                          </div>
                                          {ord.pet && (
                                            <div className="text-[10px] font-mono text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded w-fit mt-1">
                                              {ord.pet.petId} • {ord.pet.sex} • {ord.pet.colour}
                                            </div>
                                          )}
                                        </td>

                                        <td className="py-3 px-3.5 whitespace-nowrap">
                                          {ord.checkedAt ? (
                                            <div>
                                              <div className="font-bold text-slate-800">
                                                {new Date(ord.checkedAt).toLocaleDateString('en-IN', {
                                                  day: '2-digit',
                                                  month: 'short',
                                                  year: 'numeric',
                                                })}
                                              </div>
                                              <div className="text-[10px] text-slate-500 font-mono">
                                                {new Date(ord.checkedAt).toLocaleTimeString('en-IN', {
                                                  hour: '2-digit',
                                                  minute: '2-digit',
                                                })}
                                              </div>
                                            </div>
                                          ) : (
                                            <span className="text-[11px] text-slate-400 italic">Not checked yet</span>
                                          )}
                                          <div className="text-[10px] text-slate-400 mt-1">
                                            Doctor: <strong className="text-slate-600">{ord.vetDoctorName || statementData.clinic.doctorName || 'Assigned Vet'}</strong>
                                          </div>
                                        </td>

                                        <td className="py-3 px-3.5">
                                          <div className="space-y-1 text-[11px]">
                                            <div className="flex items-center gap-1">
                                              <User className="w-3 h-3 text-emerald-600 shrink-0" />
                                              <span className="font-semibold text-slate-900">{ord.customerName}</span>
                                            </div>
                                            <div className="flex items-center gap-1 text-slate-600">
                                              <Store className="w-3 h-3 text-amber-600 shrink-0" />
                                              <span>{ord.vendor?.name || 'Furora HQ'}</span>
                                            </div>
                                            <div className="flex items-center gap-1 text-slate-600">
                                              <Truck className="w-3 h-3 text-blue-600 shrink-0" />
                                              <span>{ord.agent?.name || 'Agent Pending'}</span>
                                            </div>
                                          </div>
                                        </td>

                                        <td className="py-3 px-3.5 max-w-xs">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            {getOutcomeBadge(ord.medicalOutcome)}
                                            {ord.medicalRecords?.length > 1 && (
                                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                                {ord.medicalRecords.length} checks
                                              </span>
                                            )}
                                          </div>
                                          {ord.failureReason ? (
                                            <p className="mt-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50/80 border border-rose-200 rounded-lg p-2 leading-snug">
                                              <strong>Reason:</strong> {ord.failureReason}
                                            </p>
                                          ) : ord.medicalOutcome === 'PASSED' ? (
                                            <p className="mt-1 text-[11px] text-emerald-700">
                                              Passed 30-point clinical &amp; viral check
                                            </p>
                                          ) : (
                                            <p className="mt-1 text-[11px] text-slate-400 italic">
                                              Awaiting examination submission
                                            </p>
                                          )}
                                        </td>

                                        <td className="py-3 px-3.5">
                                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                            {ord.status.replace(/_/g, ' ')}
                                          </span>
                                          <div className="flex flex-wrap gap-1 mt-1.5">
                                            {ord.medicalCertUrl && (
                                              <a
                                                href={ord.medicalCertUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold hover:underline"
                                              >
                                                <FileText className="w-2.5 h-2.5" /> Health Cert ↗
                                              </a>
                                            )}
                                            {latestMed?.proofDocs?.length > 0 && (
                                              <span className="text-[10px] font-semibold text-slate-500">
                                                +{latestMed.proofDocs.length} lab/proof file{latestMed.proofDocs.length === 1 ? '' : 's'}
                                              </span>
                                            )}
                                          </div>
                                        </td>

                                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                                          <div className="flex items-center justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => openOverwriteMedicalModal(ord)}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition cursor-pointer"
                                              title="Admin Overwrite: Modify result, failure reason, doctor, or re-upload medical certificates"
                                            >
                                              <Edit2 className="w-3 h-3" />
                                              <span>Overwrite</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => toggleExpandOrder(ord.id)}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition cursor-pointer"
                                            >
                                              <span>{isExpanded ? 'Hide' : 'Full Data'}</span>
                                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                            </button>
                                          </div>
                                        </td>
                                      </tr>

                                      {/* Expanded Single-Order Complete Statement Row */}
                                      {isExpanded && (
                                        <tr className="bg-slate-50/90">
                                          <td colSpan={6} className="p-4 border-t border-slate-200">
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[11px]">
                                              {/* Column 1: Medical History & Reasons */}
                                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                                <div className="font-extrabold text-slate-900 flex items-center justify-between border-b border-slate-100 pb-1.5">
                                                  <span>Medical Check History ({ord.medicalRecords?.length || 0})</span>
                                                  <Link
                                                    href={`/admin/orders?q=${encodeURIComponent(ord.orderId)}`}
                                                    className="text-[10px] text-blue-600 hover:underline font-bold"
                                                  >
                                                    Open in Orders ↗
                                                  </Link>
                                                </div>
                                                {(!ord.medicalRecords || ord.medicalRecords.length === 0) ? (
                                                  <p className="text-slate-400 italic">No medical examination submitted yet.</p>
                                                ) : (
                                                  <div className="space-y-2">
                                                    {ord.medicalRecords.map((mr: any, mIdx: number) => (
                                                      <div key={mr.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                                                        <div className="flex items-center justify-between">
                                                          <span className={`font-bold text-[10px] px-1.5 py-0.5 rounded ${mr.result === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                                            Attempt #{ord.medicalRecords.length - mIdx}: {mr.result}
                                                          </span>
                                                          <span className="font-mono text-[10px] text-slate-400">
                                                            {new Date(mr.timestamp).toLocaleString('en-IN')}
                                                          </span>
                                                        </div>
                                                        {mr.reason && (
                                                          <p className="text-rose-700 font-semibold">Reason: {mr.reason}</p>
                                                        )}
                                                        {mr.proofDocs?.length > 0 && (
                                                          <div className="flex flex-wrap gap-1 pt-1">
                                                            {mr.proofDocs.map((url: string, pIdx: number) => (
                                                              <a
                                                                key={pIdx}
                                                                href={url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="text-[10px] text-blue-600 hover:underline bg-white border border-slate-200 px-1.5 py-0.5 rounded"
                                                              >
                                                                Proof {pIdx + 1} ↗
                                                              </a>
                                                            ))}
                                                          </div>
                                                        )}
                                                      </div>
                                                    ))}
                                                  </div>
                                                )}
                                              </div>

                                              {/* Column 2: Uploaded Order & Medical Documents */}
                                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                                <div className="font-extrabold text-slate-900 border-b border-slate-100 pb-1.5">
                                                  All Attached Order &amp; Pet Documents ({ord.documents?.length || 0})
                                                </div>
                                                {(!ord.documents || ord.documents.length === 0) ? (
                                                  <p className="text-slate-400 italic">No documents uploaded on this order.</p>
                                                ) : (
                                                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                                    {ord.documents.map((doc: any) => (
                                                      <div key={doc.id} className="flex items-center justify-between gap-2 p-1.5 rounded bg-slate-50 border border-slate-100">
                                                        <div className="min-w-0">
                                                          <div className="font-bold text-slate-800 truncate">{doc.fileName}</div>
                                                          <div className="text-[9px] text-slate-400">{doc.type} • {doc.visibility}</div>
                                                        </div>
                                                        <a
                                                          href={doc.fileUrl}
                                                          target="_blank"
                                                          rel="noreferrer"
                                                          className="text-[10px] font-bold text-blue-600 hover:underline shrink-0"
                                                        >
                                                          Open ↗
                                                        </a>
                                                      </div>
                                                    ))}
                                                  </div>
                                                )}
                                              </div>

                                              {/* Column 3: Order & Custody Summary */}
                                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
                                                <div className="font-extrabold text-slate-900 border-b border-slate-100 pb-1.5">
                                                  Custody &amp; Audit Details
                                                </div>
                                                <div className="flex justify-between">
                                                  <span className="text-slate-400">Customer Phone:</span>
                                                  <span className="font-mono font-semibold text-slate-800">{ord.customerContact}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                  <span className="text-slate-400">Microchip #:</span>
                                                  <span className="font-mono font-bold text-emerald-700">{ord.pet?.microchipNumber || 'N/A'}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                  <span className="text-slate-400">Pickup Check:</span>
                                                  <span className="font-bold text-slate-800">
                                                    {ord.inspections?.[0]?.result || 'Pending'}
                                                    {ord.inspections?.[0]?.timestamp ? ` (${new Date(ord.inspections[0].timestamp).toLocaleDateString('en-IN')})` : ''}
                                                  </span>
                                                </div>
                                                <div className="flex justify-between">
                                                  <span className="text-slate-400">Procurement Cost:</span>
                                                  <span className="font-mono font-bold text-slate-900">
                                                    {ord.procurementCost ? `₹${ord.procurementCost.toLocaleString('en-IN')}` : 'Unquoted'}
                                                  </span>
                                                </div>
                                                <div className="flex justify-between">
                                                  <span className="text-slate-400">Public Record:</span>
                                                  <Link
                                                    href={`/records/${ord.orderId}`}
                                                    target="_blank"
                                                    className="text-teal-700 font-bold hover:underline"
                                                  >
                                                    View /records/{ord.orderId} ↗
                                                  </Link>
                                                </div>
                                              </div>
                                            </div>
                                          </td>
                                        </tr>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: FAILED ORDERS & REASONS SPOTLIGHT */}
                  {stmtTab === 'FAILED_SPOTLIGHT' && (
                    <div className="space-y-3">
                      {statementData.failedOrders.length === 0 ? (
                        <div className="p-10 text-center rounded-2xl bg-emerald-50/50 border border-emerald-200 text-emerald-800">
                          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                          <p className="font-extrabold">Zero Failed Orders Recorded at This Clinic</p>
                          <p className="text-[11px] mt-1 text-emerald-700">
                            Every order medically evaluated here has passed or is currently pending check.
                          </p>
                        </div>
                      ) : (
                        statementData.failedOrders.map((fOrd) => (
                          <div
                            key={fOrd.id}
                            className="p-4 rounded-2xl bg-rose-50/50 border border-rose-200 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-black text-rose-900 bg-white border border-rose-200 px-2.5 py-0.5 rounded-lg">
                                  {fOrd.orderId}
                                </span>
                                <span className="font-bold text-slate-900">
                                  {fOrd.breedName} {fOrd.petId ? `• ${fOrd.petId}` : ''}
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                                  FAILED ({fOrd.currentStatus.replace(/_/g, ' ')})
                                </span>
                              </div>
                              <span className="text-[11px] font-mono text-rose-800 font-semibold">
                                Checked: {fOrd.checkedAt ? new Date(fOrd.checkedAt).toLocaleString('en-IN') : 'N/A'}
                              </span>
                            </div>

                            <div className="p-3 rounded-xl bg-white border border-rose-200 text-rose-950">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 block mb-0.5">
                                Documented Veterinary Failure Reason (Why Failed):
                              </span>
                              <p className="text-xs font-semibold">{fOrd.reason}</p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                              <div className="flex flex-wrap items-center gap-3">
                                <span>Customer: <strong>{fOrd.customerName}</strong></span>
                                <span>Breeder: <strong>{fOrd.vendorName || 'HQ'}</strong></span>
                                <span>Agent: <strong>{fOrd.agentName || 'N/A'}</strong></span>
                                <span>Doctor: <strong>{fOrd.doctorName || 'N/A'}</strong></span>
                              </div>

                              <div className="flex items-center gap-2">
                                {fOrd.proofDocs?.map((url: string, idx: number) => (
                                  <a
                                    key={idx}
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold text-[10px] hover:underline"
                                  >
                                    Failure Proof {idx + 1} ↗
                                  </a>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const fullOrder = statementData.orders.find((o) => o.id === fOrd.id);
                                    if (fullOrder) openOverwriteMedicalModal(fullOrder);
                                  }}
                                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-[10px] cursor-pointer"
                                >
                                  Overwrite / Correct Result
                                </button>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 3: CHRONOLOGICAL CHECK TIMELINE */}
                  {stmtTab === 'TIMELINE' && (
                    <div className="space-y-2.5">
                      {statementData.checkTimeline.length === 0 ? (
                        <div className="p-10 text-center rounded-2xl border border-dashed border-slate-200 text-slate-400">
                          No historical medical check logs recorded for this clinic yet.
                        </div>
                      ) : (
                        statementData.checkTimeline.map((evt) => (
                          <div
                            key={evt.recordId}
                            className="p-3.5 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${evt.result === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                  {evt.result}
                                </span>
                                <span className="font-mono font-bold text-slate-900">{evt.orderId}</span>
                                <span className="text-slate-600 font-semibold">{evt.breedName} {evt.petId ? `(${evt.petId})` : ''}</span>
                                <span className="text-slate-400">• Doctor: {evt.doctorName || 'Assigned Vet'}</span>
                              </div>
                              {evt.reason && (
                                <p className="text-[11px] font-semibold text-rose-700">
                                  Failure / Remarks: {evt.reason}
                                </p>
                              )}
                              <div className="text-[10px] text-slate-500">
                                Breeder: {evt.vendorName || 'HQ'} • Agent: {evt.agentName || 'N/A'} • Customer: {evt.customerName}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                                {new Date(evt.timestamp).toLocaleString('en-IN')}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Statement Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs shrink-0">
              <span className="text-slate-400 text-[11px]">
                All check logs, failure causes, and uploaded certificates are permanently audited.
              </span>
              <button
                type="button"
                onClick={() => setStatementClinic(null)}
                className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
              >
                Close Statement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          ADMIN OVERWRITE MEDICAL CHECK MODAL (INSIDE CLINIC STATEMENT)
         ===================================================================== */}
      {overwritingOrder && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn"
          onClick={() => setOverwritingOrder(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl shadow-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-amber-600" />
                  Admin Overwrite Medical Check — {overwritingOrder.orderId}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Modify wrong veterinary results, failure reasons, doctor names, or re-upload medical proof files.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverwritingOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {ovError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {ovError}
              </div>
            )}

            <form onSubmit={handleSubmitMedicalOverwrite} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Medical Check Verdict *
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOvResult('APPROVED');
                      setOvTargetOrderStatus('READY_FOR_DELIVERY');
                    }}
                    className={`p-3 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      ovResult === 'APPROVED'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>APPROVED (Passed)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOvResult('FAILED');
                      setOvTargetOrderStatus('MEDICAL_FAILED');
                    }}
                    className={`p-3 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      ovResult === 'FAILED'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    <span>FAILED</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Examining Veterinarian
                  </label>
                  <input
                    type="text"
                    value={ovDoctorName}
                    onChange={(e) => setOvDoctorName(e.target.value)}
                    placeholder="e.g. Dr. Aditi Mukherjee"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Sync Order Status To
                  </label>
                  <select
                    value={ovTargetOrderStatus}
                    onChange={(e) => setOvTargetOrderStatus(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-semibold text-slate-800"
                  >
                    <option value="">Keep Current Status ({overwritingOrder.status})</option>
                    <option value="MEDICAL_CHECK">MEDICAL_CHECK</option>
                    <option value="MEDICAL_APPROVED">MEDICAL_APPROVED</option>
                    <option value="READY_FOR_DELIVERY">READY_FOR_DELIVERY</option>
                    <option value="MEDICAL_FAILED">MEDICAL_FAILED</option>
                    <option value="DELIVERY_COMPLETED">DELIVERY_COMPLETED</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  {ovResult === 'FAILED' ? 'Failure Reason (Mandatory) *' : 'Clinical Remarks / Notes'}
                </label>
                <textarea
                  rows={2}
                  required={ovResult === 'FAILED'}
                  value={ovReason}
                  onChange={(e) => setOvReason(e.target.value)}
                  placeholder="Enter exact clinical finding or reason for medical verdict..."
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white text-slate-800"
                />
              </div>

              <FileUploadField
                label="Signed Vet Health Fitness Certificate (Primary)"
                badge="Optional / Replace"
                required={false}
                value={ovHealthCertUrl}
                onChange={(url) => setOvHealthCertUrl(url)}
                folder="medical/certificates"
              />

              <MultiDocumentUpload
                label="Additional Lab / Parvo / Medical Proof Files"
                documents={ovProofDocs}
                onChange={setOvProofDocs}
                folder="medical/proofs"
                categories={['Diagnostic / Lab Report', 'Health Certificate', 'Vaccination Proof', 'Failure Evidence']}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setOverwritingOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={ovSubmitting}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {ovSubmitting ? 'Overwriting...' : 'Overwrite & Re-Submit Check'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingClinic && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn"
          onClick={() => setDeletingClinic(null)}
        >
          <div
            className="card-clean max-w-sm w-full p-6 shadow-2xl space-y-4 rounded-3xl bg-white border border-slate-200 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Delete Clinic Preset</h3>
                <p className="text-xs text-slate-400">This action will remove the clinic from presets.</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete <strong>{deletingClinic.name}</strong>? Any existing orders will retain their historic text record.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingClinic(null)}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteClinic}
                disabled={deleteSubmitting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer"
              >
                {deleteSubmitting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminClinicsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin" />
        </div>
      }
    >
      <AdminClinicsContent />
    </Suspense>
  );
}
