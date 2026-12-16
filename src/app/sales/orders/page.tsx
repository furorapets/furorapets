'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ClipboardList,
  Search,
  Plus,
  RefreshCw,
  ShoppingBag,
  Store,
  Truck,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  User,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  X,
  ExternalLink,
  Filter,
  CreditCard,
  QrCode,
  Lock,
  Stethoscope,
  RotateCcw,
  MessageSquare,
  Send,
  History,
  FileText,
} from 'lucide-react';
import { useSession } from '@/context/session-context';

function SalesOrdersContent() {
  const { currentUser } = useSession();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const initialStatus = searchParams.get('status') || 'ALL';

  const [orders, setOrders] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [availablePets, setAvailablePets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState(initialStatus);

  // Create Booking Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createCatId, setCreateCatId] = useState('');
  const [createBreedId, setCreateBreedId] = useState('');
  const hasInitializedCreateDefaults = useRef(false);
  const [createCustomerName, setCreateCustomerName] = useState('');
  const [createCustomerContact, setCreateCustomerContact] = useState('');
  const [createCustomerEmail, setCreateCustomerEmail] = useState('');
  const [createDeliveryAddress, setCreateDeliveryAddress] = useState('');
  const [createPreferredGender, setCreatePreferredGender] = useState('Any');
  const [createPreferredColour, setCreatePreferredColour] = useState('');
  const [createInternalNotes, setCreateInternalNotes] = useState('');
  const [createPackage, setCreatePackage] = useState('Standard Verified Pet Delivery Package');
  const [createPaymentStatus, setCreatePaymentStatus] = useState('PAID');
  const [createPaymentMode, setCreatePaymentMode] = useState('ADVANCE_COD');
  const [createAdvancePaid, setCreateAdvancePaid] = useState('15000');
  const [createOrderSource, setCreateOrderSource] = useState('DIRECT_SALES_ENQUIRY');
  const [createSelectedPetId, setCreateSelectedPetId] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  const [bookingSuccessToast, setBookingSuccessToast] = useState<string | null>(null);

  // Inspect Modal & Coordination Note State
  const [inspectingOrder, setInspectingOrder] = useState<any | null>(null);
  const [salesNoteText, setSalesNoteText] = useState('');
  const [salesNoteTag, setSalesNoteTag] = useState('');
  const [salesRefundRequested, setSalesRefundRequested] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteFeedback, setNoteFeedback] = useState('');

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ordersRes, catsRes, petsRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/categories'),
        fetch('/api/pets?status=AVAILABLE'),
      ]);

      const ordersData = await ordersRes.json();
      const catsData = await catsRes.json();
      const petsData = await petsRes.json();

      if (ordersData.success) {
        const list = ordersData.data || [];
        setOrders(list);
        setInspectingOrder((curr: any | null) => {
          if (!curr) return null;
          return list.find((o: any) => o.id === curr.id) || curr;
        });
      }
      if (catsData.success) {
        const cats = catsData.data || [];
        setCategories(cats);
        if (cats.length > 0 && !hasInitializedCreateDefaults.current) {
          hasInitializedCreateDefaults.current = true;
          setCreateCatId(cats[0].id);
          if (cats[0].breeds?.length > 0) {
            setCreateBreedId(cats[0].breeds[0].id);
          }
        }
      }
      if (petsData.success) setAvailablePets(petsData.data || []);
    } catch (e) {
      console.error('Failed to load sales orders data', e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const onFocus = () => loadData(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadData(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [currentUser]);

  const handleCategoryChange = (catId: string) => {
    setCreateCatId(catId);
    const cat = categories.find((c) => c.id === catId);
    if (cat && cat.breeds && cat.breeds.length > 0) {
      setCreateBreedId(cat.breeds[0].id);
    } else {
      setCreateBreedId('');
    }
    setCreateSelectedPetId('');
  };

  const activeBreeds = useMemo(() => {
    const cat = categories.find((c) => c.id === createCatId);
    return cat ? cat.breeds || [] : [];
  }, [categories, createCatId]);

  const petsForSelectedBreed = useMemo(() => {
    if (!createBreedId) return availablePets;
    return availablePets.filter((p) => p.breedId === createBreedId || p.breed?.id === createBreedId);
  }, [availablePets, createBreedId]);

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createCatId || !createBreedId || !createCustomerName || !createCustomerContact || !createDeliveryAddress) {
      setCreateError('Please fill in Customer Name, Contact Number, Delivery Address, Category, and Breed.');
      return;
    }

    setCreateSubmitting(true);
    setCreateError('');

    try {
      const payload: any = {
        categoryId: createCatId,
        breedId: createBreedId,
        customerName: createCustomerName.trim(),
        customerContact: createCustomerContact.trim(),
        customerEmail: createCustomerEmail.trim() || undefined,
        deliveryAddress: createDeliveryAddress.trim(),
        productOrPackage: createPackage,
        paymentStatus: createPaymentStatus,
        paymentMode: createPaymentMode,
        advancePaid: createAdvancePaid ? Number(createAdvancePaid) : 0,
        orderSource: createOrderSource,
        preferredGender: createPreferredGender,
        preferredColour: createPreferredColour.trim() || undefined,
        internalNotes: createInternalNotes.trim() || undefined,
      };

      if (createSelectedPetId) {
        payload.petId = createSelectedPetId;
      }

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to place booking order.');
      }

      setBookingSuccessToast(`Booking placed successfully: ${data.data.orderId}`);
      setTimeout(() => setBookingSuccessToast(null), 5000);

      setCreateCustomerName('');
      setCreateCustomerContact('');
      setCreateCustomerEmail('');
      setCreateDeliveryAddress('');
      setCreatePreferredGender('Any');
      setCreatePreferredColour('');
      setCreateInternalNotes('');
      setCreateSelectedPetId('');
      setIsCreateModalOpen(false);

      await loadData();
    } catch (err: any) {
      setCreateError(err.message || 'An unexpected error occurred.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const openInspectModal = (order: any) => {
    setInspectingOrder(order);
    setSalesNoteText('');
    setSalesNoteTag('');
    setSalesRefundRequested(false);
    setNoteFeedback('');
  };

  const handleSaveSalesNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingOrder || !salesNoteText.trim()) return;
    setSavingNote(true);
    setNoteFeedback('');
    try {
      const res = await fetch(`/api/orders/${inspectingOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_SALES_NOTE',
          note: salesNoteText.trim(),
          tag: salesNoteTag || undefined,
          refundRequested: salesRefundRequested,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save coordination note');
      }
      const trimmedNote = salesNoteText.trim();
      const appliedTag = salesNoteTag;
      const wasRefundReq = salesRefundRequested;
      setSalesNoteText('');
      setSalesNoteTag('');
      setSalesRefundRequested(false);
      setNoteFeedback(
        wasRefundReq
          ? 'Note saved and HQ Admin alerted for refund review.'
          : 'Coordination call note added to booking timeline.'
      );
      setInspectingOrder((curr: any | null) => {
        if (!curr || curr.id !== inspectingOrder.id) return curr;
        const syntheticAudit = {
          id: `local_${Date.now()}`,
          action: wasRefundReq ? 'SALES_REFUND_REQUESTED' : 'SALES_NOTE_ADDED',
          fromState: curr.status,
          toState: curr.status,
          actorName: currentUser?.name || 'Sales Executive',
          actorRole: currentUser?.role || 'SALES',
          timestamp: new Date().toISOString(),
          meta: { note: trimmedNote, tag: appliedTag || undefined, refundRequested: wasRefundReq },
        };
        return {
          ...curr,
          internalNotes: data.data?.internalNotes || curr.internalNotes,
          auditLogs: [syntheticAudit, ...(Array.isArray(curr.auditLogs) ? curr.auditLogs : [])],
        };
      });
      await loadData(true);
    } catch (err: any) {
      setNoteFeedback(`Error: ${err.message}`);
    } finally {
      setSavingNote(false);
    }
  };

  // Filter orders
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const q = searchQuery.toLowerCase().trim();
      const matchQuery =
        !q ||
        order.orderId?.toLowerCase().includes(q) ||
        order.customerName?.toLowerCase().includes(q) ||
        order.customerContact?.toLowerCase().includes(q) ||
        order.deliveryAddress?.toLowerCase().includes(q) ||
        order.pet?.petId?.toLowerCase().includes(q) ||
        order.breed?.name?.toLowerCase().includes(q) ||
        order.vendor?.name?.toLowerCase().includes(q) ||
        order.agent?.name?.toLowerCase().includes(q) ||
        order.category?.name?.toLowerCase().includes(q);

      if (!matchQuery) return false;

      if (statusFilter === 'ALL') return true;
      if (statusFilter === 'ATTENTION_FAILED') {
        return ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(order.status);
      }
      if (statusFilter === 'REFUNDED') {
        return order.status === 'CANCELLED_REFUNDED' || order.paymentStatus === 'REFUNDED';
      }
      if (statusFilter === 'IN_FULFILLMENT') {
        return [
          'ORDER_RECEIVED',
          'VENDOR_ASSIGNED',
          'VENDOR_ACCEPTED',
          'PET_ASSIGNED',
          'PICKUP_ASSIGNED',
          'PICKUP_INSPECTION',
          'PICKUP_ACCEPTED',
          'MEDICAL_CHECK',
        ].includes(order.status);
      }
      if (statusFilter === 'DISPATCHED') {
        return ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(order.status);
      }
      if (statusFilter === 'DELIVERED') {
        return ['DELIVERY_COMPLETED'].includes(order.status);
      }
      return order.status === statusFilter;
    });
  }, [orders, searchQuery, statusFilter]);

  // Metrics
  const metrics = useMemo(() => {
    const total = orders.length;
    const pendingFulfillment = orders.filter((o) =>
      [
        'ORDER_RECEIVED',
        'VENDOR_ASSIGNED',
        'VENDOR_ACCEPTED',
        'PET_ASSIGNED',
        'PICKUP_ASSIGNED',
        'PICKUP_INSPECTION',
        'PICKUP_ACCEPTED',
        'MEDICAL_CHECK',
      ].includes(o.status)
    ).length;
    const inTransit = orders.filter((o) =>
      ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(o.status)
    ).length;
    const failedAttention = orders.filter((o) =>
      ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(o.status)
    ).length;
    const delivered = orders.filter((o) => ['DELIVERY_COMPLETED'].includes(o.status)).length;
    const refunded = orders.filter((o) => o.status === 'CANCELLED_REFUNDED' || o.paymentStatus === 'REFUNDED').length;

    return { total, pendingFulfillment, inTransit, failedAttention, delivered, refunded };
  }, [orders]);

  const getStatusBadge = (status: string, paymentStatus?: string) => {
    if (status === 'CANCELLED_REFUNDED' || paymentStatus === 'REFUNDED') {
      return { label: 'Cancelled & Refunded', bg: 'bg-rose-100 text-rose-800 border-rose-300' };
    }
    switch (status) {
      case 'ORDER_RECEIVED':
        return { label: 'Order Received (Pending Admin)', bg: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'VENDOR_ASSIGNED':
        return { label: 'Breeder Assigned', bg: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'VENDOR_ACCEPTED':
      case 'PET_ASSIGNED':
        return { label: 'Breeder Accepted • Pet Linked', bg: 'bg-purple-50 text-purple-800 border-purple-200' };
      case 'PICKUP_ASSIGNED':
        return { label: 'Delivery Agent Assigned', bg: 'bg-sky-50 text-sky-800 border-sky-200' };
      case 'PICKUP_INSPECTION':
        return { label: 'Kennel Pickup Inspection', bg: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'PICKUP_ACCEPTED':
        return { label: 'Picked Up • En Route to Clinic', bg: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'MEDICAL_CHECK':
        return { label: 'At Vet Medical Clinic', bg: 'bg-teal-50 text-teal-800 border-teal-200' };
      case 'MEDICAL_APPROVED':
        return { label: 'Vet Cleared • Ready for Dispatch', bg: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'READY_FOR_DELIVERY':
        return { label: 'Vet Cleared • Out for Delivery', bg: 'bg-cyan-50 text-cyan-800 border-cyan-200 animate-pulse' };
      case 'DELIVERY_COMPLETED':
        return { label: 'Delivered & Completed', bg: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'MEDICAL_FAILED':
        return { label: 'Medical Failed — Call Required', bg: 'bg-rose-100 text-rose-900 border-rose-300' };
      case 'INSPECTION_FAILED':
        return { label: 'Pickup Check Failed', bg: 'bg-rose-100 text-rose-800 border-rose-300' };
      case 'VENDOR_REJECTED':
        return { label: 'Breeder Declined — Reassign Needed', bg: 'bg-orange-100 text-orange-800 border-orange-300' };
      default:
        return { label: status.replace(/_/g, ' '), bg: 'bg-slate-50 text-slate-700 border-slate-200' };
    }
  };

  const getTimelineSteps = (order: any) => {
    const s = order.status;
    const isFailed = ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(s);
    const isRefunded = s === 'CANCELLED_REFUNDED' || order.paymentStatus === 'REFUNDED';

    const stageIdx =
      isRefunded
        ? 0
        : ['DELIVERY_COMPLETED'].includes(s)
        ? 6
        : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(s)
        ? 5
        : ['MEDICAL_CHECK', 'PICKUP_ACCEPTED', 'MEDICAL_FAILED'].includes(s)
        ? 4
        : ['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'INSPECTION_FAILED'].includes(s)
        ? 3
        : ['PET_ASSIGNED', 'VENDOR_ACCEPTED'].includes(s)
        ? 2
        : ['VENDOR_ASSIGNED', 'VENDOR_REJECTED'].includes(s)
        ? 1
        : 0;

    return {
      isFailed,
      isRefunded,
      stageIdx,
      steps: [
        { key: 0, label: '1. Booked', done: !isRefunded },
        { key: 1, label: '2. Breeder Assigned', done: Boolean(order.vendorId) || stageIdx >= 1 },
        { key: 2, label: '3. Pet Allocated', done: Boolean(order.petId) || stageIdx >= 2 },
        { key: 3, label: '4. Agent & Pickup', done: Boolean(order.agentId) && stageIdx >= 3 },
        { key: 4, label: '5. Vet Medical Check', done: stageIdx >= 4 },
        { key: 5, label: '6. Delivered', done: stageIdx >= 6 },
      ],
    };
  };

  const formatAuditAction = (action: string) => {
    const map: Record<string, string> = {
      ORDER_CREATED: 'Booking Created',
      ORDER_UPDATED: 'Order Status / Assignment Updated',
      ORDER_ADMIN_OVERWRITTEN: 'Admin Overwrote Booking Details',
      VENDOR_ORDER_ACCEPTED: 'Breeder Accepted Assignment',
      VENDOR_REJECTED: 'Breeder Declined Assignment',
      PET_ALLOCATED: 'Specific Pet Allocated to Order',
      PICKUP_INSPECTION_PASSED: 'Kennel Pickup Inspection Passed',
      PICKUP_INSPECTION_FAILED: 'Kennel Pickup Inspection Failed',
      MEDICAL_EXAM_APPROVED: 'Vet Clinic Medical Clearance PASSED',
      MEDICAL_EXAM_FAILED: 'Vet Clinic Medical Check FAILED',
      DELIVERY_COMPLETED: 'Doorstep Delivery Completed',
      CUSTOMER_REFUNDED: 'Customer Order Refunded',
      ORDER_REVERTED_FULL: 'Order Reverted to Unassigned Pool',
      ORDER_REVERTED_STAGE: 'Order Stepped Back to Earlier Stage',
      SALES_NOTE_ADDED: 'Sales Coordination Call Note Added',
      SALES_REFUND_REQUESTED: 'Sales Flagged Customer Refund Request',
    };
    return map[action] || action.replace(/_/g, ' ');
  };

  const getPetPhoto = (order: any) => {
    if (order.pet?.photos) {
      try {
        const parsed = typeof order.pet.photos === 'string' ? JSON.parse(order.pet.photos) : order.pet.photos;
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0];
      } catch {
        if (typeof order.pet.photos === 'string' && order.pet.photos.startsWith('http')) {
          return order.pet.photos;
        }
      }
    }
    return '';
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Toast Notification */}
      {bookingSuccessToast && (
        <div className="fixed top-5 right-5 z-50 bg-emerald-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-emerald-700 animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span className="text-xs font-bold">{bookingSuccessToast}</span>
        </div>
      )}

      {/* Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">Customer Orders &amp; Bookings</h1>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              Sales Desk View
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Create bookings, track full timeline with assigned Breeder &amp; Delivery Agent contact details, log customer/breeder call notes, and monitor Admin refunds.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadData(false)}
            className="inline-flex items-center justify-center p-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition shadow-sm text-xs font-semibold cursor-pointer"
            title="Refresh Orders"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => {
              setIsCreateModalOpen(true);
              setCreateError('');
            }}
            className="inline-flex items-center justify-center px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-soft transition cursor-pointer gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>New Customer Booking</span>
          </button>
        </div>
      </div>

      {/* 6-Card Clickable Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`text-left card-clean p-3.5 rounded-2xl border bg-white shadow-soft transition cursor-pointer ${
            statusFilter === 'ALL' ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-100 hover:border-slate-300'
          }`}
        >
          <span className="text-slate-400 text-[10px] font-extrabold uppercase tracking-wider block">
            Total Bookings
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1">{metrics.total}</div>
          <span className="text-[10px] text-slate-400 block">Complete pipeline</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'IN_FULFILLMENT' ? 'ALL' : 'IN_FULFILLMENT')}
          className={`text-left card-clean p-3.5 rounded-2xl border bg-white shadow-soft transition cursor-pointer ${
            statusFilter === 'IN_FULFILLMENT' ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-100 hover:border-amber-300'
          }`}
        >
          <span className="text-slate-400 text-[10px] font-extrabold uppercase tracking-wider block">
            In Fulfillment
          </span>
          <div className="text-2xl font-black text-amber-600 mt-1">{metrics.pendingFulfillment}</div>
          <span className="text-[10px] text-slate-400 block">Breeder &amp; Vet check</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'DISPATCHED' ? 'ALL' : 'DISPATCHED')}
          className={`text-left card-clean p-3.5 rounded-2xl border bg-white shadow-soft transition cursor-pointer ${
            statusFilter === 'DISPATCHED' ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-100 hover:border-indigo-300'
          }`}
        >
          <span className="text-slate-400 text-[10px] font-extrabold uppercase tracking-wider block">
            Out for Delivery
          </span>
          <div className="text-2xl font-black text-indigo-600 mt-1">{metrics.inTransit}</div>
          <span className="text-[10px] text-slate-400 block">Vet cleared / Transit</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'ATTENTION_FAILED' ? 'ALL' : 'ATTENTION_FAILED')}
          className={`text-left card-clean p-3.5 rounded-2xl border shadow-soft transition cursor-pointer ${
            statusFilter === 'ATTENTION_FAILED'
              ? 'border-rose-600 bg-rose-50/40 ring-1 ring-rose-600'
              : metrics.failedAttention > 0
              ? 'border-rose-200 bg-rose-50/30 hover:border-rose-400'
              : 'border-slate-100 bg-white'
          }`}
        >
          <span className="text-rose-700 text-[10px] font-extrabold uppercase tracking-wider block">
            Failed / Call Needed
          </span>
          <div className="text-2xl font-black text-rose-700 mt-1">{metrics.failedAttention}</div>
          <span className="text-[10px] text-rose-600 block">Medical/Pickup/Declined</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'DELIVERED' ? 'ALL' : 'DELIVERED')}
          className={`text-left card-clean p-3.5 rounded-2xl border bg-white shadow-soft transition cursor-pointer ${
            statusFilter === 'DELIVERED' ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-100 hover:border-emerald-300'
          }`}
        >
          <span className="text-slate-400 text-[10px] font-extrabold uppercase tracking-wider block">
            Delivered
          </span>
          <div className="text-2xl font-black text-emerald-700 mt-1">{metrics.delivered}</div>
          <span className="text-[10px] text-slate-400 block">Customer handed over</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'REFUNDED' ? 'ALL' : 'REFUNDED')}
          className={`text-left card-clean p-3.5 rounded-2xl border shadow-soft transition cursor-pointer ${
            statusFilter === 'REFUNDED'
              ? 'border-violet-600 bg-violet-50/40 ring-1 ring-violet-600'
              : 'border-slate-100 bg-white hover:border-violet-300'
          }`}
        >
          <span className="text-violet-800 text-[10px] font-extrabold uppercase tracking-wider block">
            Refunded Orders
          </span>
          <div className="text-2xl font-black text-violet-700 mt-1">{metrics.refunded}</div>
          <span className="text-[10px] text-violet-700 block">Admin issued refunds</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="card-clean p-3.5 rounded-2xl border border-slate-100 bg-white shadow-soft flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Order ID, Customer, Breeder, Delivery Agent, Pet ID, Breed..."
            className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Statuses ({orders.length})</option>
              <option value="ORDER_RECEIVED">Order Received (Unassigned)</option>
              <option value="VENDOR_ASSIGNED">Breeder Assigned</option>
              <option value="PET_ASSIGNED">Pet Allocated</option>
              <option value="PICKUP_ASSIGNED">Agent Assigned</option>
              <option value="MEDICAL_CHECK">At Vet Medical Clinic</option>
              <option value="READY_FOR_DELIVERY">Vet Cleared / Ready for Delivery</option>
              <option value="DELIVERY_COMPLETED">Delivered</option>
              <option value="ATTENTION_FAILED">Medical / Pickup Failed / Declined</option>
              <option value="REFUNDED">Refunded to Customer</option>
            </select>
          </div>

          <Link
            href="/sales"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Sales Catalog</span>
          </Link>
        </div>
      </div>

      {/* Orders List / Cards */}
      {loading ? (
        <div className="card-clean p-12 text-center rounded-2xl bg-white border border-slate-100">
          <div className="w-7 h-7 rounded-full border-2 border-slate-900 border-t-transparent animate-spin mx-auto mb-3"></div>
          <p className="text-xs font-bold text-slate-600">Loading Customer Orders &amp; Bookings...</p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="card-clean p-12 text-center rounded-2xl bg-white border border-slate-100 space-y-3">
          <ClipboardList className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No Orders Match Your Query</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {searchQuery || statusFilter !== 'ALL'
              ? 'Try adjusting your search criteria or resetting the status filter.'
              : 'No customer orders have been placed yet. Click "New Customer Booking" to book an available pet.'}
          </p>
          <button
            onClick={() => {
              setIsCreateModalOpen(true);
              setCreateError('');
            }}
            className="inline-flex items-center px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold shadow-soft hover:bg-slate-800 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" /> Create First Booking
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const statusInfo = getStatusBadge(order.status, order.paymentStatus);
            const petImg = getPetPhoto(order);
            const timeline = getTimelineSteps(order);
            const isFailed = timeline.isFailed;
            const isRefunded = timeline.isRefunded;
            const latestFailReason =
              order.medicalRecords?.[0]?.reason ||
              order.inspections?.[0]?.failureReason ||
              order.vendorDeclineReason ||
              null;

            return (
              <div
                key={order.id}
                className={`card-clean p-5 rounded-2xl bg-white border shadow-soft hover:shadow-md transition-all ${
                  isRefunded
                    ? 'border-violet-200'
                    : isFailed
                    ? 'border-rose-300 bg-rose-50/10'
                    : 'border-slate-100'
                }`}
              >
                {/* Header */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-3 py-1 rounded-lg">
                      {order.orderId}
                    </span>
                    <span className={`inline-flex items-center text-[11px] font-extrabold px-3 py-0.5 rounded-full border ${statusInfo.bg}`}>
                      {statusInfo.label}
                    </span>
                    <span className="text-[11px] text-slate-400 font-medium">
                      Booked: {new Date(order.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                      <span><strong className="font-bold text-slate-800">{order.paymentMode || 'Prepaid'}</strong></span>
                    </div>
                    {order.advancePaid ? (
                      <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md font-bold text-[11px] border border-emerald-200">
                        Advance: ₹{order.advancePaid.toLocaleString('en-IN')}
                      </span>
                    ) : null}
                    <span className="text-slate-500 text-[10px] font-mono bg-slate-100 px-2 py-0.5 rounded">
                      {order.orderSource || 'DIRECT'}
                    </span>
                  </div>
                </div>

                {/* Alert Banner on Medical / Pickup Failure */}
                {isFailed && !isRefunded && (
                  <div className="mt-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-extrabold text-rose-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Action Needed: Call Breeder &amp; Customer ({statusInfo.label})</span>
                      </div>
                      {latestFailReason && (
                        <p className="text-[11px] text-rose-800">Reason: {latestFailReason}</p>
                      )}
                      <p className="text-[11px] text-rose-700">
                        Coordinate replacement (+1 day) with customer or log note requesting Admin refund.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {order.vendor?.phone && (
                        <a
                          href={`tel:${order.vendor.phone}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold text-[11px] hover:bg-rose-100"
                        >
                          <Phone className="w-3 h-3" /> Call Breeder
                        </a>
                      )}
                      <a
                        href={`tel:${order.customerContact}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-700 text-white font-bold text-[11px] hover:bg-rose-800"
                      >
                        <Phone className="w-3 h-3" /> Call Customer
                      </a>
                      <button
                        type="button"
                        onClick={() => openInspectModal(order)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px] hover:bg-slate-800 cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" /> Log Call Note
                      </button>
                    </div>
                  </div>
                )}

                {/* Refund Banner across Sales & Customer Views */}
                {isRefunded && (
                  <div className="mt-3.5 p-3 rounded-xl bg-violet-50 border border-violet-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-extrabold text-violet-950 flex items-center gap-1.5">
                        <RotateCcw className="w-4 h-4 text-violet-700" />
                        <span>
                          Customer Refund Issued: ₹{Number(order.refundAmount || order.advancePaid || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="text-[11px] text-violet-800">
                        {order.refundRef ? `Ref: ${order.refundRef}` : 'Processed by Admin HQ'}
                        {order.refundedAt ? ` • ${new Date(order.refundedAt).toLocaleString('en-IN')}` : ''}
                        {order.refundReason ? ` • Reason: ${order.refundReason}` : ''}
                      </p>
                    </div>
                    {order.refundProofUrl && (
                      <a
                        href={order.refundProofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-violet-200 text-violet-800 font-bold text-[11px]"
                      >
                        <FileText className="w-3 h-3" /> Refund Receipt <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                {/* Main 4-Column Card Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
                  {/* Col 1: Pet Details */}
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden flex-shrink-0 border border-slate-200/80">
                      {petImg ? (
                        <img src={petImg} alt={order.breed?.name || 'Pet'} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-slate-400">PET</div>
                      )}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                        Requested / Linked Pet
                      </span>
                      <h4 className="text-xs font-extrabold text-slate-900 truncate">
                        {order.breed?.name || 'Standard Breed'}
                      </h4>
                      <p className="text-[11px] text-slate-500">{order.category?.name || 'Pet'}</p>
                      {order.pet ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {order.pet.petId}
                          </span>
                          <span className="text-[10px] text-slate-500">{order.pet.sex}</span>
                        </div>
                      ) : (
                        <span className="inline-block text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-semibold">
                          Allocation Pending
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Col 2: Customer Details */}
                  <div className="space-y-1 border-t md:border-t-0 md:border-l border-slate-100 pt-3 md:pt-0 md:pl-4">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                      Customer &amp; Preferences
                    </span>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{order.customerName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                      <a href={`tel:${order.customerContact}`} className="hover:underline text-indigo-700">
                        {order.customerContact}
                      </a>
                    </div>
                    <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{order.deliveryAddress}</span>
                    </div>
                    {(order.preferredGender || order.preferredColour) && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {order.preferredGender && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            {order.preferredGender}
                          </span>
                        )}
                        {order.preferredColour && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                            {order.preferredColour}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Col 3: Assigned Breeder Details (Admin-Assigned Only) */}
                  <div className="space-y-1.5 border-t lg:border-t-0 lg:border-l border-slate-100 pt-3 lg:pt-0 lg:pl-4">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Store className="w-3 h-3 text-amber-600" /> Assigned Breeder
                    </span>
                    {order.vendor ? (
                      <div className="space-y-1 text-xs">
                        <div className="font-extrabold text-slate-900">{order.vendor.name}</div>
                        {order.vendor.phone && (
                          <a
                            href={`tel:${order.vendor.phone}`}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                          >
                            <Phone className="w-3 h-3" /> {order.vendor.phone} (Call Breeder)
                          </a>
                        )}
                        {order.vendor.address && (
                          <p className="text-[10px] text-slate-500 line-clamp-1">{order.vendor.address}</p>
                        )}
                        <span
                          className={`inline-block text-[9px] font-bold px-2 py-0.5 rounded ${
                            order.vendorAccepted
                              ? 'bg-emerald-50 text-emerald-700'
                              : order.status === 'VENDOR_REJECTED'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {order.vendorAccepted ? 'Accepted' : order.status === 'VENDOR_REJECTED' ? 'Declined' : 'Awaiting Breeder Accept'}
                        </span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic space-y-1">
                        <p>Awaiting Admin assignment</p>
                        <p className="text-[10px] not-italic text-slate-400">Only Admin assigns breeders.</p>
                      </div>
                    )}
                  </div>

                  {/* Col 4: Delivery Agent, Clinic & Actions */}
                  <div className="space-y-2 border-t lg:border-t-0 lg:border-l border-slate-100 pt-3 lg:pt-0 lg:pl-4 flex flex-col justify-between">
                    <div className="space-y-1 text-xs">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                        <Truck className="w-3 h-3 text-indigo-600" /> Delivery Agent &amp; Clinic
                      </span>
                      {order.agent ? (
                        <div className="space-y-0.5">
                          <div className="font-bold text-slate-900">{order.agent.name}</div>
                          {order.agent.phone && (
                            <a
                              href={`tel:${order.agent.phone}`}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                            >
                              <Phone className="w-3 h-3" /> {order.agent.phone} (Call Agent)
                            </a>
                          )}
                          {order.agent.assignedHub && (
                            <div className="text-[10px] text-slate-500">Hub: {order.agent.assignedHub}</div>
                          )}
                          {order.estimatedDeliveryTime && !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(order.status) && (
                            <div className="text-[10px] font-semibold text-emerald-700">ETA: {order.estimatedDeliveryTime}</div>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400 italic">Agent pending Admin dispatch</p>
                      )}
                      {order.vetClinicName && (
                        <div className="text-[10px] text-teal-800 bg-teal-50 px-2 py-0.5 rounded inline-flex items-center gap-1 mt-1">
                          <Stethoscope className="w-3 h-3" /> {order.vetClinicName}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => openInspectModal(order)}
                        className="inline-flex items-center justify-center text-xs font-bold px-3 py-1.5 bg-slate-900 text-white rounded-xl hover:bg-slate-800 transition cursor-pointer gap-1"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>Timeline &amp; Notes</span>
                      </button>

                      {order.pet?.petId && (
                        <Link
                          href={`/pets/${order.pet.petId}${order.petQrToken ? `?t=${encodeURIComponent(order.petQrToken)}` : ''}`}
                          target="_blank"
                          className="inline-flex items-center justify-center text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition"
                        >
                          <QrCode className="w-3.5 h-3.5 mr-1 text-slate-500" /> Provenance
                        </Link>
                      )}
                    </div>
                  </div>
                </div>

                {/* Clear 6-Step Visual Timeline Bar */}
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <div className="grid grid-cols-6 gap-1.5">
                    {timeline.steps.map((st) => (
                      <div key={st.key} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full transition-all ${
                            isRefunded
                              ? st.key === 0
                                ? 'bg-violet-600'
                                : 'bg-slate-100'
                              : isFailed && st.key === timeline.stageIdx
                              ? 'bg-rose-500'
                              : st.done
                              ? 'bg-emerald-500'
                              : 'bg-slate-100'
                          }`}
                        />
                        <span
                          className={`block text-[9px] font-bold truncate ${
                            isRefunded
                              ? st.key === 0
                                ? 'text-violet-700'
                                : 'text-slate-400'
                              : isFailed && st.key === timeline.stageIdx
                              ? 'text-rose-700'
                              : st.done
                              ? 'text-slate-800'
                              : 'text-slate-400'
                          }`}
                        >
                          {st.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Inspect Order, Booking Timeline, Breeder/Agent Contacts & Coordination Notes Modal */}
      {inspectingOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setInspectingOrder(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 space-y-5 my-auto max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-extrabold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-lg">
                    {inspectingOrder.orderId}
                  </span>
                  <span
                    className={`inline-flex items-center text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                      getStatusBadge(inspectingOrder.status, inspectingOrder.paymentStatus).bg
                    }`}
                  >
                    {getStatusBadge(inspectingOrder.status, inspectingOrder.paymentStatus).label}
                  </span>
                </div>
                <h3 className="text-base font-extrabold text-slate-900 mt-1">
                  Booking Timeline, Partner Contacts &amp; Call Coordination
                </h3>
              </div>
              <button
                onClick={() => setInspectingOrder(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* 3-Party Direct Call & Info Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* 1. Customer */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Customer Contact
                  </span>
                  <div className="font-extrabold text-slate-900 text-sm">{inspectingOrder.customerName}</div>
                  <a
                    href={`tel:${inspectingOrder.customerContact}`}
                    className="inline-flex items-center gap-1.5 text-indigo-700 font-bold hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" /> {inspectingOrder.customerContact}
                  </a>
                  {inspectingOrder.customerEmail && (
                    <div className="text-slate-500 text-[11px]">{inspectingOrder.customerEmail}</div>
                  )}
                  <div className="text-slate-600 text-[11px]">{inspectingOrder.deliveryAddress}</div>
                </div>

                {/* 2. Assigned Breeder */}
                <div className="p-3.5 rounded-2xl bg-amber-50/40 border border-amber-200/80 space-y-1.5">
                  <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                    Assigned Breeder (Admin Set)
                  </span>
                  {inspectingOrder.vendor ? (
                    <>
                      <div className="font-extrabold text-slate-900 text-sm">{inspectingOrder.vendor.name}</div>
                      {inspectingOrder.vendor.phone && (
                        <a
                          href={`tel:${inspectingOrder.vendor.phone}`}
                          className="inline-flex items-center gap-1.5 text-indigo-700 font-bold hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" /> {inspectingOrder.vendor.phone} (Direct Call)
                        </a>
                      )}
                      {inspectingOrder.vendor.kennelRegNumber && (
                        <div className="font-mono text-[10px] text-slate-600">Reg: {inspectingOrder.vendor.kennelRegNumber}</div>
                      )}
                      {inspectingOrder.vendor.address && (
                        <div className="text-[11px] text-slate-600">{inspectingOrder.vendor.address}</div>
                      )}
                    </>
                  ) : (
                    <p className="text-slate-500 italic">Not assigned yet. Admin HQ assigns the breeder.</p>
                  )}
                </div>

                {/* 3. Assigned Delivery Agent & Clinic */}
                <div className="p-3.5 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-1.5">
                  <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider block">
                    Delivery Agent &amp; Vet Clinic
                  </span>
                  {inspectingOrder.agent ? (
                    <>
                      <div className="font-extrabold text-slate-900 text-sm">{inspectingOrder.agent.name}</div>
                      {inspectingOrder.agent.phone && (
                        <a
                          href={`tel:${inspectingOrder.agent.phone}`}
                          className="inline-flex items-center gap-1.5 text-indigo-700 font-bold hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" /> {inspectingOrder.agent.phone} (Call Agent)
                        </a>
                      )}
                      {inspectingOrder.agent.assignedHub && (
                        <div className="text-[11px] text-slate-600">Hub: {inspectingOrder.agent.assignedHub}</div>
                      )}
                    </>
                  ) : (
                    <p className="text-slate-500 italic">Agent pending Admin dispatch.</p>
                  )}
                  {inspectingOrder.vetClinicName && (
                    <div className="pt-1 border-t border-indigo-100 text-[11px] text-teal-900">
                      <strong>Clinic:</strong> {inspectingOrder.vetClinicName}
                      {inspectingOrder.vetDoctorName ? ` (${inspectingOrder.vetDoctorName})` : ''}
                    </div>
                  )}
                </div>
              </div>

              {/* Refund Summary Card (Visible when Admin refunded) */}
              {(inspectingOrder.status === 'CANCELLED_REFUNDED' || inspectingOrder.paymentStatus === 'REFUNDED') && (
                <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 space-y-1.5">
                  <div className="font-extrabold text-violet-950 flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 text-violet-700" />
                    <span>Customer Refund Completed</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-violet-900">
                    <div>Amount: <strong>₹{Number(inspectingOrder.refundAmount || inspectingOrder.advancePaid || 0).toLocaleString('en-IN')}</strong></div>
                    <div>UTR / Ref: <strong className="font-mono">{inspectingOrder.refundRef || 'Verified'}</strong></div>
                    <div>Date: <strong>{inspectingOrder.refundedAt ? new Date(inspectingOrder.refundedAt).toLocaleString('en-IN') : 'Recorded'}</strong></div>
                  </div>
                  {inspectingOrder.refundReason && (
                    <p className="text-[11px] text-violet-800">Reason: {inspectingOrder.refundReason}</p>
                  )}
                </div>
              )}

              {/* Chronological Booking History Timeline */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <History className="w-4 h-4 text-indigo-600" />
                    Complete Booking History Timeline ({inspectingOrder.auditLogs?.length || 0} Events)
                  </span>
                  <span className="text-[10px] text-slate-400">Chronological order progression</span>
                </div>

                {Array.isArray(inspectingOrder.auditLogs) && inspectingOrder.auditLogs.length > 0 ? (
                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {inspectingOrder.auditLogs.map((ev: any, idx: number) => (
                      <div key={ev.id || idx} className="flex items-start gap-2.5">
                        <div className="w-2 h-2 rounded-full bg-indigo-500 mt-1.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{formatAuditAction(ev.action)}</span>
                            <span className="text-[10px] font-mono text-slate-400">
                              {new Date(ev.timestamp).toLocaleString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {ev.fromState && ev.toState && ev.fromState !== ev.toState
                              ? `${ev.fromState.replace(/_/g, ' ')} → ${ev.toState.replace(/_/g, ' ')}`
                              : ev.toState?.replace(/_/g, ' ') || ''}
                            {ev.actorName ? ` • by ${ev.actorName} (${ev.actorRole})` : ''}
                          </div>
                          {ev.meta?.reason && (
                            <p className="text-[11px] text-rose-700 mt-0.5 italic">Reason: {ev.meta.reason}</p>
                          )}
                          {ev.meta?.note && (
                            <p className="text-[11px] text-indigo-800 bg-indigo-50 px-2 py-1 rounded mt-0.5">
                              {ev.meta.note}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400 italic">Order created at {new Date(inspectingOrder.createdAt).toLocaleString('en-IN')}.</p>
                )}
              </div>

              {/* Sales Coordination Call Log & Note Composer */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    Sales Coordination &amp; Follow-up Call Notes
                  </span>
                  <span className="text-[10px] text-slate-500">Shared live with Admin HQ</span>
                </div>

                {inspectingOrder.internalNotes && (
                  <div className="p-3 rounded-xl bg-white border border-slate-200 text-[11px] text-slate-700 whitespace-pre-line font-medium max-h-36 overflow-y-auto">
                    {inspectingOrder.internalNotes}
                  </div>
                )}

                <form onSubmit={handleSaveSalesNote} className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { tag: 'Called Breeder', text: 'Called breeder to check pet readiness / replacement timeline.' },
                      { tag: 'Called Delivery Agent', text: 'Called delivery agent for live dispatch & clinic ETA.' },
                      { tag: 'Customer Agreed +1 Day', text: 'Called customer regarding medical fail; arranging replacement puppy (needs 1 day). Customer agreed to wait.' },
                      { tag: 'Refund Requested', text: 'Called customer; customer declined waiting for replacement and requested full refund. Escalated to Admin HQ.', refund: true },
                    ].map((preset) => (
                      <button
                        key={preset.tag}
                        type="button"
                        onClick={() => {
                          setSalesNoteTag(preset.tag);
                          setSalesNoteText(preset.text);
                          setSalesRefundRequested(Boolean(preset.refund));
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        + {preset.tag}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={2}
                    value={salesNoteText}
                    onChange={(e) => setSalesNoteText(e.target.value)}
                    placeholder="Log customer enquiry, breeder call follow-up, ETA update, or medical replacement decision..."
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-rose-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={salesRefundRequested}
                        onChange={(e) => setSalesRefundRequested(e.target.checked)}
                        className="rounded border-rose-300 text-rose-600"
                      />
                      <span>Alert Admin HQ: Customer Requested Refund</span>
                    </label>

                    <button
                      type="submit"
                      disabled={savingNote || !salesNoteText.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{savingNote ? 'Saving Note...' : 'Save Coordination Note'}</span>
                    </button>
                  </div>

                  {noteFeedback && (
                    <p className={`text-[11px] font-bold ${noteFeedback.startsWith('Error') ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {noteFeedback}
                    </p>
                  )}
                </form>
              </div>

              {/* Wholesale Security Notice */}
              <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-100 flex items-center justify-between text-[11px] text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-indigo-500" />
                  Customer Advance: <strong>₹{inspectingOrder.advancePaid?.toLocaleString('en-IN') || '0'}</strong> ({inspectingOrder.paymentMode})
                </span>
                <span className="font-mono text-rose-700 font-bold bg-white px-2 py-0.5 rounded border border-rose-200">
                  Wholesale Breeder Pricing Protected
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              {inspectingOrder.pet?.petId ? (
                <Link
                  href={`/pets/${inspectingOrder.pet.petId}${inspectingOrder.petQrToken ? `?t=${encodeURIComponent(inspectingOrder.petQrToken)}` : ''}`}
                  target="_blank"
                  className="inline-flex items-center text-xs font-bold text-indigo-700 hover:underline"
                >
                  Open Public Pet Provenance <ExternalLink className="w-3 h-3 ml-1" />
                </Link>
              ) : (
                <span />
              )}
              <button
                onClick={() => setInspectingOrder(null)}
                className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
              >
                Close Timeline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Customer Booking Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Create Customer Booking</h3>
                <p className="text-xs text-slate-400">
                  Book a pet directly for an incoming customer enquiry or reservation.
                </p>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateBooking} className="space-y-3.5 text-xs">
              {(categories.length === 0 || activeBreeds.length === 0) && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  {categories.length === 0
                    ? 'No pet categories are configured yet. Ask Furora Admin to add categories and breeds under Catalog Categories before creating customer bookings.'
                    : 'No active breeds exist under this category yet. Select another category or ask Admin to add a breed.'}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Category *
                  </label>
                  <select
                    value={createCatId}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  >
                    {categories.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Breed *
                  </label>
                  <select
                    value={createBreedId}
                    onChange={(e) => {
                      setCreateBreedId(e.target.value);
                      setCreateSelectedPetId('');
                    }}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  >
                    {activeBreeds.map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Select Pet from Available Stock (Optional)
                </label>
                <select
                  value={createSelectedPetId}
                  onChange={(e) => setCreateSelectedPetId(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  <option value="">-- Reserve Breed (Admin Assigns Breeder / Pet Later) --</option>
                  {petsForSelectedBreed.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.petId} - {p.breed?.name} ({p.sex}, {p.colour}) [Chip: {p.microchipNumber || 'Pending'}]
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Customer Full Name *
                  </label>
                  <input
                    type="text"
                    value={createCustomerName}
                    onChange={(e) => setCreateCustomerName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Customer Phone *
                  </label>
                  <input
                    type="text"
                    value={createCustomerContact}
                    onChange={(e) => setCreateCustomerContact(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Customer Email
                  </label>
                  <input
                    type="email"
                    value={createCustomerEmail}
                    onChange={(e) => setCreateCustomerEmail(e.target.value)}
                    placeholder="customer@gmail.com"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Preferred Gender
                  </label>
                  <select
                    value={createPreferredGender}
                    onChange={(e) => setCreatePreferredGender(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="Any">Any Gender</option>
                    <option value="Male">Male Only</option>
                    <option value="Female">Female Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Specific Colour Preference
                  </label>
                  <input
                    type="text"
                    value={createPreferredColour}
                    onChange={(e) => setCreatePreferredColour(e.target.value)}
                    placeholder="e.g. Golden, Cream, Black"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Customer Delivery Destination Address *
                </label>
                <textarea
                  value={createDeliveryAddress}
                  onChange={(e) => setCreateDeliveryAddress(e.target.value)}
                  placeholder="Street, Landmark, City, State, Pincode"
                  rows={2}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Internal Notes for Admin HQ
                </label>
                <textarea
                  value={createInternalNotes}
                  onChange={(e) => setCreateInternalNotes(e.target.value)}
                  placeholder="e.g. Customer requested active pup, needed by weekend..."
                  rows={2}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={createPaymentMode}
                    onChange={(e) => setCreatePaymentMode(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="ADVANCE_COD">Advance Token + Balance on Handover</option>
                    <option value="FULL_PREPAID">Full Prepaid Online</option>
                    <option value="COD">Full Cash on Delivery</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Advance Paid Amount (₹)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={createAdvancePaid}
                    onChange={(e) => setCreateAdvancePaid(e.target.value)}
                    placeholder="15000"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Product / Package Title
                </label>
                <input
                  type="text"
                  value={createPackage}
                  onChange={(e) => setCreatePackage(e.target.value)}
                  placeholder="e.g. Purebred Golden Retriever + Health Clearance Package"
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                  <button
                  type="submit"
                  disabled={createSubmitting || categories.length === 0 || activeBreeds.length === 0}
                  className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer shadow-soft flex items-center gap-1.5"
                >
                  {createSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin"></div>
                      <span>Submitting Booking...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm Customer Booking</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SalesOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-slate-400">
          Loading Customer Orders &amp; Bookings...
        </div>
      }
    >
      <SalesOrdersContent />
    </Suspense>
  );
}
