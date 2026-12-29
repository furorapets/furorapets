'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldAlert,
  Truck,
  Store,
  X,
  ChevronDown,
  CheckCircle2,
  Sparkles,
  Plus,
  Search,
  Filter,
  RefreshCw,
  PackageCheck,
  User,
  Phone,
  MapPin,
  Clock,
  ArrowUpDown,
  ArrowUpRight,
  Layers,
  ExternalLink,
  ShoppingBag,
  ArrowRight,
  Info,
  QrCode,
  Stethoscope,
  AlertCircle,
  AlertTriangle,
  Eye,
  FileText,
  Printer,
  Mail,
  RotateCcw,
  Check,
  DollarSign,
  CreditCard,
  Building2,
  Copy,
  ShieldCheck,
  Edit2,
  Trash2,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import PetPicker from '@/components/PetPicker';
import VendorPicker from '@/components/VendorPicker';
import AgentPicker from '@/components/AgentPicker';
import { useBodyScrollLock } from '@/hooks/use-scroll-lock';
import AdminOrderOverwriteModal from '@/components/admin/AdminOrderOverwriteModal';
import AdminOrderResolveModal from '@/components/admin/AdminOrderResolveModal';
import DeliveryAgentStatementModal from '@/components/admin/DeliveryAgentStatementModal';
import TwoStepDeleteModal from '@/components/admin/TwoStepDeleteModal';
import RowActionMenu from '@/components/ui/RowActionMenu';
import OrderDossierFullDetails, {
  DOC_CATEGORY_META,
  type DocCategoryKey,
} from '@/components/admin/OrderDossierFullDetails';
import PetSexBadge from '@/components/ui/PetSexBadge';
import { hasSexMismatch, normalizePetSex } from '@/lib/pet-sex';
import {
  type StageBucket,
  PICKED_UP_STATUSES,
  getOrderStageBucket,
  getOrderStatusMeta,
  isActiveOrder,
  isReadyForAgentDispatch,
} from '@/lib/order-stages';

type PickupState = 'PENDING' | 'PICKED_UP' | 'FAILED';

const VALID_STAGE_PARAMS = new Set<StageBucket>([
  'ACTIVE',
  'AWAITING_PICKUP',
  'AT_CLINIC',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'NEEDS_ATTENTION',
]);

function getOrderPickupInfo(order: any): { state: PickupState; timestamp: string | null } {
  const inspections = Array.isArray(order?.inspections) ? order.inspections : [];
  const forCurrentPet = order?.petId
    ? inspections.filter((ins: any) => ins?.petId === order.petId)
    : [];
  const pool = forCurrentPet.length > 0 ? forCurrentPet : inspections;
  const latest = pool[0];
  const latestAccept =
    forCurrentPet.find((ins: any) => ins?.result === 'ACCEPT') ||
    inspections.find((ins: any) => ins?.result === 'ACCEPT');
  const latestReject =
    forCurrentPet.find((ins: any) => ins?.result === 'REJECT') ||
    inspections.find((ins: any) => ins?.result === 'REJECT');

  if (order?.status === 'INSPECTION_FAILED') {
    return { state: 'FAILED', timestamp: latestReject?.timestamp || latest?.timestamp || null };
  }
  if (PICKED_UP_STATUSES.has(order?.status)) {
    return { state: 'PICKED_UP', timestamp: latestAccept?.timestamp || null };
  }
  if (latest?.result === 'ACCEPT') {
    return { state: 'PICKED_UP', timestamp: latest.timestamp || null };
  }
  if (latest?.result === 'REJECT') {
    return { state: 'FAILED', timestamp: latest.timestamp || null };
  }
  return { state: 'PENDING', timestamp: null };
}

function formatPickupTimeIst(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const dtKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(dt);
  const timeStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(dt)
    .toUpperCase();
  if (dtKey === todayKey) return timeStr;
  const dateStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(dt);
  return `${dateStr} · ${timeStr}`;
}

function formatSexText(value?: string | null, emptyLabel = 'Any sex'): string {
  const normalized = normalizePetSex(value);
  if (normalized === 'MALE') return 'Male';
  if (normalized === 'FEMALE') return 'Female';
  return emptyLabel;
}

const LAZY_BATCH_SIZE = 15;

function OrdersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryParam = searchParams.get('q') || '';
  const vendorParam = searchParams.get('vendor') || '';
  const agentParam = searchParams.get('agent') || '';
  const stageParam = (searchParams.get('stage') || '').toUpperCase() as StageBucket;
  const statusParam = searchParams.get('status') || '';
  const dispatchParam = (searchParams.get('dispatch') || '').toUpperCase();

  const { currentUser } = useSession();
  const [orders, setOrders] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState(queryParam || agentParam);
  const [stageFilter, setStageFilter] = useState<StageBucket>(
    VALID_STAGE_PARAMS.has(stageParam) ? stageParam : 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState(statusParam || 'ALL');
  const [pickupFilter, setPickupFilter] = useState<'ALL' | PickupState>('ALL');
  const [vendorFilter, setVendorFilter] = useState(vendorParam || 'ALL');
  const [dispatchOnly, setDispatchOnly] = useState(dispatchParam === 'READY');

  // Lazy Loading State (only limits rendered rows — search & filters always run over all orders)
  const [visibleCount, setVisibleCount] = useState(LAZY_BATCH_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Assign Vendor Modal
  const [assigningVendorOrder, setAssigningVendorOrder] = useState<any | null>(null);
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [availableVendors, setAvailableVendors] = useState<any[]>([]);

  // Assign Agent Modal (Unified Delivery Agent + Clinic Preset Dispatch)
  const [assigningAgentOrder, setAssigningAgentOrder] = useState<any | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [agentModalClinicId, setAgentModalClinicId] = useState('');
  const [agentAssignSubmitting, setAgentAssignSubmitting] = useState(false);
  const [agentAssignError, setAgentAssignError] = useState('');
  const [availableAgents, setAvailableAgents] = useState<any[]>([]);
  const [inspectingAgent, setInspectingAgent] = useState<{ id: string; name?: string } | null>(null);

  // Assign / Edit Vet Clinic Modal
  const [assigningClinicOrder, setAssigningClinicOrder] = useState<any | null>(null);
  const [availableClinics, setAvailableClinics] = useState<any[]>([]);
  const [selectedClinicPresetId, setSelectedClinicPresetId] = useState('');
  const [clinicNameInput, setClinicNameInput] = useState('');
  const [doctorNameInput, setDoctorNameInput] = useState('');
  const [clinicAddressInput, setClinicAddressInput] = useState('');
  const [clinicMapUrlInput, setClinicMapUrlInput] = useState('');
  const [clinicSubmitting, setClinicSubmitting] = useState(false);
  const [clinicError, setClinicError] = useState('');

  // Complete Order Dossier Inspection Modal & Recovery Modal
  const [inspectingOrderDossier, setInspectingOrderDossier] = useState<any | null>(null);
  const [fullDossierData, setFullDossierData] = useState<any | null>(null);
  const [fullDossierLoading, setFullDossierLoading] = useState(false);
  const [resolvingOrder, setResolvingOrder] = useState<any | null>(null);
  const [overwritingOrderId, setOverwritingOrderId] = useState<string | null>(null);

  // Synchronized Multi-Stage / Full Revert Modal
  const [revertingOrder, setRevertingOrder] = useState<any | null>(null);
  const [revertTarget, setRevertTarget] = useState<'ORDER_RECEIVED' | 'VENDOR_ASSIGNED' | 'PET_ASSIGNED'>('ORDER_RECEIVED');
  const [revertReason, setRevertReason] = useState('');
  const [revertSubmitting, setRevertSubmitting] = useState(false);

  // Breeder quote input & dossier bank-copy state (payout settlement lives in Breeders & Sellers)
  const [quotedPriceInput, setQuotedPriceInput] = useState<string>('');
  const [copiedBankField, setCopiedBankField] = useState<string | null>(null);

  const handleCopyBankDetail = (text: string, fieldKey: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedBankField(fieldKey);
    setTimeout(() => setCopiedBankField(null), 2500);
  };
  const [createVendorId, setCreateVendorId] = useState('');
  const [createProcurementCost, setCreateProcurementCost] = useState('');

  // Allocate Pet Modal (Direct End-to-End Link)
  const [allocatingOrder, setAllocatingOrder] = useState<any | null>(null);
  const [availablePetsForAllocation, setAvailablePetsForAllocation] = useState<any[]>([]);
  const [selectedPetToAllocate, setSelectedPetToAllocate] = useState('');
  const [allocateQuotedPrice, setAllocateQuotedPrice] = useState('');
  const [loadingAvailablePets, setLoadingAvailablePets] = useState(false);
  const [allocateSubmitting, setAllocateSubmitting] = useState(false);
  const [allocateError, setAllocateError] = useState('');

  // Standalone Admin Quote / Edit Breeder Price Modal
  const [quotingOrder, setQuotingOrder] = useState<any | null>(null);
  const [quoteModalInput, setQuoteModalInput] = useState('');
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  // Create Order Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createCatId, setCreateCatId] = useState('');
  const [createBreedId, setCreateBreedId] = useState('');
  const [availableBreeds, setAvailableBreeds] = useState<any[]>([]);
  const [createAvailablePets, setCreateAvailablePets] = useState<any[]>([]);
  const [createSelectedPetId, setCreateSelectedPetId] = useState('');
  const [createCustomerName, setCreateCustomerName] = useState('');
  const [createCustomerContact, setCreateCustomerContact] = useState('');
  const [createCustomerEmail, setCreateCustomerEmail] = useState('');
  const [createDeliveryAddress, setCreateDeliveryAddress] = useState('');
  const [createPackage, setCreatePackage] = useState('Standard Pet Delivery Package');
  const [createPaymentStatus, setCreatePaymentStatus] = useState<'PAID' | 'PENDING'>('PAID');
  const [createTotalAmount, setCreateTotalAmount] = useState('');
  const [createAdvancePaid, setCreateAdvancePaid] = useState('');
  const [createPaymentMode, setCreatePaymentMode] = useState('ADVANCE_COD');
  const [createVetClinicName, setCreateVetClinicName] = useState('');
  const [createVetDoctorName, setCreateVetDoctorName] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');

  // Lock background scrolling whenever any modal popup is open
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<any | null>(null);
  const [deleteOrderSubmitting, setDeleteOrderSubmitting] = useState(false);
  const [deleteOrderError, setDeleteOrderError] = useState('');
  const [deleteOrderNotice, setDeleteOrderNotice] = useState('');

  // Print Reports & Selective Document Export Modal
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printScope, setPrintScope] = useState<'completed' | 'all' | 'active' | 'failed'>('completed');
  const [printMonth, setPrintMonth] = useState('');
  const [printDocs, setPrintDocs] = useState<DocCategoryKey[]>(() => DOC_CATEGORY_META.map((c) => c.key));
  const [printIncludeSummary, setPrintIncludeSummary] = useState(true);
  const [printFullSizeDocs, setPrintFullSizeDocs] = useState(true);
  const [printIncludeAudit, setPrintIncludeAudit] = useState(true);

  const printAvailableMonths = useMemo(() => {
    const months = new Set<string>();
    orders.forEach((o) => {
      const ref =
        printScope === 'completed'
          ? o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt
          : o.createdAt;
      if (!ref) return;
      const dt = new Date(ref);
      if (Number.isNaN(dt.getTime())) return;
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      })
        .format(dt)
        .slice(0, 7);
      if (key) months.add(key);
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [orders, printScope]);

  const printMatchingCount = useMemo(() => {
    return orders.filter((o) => {
      const matchScope =
        printScope === 'all'
          ? true
          : printScope === 'completed'
          ? o.status === 'DELIVERY_COMPLETED'
          : printScope === 'failed'
          ? ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED', 'CANCELLED_REFUNDED'].includes(o.status)
          : !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED', 'MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(o.status);
      if (!matchScope) return false;
      if (!printMonth) return true;
      const ref =
        printScope === 'completed'
          ? o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt
          : o.createdAt;
      if (!ref) return false;
      const dt = new Date(ref);
      if (Number.isNaN(dt.getTime())) return false;
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      })
        .format(dt)
        .slice(0, 7);
      return key === printMonth;
    }).length;
  }, [orders, printScope, printMonth]);

  const buildPrintUrl = () => {
    const p = new URLSearchParams();
    p.set('scope', printScope);
    if (printMonth) p.set('month', printMonth);
    if (printDocs.length === 0) p.set('docs', 'none');
    else if (printDocs.length < DOC_CATEGORY_META.length) p.set('docs', printDocs.join(','));
    if (!printIncludeSummary) p.set('summary', '0');
    if (!printFullSizeDocs) p.set('fullDocs', '0');
    if (!printIncludeAudit) p.set('audit', '0');
    return `/admin/orders/print?${p.toString()}`;
  };

  useBodyScrollLock(
    Boolean(
      allocatingOrder ||
        isCreateModalOpen ||
        assigningVendorOrder ||
        assigningAgentOrder ||
        assigningClinicOrder ||
        inspectingOrderDossier ||
        overwritingOrderId ||
        resolvingOrder ||
        revertingOrder ||
        inspectingAgent ||
        deletingOrder ||
        quotingOrder ||
        isPrintModalOpen
    )
  );

  const loadData = async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    } else {
      setIsRefreshing(true);
    }
    try {
      const ordersPromise = fetch('/api/orders')
        .then((res) => res.json())
        .then((ordersData) => {
          if (ordersData.success) {
            setOrders(ordersData.data);
          }
        })
        .catch((e) => console.error(e))
        .finally(() => {
          if (isInitial) setLoading(false);
        });

      const metaPromise = Promise.all([
        fetch('/api/categories?compact=true'),
        fetch('/api/users?role=DELIVERY_AGENT&minimal=true'),
        fetch('/api/vendors?minimal=true'),
        fetch('/api/clinics?minimal=true'),
      ])
        .then(async ([catRes, agentsRes, vendorsRes, clinicsRes]) => {
          const [catData, agentsData, vendorsData, clinicsData] = await Promise.all([
            catRes.json(),
            agentsRes.json(),
            vendorsRes.json(),
            clinicsRes.json(),
          ]);

          if (clinicsData.success && clinicsData.data) {
            setAvailableClinics(clinicsData.data);
          }

          if (agentsData.success && agentsData.data) {
            setAvailableAgents(agentsData.data);
            if (agentsData.data.length > 0) {
              setSelectedAgentId(agentsData.data[0].id);
            }
          }

          if (vendorsData.success && vendorsData.data) {
            setAvailableVendors(vendorsData.data);
            const firstAssignable = vendorsData.data.find(
              (v: any) => v.onboardingStatus === 'APPROVED' && !v.compliance?.hasExpiredCert
            );
            if (firstAssignable) {
              setSelectedVendorId(firstAssignable.id);
            } else {
              setSelectedVendorId('');
            }
          }

          if (catData.success && catData.data) {
            setCategories(catData.data);
            if (catData.data.length > 0 && !createCatId) {
              const firstCat = catData.data[0];
              setCreateCatId(firstCat.id);
              const activeB = firstCat.breeds?.filter((b: any) => b.active) || [];
              setAvailableBreeds(activeB);
              if (activeB.length > 0) {
                setCreateBreedId(activeB[0].id);
                fetchAvailablePetsForCreate(activeB[0].id);
              }
            }
          }
        })
        .catch((e) => console.error(e));

      await Promise.all([ordersPromise, metaPromise]);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData(true);
  }, []);

  // Update filters if URL parameters change
  useEffect(() => {
    if (queryParam) setSearchQuery(queryParam);
    if (agentParam) setSearchQuery(agentParam);
    if (vendorParam) setVendorFilter(vendorParam);
    if (VALID_STAGE_PARAMS.has(stageParam)) setStageFilter(stageParam);
    if (statusParam) setStatusFilter(statusParam);
    if (dispatchParam === 'READY') setDispatchOnly(true);
  }, [queryParam, agentParam, vendorParam, stageParam, statusParam, dispatchParam]);

  const fetchAvailablePetsForCreate = async (breedId: string) => {
    if (!breedId) {
      setCreateAvailablePets([]);
      setCreateSelectedPetId('');
      return;
    }
    try {
      const res = await fetch(`/api/pets?breedId=${breedId}&status=AVAILABLE`);
      const data = await res.json();
      if (data.success) {
        setCreateAvailablePets(data.data || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCategorySelectChange = (catId: string) => {
    setCreateCatId(catId);
    const cat = categories.find((c) => c.id === catId);
    const activeB = cat?.breeds?.filter((b: any) => b.active) || [];
    setAvailableBreeds(activeB);
    if (activeB.length > 0) {
      setCreateBreedId(activeB[0].id);
      fetchAvailablePetsForCreate(activeB[0].id);
    } else {
      setCreateBreedId('');
      setCreateAvailablePets([]);
      setCreateSelectedPetId('');
    }
  };

  const handleBreedSelectChange = (breedId: string) => {
    setCreateBreedId(breedId);
    setCreateSelectedPetId('');
    fetchAvailablePetsForCreate(breedId);
  };

  const openCreateModal = () => {
    if (categories.length > 0) {
      const firstCat = categories[0];
      setCreateCatId(firstCat.id);
      const activeB = firstCat.breeds?.filter((b: any) => b.active) || [];
      setAvailableBreeds(activeB);
      if (activeB.length > 0) {
        setCreateBreedId(activeB[0].id);
        fetchAvailablePetsForCreate(activeB[0].id);
      } else {
        setCreateBreedId('');
        setCreateAvailablePets([]);
      }
    }
    setCreateSelectedPetId('');
    setCreateCustomerName('');
    setCreateCustomerContact('');
    setCreateCustomerEmail('');
    setCreateDeliveryAddress('');
    setCreatePackage('Furora Certified Kennel Delivery Package');
    setCreatePaymentStatus('PAID');
    setCreateTotalAmount('');
    setCreateAdvancePaid('');
    setCreatePaymentMode('ADVANCE_COD');
    setCreateVetClinicName('');
    setCreateVetDoctorName('');
    setCreateError('');
    setIsCreateModalOpen(true);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createCatId || !createBreedId || !createCustomerName || !createCustomerContact || !createDeliveryAddress) {
      setCreateError('Please fill in all mandatory fields.');
      return;
    }

    setCreateSubmitting(true);
    setCreateError('');

    try {
      const payload: any = {
        categoryId: createCatId,
        breedId: createBreedId,
        customerName: createCustomerName,
        customerContact: createCustomerContact,
        ...(createCustomerEmail.trim() ? { customerEmail: createCustomerEmail.trim() } : {}),
        ...(createTotalAmount !== '' && Number(createTotalAmount) >= 0 ? { totalAmount: Number(createTotalAmount) } : {}),
        ...(createAdvancePaid !== '' && Number(createAdvancePaid) >= 0 ? { advancePaid: Number(createAdvancePaid) } : {}),
        paymentMode: createPaymentMode,
        deliveryAddress: createDeliveryAddress,
        productOrPackage: createPackage,
        paymentStatus: createPaymentStatus,
      };

      if (createSelectedPetId) {
        payload.petId = createSelectedPetId;
        const selectedStockPet = createAvailablePets.find((p) => p.id === createSelectedPetId);
        if (selectedStockPet?.vendorId && createProcurementCost.trim() !== '') {
          payload.procurementCost = Number(createProcurementCost);
        }
      }
      if (createVetClinicName.trim()) {
        payload.vetClinicName = createVetClinicName.trim();
      }
      if (createVetDoctorName.trim()) {
        payload.vetDoctorName = createVetDoctorName.trim();
      }

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create order');

      // Persist vet clinic and doctor details via PUT to ensure physical checkpoint 2 data is locked
      if (data.data?.id && (createVetClinicName.trim() || createVetDoctorName.trim())) {
        await fetch(`/api/orders/${data.data.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            vetClinicName: createVetClinicName.trim(),
            vetDoctorName: createVetDoctorName.trim(),
          }),
        });
      }

      setIsCreateModalOpen(false);
      setCreateProcurementCost('');
      await loadData();
    } catch (err: any) {
      setCreateError(err.message);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const openClinicModal = (order: any) => {
    setAssigningClinicOrder(order);
    setSelectedClinicPresetId(order.clinicId || '');
    setClinicNameInput(order.vetClinicName || '');
    setDoctorNameInput(order.vetDoctorName || '');
    setClinicAddressInput(order.clinicAddress || '');
    setClinicMapUrlInput(order.clinicMapUrl || '');
    setClinicError('');
  };

  const handleSelectClinicPreset = (presetId: string) => {
    setSelectedClinicPresetId(presetId);
    if (!presetId) return;
    const found = availableClinics.find((c) => c.id === presetId);
    if (found) {
      setClinicNameInput(found.name);
      setDoctorNameInput(found.doctorName || '');
      setClinicAddressInput(found.address || '');
      setClinicMapUrlInput(found.googleMapsUrl || '');
    }
  };

  const handleAssignClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningClinicOrder) return;

    setClinicSubmitting(true);
    setClinicError('');

    try {
      const res = await fetch(`/api/orders/${assigningClinicOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicId: selectedClinicPresetId || null,
          vetClinicName: clinicNameInput.trim(),
          vetDoctorName: doctorNameInput.trim() || null,
          clinicAddress: clinicAddressInput.trim() || null,
          clinicMapUrl: clinicMapUrlInput.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update vet clinic details');

      setAssigningClinicOrder(null);
      await loadData();
    } catch (err: any) {
      setClinicError(err.message);
    } finally {
      setClinicSubmitting(false);
    }
  };

  const handleRevertAssignment = async (e?: React.FormEvent, targetOrder?: any, targetStage?: 'ORDER_RECEIVED' | 'VENDOR_ASSIGNED' | 'PET_ASSIGNED') => {
    if (e) e.preventDefault();
    const orderObj = targetOrder || revertingOrder;
    if (!orderObj) return;
    const chosenTarget = targetStage || revertTarget;

    setRevertSubmitting(true);
    try {
      const res = await fetch(`/api/orders/${orderObj.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REVERT_STAGE',
          revertTarget: chosenTarget,
          reason: revertReason.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to revert order');
      }
      setRevertingOrder(null);
      setRevertReason('');
      setInspectingOrderDossier(null);
      await loadData(false);
    } catch (err: any) {
      alert(err.message || 'Failed to revert order');
    } finally {
      setRevertSubmitting(false);
    }
  };

  const openAllocateModal = async (order: any) => {
    setAllocatingOrder(order);
    setSelectedPetToAllocate('');
    setAllocateQuotedPrice(order.procurementCost ? String(order.procurementCost) : '');
    setAllocateError('');
    setLoadingAvailablePets(true);

    try {
      const res = await fetch(`/api/pets?breedId=${order.breedId}&status=AVAILABLE`);
      const data = await res.json();
      if (data.success) {
        setAvailablePetsForAllocation(data.data || []);
        if (data.data && data.data.length > 0) {
          setSelectedPetToAllocate(data.data[0].id);
        }
      }
    } catch (e) {
      console.error(e);
      setAllocateError('Failed to load available pets for this breed.');
    } finally {
      setLoadingAvailablePets(false);
    }
  };

  const handleAllocatePet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocatingOrder || !selectedPetToAllocate) return;

    setAllocateSubmitting(true);
    setAllocateError('');

    try {
      const selectedPet = availablePetsForAllocation.find((p) => p.id === selectedPetToAllocate);
      const isVendorPet = Boolean(selectedPet?.vendorId || allocatingOrder?.vendorId);
      const parsedQuote =
        isVendorPet && allocateQuotedPrice.trim() !== '' ? Number(allocateQuotedPrice) : undefined;
      if (parsedQuote !== undefined && (!Number.isFinite(parsedQuote) || parsedQuote < 0)) {
        throw new Error('Please enter a valid non-negative quote amount.');
      }

      const res = await fetch(`/api/orders/${allocatingOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: selectedPetToAllocate,
          ...(parsedQuote !== undefined ? { procurementCost: parsedQuote } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to allocate pet to order');

      setAllocatingOrder(null);
      setAllocateQuotedPrice('');
      await loadData();
    } catch (err: any) {
      setAllocateError(err.message);
    } finally {
      setAllocateSubmitting(false);
    }
  };

  const openQuoteModal = (order: any) => {
    setQuotingOrder(order);
    setQuoteModalInput(
      order.procurementCost !== null && order.procurementCost !== undefined
        ? String(order.procurementCost)
        : ''
    );
    setQuoteError('');
  };

  const handleSaveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotingOrder) return;
    setQuoteSubmitting(true);
    setQuoteError('');
    try {
      const trimmed = quoteModalInput.trim();
      const value = trimmed === '' ? null : Number(trimmed);
      if (value !== null && (!Number.isFinite(value) || value < 0)) {
        throw new Error('Please enter a valid non-negative quote amount.');
      }
      const res = await fetch(`/api/orders/${quotingOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ procurementCost: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save breeder price quote');

      if (inspectingOrderDossier?.id === quotingOrder.id && data.data) {
        setInspectingOrderDossier(data.data);
      }
      setQuotingOrder(null);
      setQuoteModalInput('');
      await loadData();
    } catch (err: any) {
      setQuoteError(err.message || 'Could not update quote.');
    } finally {
      setQuoteSubmitting(false);
    }
  };

  const handleAssignVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningVendorOrder) return;
    if (!selectedVendorId) {
      alert('Please select an active, unexpired Breeder / Seller before dispatching.');
      return;
    }
    const chosenVendor = availableVendors.find((v) => v.id === selectedVendorId);
    if (chosenVendor?.compliance?.hasExpiredCert) {
      alert(`Cannot assign to "${chosenVendor.name}" because their compliance certificate has expired. Please select a verified breeder or renew their certificate first.`);
      return;
    }

    try {
      const res = await fetch(`/api/orders/${assigningVendorOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorId: selectedVendorId,
          procurementCost: quotedPriceInput ? Number(quotedPriceInput) : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setAssigningVendorOrder(null);
      setQuotedPriceInput('');
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const openAssignAgentModal = (order: any) => {
    setAssigningAgentOrder(order);
    setSelectedAgentId(order?.agentId || availableAgents[0]?.id || '');
    setAgentModalClinicId(order?.clinicId || '');
    setAgentAssignError('');
  };

  const handleAssignAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningAgentOrder) return;
    if (!selectedAgentId) {
      setAgentAssignError('Please select a Delivery Agent before dispatching.');
      return;
    }

    setAgentAssignSubmitting(true);
    setAgentAssignError('');
    try {
      const payload: any = {
        agentId: selectedAgentId,
      };
      if (agentModalClinicId) {
        payload.clinicId = agentModalClinicId;
      }

      const res = await fetch(`/api/orders/${assigningAgentOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to assign delivery agent');

      setAssigningAgentOrder(null);
      await loadData();
    } catch (err: any) {
      setAgentAssignError(err.message || 'Failed to assign delivery agent');
    } finally {
      setAgentAssignSubmitting(false);
    }
  };

  const getOrderStatusBadge = (status: string, order?: any) => {
    const cfg = getOrderStatusMeta(status, order);
    return (
      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight border max-w-full truncate ${cfg.bg} ${cfg.text}`} title={cfg.label}>
        {cfg.label}
      </span>
    );
  };

  // Clickable Operational Stage Summary Counts
  const stageCounts = useMemo(() => {
    const counts = {
      AWAITING_PICKUP: 0,
      AT_CLINIC: 0,
      OUT_FOR_DELIVERY: 0,
      DELIVERED: 0,
      NEEDS_ATTENTION: 0,
    };
    orders.forEach((o) => {
      const bucket = getOrderStageBucket(o.status);
      if (bucket) counts[bucket] += 1;
    });
    return counts;
  }, [orders]);

  // Filtered orders calculation
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (dispatchOnly && !isReadyForAgentDispatch(o)) return false;
      if (stageFilter === 'ACTIVE' && !isActiveOrder(o.status)) return false;
      if (stageFilter !== 'ALL' && stageFilter !== 'ACTIVE' && getOrderStageBucket(o.status) !== stageFilter) return false;
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (pickupFilter !== 'ALL' && getOrderPickupInfo(o).state !== pickupFilter) return false;
      if (vendorFilter === 'UNASSIGNED' && o.vendorId) return false;
      if (vendorFilter !== 'ALL' && vendorFilter !== 'UNASSIGNED' && o.vendorId !== vendorFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qDigits = q.replace(/\D/g, '');
        const custContact = String(o.customerContact || o.customer?.phone || '').toLowerCase();
        const custDigits = custContact.replace(/\D/g, '');
        const matchId = o.orderId?.toLowerCase().includes(q);
        const matchCustomer =
          o.customerName?.toLowerCase().includes(q) ||
          o.customer?.name?.toLowerCase().includes(q) ||
          o.customerEmail?.toLowerCase().includes(q) ||
          o.customer?.email?.toLowerCase().includes(q) ||
          o.customerId?.toLowerCase().includes(q) ||
          o.deliveryAddress?.toLowerCase().includes(q) ||
          custContact.includes(q) ||
          (qDigits.length >= 3 && custDigits.includes(qDigits));
        const matchBreed = o.breed?.name?.toLowerCase().includes(q);
        const matchCategory = o.category?.name?.toLowerCase().includes(q);
        const matchVendor =
          o.vendor?.name?.toLowerCase().includes(q) ||
          o.vendor?.phone?.toLowerCase().includes(q) ||
          o.vendorId?.toLowerCase().includes(q);
        const matchPet = o.pet?.petId?.toLowerCase().includes(q);
        const matchAgent =
          o.agent?.name?.toLowerCase().includes(q) ||
          o.agent?.phone?.toLowerCase().includes(q) ||
          o.agentId?.toLowerCase().includes(q);
        const matchVet = o.vetClinicName?.toLowerCase().includes(q) || o.vetDoctorName?.toLowerCase().includes(q);
        return matchId || matchCustomer || matchBreed || matchCategory || matchVendor || matchPet || matchAgent || matchVet;
      }

      return true;
    });
  }, [orders, dispatchOnly, stageFilter, statusFilter, pickupFilter, vendorFilter, searchQuery]);

  // Load complete admin dossier (all user, breeder, agent, clinic & order documents) when modal opens
  useEffect(() => {
    if (!inspectingOrderDossier?.id) {
      setFullDossierData(null);
      setFullDossierLoading(false);
      return;
    }
    let cancelled = false;
    setFullDossierLoading(true);
    fetch(`/api/admin/orders-dossier?id=${encodeURIComponent(inspectingOrderDossier.id)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled && j?.success && Array.isArray(j.data) && j.data[0]) {
          setFullDossierData(j.data[0]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFullDossierLoading(false);
      });
    return () => { cancelled = true; };
  }, [inspectingOrderDossier?.id]);

  // Reset lazy-load window when any filter or search changes (search always matches full orders list)
  useEffect(() => {
    setVisibleCount(LAZY_BATCH_SIZE);
  }, [dispatchOnly, stageFilter, statusFilter, pickupFilter, vendorFilter, searchQuery]);

  const displayedOrders = useMemo(() => {
    return filteredOrders.slice(0, visibleCount);
  }, [filteredOrders, visibleCount]);

  // Automatically reveal next batch as the user scrolls near the bottom
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || visibleCount >= filteredOrders.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + LAZY_BATCH_SIZE, filteredOrders.length));
        }
      },
      { threshold: 0.1, rootMargin: '250px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, filteredOrders.length, loading]);

  const hasActiveFilters =
    dispatchOnly ||
    stageFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    pickupFilter !== 'ALL' ||
    vendorFilter !== 'ALL' ||
    Boolean(searchQuery.trim());

  const resetAllFilters = () => {
    setDispatchOnly(false);
    setStageFilter('ALL');
    setStatusFilter('ALL');
    setPickupFilter('ALL');
    setVendorFilter('ALL');
    setSearchQuery('');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  if (currentUser && currentUser.role !== 'ADMIN') {
    return (
      <div className="card-clean p-8 text-center max-w-lg mx-auto mt-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-500 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Admin Only Access</h2>
          <p className="text-xs text-slate-500 mt-1">
            Only Administrators can assign vendor kennels and dispatch ops agents.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex items-center px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-md hover:bg-slate-800 transition"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4 pb-16">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Orders &amp; Dispatch
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track pickups, clinic visits, and deliveries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPrintModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
            title="Print completed, monthly, or custom order dossiers and documents"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Print Reports</span>
          </button>
          <button
            type="button"
            onClick={() => loadData(false)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
            title="Refresh orders list"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white rounded-md text-xs font-semibold hover:bg-slate-800 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Create Order
          </button>
        </div>
      </div>

      {/* 5 Clickable Operational Stage Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {(
          [
            {
              key: 'AWAITING_PICKUP' as const,
              label: 'Awaiting Pickup',
              count: stageCounts.AWAITING_PICKUP,
              icon: Clock,
              iconBox: 'bg-amber-50 border-amber-200/70 text-amber-700',
            },
            {
              key: 'AT_CLINIC' as const,
              label: 'At Clinic',
              count: stageCounts.AT_CLINIC,
              icon: Stethoscope,
              iconBox: 'bg-blue-50 border-blue-200/70 text-blue-700',
            },
            {
              key: 'OUT_FOR_DELIVERY' as const,
              label: 'Out for Delivery',
              count: stageCounts.OUT_FOR_DELIVERY,
              icon: Truck,
              iconBox: 'bg-blue-50 border-blue-200/70 text-blue-700',
            },
            {
              key: 'DELIVERED' as const,
              label: 'Delivered',
              count: stageCounts.DELIVERED,
              icon: CheckCircle2,
              iconBox: 'bg-emerald-50 border-emerald-200/70 text-emerald-700',
            },
            {
              key: 'NEEDS_ATTENTION' as const,
              label: 'Needs Attention',
              count: stageCounts.NEEDS_ATTENTION,
              icon: AlertTriangle,
              iconBox: 'bg-rose-50 border-rose-200/70 text-rose-700',
            },
          ]
        ).map((card) => {
          const Icon = card.icon;
          const isActive = stageFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setStageFilter((prev) => (prev === card.key ? 'ALL' : card.key));
                setStatusFilter('ALL');
              }}
              aria-pressed={isActive}
              className={`group text-left p-3 rounded-md border transition cursor-pointer ${
                isActive
                  ? 'bg-slate-50/90 border-slate-900'
                  : 'bg-white border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 leading-tight">
                  {card.label}
                </span>
                <span className={`w-6 h-6 rounded border flex items-center justify-center shrink-0 ${card.iconBox}`}>
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.9} />
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-xl font-extrabold text-slate-900 leading-none tabular-nums">
                  {card.count}
                </span>
                <ArrowRight
                  className={`w-3.5 h-3.5 transition-transform ${
                    isActive ? 'text-slate-900 translate-x-0.5' : 'text-slate-400 group-hover:text-slate-700 group-hover:translate-x-0.5'
                  }`}
                />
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
            placeholder="Search order, customer, breed, seller or pet ID..."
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

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            const val = e.target.value;
            setStatusFilter(val);
            if (val !== 'ALL') {
              setStageFilter('ALL');
              setDispatchOnly(false);
            }
          }}
          className="border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 cursor-pointer shrink-0"
        >
          <option value="ALL">All statuses</option>
          <option value="ORDER_RECEIVED">Order Received</option>
          <option value="VENDOR_ASSIGNED">Breeder Assigned</option>
          <option value="VENDOR_ACCEPTED">Breeder Accepted</option>
          <option value="VENDOR_REJECTED">Breeder Declined</option>
          <option value="PET_ASSIGNED">Pet Assigned</option>
          <option value="PICKUP_ASSIGNED">Pickup Assigned</option>
          <option value="PICKUP_INSPECTION">At Kennel</option>
          <option value="INSPECTION_FAILED">Check Failed</option>
          <option value="PICKUP_ACCEPTED">Picked Up</option>
          <option value="MEDICAL_CHECK">At Clinic</option>
          <option value="MEDICAL_APPROVED">Medical Cleared</option>
          <option value="MEDICAL_FAILED">Medical Failed</option>
          <option value="READY_FOR_DELIVERY">Out for Delivery</option>
          <option value="DELIVERY_COMPLETED">Delivered</option>
          <option value="CANCELLED_REFUNDED">Refunded</option>
        </select>

        <select
          aria-label="Filter by pickup state"
          value={pickupFilter}
          onChange={(e) => setPickupFilter(e.target.value as 'ALL' | PickupState)}
          className="border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 cursor-pointer shrink-0"
        >
          <option value="ALL">All pickups</option>
          <option value="PENDING">Pending</option>
          <option value="PICKED_UP">Picked up</option>
          <option value="FAILED">Failed</option>
        </select>

        <select
          aria-label="Filter by breeder or seller"
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
          className="border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900 cursor-pointer shrink-0 max-w-[165px]"
        >
          <option value="ALL">All breeders</option>
          {availableVendors.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
          <option value="UNASSIGNED">Unassigned only</option>
        </select>

        {stageFilter === 'ACTIVE' && (
          <button
            type="button"
            onClick={() => setStageFilter('ALL')}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-blue-200 bg-blue-50 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Active orders</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {dispatchOnly && (
          <button
            type="button"
            onClick={() => setDispatchOnly(false)}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-blue-200 bg-blue-50 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Ready for dispatch</span>
            <X className="w-3 h-3" />
          </button>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <X className="w-3 h-3" /> Reset
          </button>
        )}
      </div>

      {/* Compact 7-Column Orders Table (Zero horizontal scroll on laptop/desktop >= 1024px) */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto lg:overflow-x-visible">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[9.5px] font-bold uppercase tracking-wider text-slate-500 select-none">
                <th className="py-2 pl-3 pr-1.5 w-[15%] whitespace-nowrap">Order</th>
                <th className="py-2 px-1.5 w-[16%] whitespace-nowrap">Pet</th>
                <th className="py-2 px-1.5 w-[15.5%] whitespace-nowrap">Breeder</th>
                <th className="py-2 px-1.5 w-[15.5%] whitespace-nowrap">Agent &amp; Clinic</th>
                <th className="py-2 px-1.5 w-[15%] whitespace-nowrap">Status</th>
                <th className="py-2 px-1.5 w-[11%] whitespace-nowrap">Next Step</th>
                <th className="py-2 pl-1.5 pr-3 w-[12%] whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                    No orders match your filter criteria.
                  </td>
                </tr>
              ) : (
                displayedOrders.map((o) => {
                  const hasRefundRequest =
                    o.status !== 'CANCELLED_REFUNDED' &&
                    o.paymentStatus !== 'REFUNDED' &&
                    Array.isArray(o.auditLogs) &&
                    o.auditLogs.some((l: any) => l?.action === 'SALES_REFUND_REQUESTED');
                  const managePayoutHref = `/admin/vendors?q=${encodeURIComponent(
                    o.vendor?.name || ''
                  )}&payoutOrder=${encodeURIComponent(o.orderId)}#payouts`;
                  const recordHref = `/records/${o.orderId}${o.qrAccessToken ? `?t=${encodeURIComponent(o.qrAccessToken)}` : ''}`;
                  const pickupInfo = getOrderPickupInfo(o);
                  const pickupTime = formatPickupTimeIst(pickupInfo.timestamp);
                  const balanceDue =
                    Number(o.totalAmount || 0) > 0
                      ? Math.max(0, Number(o.totalAmount) - Number(o.advancePaid || 0))
                      : 0;
                  const sexMismatch = o.pet ? hasSexMismatch(o.preferredGender, o.pet.sex) : false;
                  const petSexLabel = o.pet
                    ? formatSexText(o.pet.sex, 'Sex unset')
                    : formatSexText(o.preferredGender, 'Any sex');

                  const openAssignBreeder = () => {
                    const firstValid = availableVendors.find(
                      (v: any) => v.onboardingStatus === 'APPROVED' && !v.compliance?.hasExpiredCert
                    );
                    setSelectedVendorId(firstValid?.id || '');
                    setQuotedPriceInput(o.procurementCost ? String(o.procurementCost) : '');
                    setAssigningVendorOrder(o);
                  };

                  const renderNextStep = () => {
                    const linkCls = 'text-[10.5px] font-semibold hover:underline cursor-pointer text-left leading-tight max-w-full truncate block';

                    if (o.status === 'ORDER_RECEIVED' && !o.petId) {
                      return (
                        <button type="button" onClick={openAssignBreeder} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          Assign breeder
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_REJECTED') {
                      return (
                        <button type="button" onClick={openAssignBreeder} className={`${linkCls} text-rose-600 hover:text-rose-800`}>
                          Reassign breeder
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_ASSIGNED') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-amber-700 hover:text-amber-900`}>
                          Awaiting breeder
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_ACCEPTED' && !o.petId && !o.agentId) {
                      return (
                        <button type="button" onClick={() => openAllocateModal(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          Allocate pet
                        </button>
                      );
                    }
                    if ((o.status === 'PET_ASSIGNED' || (o.status === 'VENDOR_ACCEPTED' && Boolean(o.petId))) && !o.agentId) {
                      if (o.vendorId && !o.vendorAccepted) {
                        return (
                          <button
                            type="button"
                            onClick={() => setInspectingOrderDossier(o)}
                            className={`${linkCls} text-amber-700 hover:text-amber-900`}
                            title="Waiting for breeder to accept this pet order before dispatching an agent"
                          >
                            Awaiting breeder
                          </button>
                        );
                      }
                      return (
                        <button type="button" onClick={() => openAssignAgentModal(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          Assign agent
                        </button>
                      );
                    }
                    if (o.status === 'INSPECTION_FAILED' || o.status === 'MEDICAL_FAILED') {
                      return (
                        <button type="button" onClick={() => setResolvingOrder(o)} className={`${linkCls} text-rose-600 hover:text-rose-800`}>
                          Review failure
                        </button>
                      );
                    }
                    if (o.status === 'PICKUP_ASSIGNED' || o.status === 'PICKUP_INSPECTION_PENDING') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          Confirm pickup
                        </button>
                      );
                    }
                    if (o.status === 'PICKUP_INSPECTION') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          View pickup
                        </button>
                      );
                    }
                    if (o.status === 'PICKUP_ACCEPTED' || o.status === 'IN_TRANSIT' || o.status === 'MEDICAL_PENDING' || o.status === 'MEDICAL_CHECK') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          Review checks
                        </button>
                      );
                    }
                    if (o.status === 'MEDICAL_APPROVED' || o.status === 'READY_FOR_DELIVERY') {
                      return (
                        <a
                          href={recordHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${linkCls} text-blue-600 hover:text-blue-800 inline-block`}
                        >
                          Track delivery
                        </a>
                      );
                    }
                    if (o.status === 'DELIVERY_COMPLETED') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                          View proof
                        </button>
                      );
                    }
                    if (o.status === 'CANCELLED_REFUNDED') {
                      return (
                        <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-slate-600 hover:text-slate-900`}>
                          View refund
                        </button>
                      );
                    }
                    return (
                      <button type="button" onClick={() => setInspectingOrderDossier(o)} className={`${linkCls} text-blue-600 hover:text-blue-800`}>
                        View details
                      </button>
                    );
                  };

                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. Order & Customer */}
                      <td className="py-2 pl-3 pr-1.5 align-middle min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => setInspectingOrderDossier(o)}
                            className="font-mono font-bold text-slate-900 text-[10.5px] tracking-tight hover:text-blue-700 hover:underline cursor-pointer truncate"
                            title={o.orderId}
                          >
                            {o.orderId}
                          </button>
                          {o.orderSource === 'WOOCOMMERCE' && (
                            <span className="text-[8.5px] font-semibold px-1 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 leading-none shrink-0">
                              Web
                            </span>
                          )}
                        </div>
                        <Link
                          href={`/admin/customers?q=${encodeURIComponent(o.customerName)}`}
                          className="mt-0.5 block text-[10.5px] text-slate-500 hover:text-slate-900 hover:underline truncate"
                          title={o.customerName}
                        >
                          {o.customerName}
                        </Link>
                        {balanceDue > 0 && (
                          <div className="text-[9.5px] font-medium text-amber-700 font-mono leading-tight truncate">
                            Bal ₹{balanceDue.toLocaleString('en-IN')}
                          </div>
                        )}
                        {hasRefundRequest && (
                          <button
                            type="button"
                            onClick={() => setInspectingOrderDossier(o)}
                            className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-semibold leading-none hover:bg-amber-100 transition cursor-pointer"
                            title="Sales requested a refund review — open Dossier notes for details"
                          >
                            Refund requested
                          </button>
                        )}
                      </td>

                      {/* 2. Pet */}
                      <td className="py-2 px-1.5 align-middle min-w-0">
                        <Link
                          href={`/admin/categories?q=${encodeURIComponent(o.breed?.name || '')}`}
                          className="text-[11px] font-semibold text-slate-900 hover:underline truncate block"
                          title={o.breed?.name || ''}
                        >
                          {o.breed?.name || '—'}
                        </Link>
                        <div
                          className="mt-0.5 text-[10px] text-slate-500 truncate"
                          title={
                            o.pet
                              ? `${o.pet.petId} · ${petSexLabel}${sexMismatch ? ' (Mismatch)' : ''}`
                              : `Unallocated · ${petSexLabel}`
                          }
                        >
                          {o.pet ? (
                            <>
                              <Link
                                href={`/admin/categories?q=${encodeURIComponent(o.pet.petId)}`}
                                className="hover:text-slate-800 hover:underline font-mono text-[9.5px]"
                              >
                                {o.pet.petId}
                              </Link>
                              <span className="mx-1 text-slate-300">·</span>
                              <span className={sexMismatch ? 'text-rose-600 font-semibold' : ''}>
                                {petSexLabel}
                                {sexMismatch ? ' (!)' : ''}
                              </span>
                            </>
                          ) : (
                            <span>Unallocated · {petSexLabel}</span>
                          )}
                        </div>
                      </td>

                      {/* 3. Breeder */}
                      <td className="py-2 px-1.5 align-middle min-w-0">
                        {o.vendor ? (
                          <Link
                            href={`/admin/vendors?q=${encodeURIComponent(o.vendor.name)}`}
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-600 hover:text-blue-800 hover:underline max-w-full"
                            title={o.vendor.name}
                          >
                            <span className="truncate">{o.vendor.name}</span>
                            <ArrowUpRight className="w-2.5 h-2.5 shrink-0" />
                          </Link>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic block truncate">Unassigned</span>
                        )}
                        {o.procurementCost ? (
                          o.vendorId && o.vendorPayoutStatus !== 'SETTLED' && o.status !== 'CANCELLED_REFUNDED' ? (
                            <button
                              type="button"
                              onClick={() => openQuoteModal(o)}
                              className="block mt-0.5 text-[10px] text-slate-500 hover:text-slate-900 hover:underline cursor-pointer text-left tabular-nums truncate max-w-full"
                              title="Edit quoted breeder price"
                            >
                              ₹{Number(o.procurementCost).toLocaleString('en-IN')}
                            </button>
                          ) : (
                            <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums truncate">
                              ₹{Number(o.procurementCost).toLocaleString('en-IN')}
                            </div>
                          )
                        ) : o.vendorId && o.status !== 'CANCELLED_REFUNDED' ? (
                          <button
                            type="button"
                            onClick={() => openQuoteModal(o)}
                            className="block mt-0.5 text-[10px] text-amber-700 hover:text-amber-900 font-medium hover:underline cursor-pointer text-left"
                            title="Quote procurement price for this breeder order"
                          >
                            + Quote
                          </button>
                        ) : null}
                      </td>

                      {/* 4. Agent & Clinic */}
                      <td className="py-2 px-1.5 align-middle min-w-0">
                        {o.agent ? (
                          <button
                            type="button"
                            onClick={() => setInspectingAgent({ id: o.agent.id, name: o.agent.name })}
                            className="text-[11px] font-semibold text-slate-800 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                            title={o.agent.name}
                          >
                            {o.agent.name}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic block truncate">Unassigned</span>
                        )}
                        <button
                          type="button"
                          onClick={() => openClinicModal(o)}
                          className={`mt-0.5 text-[10px] hover:underline truncate block max-w-full text-left cursor-pointer ${
                            o.vetClinicName ? 'text-slate-500 hover:text-slate-800' : 'text-blue-700 font-medium'
                          }`}
                          title={o.vetClinicName || 'Assign vet clinic'}
                        >
                          {o.vetClinicName || '+ Assign clinic'}
                        </button>
                      </td>

                      {/* 5. Status (+ compact pickup timestamp once completed or failed) */}
                      <td className="py-2 px-1.5 align-middle min-w-0">
                        <div className="min-w-0">
                          {getOrderStatusBadge(o.status, o)}
                          {pickupInfo.state !== 'PENDING' && pickupTime && (
                            <div
                              className={`mt-0.5 text-[9.5px] tabular-nums truncate ${
                                pickupInfo.state === 'FAILED' ? 'text-rose-600' : 'text-slate-500'
                              }`}
                              title={
                                pickupInfo.state === 'FAILED'
                                  ? `Pickup failed ${pickupTime}`
                                  : `Picked up ${pickupTime}`
                              }
                            >
                              {pickupInfo.state === 'FAILED' ? 'Failed' : 'Picked up'} · {pickupTime}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 6. Next Step */}
                      <td className="py-2 px-1.5 align-middle min-w-0">
                        {renderNextStep()}
                      </td>

                      {/* 7. Uniform Actions: Dossier + Overflow Menu */}
                      <td className="py-2 pl-1.5 pr-3 align-middle whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectingOrderDossier(o)}
                            title="View Order Dossier"
                            aria-label={`View dossier for ${o.orderId}`}
                            className="inline-flex items-center justify-center gap-1 h-7 px-2 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[10.5px] font-semibold transition cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-slate-500 shrink-0" />
                            <span className="hidden xl:inline">Dossier</span>
                          </button>
                          <RowActionMenu
                            label={`Actions for ${o.orderId}`}
                            items={[
                              {
                                label: 'View Order Dossier',
                                icon: <Eye className="w-3.5 h-3.5 text-blue-600" />,
                                onClick: () => setInspectingOrderDossier(o),
                              },
                              ...(o.status === 'ORDER_RECEIVED' && !o.petId
                                ? [
                                    {
                                      label: 'Allocate In-Stock Pet',
                                      icon: <Layers className="w-3.5 h-3.5 text-slate-700" />,
                                      onClick: () => openAllocateModal(o),
                                    },
                                  ]
                                : []),
                              ...(o.vendorId && o.vendorPayoutStatus !== 'SETTLED' && o.status !== 'CANCELLED_REFUNDED'
                                ? [
                                    {
                                      label: o.procurementCost ? 'Edit Breeder Quote' : 'Quote Breeder Price',
                                      icon: <DollarSign className="w-3.5 h-3.5 text-emerald-700" />,
                                      onClick: () => openQuoteModal(o),
                                    },
                                  ]
                                : []),
                              ...(o.vendorId && o.status !== 'CANCELLED_REFUNDED' && o.procurementCost
                                ? [
                                    {
                                      label: 'Manage payout',
                                      icon: <DollarSign className="w-3.5 h-3.5 text-amber-600" />,
                                      href: managePayoutHref,
                                    },
                                  ]
                                : []),
                              {
                                label: 'Assign / Edit Clinic',
                                icon: <Stethoscope className="w-3.5 h-3.5 text-blue-600" />,
                                onClick: () => openClinicModal(o),
                              },
                              ...(['PET_ASSIGNED', 'PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status)
                                ? [
                                    {
                                      label: 'Customer Live Record',
                                      icon: <QrCode className="w-3.5 h-3.5 text-emerald-600" />,
                                      href: recordHref,
                                      external: true,
                                    },
                                  ]
                                : []),
                              ...(o.status !== 'ORDER_RECEIVED' && o.status !== 'CANCELLED_REFUNDED'
                                ? [
                                    {
                                      label: 'Revert Stage',
                                      icon: <RotateCcw className="w-3.5 h-3.5 text-rose-600" />,
                                      tone: 'danger' as const,
                                      onClick: () => {
                                        setRevertingOrder(o);
                                        setRevertTarget(o.petId && o.agentId ? 'PET_ASSIGNED' : 'ORDER_RECEIVED');
                                        setRevertReason('');
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: 'Admin Overwrite',
                                icon: <Edit2 className="w-3.5 h-3.5 text-amber-600" />,
                                tone: 'amber',
                                onClick: () => setOverwritingOrderId(o.id),
                              },
                              {
                                label: 'Delete Order',
                                icon: <Trash2 className="w-3.5 h-3.5 text-rose-600" />,
                                tone: 'danger',
                                onClick: () => {
                                  setDeleteOrderError('');
                                  setDeletingOrder(o);
                                },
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

        {/* Lazy-Load Footer Sentinel */}
        <div
          ref={sentinelRef}
          className="px-3 py-2 border-t border-slate-100 bg-slate-50/40 flex items-center justify-center text-[11px]"
        >
          <div className="flex items-center gap-2 text-slate-500 tabular-nums">
            {visibleCount < filteredOrders.length ? (
              <>
                <span className="w-3 h-3 rounded-full border-2 border-slate-400 border-t-transparent animate-spin inline-block" />
                <span>
                  Showing <strong className="text-slate-800">{displayedOrders.length}</strong> of{' '}
                  <strong className="text-slate-800">{filteredOrders.length}</strong> orders
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((prev) => Math.min(prev + LAZY_BATCH_SIZE, filteredOrders.length))
                  }
                  className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Load {Math.min(LAZY_BATCH_SIZE, filteredOrders.length - visibleCount)} more
                </button>
              </>
            ) : filteredOrders.length === 0 ? (
              <span>No orders found</span>
            ) : (
              <span>
                Showing all <strong className="text-slate-800">{filteredOrders.length}</strong>{' '}
                {filteredOrders.length === 1 ? 'order' : 'orders'}
                {orders.length !== filteredOrders.length ? ` (filtered from ${orders.length})` : ''}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ALLOCATE PET MODAL (End-to-End Inventory Bridge) */}
      {allocatingOrder && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop"
          onClick={() => setAllocatingOrder(null)}
        >
          <div 
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-600" />
                  Allocate In-Stock Pet to Order
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span>Order <span className="font-mono font-bold text-slate-800">{allocatingOrder.orderId}</span> for{' '}
                  <span className="font-semibold text-slate-800">{allocatingOrder.breed?.name}</span> ({allocatingOrder.category?.name})</span>
                  <PetSexBadge sex={allocatingOrder.preferredGender} labelPrefix="Req:" showAny />
                </p>
              </div>
              <button
                onClick={() => setAllocatingOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {allocateError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {allocateError}
              </div>
            )}

            <form onSubmit={handleAllocatePet} className="space-y-4 text-xs">
              <div className="p-3 rounded-md bg-blue-50/60 border border-blue-100 space-y-1.5 text-blue-900 text-xs">
                <div className="font-bold flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-blue-600" /> Permanent Order-to-Pet Allocation
                </div>
                <p className="text-[11px] text-blue-700">
                  Allocating a pet permanently locks this pet to the customer order. The pet will transition to <strong>ASSIGNED TO ORDER</strong> and the order transitions to <strong>PET ASSIGNED</strong>, making it immediately ready for ops agent inspection dispatch.
                </p>
              </div>

              {loadingAvailablePets ? (
                <div className="py-8 text-center text-slate-400 flex items-center justify-center gap-2">
                  <span className="w-4 h-4 rounded-full border-2 border-slate-900 border-t-transparent animate-spin inline-block"></span>
                  Checking live inventory for {allocatingOrder.breed?.name}...
                </div>
              ) : availablePetsForAllocation.length === 0 ? (
                <div className="p-4 rounded-md bg-slate-50 border border-slate-200 text-center space-y-2">
                  <p className="text-xs text-slate-600 font-medium">
                    No pets currently marked <strong>AVAILABLE</strong> in stock for {allocatingOrder.breed?.name}.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    You can dispatch this order to a certified vendor kennel to source the pet, or add new pets in Category & Pet Inventory.
                  </p>
                  <div className="pt-2">
                    <Link
                      href="/admin/categories"
                      target="_blank"
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition"
                    >
                      <Layers className="w-3.5 h-3.5" /> Open Pet Inventory
                    </Link>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Select Available In-Stock Pet ({availablePetsForAllocation.length} available) *
                  </label>
                  <PetPicker
                    pets={availablePetsForAllocation}
                    selectedPetId={selectedPetToAllocate}
                    onSelectPet={setSelectedPetToAllocate}
                    allowNone={false}
                    breedName={allocatingOrder.breed?.name}
                  />
                </div>
              )}

              {availablePetsForAllocation.length > 0 &&
                Boolean(
                  availablePetsForAllocation.find((p) => p.id === selectedPetToAllocate)?.vendorId ||
                    allocatingOrder?.vendorId
                ) && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Quoted Purchase Price for Breeder (₹)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={allocateQuotedPrice}
                        onChange={(e) => setAllocateQuotedPrice(e.target.value)}
                        placeholder="e.g. 25000 (optional now — Admin can quote/edit anytime)"
                        className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Only Furora Admin can quote or update this breeder payout price. Breeders add pets without prices.
                    </p>
                  </div>
                )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAllocatingOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                {availablePetsForAllocation.length > 0 && (
                  <button
                    type="submit"
                    disabled={allocateSubmitting || !selectedPetToAllocate}
                    className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {allocateSubmitting ? (
                      <>
                        <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin inline-block"></span>
                        Allocating Pet...
                      </>
                    ) : (
                      'Confirm Permanent Allocation'
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STANDALONE ADMIN QUOTE / EDIT BREEDER PRICE MODAL */}
      {quotingOrder && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-[60] p-4 modal-backdrop"
          onClick={() => setQuotingOrder(null)}
        >
          <div
            className="card-clean max-w-md w-full p-5 space-y-4 rounded-md bg-white border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {quotingOrder.procurementCost ? 'Edit Breeder Price Quote' : 'Quote Breeder Price'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Order <span className="font-mono font-bold text-slate-800">{quotingOrder.orderId}</span>
                  {quotingOrder.pet?.petId ? ` · ${quotingOrder.pet.petId}` : ''}
                  {quotingOrder.vendor?.name ? ` · ${quotingOrder.vendor.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuotingOrder(null)}
                className="w-7 h-7 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {quoteError && (
              <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {quoteError}
              </div>
            )}

            <form onSubmit={handleSaveQuote} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Agreed Purchase Price for Pet (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    autoFocus
                    value={quoteModalInput}
                    onChange={(e) => setQuoteModalInput(e.target.value)}
                    placeholder="e.g. 18000"
                    className="w-full pl-7 pr-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                  />
                </div>
                <p className="text-[10px] text-slate-500 mt-1.5">
                  Only Furora Admin can quote or modify breeder purchase pricing. This updates the breeder&apos;s order payout ledger immediately.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setQuotingOrder(null)}
                  className="px-3.5 py-1.5 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={quoteSubmitting}
                  className="px-4 py-1.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                >
                  {quoteSubmitting ? 'Saving...' : 'Save Quoted Price'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE ORDER MODAL */}
      {isCreateModalOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop"
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div 
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Create New Customer Order</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Generate official order with sequential <span className="font-mono font-bold text-slate-800">FUR-ORD-######</span>
                </p>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateOrder} className="space-y-4 text-xs">
              {/* Category & Breed */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Category *
                  </label>
                  <select
                    value={createCatId}
                    onChange={(e) => handleCategorySelectChange(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    required
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Breed *
                  </label>
                  <select
                    value={createBreedId}
                    onChange={(e) => handleBreedSelectChange(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    required
                  >
                    {availableBreeds.length === 0 ? (
                      <option value="">No active breeds available</option>
                    ) : (
                      availableBreeds.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* End-to-End Direct Pet Allocation Option */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Direct In-Stock Pet Allocation (Optional)
                </label>
                <PetPicker
                  pets={createAvailablePets}
                  selectedPetId={createSelectedPetId}
                  onSelectPet={setCreateSelectedPetId}
                  allowNone={true}
                  noneLabel="No pet linked yet (Assign vendor or allocate later)"
                  noneSubtext="Create order without pet; dispatch to certified vendor kennel or allocate from stock later."
                  breedName={availableBreeds.find((b) => b.id === createBreedId)?.name}
                />
                {createSelectedPetId && createAvailablePets.find((p) => p.id === createSelectedPetId)?.vendorId && (
                  <div className="mt-2.5 p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                      Quoted Breeder Purchase Price (₹) — Optional
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={createProcurementCost}
                        onChange={(e) => setCreateProcurementCost(e.target.value)}
                        placeholder="e.g. 18000 (Admin-only breeder quote)"
                        className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Package & Payment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Service Package
                  </label>
                  <select
                    value={createPackage}
                    onChange={(e) => setCreatePackage(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  >
                    <option value="Standard Pet Delivery Package">Standard Pet Delivery Package</option>
                    <option value="Furora Certified Kennel Delivery Package">Furora Certified Kennel Delivery Package</option>
                    <option value="VIP Health Guaranteed Express Relocation">VIP Health Guaranteed Express Relocation</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Payment Status
                  </label>
                  <select
                    value={createPaymentStatus}
                    onChange={(e) => setCreatePaymentStatus(e.target.value as any)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  >
                    <option value="PAID">PAID (Pre-authorized / Instant)</option>
                    <option value="PENDING">PENDING (Pay on Delivery / Wire)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 p-3 rounded-md bg-slate-50 border border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={createPaymentMode}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setCreatePaymentMode(mode);
                        if (mode === 'FULL_PREPAID' && createTotalAmount) setCreateAdvancePaid(createTotalAmount);
                        else if (mode === 'COD') setCreateAdvancePaid('0');
                      }}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      <option value="ADVANCE_COD">Advance + Balance</option>
                      <option value="FULL_PREPAID">Full Prepaid</option>
                      <option value="COD">Full COD</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Full Amount (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={createTotalAmount}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCreateTotalAmount(v);
                        if (createPaymentMode === 'FULL_PREPAID') setCreateAdvancePaid(v);
                      }}
                      placeholder="e.g. 45000"
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Advance Paid (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={createAdvancePaid}
                      onChange={(e) => setCreateAdvancePaid(e.target.value)}
                      disabled={createPaymentMode === 'COD'}
                      placeholder="e.g. 15000"
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white font-semibold text-slate-900 focus:outline-none focus:border-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                </div>
                {(Number(createTotalAmount) > 0 || Number(createAdvancePaid) > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 text-[10px] font-mono">
                    <span className="text-slate-600">
                      Full: <strong>₹{Number(createTotalAmount || createAdvancePaid || 0).toLocaleString('en-IN')}</strong> · Paid: <strong className="text-emerald-700">₹{Number(createPaymentMode === 'COD' ? 0 : createAdvancePaid || 0).toLocaleString('en-IN')}</strong>
                    </span>
                    <span className="font-bold text-amber-800">
                      Balance Due: ₹{Math.max(0, Number(createTotalAmount || 0) - Number(createPaymentMode === 'COD' ? 0 : createAdvancePaid || 0)).toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
              </div>

              {/* Customer Details */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Customer Full Name *
                    </label>
                    <input
                      type="text"
                      value={createCustomerName}
                      onChange={(e) => setCreateCustomerName(e.target.value)}
                      placeholder="e.g. Ananya Sharma"
                      required
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Contact Phone *
                    </label>
                    <input
                      type="text"
                      value={createCustomerContact}
                      onChange={(e) => setCreateCustomerContact(e.target.value)}
                      placeholder="e.g. +91 9876543210"
                      required
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Customer Email (For Order Confirmation &amp; Delivery OTP)
                  </label>
                  <input
                    type="email"
                    value={createCustomerEmail}
                    onChange={(e) => setCreateCustomerEmail(e.target.value)}
                    placeholder="e.g. ananya@gmail.com"
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Delivery Address *
                  </label>
                  <textarea
                    value={createDeliveryAddress}
                    onChange={(e) => setCreateDeliveryAddress(e.target.value)}
                    placeholder="Full residential address for final delivery and inspection report..."
                    rows={2}
                    required
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Medical Examination Location (Physical Checkpoint 2) */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-slate-700 font-bold text-xs">
                  <Stethoscope className="w-3.5 h-3.5 text-blue-600" />
                  <span>Medical Examination Location (Physical Checkpoint 2)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Designated Vet Hospital / Clinic
                    </label>
                    <input
                      type="text"
                      value={createVetClinicName}
                      onChange={(e) => setCreateVetClinicName(e.target.value)}
                      placeholder="e.g. Cessna Lifeline Veterinary Hospital"
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Examining Veterinarian
                    </label>
                    <input
                      type="text"
                      value={createVetDoctorName}
                      onChange={(e) => setCreateVetDoctorName(e.target.value)}
                      placeholder="e.g. Dr. R. K. Sharma (KVC-8821)"
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  {createSubmitting ? (
                    <>
                      <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin inline-block"></span>
                      Creating Order...
                    </>
                  ) : (
                    'Confirm & Create Order'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Vendor Modal */}
      {assigningVendorOrder && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop"
          onClick={() => setAssigningVendorOrder(null)}
        >
          <div 
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Dispatch Order to Breeder / Seller</h3>
                <p className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span>Order <span className="font-mono font-bold text-slate-800">{assigningVendorOrder.orderId}</span> for{' '}
                  <span className="font-semibold text-slate-800">{assigningVendorOrder.breed?.name}</span></span>
                  <PetSexBadge sex={assigningVendorOrder.preferredGender} labelPrefix="Req:" showAny />
                </p>
              </div>
              <button
                onClick={() => setAssigningVendorOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAssignVendor} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Select Certified Breeder / Seller (Expired Certificates Blocked)
                </label>
                <VendorPicker
                  vendors={availableVendors}
                  selectedVendorId={selectedVendorId}
                  onSelectVendor={(id) => setSelectedVendorId(id)}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Quoted Purchase Price for Pet (₹) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quotedPriceInput}
                    onChange={(e) => setQuotedPriceInput(e.target.value)}
                    placeholder="e.g. 25000"
                    required
                    className="w-full pl-8 pr-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Agreed procurement cost held in escrow until the pet passes the veterinary clinic check (MEDICAL APPROVED).
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssigningVendorOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedVendorId}
                  className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
                >
                  Dispatch to Breeder / Seller
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Agent Modal */}
      {assigningAgentOrder && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop"
          onClick={() => setAssigningAgentOrder(null)}
        >
          <div 
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Assign Delivery Agent &amp; Vet Clinic</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  One-step pickup &amp; clinic dispatch for <span className="font-mono font-bold text-slate-800">{assigningAgentOrder.orderId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssigningAgentOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {agentAssignError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {agentAssignError}
              </div>
            )}

            <form onSubmit={handleAssignAgent} className="space-y-4 text-xs">
              {assigningAgentOrder?.vendor && (
                <div className="p-3 bg-amber-50/70 rounded-md border border-amber-200/80 space-y-1.5 text-xs text-amber-950">
                  <div className="flex items-center justify-between font-bold">
                    <span>Breeder Facility: {assigningAgentOrder.vendor.name}</span>
                    {(assigningAgentOrder.vendor.mapUrl || assigningAgentOrder.vendor.address) && (
                      <a
                        href={assigningAgentOrder.vendor.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(assigningAgentOrder.vendor.address || '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:underline font-bold"
                      >
                        <MapPin className="w-3 h-3 text-emerald-600" /> Open in Google Maps 📍
                      </a>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Location: {assigningAgentOrder.vendor.address || 'Address on file'}
                  </div>
                  {assigningAgentOrder.vendor.secondaryAddress && (
                    <div className="text-[10px] text-slate-500 pt-1 border-t border-amber-200/60 flex items-center justify-between">
                      <span>Alt Facility: {assigningAgentOrder.vendor.secondaryAddress}</span>
                      {assigningAgentOrder.vendor.secondaryMapUrl && (
                        <a
                          href={assigningAgentOrder.vendor.secondaryMapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 underline font-semibold ml-1"
                        >
                          Alt Maps 📍
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  1. Select Delivery / Field Agent *
                </label>
                <AgentPicker
                  agents={availableAgents}
                  selectedAgentId={selectedAgentId}
                  onSelectAgent={(id) => setSelectedAgentId(id)}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-700 mb-1.5">
                  2. Pre-Assign Veterinary Clinic (Optional 1-Step Routing)
                </label>
                <select
                  value={agentModalClinicId}
                  onChange={(e) => setAgentModalClinicId(e.target.value)}
                  className="w-full border border-blue-200 rounded-md p-2.5 text-xs bg-blue-50/30 font-semibold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Keep Current / Assign Clinic Later --</option>
                  {availableClinics.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.address} {c.doctorName ? `(${c.doctorName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssigningAgentOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={agentAssignSubmitting}
                  className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50"
                >
                  {agentAssignSubmitting ? 'Dispatching...' : 'Assign & Dispatch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign / Edit Vet Clinic Modal */}
      {assigningClinicOrder && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop"
          onClick={() => setAssigningClinicOrder(null)}
        >
          <div 
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Stethoscope className="w-4 h-4 text-blue-600" />
                  Assign / Edit Veterinary Clinic
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Order <span className="font-mono font-bold text-slate-800">{assigningClinicOrder.orderId}</span> • Physical Checkpoint 2 (Medical Clearance)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssigningClinicOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {clinicError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {clinicError}
              </div>
            )}

            <form onSubmit={handleAssignClinic} className="space-y-4 text-xs">
              <div className="p-3 rounded-md bg-blue-50/70 border border-blue-100 space-y-1 text-blue-900 text-xs">
                <div className="font-bold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-blue-600" /> Mandatory 30-Point Medical Protocol
                  </span>
                  <Link
                    href="/admin/clinics"
                    target="_blank"
                    className="text-[10px] text-blue-700 hover:text-blue-900 font-bold underline inline-flex items-center gap-1"
                  >
                    Manage Clinics Tab ↗
                  </Link>
                </div>
                <p className="text-[11px] text-blue-700 leading-relaxed">
                  Designate the authorized veterinary hospital and examining doctor. Delivery agents transport the pet here after kennel pickup for physical inspection, viral screening, and fitness certification before customer handover.
                </p>
              </div>

              {/* 1. Preset Selector Dropdown */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-700 mb-1.5 flex items-center justify-between">
                  <span>Select From Certified Veterinary Clinics (Presets)</span>
                  {availableClinics.length > 0 && (
                    <span className="text-[10px] font-normal text-slate-400">({availableClinics.length} hubs available)</span>
                  )}
                </label>
                <select
                  value={selectedClinicPresetId}
                  onChange={(e) => handleSelectClinicPreset(e.target.value)}
                  className="w-full border border-blue-200 rounded-md p-2.5 text-xs bg-blue-50/30 font-medium text-slate-800 focus:outline-none"
                >
                  <option value="">-- Choose Clinic Preset (or enter manually below) --</option>
                  {availableClinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>
                      {clinic.name} — {clinic.address} {clinic.certificateNum ? `[${clinic.certificateNum}]` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Clinic Name & Chief Doctor */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Clinic / Hospital Name *
                  </label>
                  <input
                    type="text"
                    value={clinicNameInput}
                    onChange={(e) => setClinicNameInput(e.target.value)}
                    placeholder="e.g. Cessna Lifeline Veterinary Hospital"
                    required
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Chief Examining Doctor
                  </label>
                  <input
                    type="text"
                    value={doctorNameInput}
                    onChange={(e) => setDoctorNameInput(e.target.value)}
                    placeholder="e.g. Dr. R. K. Sharma (Reg #KVC-8821)"
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* 3. Physical Address */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Clinic Physical Address
                </label>
                <textarea
                  value={clinicAddressInput}
                  onChange={(e) => setClinicAddressInput(e.target.value)}
                  placeholder="Street, Landmark, City, State, Pincode"
                  rows={2}
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                />
              </div>

              {/* 4. Google Maps Location URL */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center justify-between">
                  <span>Google Maps Live Location URL</span>
                  {clinicMapUrlInput && (
                    <a
                      href={clinicMapUrlInput}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] text-blue-600 hover:underline font-bold inline-flex items-center gap-0.5"
                    >
                      <MapPin className="w-3 h-3 text-blue-500" /> Test Directions ↗
                    </a>
                  )}
                </label>
                <input
                  type="url"
                  value={clinicMapUrlInput}
                  onChange={(e) => setClinicMapUrlInput(e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Allows delivery agents to navigate directly to the medical facility during Stage 3.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssigningClinicOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={clinicSubmitting || !clinicNameInput.trim()}
                  className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {clinicSubmitting ? (
                    <>
                      <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin inline-block"></span>
                      Saving Clinic Assignment...
                    </>
                  ) : (
                    'Save Vet Assignment'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          COMPLETE ORDER DOSSIER INSPECTION MODAL (FULL TRANSPARENCY)
      ======================================================== */}
      {inspectingOrderDossier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
          <div className="card-clean bg-white border border-slate-200/90 rounded-md w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp">
            {/* Modal Header */}
            <div className="p-5 md:p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/60 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center font-bold">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900 font-mono tracking-tight">
                      {inspectingOrderDossier.orderId}
                    </h3>
                    <span className="text-xs">{getOrderStatusBadge(inspectingOrderDossier.status, inspectingOrderDossier)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                    End-to-End Companion Order Provenance & Physical Custody Dossier
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectingOrderDossier.id;
                    setInspectingOrderDossier(null);
                    setOverwritingOrderId(id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-xs font-bold transition cursor-pointer"
                  title="Admin Overwrite: Modify or re-submit any detail on this order"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Overwrite Anything</span>
                </button>
                <Link
                  href={`/records/${inspectingOrderDossier.orderId}${inspectingOrderDossier.qrAccessToken ? `?t=${encodeURIComponent(inspectingOrderDossier.qrAccessToken)}` : ''}`}
                  target="_blank"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-semibold transition"
                  title="Open live customer public tracking pass"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Public Pass</span>
                </Link>
                <Link
                  href={`/admin/orders/print?id=${encodeURIComponent(inspectingOrderDossier.id)}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition"
                  title="Print complete order dossier with all user, breeder, and clinic documents"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Dossier</span>
                </Link>
                <Link
                  href={`/certificate/${inspectingOrderDossier.orderId}${inspectingOrderDossier.qrAccessToken ? `?t=${encodeURIComponent(inspectingOrderDossier.qrAccessToken)}` : ''}`}
                  target="_blank"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-md text-xs font-semibold transition"
                  title="Open Luxury A4 Certificate for physical printing"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-600" />
                  <span>A4 Certificate</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setInspectingOrderDossier(null)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body - Scrollable 4-Location Custody Journey */}
            <div className="p-5 md:p-6 overflow-y-auto space-y-4 text-xs">
              {fullDossierLoading && (
                <div className="px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                  <RefreshCw className="w-3 h-3 animate-spin text-slate-500" />
                  <span>Loading complete user, breeder, agent &amp; clinic documents&hellip;</span>
                </div>
              )}
              <OrderDossierFullDetails
                order={fullDossierData || inspectingOrderDossier}
                includeAuditTimeline={true}
                embedImages={true}
                copiedBankField={copiedBankField}
                onCopy={handleCopyBankDetail}
                onEditClinic={(target) => {
                  setInspectingOrderDossier(null);
                  openClinicModal(target);
                }}
                onOpenQuote={(target) => openQuoteModal(target)}
                onPayBreeder={(target) => {
                  setInspectingOrderDossier(null);
                  router.push(
                    `/admin/vendors?q=${encodeURIComponent(
                      target.vendor?.name || ''
                    )}&payoutOrder=${encodeURIComponent(target.orderId)}#payouts`
                  );
                }}
              />
            </div>

            {/* Modal Footer */}
            <div className="p-4 md:p-5 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectingOrderDossier.id;
                    setInspectingOrderDossier(null);
                    setOverwritingOrderId(id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-xs font-bold transition cursor-pointer"
                  title="Admin Overwrite: Modify or re-submit any detail on this order"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Overwrite Anything</span>
                </button>
                <Link
                  href={`/records/${inspectingOrderDossier.orderId}${inspectingOrderDossier.qrAccessToken ? `?t=${encodeURIComponent(inspectingOrderDossier.qrAccessToken)}` : ''}`}
                  target="_blank"
                  className="px-3.5 py-2 rounded-md bg-slate-900 text-white font-bold hover:bg-slate-800 transition inline-flex items-center gap-1.5"
                >
                  <QrCode className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Public QR Provenance Pass</span>
                </Link>
                <Link
                  href={`/certificate/${inspectingOrderDossier.orderId}${inspectingOrderDossier.qrAccessToken ? `?t=${encodeURIComponent(inspectingOrderDossier.qrAccessToken)}` : ''}`}
                  target="_blank"
                  className="px-3.5 py-2 rounded-md bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print A4 Certificate</span>
                </Link>
                {(inspectingOrderDossier.vendorId || inspectingOrderDossier.agentId || inspectingOrderDossier.petId || inspectingOrderDossier.status !== 'ORDER_RECEIVED') && (
                    <button
                      type="button"
                      onClick={() => {
                        setRevertingOrder(inspectingOrderDossier);
                        setRevertTarget('ORDER_RECEIVED');
                        setRevertReason('');
                      }}
                      className="px-3.5 py-2 rounded-md bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
                      title="Revert order across Admin, Breeder, Pet & Delivery Agent accounts cleanly"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Revert / Recall Order</span>
                    </button>
                  )}
              </div>

              <button
                type="button"
                onClick={() => setInspectingOrderDossier(null)}
                className="px-5 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold transition cursor-pointer"
              >
                Close Dossier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          ADMIN UNIVERSAL OVERWRITE STUDIO MODAL
      ======================================================== */}
      {overwritingOrderId && (
        <AdminOrderOverwriteModal
          orderId={overwritingOrderId}
          categories={categories}
          vendors={availableVendors}
          agents={availableAgents}
          clinics={availableClinics}
          onClose={() => setOverwritingOrderId(null)}
          onSuccess={async () => {
            await loadData(false);
          }}
        />
      )}

      {resolvingOrder && (
        <AdminOrderResolveModal
          order={resolvingOrder}
          onClose={() => setResolvingOrder(null)}
          onSuccess={async () => {
            await loadData(false);
          }}
        />
      )}

      {/* SYNCHRONIZED REVERT / STAGE RECALL MODAL */}
      {revertingOrder && (
        <div
          className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center z-[70] p-4"
          onClick={() => setRevertingOrder(null)}
        >
          <div
            className="card-clean max-w-lg w-full p-6 rounded-md bg-white border border-slate-200 space-y-4 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-rose-600" />
                  <span>Revert Order &amp; Sync All Accounts — {revertingOrder.orderId}</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Reverting updates Admin, Breeder/Seller, Pet Inventory, Delivery Agent, Sales, and forwards recall emails automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevertingOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => handleRevertAssignment(e, revertingOrder, revertTarget)} className="space-y-3 text-xs">
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase text-slate-400">Select Target Stage</label>
                {[
                  {
                    id: 'ORDER_RECEIVED' as const,
                    title: 'Full Revert -> Order Pool (ORDER_RECEIVED)',
                    desc: 'Unlinks Breeder/Seller, releases Pet back to AVAILABLE, recalls Delivery Agent, clears Clinic & resets Breeder Payouts.',
                    show: true,
                  },
                  {
                    id: 'VENDOR_ASSIGNED' as const,
                    title: 'Step Back -> Keep Breeder, Release Pet & Agent (VENDOR_ASSIGNED)',
                    desc: 'Releases Pet to AVAILABLE and recalls Delivery Agent, while keeping current Breeder / Seller assigned.',
                    show: Boolean(revertingOrder.vendorId),
                  },
                  {
                    id: 'PET_ASSIGNED' as const,
                    title: 'Step Back -> Recall Delivery Agent Only (PET_ASSIGNED)',
                    desc: 'Keeps Breeder & allocated Pet locked, recalls Delivery Agent pickup/clinic dispatch cleanly.',
                    show: Boolean(revertingOrder.petId && revertingOrder.agentId),
                  },
                ]
                  .filter((opt) => opt.show)
                  .map((opt) => (
                    <label
                      key={opt.id}
                      className={`block p-3 rounded-md border cursor-pointer transition ${
                        revertTarget === opt.id
                          ? 'bg-rose-50/70 border-rose-400 border-rose-300'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name="revertTarget"
                          checked={revertTarget === opt.id}
                          onChange={() => setRevertTarget(opt.id)}
                          className="mt-0.5 text-rose-600"
                        />
                        <div>
                          <span className="font-bold text-slate-900 block">{opt.title}</span>
                          <span className="text-[11px] text-slate-600">{opt.desc}</span>
                        </div>
                      </div>
                    </label>
                  ))}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Reason / Audit Note (Forwarded in Recall Emails)
                </label>
                <input
                  type="text"
                  value={revertReason}
                  onChange={(e) => setRevertReason(e.target.value)}
                  placeholder="e.g. Wrong breeder or agent assigned by mistake"
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRevertingOrder(null)}
                  className="px-4 py-2 rounded-md border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revertSubmitting}
                  className="px-5 py-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {revertSubmitting ? 'Reverting & Syncing...' : 'Confirm Revert & Notify All'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delivery Agent Complete History & Monthly Ledger Modal */}
      {inspectingAgent && (
        <DeliveryAgentStatementModal
          agentId={inspectingAgent.id}
          agentName={inspectingAgent.name}
          onClose={() => setInspectingAgent(null)}
        />
      )}

      {/* 2-Step Delete Order Confirmation Modal */}
      {deletingOrder && (
        <TwoStepDeleteModal
          title="Delete Order"
          itemName={deletingOrder.orderId}
          itemSubtitle={`${deletingOrder.customerName || 'Customer'}${deletingOrder.breed?.name ? ` · ${deletingOrder.breed.name}` : ''}`}
          itemMeta={`Status: ${deletingOrder.status}${deletingOrder.pet?.petId ? ` · Pet: ${deletingOrder.pet.petId}` : ''}`}
          warningText={
            deletingOrder.pet?.petId
              ? `This permanently deletes order ${deletingOrder.orderId} along with its inspections, medical records, delivery record, certificate, and order documents. Pet ${deletingOrder.pet.petId} will be released back to ${['INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(deletingOrder.status) ? 'RETURNED' : 'AVAILABLE'}. This action cannot be undone.`
              : `This permanently deletes order ${deletingOrder.orderId} along with its inspections, medical records, delivery record, certificate, and order documents. This action cannot be undone.`
          }
          submitting={deleteOrderSubmitting}
          error={deleteOrderError}
          onClose={() => {
            if (!deleteOrderSubmitting) {
              setDeletingOrder(null);
              setDeleteOrderError('');
            }
          }}
          onConfirm={async () => {
            setDeleteOrderSubmitting(true);
            setDeleteOrderError('');
            try {
              const res = await fetch(`/api/orders/${encodeURIComponent(deletingOrder.id)}`, {
                method: 'DELETE',
              });
              const data = await res.json();
              if (!res.ok || !data.success) {
                throw new Error(data.error || 'Failed to delete order');
              }
              const removedCode = deletingOrder.orderId;
              setOrders((prev) => prev.filter((item) => item.id !== deletingOrder.id));
              setDeletingOrder(null);
              setDeleteOrderNotice(data.message || `Order ${removedCode} deleted permanently.`);
              setTimeout(() => setDeleteOrderNotice(''), 5000);
              await loadData(false);
            } catch (err: any) {
              setDeleteOrderError(err?.message || 'Failed to delete order');
            } finally {
              setDeleteOrderSubmitting(false);
            }
          }}
        />
      )}

      {/* Print Reports & Selective Documents Modal */}
      {isPrintModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setIsPrintModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-md p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Printer className="w-4 h-4 text-slate-700" />
                  Print Orders &amp; Documents
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Filter by status or month, choose exact documents, and print each document full-size on separate pages.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(false)}
                className="p-1 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Order Scope
                </label>
                <select
                  value={printScope}
                  onChange={(e) => {
                    setPrintScope(e.target.value as any);
                    setPrintMonth('');
                  }}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                >
                  <option value="completed">Completed Orders</option>
                  <option value="all">All Orders</option>
                  <option value="active">Active / In Progress</option>
                  <option value="failed">Failed / Cancelled</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Month Filter
                </label>
                <select
                  value={printMonth}
                  onChange={(e) => setPrintMonth(e.target.value)}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
                >
                  <option value="">All Months</option>
                  {printAvailableMonths.map((m) => {
                    const [y, mo] = m.split('-').map(Number);
                    const lbl = y && mo
                      ? new Date(y, mo - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' })
                      : m;
                    return (
                      <option key={m} value={m}>
                        {lbl}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Documents to Include
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPrintDocs(
                      printDocs.length === DOC_CATEGORY_META.length
                        ? []
                        : DOC_CATEGORY_META.map((c) => c.key)
                    )
                  }
                  className="text-[10px] font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                >
                  {printDocs.length === DOC_CATEGORY_META.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DOC_CATEGORY_META.map(({ key, label }) => {
                  const checked = printDocs.includes(key);
                  return (
                    <label
                      key={key}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        checked
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setPrintDocs((prev) =>
                            prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
                          )
                        }
                        className="rounded border-slate-300"
                      />
                      <span className="truncate">{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-wrap gap-x-4 gap-y-2 text-[11px] font-semibold text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printIncludeSummary}
                  onChange={(e) => setPrintIncludeSummary(e.target.checked)}
                />
                <span>Order Summary</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printFullSizeDocs}
                  onChange={(e) => setPrintFullSizeDocs(e.target.checked)}
                />
                <span>Separate Full-Size Doc Pages</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printIncludeAudit}
                  onChange={(e) => setPrintIncludeAudit(e.target.checked)}
                />
                <span>Audit Timeline</span>
              </label>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-slate-600">
                Matching Orders: <strong className="text-slate-900">{printMatchingCount}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPrintModalOpen(false)}
                  className="px-3 py-2 rounded-md border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <a
                  href={buildPrintUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setIsPrintModalOpen(false)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold ${
                    printMatchingCount === 0 || (!printIncludeSummary && !printFullSizeDocs)
                      ? 'pointer-events-none opacity-40'
                      : ''
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Open Print View</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteOrderNotice && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{deleteOrderNotice}</span>
          <button
            type="button"
            onClick={() => setDeleteOrderNotice('')}
            className="text-emerald-700 hover:text-emerald-950 ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    }>
      <OrdersContent />
    </Suspense>
  );
}
