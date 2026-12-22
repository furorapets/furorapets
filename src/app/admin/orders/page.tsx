'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  Layers,
  ExternalLink,
  ShoppingBag,
  ArrowRight,
  Info,
  QrCode,
  Stethoscope,
  AlertCircle,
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
import FileUploadField from '@/components/FileUploadField';
import { isValidAccountNumber, isValidIfsc, normalizeIfsc } from '@/lib/bank-validation';

function OrdersContent() {
  const searchParams = useSearchParams();
  const queryParam = searchParams.get('q') || '';
  const vendorParam = searchParams.get('vendor') || '';
  const agentParam = searchParams.get('agent') || '';

  const { currentUser } = useSession();
  const [orders, setOrders] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState(queryParam || agentParam);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [vendorFilter, setVendorFilter] = useState(vendorParam || 'ALL');

  // Infinite Scroll Loading State
  const [visibleCount, setVisibleCount] = useState(25);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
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
  const [resolvingOrder, setResolvingOrder] = useState<any | null>(null);
  const [overwritingOrderId, setOverwritingOrderId] = useState<string | null>(null);

  // Synchronized Multi-Stage / Full Revert Modal
  const [revertingOrder, setRevertingOrder] = useState<any | null>(null);
  const [revertTarget, setRevertTarget] = useState<'ORDER_RECEIVED' | 'VENDOR_ASSIGNED' | 'PET_ASSIGNED'>('ORDER_RECEIVED');
  const [revertReason, setRevertReason] = useState('');
  const [revertSubmitting, setRevertSubmitting] = useState(false);

  // Vendor Quoted Payout & Settlement Modal (Non-Automatic Razorpay / UTR)
  const [payoutFilter, setPayoutFilter] = useState<'ALL' | 'SETTLED' | 'READY' | 'ESCROW'>('ALL');
  const [quotedPriceInput, setQuotedPriceInput] = useState<string>('');
  const [settlingPayoutOrder, setSettlingPayoutOrder] = useState<any | null>(null);
  const [payoutAmountInput, setPayoutAmountInput] = useState<string>('');
  const [payoutRefInput, setPayoutRefInput] = useState<string>('');
  const [payoutNotesInput, setPayoutNotesInput] = useState<string>('');
  const [payoutProofUrlInput, setPayoutProofUrlInput] = useState<string>('');
  const [payoutMode, setPayoutMode] = useState<'RECORD_UTR' | 'RAZORPAY_CHECKOUT'>('RECORD_UTR');
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);
  const [payoutError, setPayoutError] = useState('');
  const [payoutBankConfirmed, setPayoutBankConfirmed] = useState(false);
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
  const [createAdvancePaid, setCreateAdvancePaid] = useState('');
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

  useBodyScrollLock(
    Boolean(
      allocatingOrder ||
        isCreateModalOpen ||
        assigningVendorOrder ||
        assigningAgentOrder ||
        assigningClinicOrder ||
        inspectingOrderDossier ||
        settlingPayoutOrder ||
        overwritingOrderId ||
        resolvingOrder ||
        revertingOrder ||
        inspectingAgent ||
        deletingOrder ||
        quotingOrder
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
  }, [queryParam, agentParam, vendorParam]);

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
    setCreateAdvancePaid('');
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
        ...(createAdvancePaid && Number(createAdvancePaid) > 0 ? { advancePaid: Number(createAdvancePaid) } : {}),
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

  const handleSettlePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingPayoutOrder) return;
    setPayoutSubmitting(true);
    setPayoutError('');

    try {
      const finalRef = payoutRefInput.trim();
      if (!finalRef) {
        setPayoutError('Please enter the Bank UTR or Payment Transaction Reference from your netbanking or payment receipt');
        setPayoutSubmitting(false);
        return;
      }
      const res = await fetch(`/api/orders/${settlingPayoutOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          procurementCost: payoutAmountInput ? Number(payoutAmountInput) : undefined,
          vendorPayoutStatus: 'SETTLED',
          vendorPayoutRef: finalRef,
          vendorPayoutNotes: payoutNotesInput.trim() || undefined,
          vendorPayoutProofUrl: payoutProofUrlInput.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to settle vendor payout');

      setSettlingPayoutOrder(null);
      setPayoutRefInput('');
      setPayoutNotesInput('');
      setPayoutProofUrlInput('');
      setPayoutBankConfirmed(false);
      await loadData();
    } catch (err: any) {
      setPayoutError(err.message);
    } finally {
      setPayoutSubmitting(false);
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
    const isEnRoute =
      status === 'PICKUP_ASSIGNED' &&
      order?.estimatedDeliveryTime === 'EN_ROUTE_TO_BREEDER';
    const isAtKennel =
      status === 'PICKUP_INSPECTION' ||
      order?.estimatedDeliveryTime === 'ARRIVED_AT_KENNEL';

    const config: Record<string, { dot: string; text: string; bg: string; label?: string }> = {
      DELIVERY_COMPLETED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', label: 'DELIVERY COMPLETED' },
      INSPECTION_PASSED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', label: 'INSPECTION PASSED' },
      MEDICAL_APPROVED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', label: 'MEDICAL APPROVED' },
      CANCELLED_REFUNDED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'CANCELLED REFUNDED' },
      INSPECTION_FAILED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'INSPECTION FAILED' },
      MEDICAL_FAILED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'MEDICAL FAILED' },
      VENDOR_REJECTED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'VENDOR REJECTED' },
      ORDER_RECEIVED: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'ORDER RECEIVED' },
      PICKUP_ASSIGNED: {
        dot: isEnRoute ? 'bg-amber-600 animate-pulse' : 'bg-amber-500',
        text: 'text-amber-800',
        bg: 'bg-amber-50 border-amber-200',
        label: isEnRoute ? 'ACCEPTED (EN ROUTE)' : 'PICKUP ASSIGNED',
      },
      PICKUP_INSPECTION: {
        dot: 'bg-purple-500',
        text: 'text-purple-700',
        bg: 'bg-purple-50 border-purple-200',
        label: isAtKennel ? 'AT VENDOR (INSPECTION)' : 'PICKUP INSPECTION',
      },
      PICKUP_ACCEPTED: { dot: 'bg-purple-500', text: 'text-purple-700', bg: 'bg-purple-50 border-purple-200', label: 'PICKUP ACCEPTED' },
      PICKUP_INSPECTION_PENDING: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'PICKUP INSPECTION PENDING' },
      MEDICAL_PENDING: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'MEDICAL PENDING' },
      MEDICAL_CHECK: { dot: 'bg-indigo-500', text: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', label: 'MEDICAL CHECK (AT CLINIC)' },
      CHANGES_REQUESTED: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'CHANGES REQUESTED' },
      PET_ASSIGNED: { dot: 'bg-blue-500', text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200', label: 'PET ASSIGNED' },
      IN_TRANSIT: { dot: 'bg-blue-500', text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200', label: 'IN TRANSIT' },
      READY_FOR_DELIVERY: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50 border-sky-200', label: 'READY FOR DELIVERY' },
      VENDOR_ASSIGNED: { dot: 'bg-indigo-500', text: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', label: 'VENDOR ASSIGNED' },
      VENDOR_ACCEPTED: { dot: 'bg-indigo-500', text: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', label: 'VENDOR ACCEPTED' },
    };

    const cfg = config[status] || { dot: 'bg-slate-400', text: 'text-slate-700', bg: 'bg-slate-100 border-slate-200', label: status.replace(/_/g, ' ') };

    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${cfg.bg} ${cfg.text}`}>
        <span className={`w-1.5 h-1.5 rounded-full mr-1.5 flex-shrink-0 ${cfg.dot}`}></span>
        {cfg.label || status.replace(/_/g, ' ')}
      </span>
    );
  };

  // Financial Payouts Summary
  const financialSummary = useMemo(() => {
    let totalProcurement = 0;
    let settledPayout = 0;
    let settledCount = 0;
    let readyPayout = 0;
    let readyCount = 0;
    let escrowHold = 0;
    let escrowCount = 0;
    let assignedCount = 0;

    orders.forEach((o) => {
      const cost = o.procurementCost ? Number(o.procurementCost) : 0;
      if (o.vendorId) assignedCount += 1;
      const isVoided =
        o.vendorPayoutStatus === 'REFUNDED' ||
        ['INSPECTION_FAILED', 'MEDICAL_FAILED', 'CANCELLED_REFUNDED', 'VENDOR_REJECTED'].includes(o.status);
      if (cost > 0 && !isVoided) {
        totalProcurement += cost;
        if (o.vendorPayoutStatus === 'SETTLED') {
          settledPayout += cost;
          settledCount += 1;
        } else if (
          ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ||
          o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
          o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
        ) {
          readyPayout += cost;
          readyCount += 1;
        } else {
          escrowHold += cost;
          escrowCount += 1;
        }
      }
    });

    return {
      totalProcurement,
      settledPayout,
      settledCount,
      readyPayout,
      readyCount,
      escrowHold,
      escrowCount,
      assignedCount,
    };
  }, [orders]);

  // Filtered orders calculation
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (vendorFilter === 'UNASSIGNED' && o.vendorId) return false;
      if (vendorFilter !== 'ALL' && vendorFilter !== 'UNASSIGNED' && o.vendorId !== vendorFilter) return false;

      // Payout Filter
      if (payoutFilter === 'SETTLED' && o.vendorPayoutStatus !== 'SETTLED') return false;
      if (payoutFilter === 'READY') {
        const isReady = o.vendorPayoutStatus !== 'SETTLED' && (
          ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ||
          o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
          o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
        );
        if (!isReady) return false;
      }
      if (payoutFilter === 'ESCROW') {
        const isEscrow = o.procurementCost && o.vendorPayoutStatus !== 'SETTLED' && !(
          ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ||
          o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
          o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
        );
        if (!isEscrow) return false;
      }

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
  }, [orders, statusFilter, vendorFilter, payoutFilter, searchQuery]);

  // Reset visibleCount on filter or search changes
  useEffect(() => {
    setVisibleCount(25);
  }, [statusFilter, vendorFilter, payoutFilter, searchQuery]);

  // Slice orders for infinite scrolling
  const displayedOrders = useMemo(() => {
    return filteredOrders.slice(0, visibleCount);
  }, [filteredOrders, visibleCount]);

  // IntersectionObserver for Infinite Load
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (first.isIntersecting && visibleCount < filteredOrders.length && !isLoadingMore) {
          setIsLoadingMore(true);
          setTimeout(() => {
            setVisibleCount((prev) => Math.min(prev + 25, filteredOrders.length));
            setIsLoadingMore(false);
          }, 200);
        }
      },
      { threshold: 0.1, rootMargin: '250px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, filteredOrders.length, isLoadingMore]);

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
            Track order fulfillment, assign breeders or stock pets, and manage dispatch &amp; payouts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => loadData(false)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-bold hover:bg-slate-50 transition active:scale-95 cursor-pointer disabled:opacity-50"
            title="Refresh orders list"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" /> Create Order
          </button>
        </div>
      </div>

      {/* Financial Payouts & Settlement Executive Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 bg-white border border-slate-200/80 rounded-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Procurement</span>
            <DollarSign className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="text-xl font-black text-slate-900 mt-1">
            ₹{financialSummary.totalProcurement.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 font-medium">{financialSummary.assignedCount} breeder orders assigned</span>
        </div>

        <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Settled to Breeders</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-xl font-black text-emerald-700 mt-1">
            ₹{financialSummary.settledPayout.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-emerald-700 font-semibold">{financialSummary.settledCount} orders paid with Bank UTR</span>
        </div>

        <div className="p-3.5 bg-amber-50/70 border border-amber-200/80 rounded-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Ready for Disbursal</span>
            <Clock className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="text-xl font-black text-amber-800 mt-1">
            ₹{financialSummary.readyPayout.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-amber-700 font-semibold">{financialSummary.readyCount} orders at clinic / ready</span>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-md">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">In Escrow Hold</span>
            <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="text-xl font-black text-slate-700 mt-1">
            ₹{financialSummary.escrowHold.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 font-medium">{financialSummary.escrowCount} orders awaiting pickup</span>
        </div>
      </div>

      {/* Clean Filter Toolbar */}
      <div className="card-clean p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by Order ID, customer, breed, vendor, or pet ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="border border-slate-200 rounded-md px-2.5 py-1.5 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900"
            >
              <option value="ALL">All Statuses</option>
              <option value="ORDER_RECEIVED">ORDER RECEIVED</option>
              <option value="VENDOR_ASSIGNED">VENDOR ASSIGNED</option>
              <option value="VENDOR_ACCEPTED">VENDOR ACCEPTED</option>
              <option value="VENDOR_REJECTED">VENDOR REJECTED</option>
              <option value="PET_ASSIGNED">PET ASSIGNED</option>
              <option value="PICKUP_ASSIGNED">PICKUP ASSIGNED</option>
              <option value="PICKUP_INSPECTION">PICKUP INSPECTION (AT KENNEL)</option>
              <option value="INSPECTION_FAILED">INSPECTION FAILED</option>
              <option value="PICKUP_ACCEPTED">PICKUP ACCEPTED (EN ROUTE CLINIC)</option>
              <option value="MEDICAL_CHECK">MEDICAL CHECK (AT CLINIC)</option>
              <option value="MEDICAL_APPROVED">MEDICAL APPROVED</option>
              <option value="MEDICAL_FAILED">MEDICAL FAILED</option>
              <option value="READY_FOR_DELIVERY">READY FOR DELIVERY</option>
              <option value="DELIVERY_COMPLETED">DELIVERY COMPLETED</option>
              <option value="CANCELLED_REFUNDED">CANCELLED REFUNDED</option>
            </select>
          </div>

          {/* Payout Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Payout:</span>
            <select
              value={payoutFilter}
              onChange={(e: any) => setPayoutFilter(e.target.value)}
              className="border border-slate-200 rounded-md px-2.5 py-1.5 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900"
            >
              <option value="ALL">All Payouts</option>
              <option value="SETTLED">Settled / Paid (₹)</option>
              <option value="READY">Ready for Payout</option>
              <option value="ESCROW">In Escrow Hold</option>
            </select>
          </div>

          {/* Breeder / Seller Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Breeder / Seller:</span>
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="border border-slate-200 rounded-md px-2.5 py-1.5 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:border-slate-900"
            >
              <option value="ALL">All Breeders &amp; Sellers</option>
              {availableVendors.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
              <option value="UNASSIGNED">Unassigned Only</option>
            </select>
          </div>

          {(statusFilter !== 'ALL' || vendorFilter !== 'ALL' || payoutFilter !== 'ALL' || searchQuery) && (
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setVendorFilter('ALL');
                setPayoutFilter('ALL');
                setSearchQuery('');
              }}
              className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 underline px-1 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Count indicator */}
        <div className="text-[11px] text-slate-500 font-medium shrink-0">
          Showing <strong className="text-slate-900">{Math.min(visibleCount, filteredOrders.length)}</strong> of{' '}
          <strong className="text-slate-900">{filteredOrders.length}</strong> orders
        </div>
      </div>

      {/* Clean 6-Column Zero-Overflow Orders Table */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500 select-none">
                <th className="py-2.5 px-2.5 whitespace-nowrap">Order &amp; Customer</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Breed &amp; Pet</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Breeder</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Agent &amp; Clinic</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Status &amp; Payout</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                    No orders match your filter criteria.
                  </td>
                </tr>
              ) : (
                displayedOrders.map((o) => {
                  const canPayBreeder =
                    Boolean(o.vendorId) &&
                    o.vendorPayoutStatus !== 'SETTLED' &&
                    o.status !== 'CANCELLED_REFUNDED' &&
                    (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ||
                      o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
                      o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT');
                  const recordHref = `/records/${o.orderId}${o.qrAccessToken ? `?t=${encodeURIComponent(o.qrAccessToken)}` : ''}`;

                  const renderPrimaryAction = () => {
                    if (o.status === 'ORDER_RECEIVED' && !o.petId) {
                      return (
                        <button
                          onClick={() => {
                            const firstValid = availableVendors.find(
                              (v: any) => v.onboardingStatus === 'APPROVED' && !v.compliance?.hasExpiredCert
                            );
                            setSelectedVendorId(firstValid?.id || '');
                            setQuotedPriceInput(o.procurementCost ? String(o.procurementCost) : '');
                            setAssigningVendorOrder(o);
                          }}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Store className="w-3 h-3 mr-1" /> Assign Breeder
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_REJECTED') {
                      return (
                        <button
                          onClick={() => {
                            const firstValid = availableVendors.find(
                              (v: any) => v.onboardingStatus === 'APPROVED' && !v.compliance?.hasExpiredCert
                            );
                            setSelectedVendorId(firstValid?.id || '');
                            setQuotedPriceInput(o.procurementCost ? String(o.procurementCost) : '');
                            setAssigningVendorOrder(o);
                          }}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-rose-50 border border-rose-200 text-rose-800 hover:bg-rose-100 transition cursor-pointer"
                        >
                          <Store className="w-3 h-3 mr-1" /> Reassign
                        </button>
                      );
                    }
                    if ((o.status === 'PET_ASSIGNED' || (o.status === 'VENDOR_ACCEPTED' && Boolean(o.petId))) && !o.agentId) {
                      return (
                        <button
                          onClick={() => openAssignAgentModal(o)}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Truck className="w-3 h-3 mr-1" /> Assign Agent
                        </button>
                      );
                    }
                    if (o.status === 'VENDOR_ACCEPTED' && !o.petId && !o.agentId) {
                      return (
                        <button
                          onClick={() => openAllocateModal(o)}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Layers className="w-3 h-3 mr-1" /> Allocate Pet
                        </button>
                      );
                    }
                    if (o.status === 'INSPECTION_FAILED' || o.status === 'MEDICAL_FAILED') {
                      return (
                        <button
                          type="button"
                          onClick={() => setResolvingOrder(o)}
                          className="inline-flex items-center px-2.5 py-1 rounded text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
                        >
                          <AlertCircle className="w-3 h-3 mr-1" /> Resolve
                        </button>
                      );
                    }
                    if (canPayBreeder) {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setSettlingPayoutOrder(o);
                            setPayoutAmountInput(o.procurementCost ? String(o.procurementCost) : '');
                            setPayoutRefInput('');
                            setPayoutNotesInput('');
                            setPayoutProofUrlInput(o.vendorPayoutProofUrl || '');
                            setPayoutError('');
                            setPayoutBankConfirmed(false);
                          }}
                          className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-600 text-white transition cursor-pointer"
                        >
                          <DollarSign className="w-3 h-3 mr-0.5" /> Pay Breeder
                        </button>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => setInspectingOrderDossier(o)}
                        className="inline-flex items-center text-[11px] font-semibold px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                      >
                        <Eye className="w-3 h-3 mr-1 text-slate-500" /> Dossier
                      </button>
                    );
                  };

                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. Order & Customer */}
                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setInspectingOrderDossier(o)}
                            className="font-mono font-bold text-slate-900 text-[11px] hover:text-blue-700 hover:underline cursor-pointer"
                          >
                            {o.orderId}
                          </button>
                          {o.orderSource === 'WOOCOMMERCE' && (
                            <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                              Web
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <Link
                            href={`/admin/customers?q=${encodeURIComponent(o.customerName)}`}
                            className="font-semibold text-slate-800 hover:underline truncate max-w-[130px]"
                          >
                            {o.customerName}
                          </Link>
                          <span className="text-slate-400 font-mono text-[10px]">{o.customerContact}</span>
                        </div>
                      </td>

                      {/* 2. Breed & Pet */}
                      <td className="py-2.5 px-2.5">
                        <Link
                          href={`/admin/categories?q=${encodeURIComponent(o.breed?.name || '')}`}
                          className="font-semibold text-slate-800 hover:underline block truncate max-w-[140px]"
                        >
                          {o.breed?.name || '—'}
                        </Link>
                        <div className="mt-0.5">
                          {o.pet ? (
                            <Link
                              href={`/admin/categories?q=${o.pet.petId}`}
                              className="font-mono font-semibold text-slate-600 hover:text-slate-900 text-[10px] bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded inline-block"
                            >
                              {o.pet.petId}
                            </Link>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">No pet linked</span>
                          )}
                        </div>
                      </td>

                      {/* 3. Breeder */}
                      <td className="py-2.5 px-2.5">
                        {o.vendor ? (
                          <Link
                            href={`/admin/vendors?q=${encodeURIComponent(o.vendor.name)}`}
                            className="text-[11px] font-semibold text-slate-800 hover:underline truncate block max-w-[140px]"
                          >
                            {o.vendor.name}
                          </Link>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Unassigned</span>
                        )}
                        {o.procurementCost ? (
                          o.vendorId && o.vendorPayoutStatus !== 'SETTLED' && o.status !== 'CANCELLED_REFUNDED' ? (
                            <button
                              type="button"
                              onClick={() => openQuoteModal(o)}
                              className="text-[10px] text-slate-600 hover:text-slate-900 hover:underline font-semibold block mt-0.5 cursor-pointer text-left"
                              title="Edit Admin-quoted breeder price"
                            >
                              Quote: ₹{Number(o.procurementCost).toLocaleString('en-IN')}
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-500 font-medium block mt-0.5">
                              Quote: ₹{Number(o.procurementCost).toLocaleString('en-IN')}
                            </span>
                          )
                        ) : o.vendorId && o.status !== 'CANCELLED_REFUNDED' ? (
                          <button
                            type="button"
                            onClick={() => openQuoteModal(o)}
                            className="text-[10px] text-amber-700 hover:text-amber-900 font-bold hover:underline block mt-0.5 cursor-pointer text-left"
                            title="Quote procurement price for this breeder pet order"
                          >
                            + Quote Price
                          </button>
                        ) : null}
                      </td>

                      {/* 4. Agent & Clinic */}
                      <td className="py-2.5 px-2.5">
                        <div className="space-y-0.5 text-[11px]">
                          {o.agent ? (
                            <button
                              type="button"
                              onClick={() => setInspectingAgent({ id: o.agent.id, name: o.agent.name })}
                              className="font-semibold text-slate-800 hover:text-sky-700 hover:underline truncate block max-w-[140px] text-left cursor-pointer"
                            >
                              {o.agent.name}
                            </button>
                          ) : (
                            <span className="text-slate-400 italic block">No agent</span>
                          )}
                          <button
                            type="button"
                            onClick={() => openClinicModal(o)}
                            className="text-[10px] text-teal-700 hover:underline truncate block max-w-[145px] text-left cursor-pointer"
                          >
                            {o.vetClinicName || '+ Assign clinic'}
                          </button>
                        </div>
                      </td>

                      {/* 5. Status & Milestones */}
                      <td className="py-2.5 px-2.5">
                        <div className="space-y-1">
                          <div>{getOrderStatusBadge(o.status, o)}</div>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-slate-500">
                              K:{(o.petId && o.status !== 'ORDER_RECEIVED') || o.documents?.some((d: any) => d.type?.startsWith('KENNEL')) ? '✓' : '·'}{' '}
                              V:{o.medicalRecords?.some((m: any) => m.result === 'APPROVED') || ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status) ? '✓' : '·'}{' '}
                              P:{o.deliveryRecord || o.status === 'DELIVERY_COMPLETED' ? '✓' : '·'}
                            </span>
                            {o.vendorId && o.vendorPayoutStatus === 'SETTLED' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                                Paid
                              </span>
                            )}
                            {o.vendorId && o.vendorPayoutStatus !== 'SETTLED' && o.procurementCost && o.status !== 'CANCELLED_REFUNDED' && o.paymentStatus !== 'REFUNDED' && !canPayBreeder && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                                Escrow
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 6. Clean Primary Action + Overflow Menu */}
                      <td className="py-2.5 px-2.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {renderPrimaryAction()}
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
                              ...(canPayBreeder
                                ? [
                                    {
                                      label: 'Pay Breeder (UTR)',
                                      icon: <DollarSign className="w-3.5 h-3.5 text-amber-600" />,
                                      tone: 'amber' as const,
                                      onClick: () => {
                                        setSettlingPayoutOrder(o);
                                        setPayoutAmountInput(o.procurementCost ? String(o.procurementCost) : '');
                                        setPayoutRefInput('');
                                        setPayoutNotesInput('');
                                        setPayoutProofUrlInput(o.vendorPayoutProofUrl || '');
                                        setPayoutError('');
                                        setPayoutBankConfirmed(false);
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: 'Assign / Edit Clinic',
                                icon: <Stethoscope className="w-3.5 h-3.5 text-teal-600" />,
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

        {/* Clean Infinite Scroll Footer Sentinel */}
        <div ref={sentinelRef} className="py-3.5 border-t border-slate-100 bg-slate-50/50 text-center select-none">
          {visibleCount < filteredOrders.length ? (
            <div className="flex items-center justify-center gap-3">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-slate-900 border-t-transparent animate-spin inline-block"></span>
              <span className="text-xs font-semibold text-slate-500">
                Loading more orders automatically...
              </span>
              <button
                onClick={() => setVisibleCount((prev) => Math.min(prev + 25, filteredOrders.length))}
                className="ml-2 px-3 py-1 text-[11px] font-bold text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 transition"
              >
                Load next 25 ({filteredOrders.length - visibleCount} more)
              </button>
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-400">
              ✓ All {filteredOrders.length} orders loaded
            </div>
          )}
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
                  <Layers className="w-4 h-4 text-purple-600" />
                  Allocate In-Stock Pet to Order
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Order <span className="font-mono font-bold text-slate-800">{allocatingOrder.orderId}</span> for{' '}
                  <span className="font-semibold text-slate-800">{allocatingOrder.breed?.name}</span> ({allocatingOrder.category?.name})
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
              <div className="p-3 rounded-md bg-purple-50/60 border border-purple-100 space-y-1.5 text-purple-900 text-xs">
                <div className="font-bold flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-purple-600" /> Permanent Order-to-Pet Allocation
                </div>
                <p className="text-[11px] text-purple-700">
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
                    className="px-5 py-2 bg-purple-700 text-white rounded-md text-xs font-bold hover:bg-purple-800 transition disabled:opacity-50 flex items-center gap-1.5"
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

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Advance Paid (₹) — Optional
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={createAdvancePaid}
                  onChange={(e) => setCreateAdvancePaid(e.target.value)}
                  placeholder="e.g. 15000 (amount received from customer)"
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                />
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
                  <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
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
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Order <span className="font-mono font-bold text-slate-800">{assigningVendorOrder.orderId}</span> for{' '}
                  <span className="font-semibold text-slate-800">{assigningVendorOrder.breed?.name}</span>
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
                          className="text-sky-700 underline font-semibold ml-1"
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-teal-700 mb-1.5">
                  2. Pre-Assign Veterinary Clinic (Optional 1-Step Routing)
                </label>
                <select
                  value={agentModalClinicId}
                  onChange={(e) => setAgentModalClinicId(e.target.value)}
                  className="w-full border border-teal-200 rounded-md p-2.5 text-xs bg-teal-50/30 font-semibold text-slate-800 focus:outline-none"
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
                  <Stethoscope className="w-4 h-4 text-teal-600" />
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
              <div className="p-3 rounded-md bg-teal-50/70 border border-teal-100 space-y-1 text-teal-900 text-xs">
                <div className="font-bold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-teal-600" /> Mandatory 30-Point Medical Protocol
                  </span>
                  <Link
                    href="/admin/clinics"
                    target="_blank"
                    className="text-[10px] text-teal-700 hover:text-teal-900 font-bold underline inline-flex items-center gap-1"
                  >
                    Manage Clinics Tab ↗
                  </Link>
                </div>
                <p className="text-[11px] text-teal-700 leading-relaxed">
                  Designate the authorized veterinary hospital and examining doctor. Delivery agents transport the pet here after kennel pickup for physical inspection, viral screening, and fitness certification before customer handover.
                </p>
              </div>

              {/* 1. Preset Selector Dropdown */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-teal-700 mb-1.5 flex items-center justify-between">
                  <span>Select From Certified Veterinary Clinics (Presets)</span>
                  {availableClinics.length > 0 && (
                    <span className="text-[10px] font-normal text-slate-400">({availableClinics.length} hubs available)</span>
                  )}
                </label>
                <select
                  value={selectedClinicPresetId}
                  onChange={(e) => handleSelectClinicPreset(e.target.value)}
                  className="w-full border border-teal-200 rounded-md p-2.5 text-xs bg-teal-50/30 font-medium text-slate-800 focus:outline-none"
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
                  className="px-5 py-2 bg-teal-600 text-white rounded-md text-xs font-bold hover:bg-teal-700 transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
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
            <div className="p-5 md:p-6 overflow-y-auto space-y-6 text-xs">
              {/* Stepper Timeline Header */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 p-3 rounded-md bg-slate-50 border border-slate-200/80 select-none">
                <div className="p-2 rounded-md bg-white border border-slate-200 space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-amber-700 uppercase">
                    <span>1. Origin</span>
                    <Store className="w-3 h-3 text-amber-600" />
                  </div>
                  <div className="font-extrabold text-slate-900 truncate">
                    {inspectingOrderDossier.vendor?.name || 'Furora Direct HQ'}
                  </div>
                </div>

                <div className="p-2 rounded-md bg-white border border-slate-200 space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-blue-700 uppercase">
                    <span>2. Agent Custody</span>
                    <Truck className="w-3 h-3 text-blue-600" />
                  </div>
                  <div className="font-extrabold text-slate-900 truncate">
                    {inspectingOrderDossier.agent?.name || 'Agent Pending'}
                  </div>
                </div>

                <div className="p-2 rounded-md bg-white border border-slate-200 space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-teal-700 uppercase">
                    <span>3. Medical Center</span>
                    <Stethoscope className="w-3 h-3 text-teal-600" />
                  </div>
                  <div className="font-extrabold text-slate-900 truncate">
                    {inspectingOrderDossier.vetClinicName ? 'Vet Assigned' : 'Clinic Pending'}
                  </div>
                </div>

                <div className="p-2 rounded-md bg-white border border-slate-200 space-y-0.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-emerald-700 uppercase">
                    <span>4. Destination</span>
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  </div>
                  <div className="font-extrabold text-slate-900 truncate">
                    {inspectingOrderDossier.customerName}
                  </div>
                </div>
              </div>

              {/* 4 Detailed Sections */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* 1. Origin (Where it comes from) */}
                <div className="p-4 rounded-md border border-amber-200/80 bg-amber-50/15 space-y-3">
                  <div className="flex items-center justify-between border-b border-amber-100 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5 text-amber-600" />
                      1. Origin: Breeder Kennel & Pet Details
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      {inspectingOrderDossier.vendor ? 'Breeder Consignment' : 'HQ Stock'}
                    </span>
                  </div>

                  <div className="space-y-2 text-slate-700">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Kennel / Breeder:</span>
                      <strong className="text-slate-900 text-right">
                        {inspectingOrderDossier.vendor?.name || 'Furora Direct HQ (In-House Stock)'}
                      </strong>
                    </div>
                    {inspectingOrderDossier.vendor?.contactPerson && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Contact Person:</span>
                        <span className="font-bold text-slate-800">{inspectingOrderDossier.vendor.contactPerson}</span>
                      </div>
                    )}
                    {inspectingOrderDossier.vendor?.phone && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Phone:</span>
                        <a href={`tel:${inspectingOrderDossier.vendor.phone}`} className="font-mono text-blue-600 hover:underline">
                          {inspectingOrderDossier.vendor.phone}
                        </a>
                      </div>
                    )}
                    {inspectingOrderDossier.vendor?.email && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Email:</span>
                        <span className="text-slate-800 truncate max-w-[200px]">{inspectingOrderDossier.vendor.email}</span>
                      </div>
                    )}
                    {inspectingOrderDossier.vendor?.address && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Pickup Address:</span>
                        <div className="text-right max-w-[220px]">
                          <span className="text-slate-800 block">{inspectingOrderDossier.vendor.address}</span>
                          {inspectingOrderDossier.vendor?.mapUrl && (
                            <a
                              href={inspectingOrderDossier.vendor.mapUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 hover:underline mt-0.5"
                            >
                              <MapPin className="w-2.5 h-2.5 text-emerald-600" /> Google Maps 📍
                            </a>
                          )}
                          {inspectingOrderDossier.vendor?.secondaryAddress && (
                            <div className="mt-1 pt-1 border-t border-slate-200/60 text-[10px] text-slate-500">
                              <span>Alt: {inspectingOrderDossier.vendor.secondaryAddress}</span>
                              {inspectingOrderDossier.vendor?.secondaryMapUrl && (
                                <a
                                  href={inspectingOrderDossier.vendor.secondaryMapUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-600 underline font-semibold ml-1"
                                >
                                  (Alt Maps 📍)
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    {inspectingOrderDossier.vendor?.kennelRegNumber && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Kennel Reg #:</span>
                        <span className="font-mono text-slate-800 bg-amber-100/60 px-1.5 py-0.5 rounded text-[10px]">
                          {inspectingOrderDossier.vendor.kennelRegNumber}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Allocated Pet Micro-Card */}
                  <div className="mt-3 p-3 rounded-md bg-white border border-amber-200/60 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-900">
                        {inspectingOrderDossier.pet?.petId ? `Pet: ${inspectingOrderDossier.pet.petId}` : 'Pet Allocation Pending'}
                      </span>
                      <span className="font-semibold text-slate-500">
                        {inspectingOrderDossier.breed?.name || inspectingOrderDossier.category?.name}
                      </span>
                    </div>
                    {inspectingOrderDossier.pet && (
                      <div className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-600 pt-1 border-t border-slate-100">
                        <div>Sex: <strong>{inspectingOrderDossier.pet.sex || 'N/A'}</strong></div>
                        <div>Colour: <strong>{inspectingOrderDossier.pet.colour || 'N/A'}</strong></div>
                        <div className="col-span-2">
                          Microchip: <strong className="font-mono text-emerald-700">{inspectingOrderDossier.pet.microchipNumber || 'Pending'}</strong>
                        </div>
                        {inspectingOrderDossier.pet.fatherName && (
                          <div className="col-span-2 truncate">Sire: {inspectingOrderDossier.pet.fatherName}</div>
                        )}
                        {inspectingOrderDossier.pet.motherName && (
                          <div className="col-span-2 truncate">Dam: {inspectingOrderDossier.pet.motherName}</div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Transit (Who delivered) */}
                <div className="p-4 rounded-md border border-blue-200/80 bg-blue-50/15 space-y-3">
                  <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-blue-600" />
                      2. Transit & Custody: Delivery Ops Agent
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                      {inspectingOrderDossier.agent ? 'Agent Assigned' : 'Unassigned'}
                    </span>
                  </div>

                  <div className="space-y-2 text-slate-700">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Agent Name:</span>
                      <strong className="text-slate-900">
                        {inspectingOrderDossier.agent?.name || 'Agent Not Assigned Yet'}
                      </strong>
                    </div>
                    {inspectingOrderDossier.agent?.phone && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Agent Phone:</span>
                        <a href={`tel:${inspectingOrderDossier.agent.phone}`} className="font-mono text-blue-600 hover:underline">
                          {inspectingOrderDossier.agent.phone}
                        </a>
                      </div>
                    )}
                    {inspectingOrderDossier.agent?.email && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Agent Email:</span>
                        <span className="text-slate-800 truncate max-w-[200px]">{inspectingOrderDossier.agent.email}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Assigned Date:</span>
                      <span className="text-slate-700">
                        {new Date(inspectingOrderDossier.updatedAt || inspectingOrderDossier.createdAt).toLocaleString('en-GB')}
                      </span>
                    </div>
                  </div>

                  {/* Pickup Inspection Snapshot */}
                  <div className="mt-3 p-3 rounded-md bg-white border border-blue-200/60 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-900">Kennel Physical Pickup Check</span>
                      <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                        {inspectingOrderDossier.inspections?.[0]?.result || (inspectingOrderDossier.petPhotoAtPickup ? 'PASSED' : 'Pending Check')}
                      </span>
                    </div>
                    {inspectingOrderDossier.inspections?.[0]?.notes && (
                      <p className="text-[11px] text-slate-600 italic">
                        &quot;{inspectingOrderDossier.inspections[0].notes}&quot;
                      </p>
                    )}
                    {(inspectingOrderDossier.petPhotoAtPickup || inspectingOrderDossier.inspections?.[0]?.photos?.[0]) && (
                      <div className="pt-1">
                        <span className="text-[10px] font-bold text-slate-400 block mb-1">Pickup Photo Evidence:</span>
                        <a
                          href={inspectingOrderDossier.petPhotoAtPickup || inspectingOrderDossier.inspections[0].photos[0]}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block relative w-20 h-20 rounded overflow-hidden border border-slate-200 group"
                        >
                          <img
                            src={inspectingOrderDossier.petPhotoAtPickup || inspectingOrderDossier.inspections[0].photos[0]}
                            alt="Pickup evidence"
                            className="w-full h-full object-cover group-hover:scale-105 transition"
                          />
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Veterinary Medical Location */}
                <div className="p-4 rounded-md border border-teal-200/80 bg-teal-50/15 space-y-3">
                  <div className="flex items-center justify-between border-b border-teal-100 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
                      3. Medical Location: Veterinary Center
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const target = inspectingOrderDossier;
                        setInspectingOrderDossier(null);
                        openClinicModal(target);
                      }}
                      className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-100 text-teal-800 hover:bg-teal-200 transition cursor-pointer"
                    >
                      Edit Clinic
                    </button>
                  </div>

                  <div className="space-y-2 text-slate-700">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Designated Clinic:</span>
                      <strong className="text-slate-900 text-right">
                        {inspectingOrderDossier.vetClinicName || inspectingOrderDossier.clinic?.name || 'Not assigned yet'}
                      </strong>
                    </div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Registered Doctor:</span>
                      <span className="font-semibold text-slate-800 text-right">
                        {inspectingOrderDossier.vetDoctorName || inspectingOrderDossier.clinic?.doctorName || 'Not recorded'}
                      </span>
                    </div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Viral Screening:</span>
                      {inspectingOrderDossier.status === 'MEDICAL_FAILED' ? (
                        <span className="font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded text-[10px]">
                          Failed Medical Screen
                        </span>
                      ) : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(inspectingOrderDossier.status) ? (
                        <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded text-[10px]">
                          Parvo / Distemper Negative
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded text-[10px]">
                          Pending Veterinary Check
                        </span>
                      )}
                    </div>
                  </div>

                  {inspectingOrderDossier.medicalCertUrl && (
                    <div className="pt-2 border-t border-teal-100">
                      <a
                        href={inspectingOrderDossier.medicalCertUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-teal-700 font-bold hover:underline text-[11px]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View Signed Vet Health Fitness Certificate &rarr;</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* 4. Destination (Where it delivered) */}
                <div className="p-4 rounded-md border border-emerald-200/80 bg-emerald-50/15 space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      4. Destination: Customer Delivery Handover
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {inspectingOrderDossier.status === 'DELIVERY_COMPLETED'
                        ? 'Delivered'
                        : inspectingOrderDossier.paymentMode === 'ADVANCE_COD' &&
                          inspectingOrderDossier.paymentStatus === 'PAID'
                        ? 'Advance Paid (COD Bal.)'
                        : inspectingOrderDossier.paymentStatus}
                    </span>
                  </div>

                  <div className="space-y-2 text-slate-700">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Customer Name:</span>
                      <strong className="text-slate-900">{inspectingOrderDossier.customerName}</strong>
                    </div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Phone:</span>
                      <a href={`tel:${inspectingOrderDossier.customerContact}`} className="font-mono text-blue-600 hover:underline">
                        {inspectingOrderDossier.customerContact}
                      </a>
                    </div>
                    {inspectingOrderDossier.customerEmail && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Email:</span>
                        <span className="text-slate-800 font-medium">{inspectingOrderDossier.customerEmail}</span>
                      </div>
                    )}
                    {(inspectingOrderDossier.preferredGender || inspectingOrderDossier.preferredColour) && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-slate-400 font-semibold">Preferences:</span>
                        <div className="flex items-center gap-1">
                          {inspectingOrderDossier.preferredGender && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                              {inspectingOrderDossier.preferredGender}
                            </span>
                          )}
                          {inspectingOrderDossier.preferredColour && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-100">
                              {inspectingOrderDossier.preferredColour}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Address:</span>
                      <span className="text-right text-slate-800 max-w-[220px]">{inspectingOrderDossier.deliveryAddress}</span>
                    </div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Package:</span>
                      <span className="text-slate-800">{inspectingOrderDossier.productOrPackage}</span>
                    </div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 font-semibold">Mode / Source:</span>
                      <span className="text-slate-800 font-mono text-[10px]">
                        {inspectingOrderDossier.paymentMode || 'FULL_PREPAID'} • {inspectingOrderDossier.orderSource || 'WEBSITE'}
                      </span>
                    </div>
                    {inspectingOrderDossier.advancePaid > 0 && (
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-slate-400 font-semibold">Advance Paid:</span>
                        <span className="font-mono font-bold text-emerald-700">
                          ₹{Number(inspectingOrderDossier.advancePaid).toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}
                    {inspectingOrderDossier.internalNotes && (
                      <div className="mt-2 p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-md text-amber-950 text-xs">
                        <strong className="block font-bold text-amber-900 mb-0.5">Admin HQ Internal Notes:</strong>
                        <p className="text-[11px] leading-relaxed">{inspectingOrderDossier.internalNotes}</p>
                      </div>
                    )}
                  </div>

                  {/* Proof of Delivery Card */}
                  {inspectingOrderDossier.deliveryRecord && (
                    <div className="mt-3 p-3 rounded-md bg-white border border-emerald-200/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-900">Handover Proof (POD)</span>
                        <span className="text-emerald-700 font-mono font-bold text-[10px]">OTP Verified</span>
                      </div>
                      {inspectingOrderDossier.deliveryRecord.dateTime && (
                        <div className="text-[10px] text-slate-500">
                          Handover at: {new Date(inspectingOrderDossier.deliveryRecord.dateTime).toLocaleString('en-GB')}
                        </div>
                      )}
                      {inspectingOrderDossier.deliveryRecord.photo && (
                        <a
                          href={inspectingOrderDossier.deliveryRecord.photo}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block relative w-20 h-20 rounded overflow-hidden border border-slate-200 group mt-1"
                        >
                          <img
                            src={inspectingOrderDossier.deliveryRecord.photo}
                            alt="POD Photo"
                            className="w-full h-full object-cover group-hover:scale-105 transition"
                          />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* 5. Vendor Procurement Financials & Settlement Record */}
                <div className="col-span-1 md:col-span-2 p-4 rounded-md border border-emerald-200/80 bg-emerald-50/20 space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                      5. Breeder / Seller Financial Settlement &amp; Payout Audit
                    </span>
                    <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
                      inspectingOrderDossier.vendorPayoutStatus === 'SETTLED'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(inspectingOrderDossier.status) || inspectingOrderDossier.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' || inspectingOrderDossier.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
                        ? 'bg-amber-100 text-amber-900 border border-amber-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}>
                      {inspectingOrderDossier.vendorPayoutStatus === 'SETTLED'
                        ? 'SETTLED (Verified Transfer)'
                        : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(inspectingOrderDossier.status) || inspectingOrderDossier.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' || inspectingOrderDossier.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
                        ? 'READY FOR PAYOUT'
                        : 'HELD IN ESCROW'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-700 text-xs">
                    <div className="space-y-2">
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-slate-500 font-semibold">Agreed Procurement Cost:</span>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900 text-sm">
                            {inspectingOrderDossier.procurementCost
                              ? `₹${inspectingOrderDossier.procurementCost.toLocaleString('en-IN')}`
                              : 'Pending Admin Quote'}
                          </span>
                          {inspectingOrderDossier.vendorId &&
                            inspectingOrderDossier.vendorPayoutStatus !== 'SETTLED' &&
                            inspectingOrderDossier.status !== 'CANCELLED_REFUNDED' && (
                              <button
                                type="button"
                                onClick={() => openQuoteModal(inspectingOrderDossier)}
                                className="px-2 py-0.5 rounded text-[10px] font-bold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                              >
                                {inspectingOrderDossier.procurementCost ? 'Edit Quote' : 'Quote Price'}
                              </button>
                            )}
                        </div>
                      </div>

                      {inspectingOrderDossier.vendorPayoutRef && (
                        <div className="flex justify-between items-center">
                          <span className="text-slate-500 font-semibold">Bank UTR / Transaction Ref:</span>
                          <div className="flex items-center gap-1.5">
                            <code className="font-mono font-bold text-emerald-800 bg-emerald-100/70 px-2 py-0.5 rounded text-[11px]">
                              {inspectingOrderDossier.vendorPayoutRef}
                            </code>
                            <button
                              type="button"
                              onClick={() => handleCopyBankDetail(inspectingOrderDossier.vendorPayoutRef, 'dossierUtr')}
                              className="p-1 rounded hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                              title="Copy UTR Reference"
                            >
                              {copiedBankField === 'dossierUtr' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-slate-500" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {inspectingOrderDossier.vendorPayoutAt && (
                        <div className="flex justify-between items-center">
                          <span className="text-slate-500 font-semibold">Disbursal Timestamp:</span>
                          <span className="font-medium text-slate-800 font-mono text-[11px]">
                            {new Date(inspectingOrderDossier.vendorPayoutAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                      )}

                      {inspectingOrderDossier.vendorPayoutProofUrl && (
                        <div className="flex justify-between items-center">
                          <span className="text-slate-500 font-semibold">Payment Receipt / Proof:</span>
                          <a
                            href={inspectingOrderDossier.vendorPayoutProofUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] hover:bg-emerald-100"
                          >
                            <FileText className="w-3 h-3" />
                            <span>View Receipt</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      )}

                      {inspectingOrderDossier.vendorPayoutNotes && (
                        <div className="flex justify-between items-start gap-2">
                          <span className="text-slate-500 font-semibold">Settlement Notes:</span>
                          <span className="text-slate-800 italic text-right max-w-[240px] text-[11px]">{inspectingOrderDossier.vendorPayoutNotes}</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 p-3 rounded-md bg-white border border-emerald-100 text-[11px]">
                      <div className="font-bold text-slate-900 text-xs mb-1">Breeder Payout Account Details</div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Beneficiary:</span>
                        <span className="font-semibold text-slate-800">{inspectingOrderDossier.vendor?.bankAccountName || inspectingOrderDossier.vendor?.name || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Bank Name:</span>
                        <span className="text-slate-800">{inspectingOrderDossier.vendor?.bankName || 'Direct Netbanking'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Account #:</span>
                        <span className="font-mono text-slate-800">{inspectingOrderDossier.vendor?.bankAccountNumber ? `••••${inspectingOrderDossier.vendor.bankAccountNumber.slice(-4)}` : 'On File'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">IFSC:</span>
                        <span className="font-mono font-bold text-slate-800">{inspectingOrderDossier.vendor?.bankIfsc || 'N/A'}</span>
                      </div>
                      {inspectingOrderDossier.vendor?.bankDetailsDoc && (
                        <div className="pt-1.5 border-t border-slate-100 flex justify-end">
                          <a
                            href={inspectingOrderDossier.vendor.bankDetailsDoc}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-700 hover:text-emerald-900 font-bold hover:underline inline-flex items-center gap-1 text-[10px]"
                          >
                            <FileText className="w-3 h-3" />
                            <span>View Passbook / Cheque PDF ↗</span>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action button in dossier strictly once clinic check is completed (not before medical approval) */}
                  {inspectingOrderDossier.vendorId &&
                    inspectingOrderDossier.vendorPayoutStatus !== 'SETTLED' &&
                    inspectingOrderDossier.status !== 'CANCELLED_REFUNDED' &&
                    (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(inspectingOrderDossier.status) ||
                      inspectingOrderDossier.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
                      inspectingOrderDossier.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT') && (
                    <div className="pt-2 border-t border-emerald-100 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSettlingPayoutOrder(inspectingOrderDossier);
                          setPayoutAmountInput(inspectingOrderDossier.procurementCost ? String(inspectingOrderDossier.procurementCost) : '');
                          setPayoutRefInput('');
                          setPayoutNotesInput('');
                          setPayoutProofUrlInput(inspectingOrderDossier.vendorPayoutProofUrl || '');
                          setPayoutError('');
                          setPayoutBankConfirmed(false);
                        }}
                        className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        <span>Disburse & Record Payout Now</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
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
          VENDOR PAYOUT SETTLEMENT MODAL (NON-AUTOMATIC RAZORPAY / UTR)
      ======================================================== */}
      {settlingPayoutOrder && (() => {
        const payoutVendor = settlingPayoutOrder.vendor;
        const payoutIfscInvalid = Boolean(payoutVendor?.bankIfsc && !isValidIfsc(payoutVendor.bankIfsc));
        const payoutAccInvalid = Boolean(payoutVendor?.bankAccountNumber && !isValidAccountNumber(payoutVendor.bankAccountNumber));
        const payoutBankVerified = Boolean(payoutVendor?.bankVerified) && !payoutIfscInvalid && !payoutAccInvalid;
        const payoutRequiresConfirm = !payoutBankVerified;

        return (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop animate-fadeIn"
          onClick={() => setSettlingPayoutOrder(null)}
        >
          <div
            className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto overscroll-contain my-auto modal-content-scroll animate-scaleUp bg-white border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Settle Breeder / Seller Procurement Payout</h3>
                  <p className="text-[11px] text-slate-400">
                    Order <span className="font-mono font-bold text-slate-800">{settlingPayoutOrder.orderId}</span> • Delivered to Medical Hub
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSettlingPayoutOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {payoutError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{payoutError}</span>
              </div>
            )}

            {/* Vendor Beneficiary Bank Details Card with One-Click Copy */}
            <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap font-bold text-slate-900 border-b border-slate-200 pb-2.5">
                <span className="flex items-center gap-1.5 text-slate-900">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <span className="font-extrabold">Breeder / Seller Beneficiary Bank Account</span>
                </span>
                {payoutBankVerified ? (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    Bank Verified
                  </span>
                ) : payoutIfscInvalid || payoutAccInvalid ? (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 text-rose-600" />
                    Invalid Format
                  </span>
                ) : (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 text-amber-600" />
                    Unverified Bank
                  </span>
                )}
              </div>

              {payoutRequiresConfirm && (
                <div className={`p-2.5 rounded-md border text-[11px] flex items-start gap-2 ${
                  payoutIfscInvalid || payoutAccInvalid
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}>
                  <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${payoutIfscInvalid || payoutAccInvalid ? 'text-rose-600' : 'text-amber-600'}`} />
                  <div className="space-y-0.5">
                    {payoutIfscInvalid && (
                      <p className="font-bold">
                        Invalid IFSC: &ldquo;{payoutVendor.bankIfsc}&rdquo; ({normalizeIfsc(payoutVendor.bankIfsc).length} chars — must be 11 characters).
                      </p>
                    )}
                    {payoutAccInvalid && (
                      <p className="font-bold">
                        Invalid Account Number: must be 9–18 numeric digits.
                      </p>
                    )}
                    {!payoutVendor?.bankVerified && (
                      <p>
                        This breeder&apos;s bank details have not yet been verified against their cancelled cheque / passbook.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Grid of Bank Details with One-Click Copy Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* 1. Beneficiary Name */}
                <div className="p-2.5 rounded-md bg-white border border-slate-200/80 flex items-center justify-between">
                  <div className="min-w-0 pr-2">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">Beneficiary Name</span>
                    <span className="font-bold text-slate-900 text-xs truncate block" title={settlingPayoutOrder.vendor?.bankAccountName || settlingPayoutOrder.vendor?.name}>
                      {settlingPayoutOrder.vendor?.bankAccountName || settlingPayoutOrder.vendor?.name || 'Partner On File'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyBankDetail(settlingPayoutOrder.vendor?.bankAccountName || settlingPayoutOrder.vendor?.name || '', 'name')}
                    className="px-2 py-1 rounded text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition flex items-center gap-1 cursor-pointer shrink-0"
                    title="Copy Beneficiary Name"
                  >
                    {copiedBankField === 'name' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-slate-500" />}
                    <span>{copiedBankField === 'name' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {/* 2. Bank Name */}
                <div className="p-2.5 rounded-md bg-white border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">Bank Name</span>
                  <span className="font-bold text-slate-900 text-xs">
                    {settlingPayoutOrder.vendor?.bankName || (settlingPayoutOrder.vendor?.bankDetailsDoc ? 'Check Uploaded Document' : 'Pending Verification')}
                  </span>
                </div>

                {/* 3. Bank Account Number with One-Click Copy */}
                <div className="p-2.5 rounded-md bg-white border border-indigo-200 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] font-bold uppercase text-indigo-700 block tracking-wider">Account Number</span>
                    <span className={`block font-mono font-bold text-xs break-all ${settlingPayoutOrder.vendor?.bankAccountNumber ? 'text-slate-900' : 'text-slate-400 font-normal italic'}`}>
                      {settlingPayoutOrder.vendor?.bankAccountNumber || (settlingPayoutOrder.vendor?.bankDetailsDoc ? 'Refer to attached cheque' : 'Not Provided')}
                    </span>
                  </div>
                  {settlingPayoutOrder.vendor?.bankAccountNumber ? (
                    <button
                      type="button"
                      onClick={() => handleCopyBankDetail(settlingPayoutOrder.vendor.bankAccountNumber, 'acc')}
                      className="px-2 py-1 rounded text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center gap-1 cursor-pointer shrink-0 active:scale-95 whitespace-nowrap"
                      title="Copy Account Number"
                    >
                      {copiedBankField === 'acc' ? <Check className="w-3 h-3 text-white" /> : <Copy className="w-3 h-3 text-white" />}
                      <span>{copiedBankField === 'acc' ? 'Copied!' : 'Copy A/C'}</span>
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic shrink-0">No A/C #</span>
                  )}
                </div>

                {/* 4. IFSC Code with One-Click Copy */}
                <div className="p-2.5 rounded-md bg-white border border-indigo-200 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] font-bold uppercase text-indigo-700 block tracking-wider">IFSC Code</span>
                    <span className={`block font-mono font-bold text-xs break-all uppercase ${settlingPayoutOrder.vendor?.bankIfsc ? 'text-slate-900' : 'text-slate-400 font-normal italic'}`}>
                      {settlingPayoutOrder.vendor?.bankIfsc || (settlingPayoutOrder.vendor?.bankDetailsDoc ? 'Refer to attached cheque' : 'Not Provided')}
                    </span>
                  </div>
                  {settlingPayoutOrder.vendor?.bankIfsc ? (
                    <button
                      type="button"
                      onClick={() => handleCopyBankDetail(settlingPayoutOrder.vendor.bankIfsc, 'ifsc')}
                      className="px-2 py-1 rounded text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center gap-1 cursor-pointer shrink-0 active:scale-95 whitespace-nowrap"
                      title="Copy IFSC Code"
                    >
                      {copiedBankField === 'ifsc' ? <Check className="w-3 h-3 text-white" /> : <Copy className="w-3 h-3 text-white" />}
                      <span>{copiedBankField === 'ifsc' ? 'Copied!' : 'Copy IFSC'}</span>
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic shrink-0">No IFSC</span>
                  )}
                </div>
              </div>

              {/* Uploaded Bank Passbook / Canceled Cheque PDF Link */}
              {settlingPayoutOrder.vendor?.bankDetailsDoc && (
                <div className="pt-1.5 flex items-center justify-between text-[11px] border-t border-indigo-100">
                  <span className="text-slate-500 font-medium">Uploaded Bank Verification Proof:</span>
                  <a
                    href={settlingPayoutOrder.vendor.bankDetailsDoc}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-indigo-600 hover:text-indigo-800 hover:underline"
                  >
                    <FileText className="w-3 h-3" />
                    <span>View Canceled Cheque / Passbook PDF ↗</span>
                  </a>
                </div>
              )}
            </div>

            {/* Mode B: Assisted Disbursal Instructions Banner */}
            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-md text-amber-950 text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 leading-relaxed">
                <span className="font-extrabold text-amber-900 block">Mode B: Assisted Disbursal (One-Click Copy)</span>
                <p className="text-[11px] text-amber-800">
                  Copy the vendor&apos;s verified bank account and IFSC code above into your <strong>Payment Gateway</strong> (Payouts / Bank Transfer) or <strong>Bank Netbanking (IMPS / NEFT)</strong>. Once transferred, record the official Bank UTR or Payment Reference below to mark this escrow settlement complete.
                </p>
              </div>
            </div>

            <form onSubmit={handleSettlePayout} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Agreed Payout Amount (₹) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={payoutAmountInput}
                    onChange={(e) => setPayoutAmountInput(e.target.value)}
                    className="w-full pl-8 pr-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Payment Transaction ID / Bank UTR Reference *
                </label>
                <input
                  type="text"
                  required
                  value={payoutRefInput}
                  onChange={(e) => setPayoutRefInput(e.target.value)}
                  placeholder="e.g. UTR20261128001928 / pay_Nxxxxxxxxxxx / IMPS"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-slate-900 bg-white"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Enter the bank transfer UTR or payment transaction reference to permanently clear vendor escrow.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Settlement Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payoutNotesInput}
                  onChange={(e) => setPayoutNotesInput(e.target.value)}
                  placeholder="e.g. Transferred after physical 10-point check at Vadodara Medical Center"
                  className="w-full px-3 py-2 border border-slate-200 rounded-md text-xs text-slate-800 focus:outline-none focus:border-slate-900 bg-white"
                />
              </div>

              <FileUploadField
                label="Payment Receipt / Transfer Proof (Optional)"
                badge="Visible to Breeder"
                badgeColor="bg-emerald-50 text-emerald-700 border border-emerald-200"
                description="Upload the bank transfer screenshot or PDF receipt. It will be shown in the breeder's Settlement Voucher and linked in their payout email."
                value={payoutProofUrlInput}
                onChange={(url) => setPayoutProofUrlInput(url)}
                folder="orders/payouts"
                required={false}
              />

              {payoutRequiresConfirm && (
                <label className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={payoutBankConfirmed}
                    onChange={(e) => setPayoutBankConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
                  />
                  <span className="text-[11px] font-semibold text-amber-950">
                    I confirmed this bank account &amp; IFSC before transferring.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSettlingPayoutOrder(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payoutSubmitting || (payoutRequiresConfirm && !payoutBankConfirmed)}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-bold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {payoutSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Recording...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm & Disburse Payout</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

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
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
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
