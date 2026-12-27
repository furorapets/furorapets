'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Users,
  User,
  UserPlus,
  Search,
  ShoppingBag,
  Phone,
  Mail,
  MapPin,
  CheckCircle2,
  Clock,
  X,
  Sparkles,
  ShieldAlert,
  ArrowRight,
  ExternalLink,
  Package,
  Calendar,
  Layers,
  HeartHandshake,
  Eye,
  Truck,
  QrCode,
  Plus,
  Store,
  Stethoscope,
  FileText,
  Camera,
  Printer,
  ShieldCheck,
  Check,
  ChevronRight,
  Upload,
  CreditCard,
  AlertCircle,
  Edit2,
  Repeat,
  DollarSign,
  AlertTriangle,
  Shield,
  Trash2,
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import PetPicker from '@/components/PetPicker';
import VendorPicker from '@/components/VendorPicker';
import AgentPicker from '@/components/AgentPicker';
import FileUploadField from '@/components/FileUploadField';
import AdminOrderResolveModal from '@/components/admin/AdminOrderResolveModal';
import TwoStepDeleteModal from '@/components/admin/TwoStepDeleteModal';
import { compressImageClientSide } from '@/lib/client-image-compressor';
import RowActionMenu from '@/components/ui/RowActionMenu';

function DeliveryPhotoUpload({
  value,
  onChange,
  required = true,
}: {
  value: string;
  onChange: (url: string) => void;
  required?: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = async (file: File) => {
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (JPG, PNG, WEBP).');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setUploadError('Image size exceeds 15MB limit. Please upload a smaller image.');
      return;
    }

    setIsUploading(true);
    setUploadError('');

    try {
      let uploadFile = file;
      try {
        uploadFile = await compressImageClientSide(file, 1600, 1600, 0.82);
      } catch (cErr) {
        console.warn('Image compression fallback:', cErr);
      }

      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('folder', 'deliveries');

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to upload photo');
      }

      onChange(data.url);
    } catch (err: any) {
      setUploadError(err.message || 'Error uploading photo. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  return (
    <div className="space-y-1.5 text-xs select-none">
      <div className="flex items-center justify-between">
        <label className="font-bold text-slate-800 text-[11px] flex items-center gap-1.5">
          <span>Delivery Proof Photo (POD)</span>
          {required && <span className="text-rose-500">*</span>}
        </label>
        <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-purple-100 text-purple-800">
          Photo Evidence
        </span>
      </div>

      <p className="text-[10px] text-slate-400">
        Handover photo of the pet with customer at residence
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleFile(e.target.files[0]);
          }
        }}
      />

      {value && !isUploading ? (
        <div className="rounded-md border border-purple-200 bg-purple-50/40 p-2.5 space-y-2">
          <div className="relative aspect-video w-full rounded-md overflow-hidden bg-slate-900 border border-purple-100 group">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt="Delivery Proof"
              className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
            />
            <div className="absolute top-2 left-2 bg-slate-900/80 backdrop-blur-xs text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>Photo Saved</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 hover:text-purple-900 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              <span>View Full Image</span>
            </a>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition active:scale-95"
              >
                <Camera className="w-3 h-3 text-purple-600" />
                <span>Change Photo</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="w-6 h-6 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition"
                title="Remove photo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : isUploading ? (
        <div className="p-5 rounded-md border border-dashed border-purple-300 bg-purple-50/50 text-center space-y-2">
          <div className="w-6 h-6 rounded-full border-2 border-purple-600 border-t-transparent animate-spin mx-auto" />
          <p className="text-[11px] font-semibold text-purple-900">
            Compressing &amp; uploading photo...
          </p>
        </div>
      ) : (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`p-4 rounded-md border-2 border-dashed cursor-pointer transition text-center space-y-1.5 ${
            isDragging
              ? 'border-purple-600 bg-purple-50/80 scale-[1.01]'
              : 'border-slate-200/90 bg-slate-50/50 hover:bg-purple-50/30 hover:border-purple-300'
          }`}
        >
          <div className="w-9 h-9 rounded-md bg-purple-100 text-purple-700 flex items-center justify-center mx-auto">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <span className="font-extrabold text-slate-900 text-xs">Click to upload delivery photo</span>{' '}
            <span className="text-slate-500 font-normal text-xs">or drag and drop</span>
          </div>
          <p className="text-[10px] text-slate-400">JPG, PNG, WEBP (Auto-compressed, Max 15MB)</p>
        </div>
      )}

      {uploadError && (
        <div className="text-[11px] text-rose-600 flex items-center gap-1 pt-0.5">
          <AlertCircle className="w-3 h-3 flex-shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}
    </div>
  );
}

function CustomersContent() {
  const searchParams = useSearchParams();
  const queryParam = searchParams.get('q') || '';

  const { currentUser } = useSession();
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState(queryParam);
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'ACTIVE_BUYERS' | 'WITH_ORDERS' | 'DELIVERED' | 'FAILED_OR_REFUNDED'>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'WEBSITE' | 'SALES' | 'ADMIN'>('ALL');

  useEffect(() => {
    if (queryParam) setSearchQuery(queryParam);
  }, [queryParam]);

  // Customer Details, Audit & Resolution Consoles
  const [inspectingCustomer, setInspectingCustomer] = useState<any | null>(null);
  const [resolvingOrder, setResolvingOrder] = useState<any | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<any | null>(null);
  const [editCustomerForm, setEditCustomerForm] = useState({ name: '', email: '', phone: '', address: '', password: '' });
  const [editCustSubmitting, setEditCustSubmitting] = useState(false);
  const [editCustError, setEditCustError] = useState('');
  const [deletingCustomer, setDeletingCustomer] = useState<any | null>(null);
  const [deleteCustSubmitting, setDeleteCustSubmitting] = useState(false);
  const [deleteCustError, setDeleteCustError] = useState('');
  const [deleteCustNotice, setDeleteCustNotice] = useState('');

  // Register Customer Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Manual Order Creation Modal
  const [isManualOrderModalOpen, setIsManualOrderModalOpen] = useState(false);
  const [orderFormData, setOrderFormData] = useState({
    customerId: '',
    customerName: '',
    customerEmail: '',
    customerContact: '',
    deliveryAddress: '',
    categoryId: '',
    breedId: '',
    productOrPackage: 'Companion Animal Standard Package',
    paymentStatus: 'PAID' as 'PAID' | 'PENDING',
    orderSource: 'DIRECT',
    adCampaign: '',
    paymentMode: 'ADVANCE_COD',
    totalAmount: 0,
    advancePaid: 15000,
    petId: '',
    vendorId: '',
    agentId: '',
  });
  const [categories, setCategories] = useState<any[]>([]);
  const [availableBreeds, setAvailableBreeds] = useState<any[]>([]);
  const [availablePets, setAvailablePets] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderFormError, setOrderFormError] = useState('');
  const [orderSuccessMessage, setOrderSuccessMessage] = useState('');

  // QR Code Preview / Scan Modal
  const [previewingQrOrder, setPreviewingQrOrder] = useState<any | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');

  // Progressive Documents Fulfill Modal (Vendor -> Vet -> Customer)
  const [progressiveOrderModal, setProgressiveOrderModal] = useState<any | null>(null);
  const [progressiveStage, setProgressiveStage] = useState<'INSPECTION' | 'MEDICAL' | 'DELIVERY'>('INSPECTION');
  const [progressiveForm, setProgressiveForm] = useState({
    inspectionCondition: '10/10 Physical criteria passed. Healthy coat, clear eyes, energetic posture.',
    inspectionNotes: 'Breeder kennel verified. Pet verified against digital identity.',
    inspectionPhoto: '',
    medicalHospital: 'Furora Veterinary Specialty Hospital & Diagnostics',
    medicalDocUrl: '',
    medicalDocName: '',
    vaccinationDocUrl: '',
    vaccinationDocName: '',
    deliveryPhoto: '',
    deliveryCustId: '',
    deliverySignedReport: '',
    deliveryAck: '',
    deliveryOtp: '',
  });
  const [progressiveSubmitting, setProgressiveSubmitting] = useState(false);
  const [progressiveOtpSending, setProgressiveOtpSending] = useState(false);
  const [progressiveOtpMsg, setProgressiveOtpMsg] = useState('');
  const [progressiveSuccess, setProgressiveSuccess] = useState('');

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/customers');
      const data = await res.json();
      if (data.success) {
        const list = data.data || [];
        setCustomers(list);
        setInspectingCustomer((prev: any) =>
          prev ? list.find((item: any) => item.id === prev.id) || null : null
        );
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');

    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create customer');

      setFormData({ name: '', email: '', phone: '', address: '' });
      setIsCreateModalOpen(false);
      loadCustomers();
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openManualOrderModal = async (preselectedCustomer?: any) => {
    setOrderFormError('');
    setOrderSuccessMessage('');

    // Pre-fill customer
    const initialCustomer = preselectedCustomer || (customers.length > 0 ? customers[0] : null);

    // Load categories, vendors, agents
    try {
      const [catsRes, vendorsRes, agentsRes] = await Promise.all([
        fetch('/api/categories?compact=true'),
        fetch('/api/vendors?minimal=true'),
        fetch('/api/users?role=DELIVERY_AGENT&minimal=true'),
      ]);

      const [catsData, vendorsData, agentsData] = await Promise.all([
        catsRes.json(),
        vendorsRes.json(),
        agentsRes.json(),
      ]);

      const catsList = catsData.success ? catsData.data : [];
      setCategories(catsList);
      setVendors(vendorsData.success ? vendorsData.data : []);
      setAgents(agentsData.success ? agentsData.data : []);

      const firstCat = catsList.length > 0 ? catsList[0] : null;
      const firstCatBreeds = firstCat?.breeds?.filter((b: any) => b.active) || [];
      setAvailableBreeds(firstCatBreeds);
      const firstBreed = firstCatBreeds.length > 0 ? firstCatBreeds[0] : null;

      setOrderFormData({
        customerId: initialCustomer?.id || '',
        customerName: initialCustomer?.name || '',
        customerEmail: initialCustomer?.email || '',
        customerContact: initialCustomer?.phone || '',
        deliveryAddress: initialCustomer?.address || '',
        categoryId: firstCat?.id || '',
        breedId: firstBreed?.id || '',
        productOrPackage: 'Companion Animal Standard Package',
        paymentStatus: 'PAID',
        orderSource: 'DIRECT',
        adCampaign: '',
        paymentMode: 'ADVANCE_COD',
        totalAmount: 0,
    advancePaid: 15000,
        petId: '',
        vendorId: '',
        agentId: '',
      });

      if (firstBreed?.id) {
        fetchAvailablePetsForBreed(firstBreed.id);
      }

      setIsManualOrderModalOpen(true);
    } catch (e: any) {
      console.error(e);
      setOrderFormError('Failed to load catalog resources');
    }
  };

  const fetchAvailablePetsForBreed = async (breedId: string) => {
    try {
      const res = await fetch(`/api/pets?breedId=${breedId}&status=AVAILABLE`);
      const data = await res.json();
      if (data.success) {
        setAvailablePets(data.data || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCategoryChange = (catId: string) => {
    const selectedCat = categories.find((c) => c.id === catId);
    const catBreeds = selectedCat?.breeds?.filter((b: any) => b.active) || [];
    setAvailableBreeds(catBreeds);
    const firstBreed = catBreeds.length > 0 ? catBreeds[0] : null;

    setOrderFormData((prev) => ({
      ...prev,
      categoryId: catId,
      breedId: firstBreed?.id || '',
      petId: '',
    }));

    if (firstBreed?.id) {
      fetchAvailablePetsForBreed(firstBreed.id);
    } else {
      setAvailablePets([]);
    }
  };

  const handleBreedChange = (breedId: string) => {
    setOrderFormData((prev) => ({
      ...prev,
      breedId,
      petId: '',
    }));
    fetchAvailablePetsForBreed(breedId);
  };

  const handleCustomerSelection = (custId: string) => {
    const cust = customers.find((c) => c.id === custId);
    if (cust) {
      setOrderFormData((prev) => ({
        ...prev,
        customerId: cust.id,
        customerName: cust.name,
        customerEmail: cust.email,
        customerContact: cust.phone || prev.customerContact,
        deliveryAddress: cust.address || prev.deliveryAddress,
      }));
    }
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderSubmitting(true);
    setOrderFormError('');

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderFormData),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to place manual order');

      setOrderSuccessMessage(`Order created successfully: ${data.data.orderId}`);
      setTimeout(() => {
        setIsManualOrderModalOpen(false);
        setOrderSuccessMessage('');
        loadCustomers();
      }, 1000);
    } catch (err: any) {
      setOrderFormError(err.message);
    } finally {
      setOrderSubmitting(false);
    }
  };

  // Open QR Scanner / Preview Modal
  const openQrPreview = async (order: any) => {
    setPreviewingQrOrder(order);
    try {
      const res = await fetch(`/api/records/${order.orderId}`);
      const data = await res.json();
      if (data.success && data.data?.certificate?.qrCodeUrl) {
        setQrCodeDataUrl(data.data.certificate.qrCodeUrl);
        if (data.data?.certificate?.verificationUrl) {
          setPreviewingQrOrder((prev: any) =>
            prev ? { ...prev, qrVerificationUrl: data.data.certificate.verificationUrl } : prev
          );
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Open Progressive Document Upload Modal
  const openProgressiveModal = (order: any) => {
    setProgressiveOrderModal(order);
    setProgressiveSuccess('');
    setProgressiveOtpMsg('');

    // Prepopulate existing order documents if present
    const medDoc = order.documents?.find((d: any) => d.type === 'MEDICAL_REPORT');
    const vaccDoc = order.documents?.find((d: any) => d.type === 'VACCINATION_RECORD');

    setProgressiveForm({
      inspectionCondition: '10/10 Physical criteria passed. Healthy coat, clear eyes, energetic posture.',
      inspectionNotes: 'Breeder kennel verified. Pet verified against digital identity.',
      inspectionPhoto: order.petPhotoAtPickup || '',
      medicalHospital: order.vetClinicName || 'Furora Veterinary Specialty Hospital & Diagnostics',
      medicalDocUrl: medDoc?.fileUrl || order.medicalCertUrl || '',
      medicalDocName: medDoc?.fileName || (order.medicalCertUrl ? 'Certified Veterinary Health & Wellness Report.pdf' : ''),
      vaccinationDocUrl: vaccDoc?.fileUrl || '',
      vaccinationDocName: vaccDoc?.fileName || '',
      deliveryPhoto: order.deliveryRecord?.photo || '',
      deliveryCustId: order.deliveryRecord?.customerIdCaptured || 'GOV-ID-AADHAAR-88992211',
      deliverySignedReport: order.deliveryRecord?.signedDeliveryReport || '',
      deliveryAck: order.deliveryRecord?.customerAcknowledgement || 'Customer confirms handover receipt of companion animal in optimal condition.',
      deliveryOtp: '',
    });

    // Auto-select stage based on current order status
    if (order.status === 'ORDER_RECEIVED' || order.status.includes('PICKUP')) {
      setProgressiveStage('INSPECTION');
    } else if (order.status.includes('MEDICAL')) {
      setProgressiveStage('MEDICAL');
    } else {
      setProgressiveStage('DELIVERY');
    }
  };

  const handleProgressiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressiveOrderModal) return;

    if (progressiveStage === 'INSPECTION') {
      if (!progressiveForm.inspectionPhoto) {
        alert('Please upload a Pet Pickup Proof Photo before recording inspection.');
        return;
      }
    } else if (progressiveStage === 'MEDICAL') {
      if (!progressiveForm.medicalDocUrl) {
        alert('Please upload the certified Medical Report / Fitness Certificate.');
        return;
      }
      if (!progressiveForm.vaccinationDocUrl) {
        alert('Please upload the Vaccination Record & Immunization Schedule.');
        return;
      }
    } else if (progressiveStage === 'DELIVERY') {
      if (!progressiveForm.deliveryOtp || progressiveForm.deliveryOtp.trim().length !== 6) {
        alert('Please send and enter the 6-digit Customer / Admin Delivery Verification OTP.');
        return;
      }
      if (!progressiveForm.deliveryPhoto) {
        alert('Please upload the Delivery Proof Photo.');
        return;
      }
      if (!progressiveForm.deliverySignedReport) {
        alert('Please upload the Signed Delivery Report document.');
        return;
      }
    }

    setProgressiveSubmitting(true);
    setProgressiveSuccess('');

    try {
      if (progressiveStage === 'INSPECTION') {
        const res = await fetch('/api/inspection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: progressiveOrderModal.id,
            result: 'ACCEPT',
            physicalCondition: progressiveForm.inspectionCondition,
            notes: progressiveForm.inspectionNotes,
            photos: [progressiveForm.inspectionPhoto],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to record pickup inspection');
        setProgressiveSuccess('Location 1 (Breeder Kennel): Pickup inspection accepted and recorded!');
      } else if (progressiveStage === 'MEDICAL') {
        const res = await fetch('/api/medical', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: progressiveOrderModal.id,
            result: 'APPROVED',
            documents: [
              {
                type: 'MEDICAL_REPORT',
                fileName: progressiveForm.medicalDocName,
                fileUrl: progressiveForm.medicalDocUrl,
                visibility: 'CUSTOMER_VISIBLE',
              },
              {
                type: 'VACCINATION_RECORD',
                fileName: progressiveForm.vaccinationDocName,
                fileUrl: progressiveForm.vaccinationDocUrl,
                visibility: 'CUSTOMER_VISIBLE',
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to record medical clearance');
        setProgressiveSuccess('Location 2 (Vet Center): Health clearance and customer medical documents uploaded!');
      } else {
        const res = await fetch('/api/delivery', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: progressiveOrderModal.id,
            photo: progressiveForm.deliveryPhoto,
            photoWithCustomer: progressiveForm.deliveryPhoto,
            customerIdCaptured: progressiveForm.deliveryCustId,
            signedDeliveryReport: progressiveForm.deliverySignedReport,
            customerAcknowledgement: progressiveForm.deliveryAck,
            deliveryOtp: progressiveForm.deliveryOtp.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to submit proof of delivery');
        setProgressiveSuccess('Location 3 (Customer Place): Handover completed, signed report & POD recorded!');
      }

      await loadCustomers();
      setTimeout(() => {
        setProgressiveOrderModal(null);
      }, 1200);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setProgressiveSubmitting(false);
    }
  };

  // Metrics
  const metrics = useMemo(() => {
    const total = customers.length;
    const activeBuyers = customers.filter(
      (c) =>
        c.summary?.isActiveBuyer ||
        (c.customerOrders || []).some(
          (o: any) => !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)
        )
    ).length;
    const totalOrders = customers.reduce((sum, c) => sum + (c.customerOrders?.length || 0), 0);
    const deliveredOrders = customers.reduce(
      (sum, c) =>
        sum + (c.customerOrders?.filter((o: any) => o.status === 'DELIVERY_COMPLETED')?.length || 0),
      0
    );
    const failedOrders = customers.reduce(
      (sum, c) =>
        sum +
        (c.customerOrders?.filter((o: any) =>
          ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status)
        )?.length || 0),
      0
    );
    const totalRevenue = customers.reduce(
      (sum, c) =>
        sum +
        (c.customerOrders || []).reduce(
          (oSum: number, o: any) =>
            oSum + (o.paymentStatus !== 'REFUNDED' ? Number(o.advancePaid || 0) : 0),
          0
        ),
      0
    );
    return { total, activeBuyers, totalOrders, deliveredOrders, failedOrders, totalRevenue };
  }, [customers]);

  // Filtered customers
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      const orders = c.customerOrders || [];
      const orderCount = orders.length;
      const isActiveBuyer = orders.some(
        (o: any) => !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)
      );
      const hasFailedOrRefunded = orders.some((o: any) =>
        ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'CANCELLED_REFUNDED'].includes(o.status)
      );

      if (orderFilter === 'ACTIVE_BUYERS' && !isActiveBuyer) return false;
      if (orderFilter === 'WITH_ORDERS' && orderCount === 0) return false;
      if (
        orderFilter === 'DELIVERED' &&
        !orders.some((o: any) => o.status === 'DELIVERY_COMPLETED')
      ) {
        return false;
      }
      if (orderFilter === 'FAILED_OR_REFUNDED' && !hasFailedOrRefunded) return false;

      // Filter by Order Creator / Source Channel
      if (sourceFilter === 'WEBSITE') {
        const hasWeb = orders.some(
          (o: any) =>
            o.orderSource === 'WOOCOMMERCE' ||
            o.creatorInfo?.role === 'WOOCOMMERCE' ||
            o.orderSource === 'WEBSITE' ||
            o.creatorInfo?.role === 'WEBSITE'
        );
        if (!hasWeb) return false;
      }
      if (sourceFilter === 'SALES') {
        const hasSales = orders.some(
          (o: any) => o.creatorInfo?.role === 'SALES' || o.orderSource === 'DIRECT_SALES_ENQUIRY'
        );
        if (!hasSales) return false;
      }
      if (sourceFilter === 'ADMIN') {
        const hasAdmin = orders.some((o: any) => o.creatorInfo?.role === 'ADMIN');
        if (!hasAdmin) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = c.name?.toLowerCase().includes(q);
        const matchEmail = c.email?.toLowerCase().includes(q);
        const matchPhone = c.phone?.toLowerCase().includes(q);
        const matchAddress = c.address?.toLowerCase().includes(q);
        const matchOrder = orders.some(
          (o: any) =>
            o.orderId?.toLowerCase().includes(q) ||
            o.vendor?.name?.toLowerCase().includes(q) ||
            o.clinicInfo?.name?.toLowerCase().includes(q) ||
            o.agent?.name?.toLowerCase().includes(q) ||
            o.creatorInfo?.name?.toLowerCase().includes(q)
        );
        return matchName || matchEmail || matchPhone || matchAddress || matchOrder;
      }
      return true;
    });
  }, [customers, orderFilter, sourceFilter, searchQuery]);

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
            Only Furora Administrators can access the master Customer Buyer registry and place manual orders.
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
            Customers
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Customer profiles, order placements, and end-to-end delivery audit records.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => openManualOrderModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition active:scale-95 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Manual Order
          </button>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md text-xs font-bold hover:bg-slate-50 transition active:scale-95"
          >
            <UserPlus className="w-3.5 h-3.5" /> Register Customer
          </button>
        </div>
      </div>

      {/* Metrics & Filter Strip (Single source of activity filtering) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setOrderFilter('ALL')}
          className={`card-clean p-3 flex items-center justify-between text-left transition cursor-pointer ${
            orderFilter === 'ALL' ? 'border-2 border-slate-900 bg-slate-50/50' : 'hover:border-slate-300'
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">All Customers</p>
            <p className="text-xl font-extrabold text-slate-900 mt-0.5">{metrics.total}</p>
          </div>
          <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-slate-700">
            <Users className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOrderFilter('ACTIVE_BUYERS')}
          className={`card-clean p-3 flex items-center justify-between text-left transition cursor-pointer ${
            orderFilter === 'ACTIVE_BUYERS' ? 'border-2 border-emerald-600 bg-emerald-50/50' : 'hover:border-emerald-300'
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Active Buyers</p>
            <p className="text-xl font-extrabold text-emerald-700 mt-0.5">{metrics.activeBuyers}</p>
          </div>
          <div className="w-8 h-8 rounded bg-emerald-50 flex items-center justify-center text-emerald-700 border border-emerald-200">
            <ShoppingBag className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOrderFilter('WITH_ORDERS')}
          className={`card-clean p-3 flex items-center justify-between text-left transition cursor-pointer ${
            orderFilter === 'WITH_ORDERS' ? 'border-2 border-indigo-600 bg-indigo-50/50' : 'hover:border-slate-300'
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">With Orders</p>
            <p className="text-base font-extrabold text-slate-900 mt-0.5">
              {metrics.totalOrders} <span className="text-xs text-slate-500 font-semibold">&bull; ₹{metrics.totalRevenue.toLocaleString('en-IN')}</span>
            </p>
          </div>
          <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-slate-700">
            <Package className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOrderFilter('DELIVERED')}
          className={`card-clean p-3 flex items-center justify-between text-left transition cursor-pointer ${
            orderFilter === 'DELIVERED' ? 'border-2 border-slate-900 bg-slate-50/50' : 'hover:border-slate-300'
          }`}
        >
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Delivered Pets</p>
            <p className="text-xl font-extrabold text-slate-900 mt-0.5">{metrics.deliveredOrders}</p>
          </div>
          <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-slate-700">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setOrderFilter('FAILED_OR_REFUNDED')}
          className={`card-clean p-3 flex items-center justify-between text-left transition cursor-pointer ${
            orderFilter === 'FAILED_OR_REFUNDED'
              ? 'border-2 border-rose-600 bg-rose-50/70'
              : metrics.failedOrders > 0
              ? 'border-rose-300 bg-rose-50/50 hover:bg-rose-50'
              : 'hover:bg-slate-50'
          }`}
        >
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-wider ${metrics.failedOrders > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
              Failed / Refunded
            </p>
            <p className={`text-xl font-extrabold mt-0.5 ${metrics.failedOrders > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {metrics.failedOrders}
            </p>
          </div>
          <div className={`w-8 h-8 rounded flex items-center justify-center ${metrics.failedOrders > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
            <AlertTriangle className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* Clean Single-Row Search & Channel Toolbar */}
      <div className="card-clean p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search customer, email, phone, order ID, breeder, or clinic..."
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

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as any)}
            aria-label="Filter by order channel"
            className="px-3 py-2 text-xs rounded-md border border-slate-200 bg-white text-slate-700 font-semibold focus:outline-none focus:border-slate-900 cursor-pointer"
          >
            <option value="ALL">All Channels</option>
            <option value="WEBSITE">WooCommerce / Web</option>
            <option value="SALES">Sales Team</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>

        <div className="text-[11px] text-slate-500 font-medium shrink-0">
          Showing <strong className="text-slate-900">{filteredCustomers.length}</strong> customers
        </div>
      </div>

      {/* Clean 4-Column Zero-Overflow Customers Table */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500 select-none">
                <th className="py-2.5 px-3 whitespace-nowrap">Customer</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Contact &amp; Address</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Orders &amp; Trace</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-400 text-xs">
                    No customers match your current filters.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => {
                  const orders = c.customerOrders || [];
                  const latestOrder = orders[0];
                  const failedOrder = orders.find((o: any) =>
                    ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status)
                  );
                  const isActiveBuyer = orders.some(
                    (o: any) => !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)
                  );
                  const totalDocs = orders.reduce(
                    (sum: number, o: any) => sum + (o.allDocuments?.length || 0),
                    0
                  );

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. Customer */}
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center flex-shrink-0 uppercase">
                            {c.name?.[0] || 'C'}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setInspectingCustomer(c)}
                                className="font-bold text-slate-900 hover:underline text-left cursor-pointer truncate max-w-[160px]"
                              >
                                {c.name}
                              </button>
                              {failedOrder ? (
                                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold uppercase">
                                  Action Needed
                                </span>
                              ) : isActiveBuyer ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[9px] font-bold uppercase">
                                  Active
                                </span>
                              ) : null}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">{c.id}</div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Contact & Address */}
                      <td className="py-2.5 px-3">
                        <div className="text-[11px] space-y-0.5">
                          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate max-w-[180px]">{c.email}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500 text-[10px]">
                            {c.phone && <span className="font-mono whitespace-nowrap">{c.phone}</span>}
                            {c.phone && c.address && <span className="text-slate-300">•</span>}
                            {c.address && (
                              <span className="truncate max-w-[130px]" title={c.address}>
                                {c.address}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 3. Orders & Trace */}
                      <td className="py-2.5 px-3">
                        {orders.length === 0 ? (
                          <span className="text-[11px] text-slate-400 italic">No orders yet</span>
                        ) : (
                          <div className="space-y-1 text-[10px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-800">
                                {orders.length} {orders.length === 1 ? 'Order' : 'Orders'}
                              </span>
                              <button
                                type="button"
                                onClick={() => openQrPreview(latestOrder)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-mono font-bold hover:bg-slate-200 transition cursor-pointer"
                                title="View Customer QR"
                              >
                                <QrCode className="w-2.5 h-2.5" />
                                <span>{latestOrder.orderId}</span>
                              </button>
                              <span className="px-1.5 py-0.5 rounded font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                                {latestOrder.status.replace(/_/g, ' ')}
                              </span>
                              <span className="text-slate-500 font-semibold">{totalDocs} Docs</span>
                            </div>
                            <div className="text-slate-500 truncate max-w-[260px]">
                              <strong>B:</strong> {latestOrder.vendor?.name || '—'} &bull;{' '}
                              <strong>C:</strong> {latestOrder.clinicInfo?.name || '—'} &bull;{' '}
                              <strong>A:</strong> {latestOrder.agent?.name || '—'}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* 4. Clean Primary Action + Overflow Menu */}
                      <td className="py-2.5 px-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {failedOrder ? (
                            <button
                              type="button"
                              onClick={() => setResolvingOrder(failedOrder)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Resolve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setInspectingCustomer(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-900 hover:bg-slate-800 text-white transition cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Audit
                            </button>
                          )}
                          <RowActionMenu
                            label={`Actions for ${c.name}`}
                            items={[
                              {
                                label: 'Audit Orders & Docs',
                                icon: <Eye className="w-3.5 h-3.5 text-indigo-600" />,
                                onClick: () => setInspectingCustomer(c),
                              },
                              {
                                label: 'Create Manual Order',
                                icon: <Plus className="w-3.5 h-3.5 text-slate-700" />,
                                onClick: () => openManualOrderModal(c),
                              },
                              ...(latestOrder
                                ? [
                                    {
                                      label: 'Preview Order QR',
                                      icon: <QrCode className="w-3.5 h-3.5 text-emerald-600" />,
                                      onClick: () => openQrPreview(latestOrder),
                                    },
                                  ]
                                : []),
                              ...(!c.isDerivedProfile
                                ? [
                                    {
                                      label: 'Edit Profile / Password',
                                      icon: <Edit2 className="w-3.5 h-3.5 text-amber-600" />,
                                      tone: 'amber' as const,
                                      onClick: () => {
                                        setEditingCustomer(c);
                                        setEditCustomerForm({
                                          name: c.name || '',
                                          email: c.email || '',
                                          phone: c.phone || '',
                                          address: c.address || '',
                                          password: '',
                                        });
                                        setEditCustError('');
                                      },
                                    },
                                    {
                                      label: 'Delete Customer',
                                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-600" />,
                                      tone: 'danger' as const,
                                      onClick: () => {
                                        setDeletingCustomer(c);
                                        setDeleteCustError('');
                                      },
                                    },
                                  ]
                                : []),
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
      </div>

      {/* Comprehensive Admin Customer Audit & Order Fulfillment Modal */}
      {inspectingCustomer && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto"
          onClick={() => setInspectingCustomer(null)}
        >
          <div
            className="card-clean max-w-4xl w-full p-6 space-y-5 rounded-md animate-in fade-in-50 zoom-in-95 max-h-[92vh] overflow-y-auto bg-white my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-slate-900 text-white font-extrabold text-sm flex items-center justify-center uppercase">
                  {inspectingCustomer.name?.[0] || 'C'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {inspectingCustomer.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      ADMIN END-TO-END AUDIT VIEW
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    {inspectingCustomer.id} &bull; {inspectingCustomer.email} &bull; {inspectingCustomer.phone || 'No Phone'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectingCustomer(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Customer Metrics & White-Label Reminder */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200/80">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Orders</span>
                <strong className="text-base font-extrabold text-slate-900">{inspectingCustomer.customerOrders?.length || 0}</strong>
              </div>
              <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200/80">
                <span className="text-[10px] font-bold uppercase text-emerald-700 block">Active Orders</span>
                <strong className="text-base font-extrabold text-emerald-800">{inspectingCustomer.summary?.activeOrdersCount ?? 0}</strong>
              </div>
              <div className="p-3 rounded-md bg-blue-50/70 border border-blue-200/80">
                <span className="text-[10px] font-bold uppercase text-blue-700 block">Delivered</span>
                <strong className="text-base font-extrabold text-blue-800">{inspectingCustomer.summary?.deliveredOrdersCount ?? 0}</strong>
              </div>
              <div className="p-3 rounded-md bg-amber-50/70 border border-amber-200/80">
                <span className="text-[10px] font-bold uppercase text-amber-800 block">Customer Net Spend</span>
                <strong className="text-base font-extrabold text-amber-900">
                  ₹{Number(inspectingCustomer.summary?.totalSpend || 0).toLocaleString('en-IN')}
                </strong>
              </div>
            </div>

            <div className="p-3 rounded-md bg-slate-900 text-slate-200 text-[11px] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-300 shrink-0" />
                <span>
                  <strong>White-Label Boundary:</strong> Customer tracking portals display only <strong>Furora</strong>, Vet Clinic details, Clinic docs, Pet photos &amp; Delivery Agent. Breeder / Seller &amp; creator telemetry below is strictly <strong>Admin Only</strong>.
                </span>
              </div>
            </div>

            {/* Customer Orders Complete Audit List */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Complete Order &amp; Logistics Audit ({inspectingCustomer.customerOrders?.length || 0})
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectingCustomer;
                    setInspectingCustomer(null);
                    openManualOrderModal(target);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Place New Order for {inspectingCustomer.name}
                </button>
              </div>

              {(!inspectingCustomer.customerOrders || inspectingCustomer.customerOrders.length === 0) ? (
                <div className="p-8 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-md">
                  This customer has not placed any orders yet.
                </div>
              ) : (
                inspectingCustomer.customerOrders.map((ord: any) => {
                  const isFailed = ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(ord.status);
                  const isTerminal = ['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(ord.status);
                  const allDocs = ord.allDocuments || [];

                  return (
                    <div
                      key={ord.id}
                      className={`p-4 rounded-md border space-y-3.5 ${
                        isFailed
                          ? 'border-rose-300 bg-rose-50/30'
                          : ord.status === 'CANCELLED_REFUNDED'
                          ? 'border-amber-300 bg-amber-50/20'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      {/* Order Header & Creator Provenance */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/admin/orders?q=${ord.orderId}`}
                            className="font-mono text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded border border-slate-200 transition inline-flex items-center gap-1"
                          >
                            <span>{ord.orderId}</span>
                            <ExternalLink className="w-3 h-3 text-slate-500" />
                          </Link>
                          <span className="text-xs font-bold text-slate-800">
                            {ord.category?.name} &bull; {ord.breed?.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                            Created By: {ord.creatorInfo?.name || 'Unknown'} ({ord.creatorInfo?.role || 'WEB'})
                          </span>
                          <span className="text-[10px] text-slate-400 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {new Date(ord.createdAt).toLocaleString('en-IN')}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight border whitespace-nowrap ${
                              isFailed
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : ord.status === 'CANCELLED_REFUNDED'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : ord.status === 'DELIVERY_COMPLETED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-sky-50 text-sky-700 border-sky-200'
                            }`}
                          >
                            {ord.status.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight bg-slate-50 border border-slate-200 text-slate-700 whitespace-nowrap">
                            {ord.paymentStatus}
                            {ord.totalAmount ? ` • Full ₹${Number(ord.totalAmount).toLocaleString('en-IN')}` : ''}
                            {ord.advancePaid ? ` • Paid ₹${Number(ord.advancePaid).toLocaleString('en-IN')}` : ''}
                            {ord.totalAmount && Math.max(0, Number(ord.totalAmount) - Number(ord.advancePaid || 0)) > 0
                              ? ` • Bal ₹${Math.max(0, Number(ord.totalAmount) - Number(ord.advancePaid || 0)).toLocaleString('en-IN')}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      {/* Refund Banner if Refunded */}
                      {ord.status === 'CANCELLED_REFUNDED' && (
                        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <strong>Refund Issued:</strong> ₹{Number(ord.refundAmount || 0).toLocaleString('en-IN')}{' '}
                            {ord.refundRef && <span className="font-mono">({ord.refundRef})</span>} &bull;{' '}
                            {ord.refundReason || 'Refund processed cleanly'}
                          </div>
                          {ord.refundedAt && (
                            <span className="text-[10px] font-semibold">
                              Refunded on {new Date(ord.refundedAt).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Medical / Pickup Failure Action Callout */}
                      {isFailed && (
                        <div className="p-3 rounded-md bg-rose-100/80 border border-rose-300 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs text-rose-950">
                            <strong className="flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-700" />
                              Inspection / Health Check Failed!
                            </strong>
                            <p className="text-[11px] text-rose-800 mt-0.5">
                              Reason: {ord.medicalRecords?.[0]?.reason || ord.inspections?.[0]?.failureReason || 'Verification criteria failed'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setResolvingOrder(ord)}
                            className="px-3.5 py-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold transition cursor-pointer"
                          >
                            Refund Customer or Reassign Pet / Breeder
                          </button>
                        </div>
                      )}

                      {/* 4-Party Admin Trace Cards */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                        {/* 1. Vendor / Breeder */}
                        <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                          <div className="font-bold text-slate-900 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                            <Store className="w-3 h-3 text-amber-600" /> Breeder / Seller
                          </div>
                          {ord.vendor ? (
                            <>
                              <p className="font-bold text-slate-800">{ord.vendor.name}</p>
                              <p className="text-slate-500 font-mono text-[10px]">{ord.vendor.phone || ord.vendor.email}</p>
                              {ord.vendor.address && (
                                <p className="text-slate-500 line-clamp-2 text-[10px]">{ord.vendor.address}</p>
                              )}
                              <p className="text-[10px] font-semibold text-emerald-700">
                                Payout: ₹{Number(ord.procurementCost || 0).toLocaleString('en-IN')} ({ord.vendorPayoutStatus || 'PENDING'})
                              </p>
                            </>
                          ) : (
                            <p className="text-slate-400 italic">No vendor assigned yet</p>
                          )}
                        </div>

                        {/* 2. Vet Clinic */}
                        <div className="p-2.5 rounded-md bg-teal-50/40 border border-teal-200/80 space-y-1">
                          <div className="font-bold text-teal-900 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                            <Stethoscope className="w-3 h-3 text-teal-600" /> Vet Clinic
                          </div>
                          {ord.clinicInfo ? (
                            <>
                              <p className="font-bold text-slate-800">{ord.clinicInfo.name}</p>
                              {ord.clinicInfo.doctorName && (
                                <p className="text-slate-600 text-[10px]">{ord.clinicInfo.doctorName}</p>
                              )}
                              {ord.clinicInfo.address && (
                                <p className="text-slate-500 line-clamp-2 text-[10px]">{ord.clinicInfo.address}</p>
                              )}
                              <div className="flex items-center gap-2">
                                {ord.clinicInfo.mapUrl && (
                                  <a
                                    href={ord.clinicInfo.mapUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[10px] font-bold text-teal-700 hover:underline inline-flex items-center gap-0.5"
                                  >
                                    Map <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                                {ord.medicalRecords?.[0] && (
                                  <span className="text-[10px] font-bold text-slate-700">
                                    Check: {ord.medicalRecords[0].result}
                                  </span>
                                )}
                              </div>
                            </>
                          ) : (
                            <p className="text-slate-400 italic">No clinic assigned yet</p>
                          )}
                        </div>

                        {/* 3. Delivery Agent */}
                        <div className="p-2.5 rounded-md bg-purple-50/40 border border-purple-200/80 space-y-1">
                          <div className="font-bold text-purple-900 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                            <Truck className="w-3 h-3 text-purple-600" /> Delivery Agent
                          </div>
                          {ord.agent ? (
                            <>
                              <p className="font-bold text-slate-800">{ord.agent.name}</p>
                              <p className="text-slate-500 font-mono text-[10px]">{ord.agent.phone || ord.agent.email}</p>
                              {ord.agent.assignedHub && (
                                <p className="text-slate-500 text-[10px]">{ord.agent.assignedHub}</p>
                              )}
                              {ord.deliveryRecord?.dateTime && (
                                <p className="text-[10px] font-semibold text-purple-700">
                                  Delivered: {new Date(ord.deliveryRecord.dateTime).toLocaleDateString('en-IN')}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-slate-400 italic">No delivery agent assigned</p>
                          )}
                        </div>

                        {/* 4. Linked Pet & Shipping */}
                        <div className="p-2.5 rounded-md bg-blue-50/40 border border-blue-200/80 space-y-1">
                          <div className="font-bold text-blue-900 flex items-center gap-1 text-[10px] uppercase tracking-wider">
                            <Layers className="w-3 h-3 text-blue-600" /> Pet &amp; Delivery
                          </div>
                          {ord.pet ? (
                            <>
                              <Link
                                href={`/admin/categories?q=${ord.pet.petId}`}
                                className="font-mono font-bold text-slate-900 hover:underline inline-flex items-center gap-1"
                              >
                                {ord.pet.petId} <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                              </Link>
                              <p className="text-slate-600 text-[10px]">
                                {ord.pet.sex} &bull; {ord.pet.colour}
                              </p>
                              {ord.pet.microchipNumber && (
                                <p className="font-mono text-[10px] text-slate-500">Chip: {ord.pet.microchipNumber}</p>
                              )}
                            </>
                          ) : (
                            <p className="text-slate-400 italic">Awaiting pet allocation</p>
                          )}
                          <p className="text-[10px] text-slate-500 line-clamp-1" title={ord.deliveryAddress}>
                            To: {ord.deliveryAddress}
                          </p>
                        </div>
                      </div>

                      {/* Start-to-End Documents Repository */}
                      <div className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-indigo-600" />
                            All Collected Documents Start-to-End ({allDocs.length})
                          </span>
                          {ord.internalNotes && (
                            <span className="text-[10px] text-amber-800 font-semibold">
                              Staff Note: {ord.internalNotes}
                            </span>
                          )}
                        </div>
                        {allDocs.length === 0 ? (
                          <p className="text-[11px] text-slate-400 italic">
                            No media or documents collected yet for this order.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {allDocs.map((doc: any, dIdx: number) => (
                              <a
                                key={`${doc.url}-${dIdx}`}
                                href={doc.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-[10px] font-semibold text-slate-800 transition"
                              >
                                <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[9px]">
                                  {doc.stage.replace('_', ' ')}
                                </span>
                                <span className="max-w-[160px] truncate">{doc.label}</span>
                                <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Order Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openProgressiveModal(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition cursor-pointer"
                          >
                            <Upload className="w-3 h-3 text-slate-600" />
                            Update Docs (Breeder / Vet / POD)
                          </button>

                          {!isTerminal && (
                            <button
                              type="button"
                              onClick={() => setResolvingOrder(ord)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition cursor-pointer"
                            >
                              <Repeat className="w-3 h-3" />
                              Reassign Pet/Breeder or Refund
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => openQrPreview(ord)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded text-[11px] font-bold hover:bg-emerald-700 transition cursor-pointer"
                        >
                          <QrCode className="w-3 h-3" />
                          Scan / View QR Certificate
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setInspectingCustomer(null)}
                className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
              >
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Order Creation Modal */}
      {isManualOrderModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain modal-backdrop">
          <div className="card-clean max-w-2xl w-full p-6 space-y-4 rounded-md animate-in fade-in-50 zoom-in-95 max-h-[92vh] overflow-y-auto overscroll-contain modal-content-scroll my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Create Manual / Ad Campaign Order</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Record complete order info from ad lead attribution through to kennel sourcing, medical clearance, and QR certificate generation.
                </p>
              </div>
              <button
                onClick={() => setIsManualOrderModalOpen(false)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {orderFormError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-md text-xs font-semibold">
                {orderFormError}
              </div>
            )}

            {orderSuccessMessage && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {orderSuccessMessage}
              </div>
            )}

            <form onSubmit={handleCreateManualOrder} className="space-y-4 text-xs">
              {/* Customer Selection */}
              <div className="p-3 bg-purple-50/50 rounded-md border border-purple-150 space-y-2.5">
                <span className="font-bold text-xs text-purple-950 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-purple-700" /> Customer Information
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-900 mb-1">
                      Select Existing Customer
                    </label>
                    <select
                      value={orderFormData.customerId}
                      onChange={(e) => handleCustomerSelection(e.target.value)}
                      className="w-full border border-purple-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none"
                    >
                      <option value="">-- Choose Customer --</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.email})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-900 mb-1">
                      Customer Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={orderFormData.customerName}
                      onChange={(e) => setOrderFormData({ ...orderFormData, customerName: e.target.value })}
                      placeholder="e.g. Rahul Sharma"
                      className="w-full border border-purple-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-900 mb-1">
                      Contact Phone *
                    </label>
                    <input
                      type="text"
                      required
                      value={orderFormData.customerContact}
                      onChange={(e) => setOrderFormData({ ...orderFormData, customerContact: e.target.value })}
                      placeholder="+91 9876543210"
                      className="w-full border border-purple-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-900 mb-1">
                      Customer Email (For Confirmation &amp; Refund Alerts)
                    </label>
                    <input
                      type="email"
                      value={orderFormData.customerEmail}
                      onChange={(e) => setOrderFormData({ ...orderFormData, customerEmail: e.target.value })}
                      placeholder="customer@example.com"
                      className="w-full border border-purple-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-purple-900 mb-1">
                      Delivery Address *
                    </label>
                    <input
                      type="text"
                      required
                      value={orderFormData.deliveryAddress}
                      onChange={(e) => setOrderFormData({ ...orderFormData, deliveryAddress: e.target.value })}
                      placeholder="e.g. 104, Palm Grove, Whitefield, Bangalore"
                      className="w-full border border-purple-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Payment Terms & Advance Deposit */}
              <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-2.5">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-slate-700" /> Payment Terms & Advance Token
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Payment Terms
                    </label>
                    <select
                      value={orderFormData.paymentMode}
                      onChange={(e) => setOrderFormData({ ...orderFormData, paymentMode: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      <option value="ADVANCE_COD">Advance Token + Balance on Handover (COD)</option>
                      <option value="FULL_PREPAID">100% Full Pre-payment Completed</option>
                      <option value="COD">Full Cash on Delivery (COD)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Full Order Amount (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={orderFormData.totalAmount || ''}
                      onChange={(e) => setOrderFormData({ ...orderFormData, totalAmount: Number(e.target.value) })}
                      placeholder="e.g. 45000"
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900 font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Advance Token Amount Received (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={orderFormData.advancePaid || ''}
                      onChange={(e) => setOrderFormData({ ...orderFormData, advancePaid: Number(e.target.value) })}
                      placeholder="e.g. 15000"
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900 font-mono font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Pet & Category Selection */}
              <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-2.5">
                <span className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-slate-700" /> Animal & Package Details
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Animal Category *
                    </label>
                    <select
                      required
                      value={orderFormData.categoryId}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Breed *
                    </label>
                    <select
                      required
                      value={orderFormData.breedId}
                      onChange={(e) => handleBreedChange(e.target.value)}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      {availableBreeds.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Package Selection
                    </label>
                    <select
                      value={orderFormData.productOrPackage}
                      onChange={(e) => setOrderFormData({ ...orderFormData, productOrPackage: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      <option value="Companion Animal Standard Package">Companion Animal Standard Package</option>
                      <option value="Show Quality Champion Pedigree Package">Show Quality Champion Pedigree Package</option>
                      <option value="Full Comprehensive Health Certified Package">Full Comprehensive Health Certified Package</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Payment Status
                    </label>
                    <select
                      value={orderFormData.paymentStatus}
                      onChange={(e) => setOrderFormData({ ...orderFormData, paymentStatus: e.target.value as any })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 focus:outline-none focus:border-slate-900 font-semibold"
                    >
                      <option value="PAID">PAID (Online Gateway / Wire Verified)</option>
                      <option value="PENDING">PENDING (Payment Upon Handover)</option>
                    </select>
                  </div>
                </div>

                {/* Optional Available Pet Allocation */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Allocate Available Pet (Optional - or assign via Breeder / Seller)
                  </label>
                  <PetPicker
                    pets={availablePets}
                    selectedPetId={orderFormData.petId}
                    onSelectPet={(id) => setOrderFormData({ ...orderFormData, petId: id })}
                    allowNone={true}
                    noneLabel="Leave for Breeder Allocation (No Pet Linked Yet)"
                    noneSubtext="Order will be created awaiting breeder / seller partner sourcing."
                    breedName={availableBreeds.find((b) => b.id === orderFormData.breedId)?.name}
                  />
                </div>
              </div>

              {/* Assignment Options */}
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Assign Breeder / Seller Kennel (Optional)
                  </label>
                  <VendorPicker
                    vendors={vendors}
                    selectedVendorId={orderFormData.vendorId}
                    onSelectVendor={(id) => setOrderFormData({ ...orderFormData, vendorId: id })}
                    allowNone={true}
                    noneLabel="No Breeder Assigned Yet (Source Later)"
                    noneSubtext="Order will be saved awaiting breeder / seller kennel assignment."
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Assign Delivery / Ops Agent (Optional)
                  </label>
                  <AgentPicker
                    agents={agents}
                    selectedAgentId={orderFormData.agentId}
                    onSelectAgent={(id) => setOrderFormData({ ...orderFormData, agentId: id })}
                    allowNone={true}
                    noneLabel="No Agent Assigned Yet"
                    noneSubtext="Field agent can be assigned later during dispatch."
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsManualOrderModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={orderSubmitting}
                  className="px-5 py-2 bg-purple-600 text-white rounded-md text-xs font-bold hover:bg-purple-700 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {orderSubmitting ? 'Creating Order...' : 'Create & Link Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code Preview & Scan Modal */}
      {previewingQrOrder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="card-clean max-w-md w-full p-6 space-y-4 rounded-md animate-in fade-in-50 zoom-in-95 text-center">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">
                  Official Furora Authenticity Seal
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  {previewingQrOrder.orderId}
                </h3>
              </div>
              <button
                onClick={() => setPreviewingQrOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* QR Code Canvas */}
            <div className="bg-slate-50 p-6 rounded-md border border-slate-150 inline-block mx-auto">
              {qrCodeDataUrl ? (
                <img
                  src={qrCodeDataUrl}
                  alt={`QR Code ${previewingQrOrder.orderId}`}
                  className="w-48 h-48 mx-auto object-contain"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-slate-400">
                  <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
                </div>
              )}
              <p className="text-[11px] text-slate-500 font-mono font-bold mt-3">
                Scan on mobile to view complete verified documents
              </p>
            </div>

            <div className="space-y-1.5 text-xs text-slate-500 text-left bg-slate-50 p-3 rounded-md border border-slate-100">
              <div className="flex justify-between">
                <span>Customer:</span>
                <strong className="text-slate-800">{previewingQrOrder.customerName}</strong>
              </div>
              <div className="flex justify-between">
                <span>Status:</span>
                <strong className="text-emerald-700">{previewingQrOrder.status}</strong>
              </div>
              <div className="flex justify-between">
                <span>Linked Pet:</span>
                <strong className="font-mono text-slate-800">{previewingQrOrder.pet?.petId || 'Assigned in Flow'}</strong>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <Link
                href={previewingQrOrder.qrVerificationUrl || `/records/${previewingQrOrder.orderId}`}
                target="_blank"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Verified Record
              </Link>
              <Link
                href={`/certificate/${previewingQrOrder.orderId}${previewingQrOrder.qrVerificationUrl?.includes('t=') ? `?t=${encodeURIComponent(new URL(previewingQrOrder.qrVerificationUrl).searchParams.get('t') || '')}` : ''}`}
                target="_blank"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 bg-white border border-slate-200 text-slate-800 rounded-md text-xs font-bold hover:bg-slate-50 transition"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Certificate
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Progressive Locations Document Updating Modal */}
      {progressiveOrderModal && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="card-clean max-w-lg w-full p-6 space-y-4 rounded-md animate-in fade-in-50 zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Progressive Chain of Custody
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  Update Documents: {progressiveOrderModal.orderId}
                </h3>
              </div>
              <button
                onClick={() => setProgressiveOrderModal(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {progressiveSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{progressiveSuccess}</span>
              </div>
            )}

            {/* Stage Selector Pills */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setProgressiveStage('INSPECTION')}
                className={`flex-1 py-1.5 rounded-md font-bold transition flex items-center justify-center gap-1 ${
                  progressiveStage === 'INSPECTION'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Store className="w-3 h-3 text-amber-600" />
                1. Breeder / Kennel Place
              </button>
              <button
                type="button"
                onClick={() => setProgressiveStage('MEDICAL')}
                className={`flex-1 py-1.5 rounded-md font-bold transition flex items-center justify-center gap-1 ${
                  progressiveStage === 'MEDICAL'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Stethoscope className="w-3 h-3 text-teal-600" />
                2. Vet Center
              </button>
              <button
                type="button"
                onClick={() => setProgressiveStage('DELIVERY')}
                className={`flex-1 py-1.5 rounded-md font-bold transition flex items-center justify-center gap-1 ${
                  progressiveStage === 'DELIVERY'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Truck className="w-3 h-3 text-purple-600" />
                3. Customer POD
              </button>
            </div>

            <form onSubmit={handleProgressiveSubmit} className="space-y-3.5 text-xs">
              {/* Stage 1: Vendor Place */}
              {progressiveStage === 'INSPECTION' && (
                <div className="space-y-2.5">
                  <div className="p-2.5 bg-amber-50 rounded-md border border-amber-200 text-amber-900 text-[11px]">
                    <strong>Location 1: Breeder Kennel Place</strong> &bull; Record physical pickup condition and photo inspection evidence.
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Physical Condition Assessment *
                    </label>
                    <input
                      type="text"
                      required
                      value={progressiveForm.inspectionCondition}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, inspectionCondition: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Inspection Photo Evidence (URL) *
                    </label>
                    <input
                      type="text"
                      required
                      value={progressiveForm.inspectionPhoto}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, inspectionPhoto: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 font-mono text-[11px]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Agent Handover Notes
                    </label>
                    <textarea
                      rows={2}
                      value={progressiveForm.inspectionNotes}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, inspectionNotes: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800"
                    />
                  </div>
                </div>
              )}

              {/* Stage 2: Vet Medical Center */}
              {progressiveStage === 'MEDICAL' && (
                <div className="space-y-3">
                  <div className="p-2.5 bg-teal-50 rounded-md border border-teal-200 text-teal-900 text-[11px]">
                    <strong>Location 2: Veterinary Medical Center</strong> &bull; Upload certified clinical medical clearance & customer-visible health documents.
                  </div>

                  <FileUploadField
                    label="1. Medical Report / Fitness Certificate"
                    badge="Clinical Clearance"
                    badgeColor="bg-teal-100 text-teal-800"
                    description="Certified veterinary health fitness certificate or clearance sheet"
                    value={progressiveForm.medicalDocUrl}
                    fileName={progressiveForm.medicalDocName}
                    onChange={(url, fileName) =>
                      setProgressiveForm((prev) => ({
                        ...prev,
                        medicalDocUrl: url,
                        medicalDocName: fileName || prev.medicalDocName || 'Medical_Fitness_Certificate.pdf',
                      }))
                    }
                    folder="medical"
                    required={true}
                    sampleName="Vet-Health-Clearance-Template.pdf"
                  />

                  <FileUploadField
                    label="2. Vaccination Record & Immunization Schedule"
                    badge="Vaccine Record"
                    badgeColor="bg-teal-100 text-teal-800"
                    description="Official immunization card and upcoming booster schedule"
                    value={progressiveForm.vaccinationDocUrl}
                    fileName={progressiveForm.vaccinationDocName}
                    onChange={(url, fileName) =>
                      setProgressiveForm((prev) => ({
                        ...prev,
                        vaccinationDocUrl: url,
                        vaccinationDocName: fileName || prev.vaccinationDocName || 'Vaccination_Record.pdf',
                      }))
                    }
                    folder="medical"
                    required={true}
                    sampleName="Immunization-Record-Template.pdf"
                  />

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Veterinary Hospital & Clinic Review
                    </label>
                    <input
                      type="text"
                      value={progressiveForm.medicalHospital}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, medicalHospital: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800"
                    />
                  </div>
                </div>
              )}

              {/* Stage 3: Customer Residence Delivery */}
              {progressiveStage === 'DELIVERY' && (
                <div className="space-y-3">
                  <div className="p-2.5 bg-purple-50 rounded-md border border-purple-200 text-purple-900 text-[11px]">
                    <strong>Location 3: Customer Residence</strong> &bull; Verify 6-digit Delivery Email OTP, record POD photo, customer ID verification, and signed report.
                  </div>

                  <div className="p-3 bg-indigo-50/70 rounded-md border border-indigo-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-indigo-950 text-[11px]">
                        6-Digit Delivery Verification OTP (Customer + Admin Fallback) *
                      </span>
                      <button
                        type="button"
                        disabled={progressiveOtpSending}
                        onClick={async () => {
                          setProgressiveOtpSending(true);
                          setProgressiveOtpMsg('');
                          try {
                            const r = await fetch('/api/delivery/send-otp', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ orderId: progressiveOrderModal.id }),
                            });
                            const d = await r.json();
                            if (!r.ok || !d.success) throw new Error(d.error || 'Failed to send OTP');
                            setProgressiveOtpMsg(d.message || '6-digit Delivery OTP sent to Customer & Admin emails.');
                          } catch (err: any) {
                            alert(err?.message || 'Could not dispatch Delivery OTP');
                          } finally {
                            setProgressiveOtpSending(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-[10px] transition disabled:opacity-50 cursor-pointer"
                      >
                        {progressiveOtpSending ? 'Sending OTP...' : 'Send Delivery OTP'}
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      placeholder="Enter 6-digit OTP"
                      value={progressiveForm.deliveryOtp}
                      onChange={(e) =>
                        setProgressiveForm({
                          ...progressiveForm,
                          deliveryOtp: e.target.value.replace(/[^0-9]/g, ''),
                        })
                      }
                      className="w-full border border-indigo-200 rounded-md px-3 py-2 text-xs bg-white text-slate-900 font-mono font-bold tracking-widest"
                    />
                    {progressiveOtpMsg && (
                      <p className="text-[10px] font-semibold text-emerald-700">✓ {progressiveOtpMsg}</p>
                    )}
                  </div>

                  <DeliveryPhotoUpload
                    value={progressiveForm.deliveryPhoto}
                    onChange={(url) => setProgressiveForm((prev) => ({ ...prev, deliveryPhoto: url }))}
                    required={true}
                  />

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Customer ID Captured (Aadhaar / Passport #) *
                    </label>
                    <input
                      type="text"
                      required
                      value={progressiveForm.deliveryCustId}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, deliveryCustId: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 font-mono"
                    />
                  </div>

                  <FileUploadField
                    label="Signed Delivery Report Doc"
                    badge="Signed POD"
                    badgeColor="bg-purple-100 text-purple-800"
                    description="Signed physical delivery confirmation or handover acknowledgment paper"
                    value={progressiveForm.deliverySignedReport}
                    onChange={(url) =>
                      setProgressiveForm((prev) => ({
                        ...prev,
                        deliverySignedReport: url,
                      }))
                    }
                    folder="deliveries"
                    required={true}
                    sampleName="Signed-Delivery-POD-Template.pdf"
                  />

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Customer Handover Acknowledgment
                    </label>
                    <textarea
                      rows={2}
                      value={progressiveForm.deliveryAck}
                      onChange={(e) => setProgressiveForm({ ...progressiveForm, deliveryAck: e.target.value })}
                      className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setProgressiveOrderModal(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={progressiveSubmitting}
                  className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition active:scale-95 disabled:opacity-50"
                >
                  {progressiveSubmitting ? 'Recording Updates...' : 'Submit Location Documents'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Register Customer Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="card-clean max-w-md w-full p-6 space-y-4 rounded-md animate-in fade-in-50 zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Register Customer Account</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Create a buyer profile with shipping address and contact credentials.
                </p>
              </div>
              <button
                onClick={() => {
                  setIsCreateModalOpen(false);
                  setFormError('');
                }}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-md text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Customer Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rahul Verma"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  placeholder="e.g. rahul.verma@example.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  placeholder="+91 9876543210"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Primary Delivery Address
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Flat 302, Green Valley Apartments, Indiranagar, Bangalore"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition active:scale-95 disabled:opacity-50"
                >
                  {submitting ? 'Registering...' : 'Register Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Overwrite Customer Modal */}
      {editingCustomer && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setEditingCustomer(null)}
        >
          <div
            className="card-clean max-w-md w-full p-6 space-y-4 rounded-md bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-extrabold text-slate-900">Edit / Overwrite Customer Details</h3>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editCustError && (
              <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {editCustError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setEditCustSubmitting(true);
                setEditCustError('');
                try {
                  if (editCustomerForm.password.trim() && editCustomerForm.password.trim().length < 6) {
                    throw new Error('Portal password must be at least 6 characters.');
                  }
                  const payload: Record<string, any> = {
                    name: editCustomerForm.name,
                    email: editCustomerForm.email,
                    phone: editCustomerForm.phone,
                    address: editCustomerForm.address,
                  };
                  if (editCustomerForm.password.trim()) {
                    payload.password = editCustomerForm.password.trim();
                    payload.sendCredentialsEmail = false;
                  }
                  const res = await fetch(`/api/users/${editingCustomer.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                  });
                  const data = await res.json();
                  if (!res.ok || !data.success) throw new Error(data.error || 'Failed to overwrite customer');
                  setEditingCustomer(null);
                  await loadCustomers();
                } catch (err: any) {
                  setEditCustError(err.message);
                } finally {
                  setEditCustSubmitting(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={editCustomerForm.name}
                  onChange={(e) => setEditCustomerForm({ ...editCustomerForm, name: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={editCustomerForm.email}
                  onChange={(e) => setEditCustomerForm({ ...editCustomerForm, email: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Phone</label>
                <input
                  type="text"
                  value={editCustomerForm.phone}
                  onChange={(e) => setEditCustomerForm({ ...editCustomerForm, phone: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Shipping Address</label>
                <textarea
                  rows={2}
                  value={editCustomerForm.address}
                  onChange={(e) => setEditCustomerForm({ ...editCustomerForm, address: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Set / Reset Customer Login Password (Optional)</label>
                <input
                  type="password"
                  placeholder="Min 6 characters (leave blank to keep unchanged)"
                  value={editCustomerForm.password}
                  onChange={(e) => setEditCustomerForm({ ...editCustomerForm, password: e.target.value })}
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editCustSubmitting}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {editCustSubmitting ? 'Saving...' : 'Overwrite Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Order Recovery Console (Refund Customer OR Reassign Pet / Another Vendor) */}
      {resolvingOrder && (
        <AdminOrderResolveModal
          order={resolvingOrder}
          onClose={() => setResolvingOrder(null)}
          onSuccess={async () => {
            await loadCustomers();
          }}
        />
      )}

      {/* 2-Step Delete Customer Confirmation Modal */}
      {deletingCustomer && (() => {
        const linkedOrders = deletingCustomer._count?.customerOrders ?? deletingCustomer.customerOrders?.length ?? 0;
        return (
          <TwoStepDeleteModal
            title="Delete Customer Account"
            itemName={deletingCustomer.name}
            itemSubtitle={deletingCustomer.email || deletingCustomer.phone || deletingCustomer.id}
            itemMeta={`${linkedOrders} Order${linkedOrders === 1 ? '' : 's'}${deletingCustomer.phone ? ` · ${deletingCustomer.phone}` : ''}`}
            blockedMessage={
              linkedOrders > 0
                ? `This customer has ${linkedOrders} linked order(s). Delete those order(s) under Orders & Dispatch first before deleting this customer account.`
                : null
            }
            warningText="This permanently deletes the customer account and removes any standalone documents on the profile. This action cannot be undone."
            submitting={deleteCustSubmitting}
            error={deleteCustError}
            onClose={() => {
              if (!deleteCustSubmitting) {
                setDeletingCustomer(null);
                setDeleteCustError('');
              }
            }}
            onConfirm={async () => {
              setDeleteCustSubmitting(true);
              setDeleteCustError('');
              try {
                const res = await fetch(`/api/users/${encodeURIComponent(deletingCustomer.id)}`, {
                  method: 'DELETE',
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                  throw new Error(data.error || 'Failed to delete customer');
                }
                const removedName = deletingCustomer.name;
                setCustomers((prev) => prev.filter((item) => item.id !== deletingCustomer.id));
                setDeletingCustomer(null);
                setDeleteCustNotice(data.message || `Customer "${removedName}" deleted permanently.`);
                setTimeout(() => setDeleteCustNotice(''), 5000);
                await loadCustomers();
              } catch (err: any) {
                setDeleteCustError(err?.message || 'Failed to delete customer');
              } finally {
                setDeleteCustSubmitting(false);
              }
            }}
          />
        );
      })()}

      {deleteCustNotice && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{deleteCustNotice}</span>
          <button
            type="button"
            onClick={() => setDeleteCustNotice('')}
            className="text-emerald-700 hover:text-emerald-950 ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminCustomersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
        </div>
      }
    >
      <CustomersContent />
    </Suspense>
  );
}
