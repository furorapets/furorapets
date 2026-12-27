'use client';

import React, { useEffect, useState, useMemo } from 'react';
import {
  X,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Camera,
  Stethoscope,
  Truck,
  FileText,
  DollarSign,
  Trash2,
  ExternalLink,
  Plus,
  Upload,
  RotateCcw,
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import MultiDocumentUpload, { UploadedDocItem } from '@/components/MultiDocumentUpload';

interface AdminOrderOverwriteModalProps {
  orderId: string;
  categories: any[];
  vendors: any[];
  agents: any[];
  clinics: any[];
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

type TabKey = 'ORDER' | 'INSPECTION' | 'MEDICAL' | 'DELIVERY' | 'DOCUMENTS';

const ALL_ORDER_STATUSES = [
  'ORDER_RECEIVED',
  'VENDOR_ASSIGNED',
  'VENDOR_ACCEPTED',
  'VENDOR_REJECTED',
  'PET_ASSIGNED',
  'PICKUP_ASSIGNED',
  'PICKUP_INSPECTION',
  'INSPECTION_FAILED',
  'PICKUP_ACCEPTED',
  'MEDICAL_CHECK',
  'MEDICAL_APPROVED',
  'MEDICAL_FAILED',
  'READY_FOR_DELIVERY',
  'DELIVERY_COMPLETED',
  'CANCELLED_REFUNDED',
];

const DOC_TYPES = [
  'PET_PICKUP_PHOTO',
  'VACCINATION_RECORD',
  'DEWORMING_LOG',
  'PEDIGREE_PAPERS',
  'MEDICAL_HEALTH_CERT',
  'MEDICAL_VIRAL_TEST_REPORT',
  'MEDICAL_FAILURE_PROOF',
  'DELIVERY_HANDOVER_PHOTO',
  'DELIVERY_SIGNED_REPORT',
  'OTHER_SUPPORTING_DOC',
];

const VISIBILITY_OPTIONS = [
  'ADMIN_ONLY',
  'INTERNAL_FURORA',
  'VENDOR_VISIBLE',
  'DELIVERY_AGENT_VISIBLE',
  'CUSTOMER_VISIBLE',
];

export default function AdminOrderOverwriteModal({
  orderId,
  categories,
  vendors,
  agents,
  clinics,
  onClose,
  onSuccess,
}: AdminOrderOverwriteModalProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('ORDER');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [order, setOrder] = useState<any | null>(null);
  const [allPets, setAllPets] = useState<any[]>([]);

  // --- Tab 1: Order, Customer, Pet & Status ---
  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [breedId, setBreedId] = useState('');
  const [productOrPackage, setProductOrPackage] = useState('');
  const [preferredGender, setPreferredGender] = useState('');
  const [preferredColour, setPreferredColour] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('PAID');
  const [paymentMode, setPaymentMode] = useState('FULL_PREPAID');
  const [totalAmount, setTotalAmount] = useState('');
  const [advancePaid, setAdvancePaid] = useState('');
  const [notifyCustomerPayment, setNotifyCustomerPayment] = useState(true);
  const [orderSource, setOrderSource] = useState('WEBSITE');
  const [adCampaign, setAdCampaign] = useState('');
  const [createdByRole, setCreatedByRole] = useState('ADMIN');
  const [createdByName, setCreatedByName] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [vendorAcceptedOverride, setVendorAcceptedOverride] = useState<'AUTO' | 'TRUE' | 'FALSE'>('AUTO');
  const [agentId, setAgentId] = useState('');
  const [overwritePetId, setOverwritePetId] = useState('');
  const [revertReason, setRevertReason] = useState('');

  // --- Tab 2: Pickup Inspection ---
  const [inspResult, setInspResult] = useState<'ACCEPT' | 'FAIL'>('ACCEPT');
  const [inspCondition, setInspCondition] = useState('Normal / Sound');
  const [inspNotes, setInspNotes] = useState('');
  const [inspFailureReason, setInspFailureReason] = useState('');
  const [inspMicrochip, setInspMicrochip] = useState('');
  const [inspPhotos, setInspPhotos] = useState<UploadedDocItem[]>([]);
  const [inspVideo, setInspVideo] = useState('');
  const [inspVaccDoc, setInspVaccDoc] = useState('');
  const [inspDewormDoc, setInspDewormDoc] = useState('');
  const [inspPedigreeDoc, setInspPedigreeDoc] = useState('');
  const [inspTargetStatus, setInspTargetStatus] = useState('');

  // --- Tab 3: Medical & Clinic ---
  const [clinicId, setClinicId] = useState('');
  const [vetClinicName, setVetClinicName] = useState('');
  const [vetDoctorName, setVetDoctorName] = useState('');
  const [clinicAddress, setClinicAddress] = useState('');
  const [clinicMapUrl, setClinicMapUrl] = useState('');
  const [medResult, setMedResult] = useState<'APPROVED' | 'FAILED'>('APPROVED');
  const [medReason, setMedReason] = useState('');
  const [medHealthCertUrl, setMedHealthCertUrl] = useState('');
  const [medProofDocs, setMedProofDocs] = useState<UploadedDocItem[]>([]);
  const [medTargetStatus, setMedTargetStatus] = useState('');

  // --- Tab 4: Delivery POD & Financials ---
  const [delPhoto, setDelPhoto] = useState('');
  const [delPhotoCustomer, setDelPhotoCustomer] = useState('');
  const [delVideo, setDelVideo] = useState('');
  const [delCustomerIdCaptured, setDelCustomerIdCaptured] = useState('');
  const [delSignedReport, setDelSignedReport] = useState('');
  const [delAck, setDelAck] = useState('');
  const [delDateTime, setDelDateTime] = useState('');
  const [delTargetStatus, setDelTargetStatus] = useState('DELIVERY_COMPLETED');

  const [procurementCost, setProcurementCost] = useState('');
  const [vendorPayoutStatus, setVendorPayoutStatus] = useState('UNASSIGNED');
  const [vendorPayoutRef, setVendorPayoutRef] = useState('');
  const [vendorPayoutAt, setVendorPayoutAt] = useState('');
  const [vendorPayoutNotes, setVendorPayoutNotes] = useState('');
  const [vendorPayoutProofUrl, setVendorPayoutProofUrl] = useState('');
  const [resendPayoutEmail, setResendPayoutEmail] = useState(false);

  // Customer Refund Overwrite State
  const [refundAmount, setRefundAmount] = useState('');
  const [refundRef, setRefundRef] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundProofUrl, setRefundProofUrl] = useState('');
  const [sendRefundEmail, setSendRefundEmail] = useState(false);

  // --- Tab 5: Documents Manager ---
  const [newDocUrl, setNewDocUrl] = useState('');
  const [newDocName, setNewDocName] = useState('');
  const [newDocType, setNewDocType] = useState('MEDICAL_HEALTH_CERT');
  const [newDocVis, setNewDocVis] = useState('CUSTOMER_VISIBLE');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocType, setEditDocType] = useState('');
  const [editDocVis, setEditDocVis] = useState('');
  const [editDocName, setEditDocName] = useState('');
  const [editDocUrl, setEditDocUrl] = useState('');

  const loadOrderDetails = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [ordRes, petsRes] = await Promise.all([
        fetch(`/api/orders/${orderId}`),
        fetch('/api/pets'),
      ]);
      const ordData = await ordRes.json();
      const petsData = await petsRes.json();

      if (!ordRes.ok || !ordData.success) {
        throw new Error(ordData.error || 'Failed to load order details');
      }

      const o = ordData.data;
      setOrder(o);
      if (petsData.success) {
        setAllPets(petsData.data || []);
      }

      // Populate Tab 1
      setCustomerName(o.customerName || '');
      setCustomerContact(o.customerContact || '');
      setCustomerEmail(o.customerEmail || '');
      setDeliveryAddress(o.deliveryAddress || '');
      setCategoryId(o.categoryId || '');
      setBreedId(o.breedId || '');
      setProductOrPackage(o.productOrPackage || '');
      const rawGender = String(o.preferredGender || '').trim().toUpperCase();
      setPreferredGender(rawGender === 'MALE' || rawGender === 'FEMALE' ? rawGender : '');
      setPreferredColour(o.preferredColour || '');
      setInternalNotes(o.internalNotes || '');
      setPaymentStatus(o.paymentStatus || 'PAID');
      setPaymentMode(o.paymentMode || 'FULL_PREPAID');
      setTotalAmount(o.totalAmount !== null && o.totalAmount !== undefined ? String(o.totalAmount) : '');
      setAdvancePaid(o.advancePaid !== null && o.advancePaid !== undefined ? String(o.advancePaid) : '');
      setOrderSource(o.orderSource || 'WEBSITE');
      setAdCampaign(o.adCampaign || '');
      setCreatedByRole(o.createdByRole || 'ADMIN');
      setCreatedByName(o.createdByName || '');
      setOrderStatus(o.status || 'ORDER_RECEIVED');
      setVendorId(o.vendorId || '');
      setVendorAcceptedOverride(
        o.vendorAccepted === true ? 'TRUE' : o.vendorAccepted === false ? 'FALSE' : 'AUTO'
      );
      setAgentId(o.agentId || '');
      setOverwritePetId(o.petId || '');

      // Populate Tab 2 (Pickup Inspection)
      const latestInsp = o.inspections?.[0];
      setInspResult(latestInsp?.result === 'FAIL' ? 'FAIL' : 'ACCEPT');
      setInspCondition(latestInsp?.physicalCondition || 'Normal / Sound');
      setInspNotes(latestInsp?.notes || '');
      setInspFailureReason(latestInsp?.failureReason || '');
      setInspMicrochip(o.pet?.microchipNumber || '');
      setInspVideo(latestInsp?.video || '');
      setInspTargetStatus('');

      let parsedPhotos: string[] = [];
      try {
        parsedPhotos = latestInsp?.photos ? JSON.parse(latestInsp.photos) : [];
      } catch {
        parsedPhotos = [];
      }
      if (parsedPhotos.length === 0 && o.petPhotoAtPickup) {
        parsedPhotos = [o.petPhotoAtPickup];
      }
      setInspPhotos(
        parsedPhotos.map((u, i) => ({
          id: `insp_p_${i}`,
          name: `Pickup Photo ${i + 1}`,
          category: 'Kennel Pickup Photo',
          url: u,
        }))
      );

      const docs = o.documents || [];
      setInspVaccDoc(docs.find((d: any) => d.type === 'VACCINATION_RECORD')?.fileUrl || '');
      setInspDewormDoc(docs.find((d: any) => d.type === 'DEWORMING_LOG')?.fileUrl || '');
      setInspPedigreeDoc(docs.find((d: any) => d.type === 'PEDIGREE_PAPERS')?.fileUrl || '');

      // Populate Tab 3 (Clinic & Medical)
      const latestMed = o.medicalRecords?.[0];
      setClinicId(o.clinicId || '');
      setVetClinicName(o.vetClinicName || '');
      setVetDoctorName(o.vetDoctorName || '');
      setClinicAddress(o.clinicAddress || '');
      setClinicMapUrl(o.clinicMapUrl || '');
      setMedResult(latestMed?.result === 'FAILED' || o.status === 'MEDICAL_FAILED' ? 'FAILED' : 'APPROVED');
      setMedReason(latestMed?.reason || '');
      setMedHealthCertUrl(o.medicalCertUrl || '');
      setMedTargetStatus('');

      let parsedMedProofs: string[] = [];
      try {
        parsedMedProofs = latestMed?.proofDocs ? JSON.parse(latestMed.proofDocs) : [];
      } catch {
        parsedMedProofs = [];
      }
      setMedProofDocs(
        parsedMedProofs.map((u, i) => ({
          id: `med_p_${i}`,
          name: u.split('/').pop() || `Medical Proof ${i + 1}`,
          category: 'Medical Proof',
          url: u,
        }))
      );

      // Populate Tab 4 (Delivery POD & Financials)
      const del = o.deliveryRecord;
      setDelPhoto(del?.photo || '');
      setDelPhotoCustomer(del?.photoWithCustomer || '');
      setDelVideo(del?.video || '');
      setDelCustomerIdCaptured(del?.customerIdCaptured || '');
      setDelSignedReport(del?.signedDeliveryReport || '');
      setDelAck(del?.customerAcknowledgement || '');
      setDelDateTime(del?.dateTime ? new Date(del.dateTime).toISOString().slice(0, 16) : '');
      setDelTargetStatus(o.status === 'DELIVERY_COMPLETED' ? 'DELIVERY_COMPLETED' : 'DELIVERY_COMPLETED');

      setProcurementCost(o.procurementCost !== null && o.procurementCost !== undefined ? String(o.procurementCost) : '');
      setVendorPayoutStatus(o.vendorPayoutStatus || 'UNASSIGNED');
      setVendorPayoutRef(o.vendorPayoutRef || '');
      setVendorPayoutAt(o.vendorPayoutAt ? new Date(o.vendorPayoutAt).toISOString().slice(0, 16) : '');
      setVendorPayoutNotes(o.vendorPayoutNotes || '');
      setVendorPayoutProofUrl(o.vendorPayoutProofUrl || '');
      setRefundAmount(o.refundAmount !== null && o.refundAmount !== undefined ? String(o.refundAmount) : '');
      setRefundRef(o.refundRef || '');
      setRefundReason(o.refundReason || '');
      setRefundProofUrl(o.refundProofUrl || '');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load order data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrderDetails();
  }, [orderId]);

  const availableBreeds = useMemo(() => {
    const cat = categories.find((c) => c.id === categoryId);
    return cat?.breeds || [];
  }, [categories, categoryId]);

  const handleSaveOrderFields = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const payload: any = {
        customerName,
        customerContact,
        customerEmail: customerEmail || null,
        deliveryAddress,
        categoryId,
        breedId,
        productOrPackage,
        preferredGender: preferredGender || null,
        preferredColour: preferredColour || null,
        internalNotes: internalNotes || null,
        paymentStatus,
        paymentMode,
        totalAmount: totalAmount === '' ? null : Number(totalAmount),
        advancePaid: advancePaid === '' ? null : Number(advancePaid),
        notifyCustomerPayment,
        orderSource,
        adCampaign: adCampaign || null,
        createdByRole: createdByRole || null,
        createdByName: createdByName || null,
        status: orderStatus,
        vendorId: vendorId || null,
        agentId: agentId || null,
        overwritePetId: overwritePetId || null,
      };

      if (vendorAcceptedOverride === 'TRUE') payload.vendorAcceptedOverride = true;
      else if (vendorAcceptedOverride === 'FALSE') payload.vendorAcceptedOverride = false;

      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to overwrite order details');

      setSuccessMsg('Order details, status, assignments, and linked accounts synced & emailed cleanly.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleStageRevert = async (revertTarget: 'ORDER_RECEIVED' | 'VENDOR_ASSIGNED' | 'PET_ASSIGNED') => {
    const labelMap: Record<string, string> = {
      ORDER_RECEIVED: 'Full Revert -> Order Pool (Unlinks Breeder, Pet & Agent)',
      VENDOR_ASSIGNED: 'Step Back -> Keep Breeder, Release Pet & Agent',
      PET_ASSIGNED: 'Step Back -> Keep Breeder & Pet, Recall Delivery Agent',
    };
    if (!confirm(`Confirm ${labelMap[revertTarget]}? Linked accounts will update & recall emails will be sent.`)) {
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REVERT_STAGE',
          revertTarget,
          reason: revertReason.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to revert order stage');
      setSuccessMsg(data.message || 'Order reverted cleanly across all linked portals and email alerts forwarded.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inspResult === 'FAIL' && !inspFailureReason.trim()) {
      setErrorMsg('Please enter the inspection failure reason when setting verdict to FAIL.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const extraDocs: Array<{ type: string; fileUrl: string; fileName: string }> = [];
      if (inspVaccDoc) extraDocs.push({ type: 'VACCINATION_RECORD', fileUrl: inspVaccDoc, fileName: 'Vaccination-Record.pdf' });
      if (inspDewormDoc) extraDocs.push({ type: 'DEWORMING_LOG', fileUrl: inspDewormDoc, fileName: 'Deworming-Log.pdf' });
      if (inspPedigreeDoc) extraDocs.push({ type: 'PEDIGREE_PAPERS', fileUrl: inspPedigreeDoc, fileName: 'Pedigree-Papers.pdf' });

      const res = await fetch('/api/inspection', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          inspectionId: order.inspections?.[0]?.id,
          photos: inspPhotos.map((p) => p.url),
          video: inspVideo.trim() || null,
          notes: inspNotes,
          physicalCondition: inspCondition,
          result: inspResult,
          failureReason: inspResult === 'FAIL' ? inspFailureReason.trim() : null,
          microchipNumber: inspMicrochip.trim() || null,
          documents: extraDocs,
          targetOrderStatus: inspTargetStatus || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to overwrite inspection');

      setSuccessMsg('Pickup inspection, photos, and kennel documents overwritten.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMedical = async (e: React.FormEvent) => {
    e.preventDefault();
    if (medResult === 'FAILED' && !medReason.trim()) {
      setErrorMsg('Failure reason is mandatory when setting medical verdict to FAILED.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      // First update clinic location info cleanly if changed
      const clinicSyncRes = await fetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicId: clinicId || null,
          vetClinicName: vetClinicName.trim() || null,
          vetDoctorName: vetDoctorName.trim() || null,
          clinicAddress: clinicAddress.trim() || null,
          clinicMapUrl: clinicMapUrl.trim() || null,
        }),
      });
      const clinicSyncData = await clinicSyncRes.json();
      if (!clinicSyncRes.ok || !clinicSyncData.success) {
        throw new Error(clinicSyncData.error || 'Failed to save assigned Veterinary Clinic details');
      }

      const proofUrls = Array.from(
        new Set([medHealthCertUrl, ...medProofDocs.map((d) => d.url)].filter((u) => Boolean(u && u.trim())))
      );

      const res = await fetch('/api/medical', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          medicalRecordId: order.medicalRecords?.[0]?.id,
          result: medResult,
          reason: medReason.trim() || null,
          vetClinicName: vetClinicName.trim() || null,
          vetDoctorName: vetDoctorName.trim() || null,
          clinicId: clinicId || null,
          medicalCertUrl: medHealthCertUrl.trim() || proofUrls[0] || null,
          proofDocs: proofUrls,
          targetOrderStatus: medTargetStatus || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to overwrite medical check');

      setSuccessMsg('Veterinary medical record, clinic assignment, and proof certificates overwritten.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch('/api/delivery', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          photo: delPhoto.trim(),
          photoWithCustomer: delPhotoCustomer.trim() || null,
          video: delVideo.trim() || null,
          customerIdCaptured: delCustomerIdCaptured.trim() || 'Verified by Admin',
          signedDeliveryReport: delSignedReport.trim() || delPhoto.trim(),
          customerAcknowledgement: delAck.trim() || 'Verified by Admin',
          dateTime: delDateTime ? new Date(delDateTime).toISOString() : undefined,
          targetOrderStatus: delTargetStatus || 'DELIVERY_COMPLETED',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to overwrite delivery record');

      setSuccessMsg('Delivery POD proof, customer photos, and handover details overwritten.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFinancials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentStatus,
          paymentMode,
          advancePaid: advancePaid === '' ? null : Number(advancePaid),
          notifyCustomerPayment,
          procurementCost: procurementCost === '' ? null : Number(procurementCost),
          allowQuoteOverwrite: true,
          vendorPayoutStatus,
          vendorPayoutRef: vendorPayoutRef.trim() || null,
          vendorPayoutAt: vendorPayoutStatus === 'SETTLED' && vendorPayoutAt ? new Date(vendorPayoutAt).toISOString() : undefined,
          vendorPayoutNotes: vendorPayoutNotes.trim() || null,
          vendorPayoutProofUrl: vendorPayoutProofUrl.trim() || null,
          clearPayoutTimestamp: vendorPayoutStatus !== 'SETTLED',
          resendPayoutEmail,
          refundAmount: refundAmount === '' ? null : Number(refundAmount),
          refundRef: refundRef.trim() || null,
          refundReason: refundReason.trim() || null,
          refundProofUrl: refundProofUrl.trim() || null,
          sendRefundEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to overwrite payment & payout financials');

      setSuccessMsg('Customer payments, refunds, and breeder/seller payout details overwritten & notifications forwarded!');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocUrl) {
      setErrorMsg('Please upload a file first.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          petId: order.petId || null,
          type: newDocType,
          visibility: newDocVis,
          fileUrl: newDocUrl,
          fileName: newDocName.trim() || newDocUrl.split('/').pop() || `${newDocType}.pdf`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to add document');

      setNewDocUrl('');
      setNewDocName('');
      setSuccessMsg('Document added to order.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateDocument = async (docId: string) => {
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/documents/${docId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: editDocName,
          fileUrl: editDocUrl,
          type: editDocType,
          visibility: editDocVis,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to update document');

      setEditingDocId(null);
      setSuccessMsg('Document overwritten.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!confirm('Delete this uploaded document permanently?')) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/documents/${docId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete document');

      setSuccessMsg('Document deleted.');
      await loadOrderDetails();
      await onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-md w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-100 bg-amber-50/50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-amber-500 text-white flex items-center justify-center">
              <RefreshCw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Admin Universal Overwrite Studio {order ? `— ${order.orderId}` : ''}
              </h3>
              <p className="text-[11px] text-slate-500">
                Modify, replace, correct, or re-submit any mistaken upload, status, inspection, medical check, POD, or payout.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-1.5 shrink-0 text-xs">
          {[
            { id: 'ORDER' as TabKey, label: 'Order, Pet & Status', icon: ClipboardList },
            { id: 'INSPECTION' as TabKey, label: 'Pickup Inspection', icon: Camera },
            { id: 'MEDICAL' as TabKey, label: 'Clinic & Medical', icon: Stethoscope },
            { id: 'DELIVERY' as TabKey, label: 'Payments, Refunds & Delivery POD', icon: Truck },
            { id: 'DOCUMENTS' as TabKey, label: `All Documents (${order?.documents?.length || 0})`, icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 space-y-2">
              <div className="w-7 h-7 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
              <span>Loading complete order record...</span>
            </div>
          ) : !order ? null : activeTab === 'ORDER' ? (
            <form onSubmit={handleSaveOrderFields} className="space-y-4">
              <div className="p-3 rounded-md bg-amber-50/70 border border-amber-200 text-amber-950 font-semibold text-[11px] space-y-2">
                <div>
                  Admin Force Override &amp; Synchronized Revert: Any change here immediately updates Pet, Breeder / Seller, Delivery Agent, Sales, and Customer portals and forwards appropriate email notifications.
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/70">
                  <input
                    type="text"
                    value={revertReason}
                    onChange={(e) => setRevertReason(e.target.value)}
                    placeholder="Optional revert note (included in recall emails)..."
                    className="flex-1 min-w-[200px] border border-amber-300 bg-white rounded px-2.5 py-1 text-[11px] font-normal"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleStageRevert('ORDER_RECEIVED')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Full Revert to Pool
                  </button>
                  {order.vendorId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleStageRevert('VENDOR_ASSIGNED')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset to Breeder Assigned
                    </button>
                  )}
                  {order.petId && order.agentId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleStageRevert('PET_ASSIGNED')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-bold text-[10px] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Recall Agent Only
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Force Order Status</label>
                  <select
                    value={orderStatus}
                    onChange={(e) => setOrderStatus(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-bold text-slate-900 bg-white"
                  >
                    {ALL_ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Swap / Reassign / Unlink Pet</label>
                  <select
                    value={overwritePetId}
                    onChange={(e) => setOverwritePetId(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold text-slate-800 bg-white"
                  >
                    <option value="">-- Unlink Pet (No Pet Assigned) --</option>
                    {allPets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.petId} • {p.breed?.name} ({p.sex}, {p.colour}) [{p.status}]
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Assigned Breeder / Seller</label>
                  <select
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold text-slate-800 bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {vendors.map((v) => {
                      const isExp = Boolean(v.compliance?.hasExpiredCert);
                      return (
                        <option key={v.id} value={v.id} disabled={isExp && v.id !== order.vendorId}>
                          {v.name}{isExp ? ' [EXPIRED CERT - BLOCKED]' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Breeder Acceptance Flag</label>
                  <select
                    value={vendorAcceptedOverride}
                    onChange={(e: any) => setVendorAcceptedOverride(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold text-slate-800 bg-white"
                  >
                    <option value="AUTO">Keep Existing / Reset on Breeder Change</option>
                    <option value="TRUE">Force Accepted (True)</option>
                    <option value="FALSE">Force Declined / Unaccepted (False)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Assigned Delivery Agent</label>
                  <select
                    value={agentId}
                    onChange={(e) => setAgentId(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold text-slate-800 bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.name} ({a.phone || a.email})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Payment Status / Mode / Advance</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value)}
                      className="border border-slate-200 rounded-md p-2 text-[11px] font-bold"
                    >
                      <option value="PAID">PAID</option>
                      <option value="PENDING">PENDING</option>
                      <option value="FAILED">FAILED</option>
                      <option value="REFUNDED">REFUNDED</option>
                    </select>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                      className="border border-slate-200 rounded-md p-2 text-[11px]"
                    >
                      <option value="FULL_PREPAID">FULL_PREPAID</option>
                      <option value="ADVANCE_COD">ADVANCE_COD</option>
                      <option value="COD">COD</option>
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      placeholder="Full ₹"
                      className="border border-slate-200 rounded-md p-2 text-[11px] font-mono"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={advancePaid}
                      onChange={(e) => setAdvancePaid(e.target.value)}
                      placeholder="Advance ₹"
                      className="border border-slate-200 rounded-md p-2 text-[11px] font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Full Name</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Contact</label>
                  <input
                    type="text"
                    required
                    value={customerContact}
                    onChange={(e) => setCustomerContact(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="customer@email.com"
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Creator Role</label>
                    <select
                      value={createdByRole}
                      onChange={(e) => setCreatedByRole(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="SALES">SALES</option>
                      <option value="WOOCOMMERCE">WOOCOMMERCE</option>
                      <option value="CUSTOMER">CUSTOMER</option>
                      <option value="WEBSITE">WEBSITE</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Creator Name</label>
                    <input
                      type="text"
                      value={createdByName}
                      onChange={(e) => setCreatedByName(e.target.value)}
                      placeholder="Staff / Source Name"
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Delivery Address</label>
                  <textarea
                    rows={2}
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setCategoryId(nextCat);
                      const c = categories.find((x) => x.id === nextCat);
                      if (c?.breeds?.[0]?.id) setBreedId(c.breeds[0].id);
                    }}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Breed</label>
                  <select
                    value={breedId}
                    onChange={(e) => setBreedId(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  >
                    {availableBreeds.map((b: any) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Preferred Gender</label>
                  <select
                    value={preferredGender}
                    onChange={(e) => setPreferredGender(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  >
                    <option value="">Any Gender</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Preferred Colour</label>
                  <input
                    type="text"
                    value={preferredColour}
                    onChange={(e) => setPreferredColour(e.target.value)}
                    placeholder="e.g. Golden, Cream"
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Service Package</label>
                  <input
                    type="text"
                    value={productOrPackage}
                    onChange={(e) => setProductOrPackage(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Internal Admin / Sales Notes</label>
                  <textarea
                    rows={2}
                    value={internalNotes}
                    onChange={(e) => setInternalNotes(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving Overwrite...' : 'Overwrite Order Details & Status'}
                </button>
              </div>
            </form>
          ) : activeTab === 'INSPECTION' ? (
            <form onSubmit={handleSaveInspection} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setInspResult('ACCEPT')}
                  className={`p-3 rounded-md border font-bold cursor-pointer ${
                    inspResult === 'ACCEPT' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  ACCEPT (Passed Kennel Inspection)
                </button>
                <button
                  type="button"
                  onClick={() => setInspResult('FAIL')}
                  className={`p-3 rounded-md border font-bold cursor-pointer ${
                    inspResult === 'FAIL' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  FAIL (Inspection Rejected)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Physical Condition</label>
                  <input
                    type="text"
                    value={inspCondition}
                    onChange={(e) => setInspCondition(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Microchip Number (Syncs to Pet)</label>
                  <input
                    type="text"
                    value={inspMicrochip}
                    onChange={(e) => setInspMicrochip(e.target.value)}
                    placeholder="ISO 15-digit chip"
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sync Order Status (Optional)</label>
                  <select
                    value={inspTargetStatus}
                    onChange={(e) => setInspTargetStatus(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold"
                  >
                    <option value="">Auto / Keep Existing</option>
                    {ALL_ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Inspection Notes</label>
                <textarea
                  rows={2}
                  value={inspNotes}
                  onChange={(e) => setInspNotes(e.target.value)}
                  className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                />
              </div>

              {inspResult === 'FAIL' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-rose-600 mb-1">Failure Reason *</label>
                  <input
                    type="text"
                    required
                    value={inspFailureReason}
                    onChange={(e) => setInspFailureReason(e.target.value)}
                    placeholder="Exact physical rejection reason..."
                    className="w-full border border-rose-300 bg-rose-50/40 rounded-md p-2.5 text-xs"
                  />
                </div>
              )}

              <MultiDocumentUpload
                label="Kennel Physical Pickup Photos"
                description="First photo is used as the primary Pickup Photo on tracking pages."
                documents={inspPhotos}
                onChange={setInspPhotos}
                folder="inspections/photos"
                categories={['Kennel Pickup Photo', 'Microchip Scanner Photo', 'Carrier / Tag Photo']}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <FileUploadField
                  label="Vaccination Record"
                  required={false}
                  badge="Optional"
                  value={inspVaccDoc}
                  onChange={(u) => setInspVaccDoc(u)}
                  folder="inspections/docs"
                />
                <FileUploadField
                  label="Deworming Log"
                  required={false}
                  badge="Optional"
                  value={inspDewormDoc}
                  onChange={(u) => setInspDewormDoc(u)}
                  folder="inspections/docs"
                />
                <FileUploadField
                  label="Pedigree Papers"
                  required={false}
                  badge="Optional"
                  value={inspPedigreeDoc}
                  onChange={(u) => setInspPedigreeDoc(u)}
                  folder="inspections/docs"
                />
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Overwriting...' : 'Overwrite & Re-Submit Pickup Inspection'}
                </button>
              </div>
            </form>
          ) : activeTab === 'MEDICAL' ? (
            <form onSubmit={handleSaveMedical} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-teal-700 mb-1">Quick Select Clinic Preset</label>
                <select
                  value={clinicId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setClinicId(cid);
                    const c = clinics.find((x) => x.id === cid);
                    if (c) {
                      setVetClinicName(c.name);
                      if (c.doctorName) setVetDoctorName(c.doctorName);
                      setClinicAddress(c.address || '');
                      setClinicMapUrl(c.googleMapsUrl || '');
                    }
                  }}
                  className="w-full border border-teal-200 bg-teal-50/40 rounded-md p-2.5 text-xs font-semibold"
                >
                  <option value="">-- Choose Clinic Preset (or edit manually) --</option>
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} — {c.address}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Vet Clinic Name</label>
                  <input
                    type="text"
                    value={vetClinicName}
                    onChange={(e) => setVetClinicName(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Examining Doctor</label>
                  <input
                    type="text"
                    value={vetDoctorName}
                    onChange={(e) => setVetDoctorName(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMedResult('APPROVED')}
                  className={`p-3 rounded-md border font-bold cursor-pointer ${
                    medResult === 'APPROVED' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  APPROVED (Cleared Medical Check)
                </button>
                <button
                  type="button"
                  onClick={() => setMedResult('FAILED')}
                  className={`p-3 rounded-md border font-bold cursor-pointer ${
                    medResult === 'FAILED' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  FAILED (Medical Failure)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    {medResult === 'FAILED' ? 'Medical Failure Reason *' : 'Clinical Remarks'}
                  </label>
                  <input
                    type="text"
                    required={medResult === 'FAILED'}
                    value={medReason}
                    onChange={(e) => setMedReason(e.target.value)}
                    placeholder="Reason or viral screening notes..."
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sync Order Status</label>
                  <select
                    value={medTargetStatus}
                    onChange={(e) => setMedTargetStatus(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-semibold"
                  >
                    <option value="">Auto ({medResult === 'APPROVED' ? 'READY_FOR_DELIVERY' : 'MEDICAL_FAILED'})</option>
                    {ALL_ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <FileUploadField
                label="Primary Vet Health Fitness Certificate"
                required={false}
                badge="Optional"
                value={medHealthCertUrl}
                onChange={(u) => setMedHealthCertUrl(u)}
                folder="medical/certificates"
              />

              <MultiDocumentUpload
                label="Lab, Parvo / Distemper & Medical Proof Files"
                documents={medProofDocs}
                onChange={setMedProofDocs}
                folder="medical/proofs"
                categories={['Viral Test Report', 'Health Certificate', 'Blood Report', 'Failure Proof']}
              />

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Overwriting...' : 'Overwrite & Re-Submit Medical Record'}
                </button>
              </div>
            </form>
          ) : activeTab === 'DELIVERY' ? (
            <div className="space-y-6">
              {/* POD Overwrite Form */}
              <form onSubmit={handleSaveDelivery} className="space-y-4 p-4 rounded-md border border-slate-200 bg-slate-50/40">
                <div className="font-extrabold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-2">
                  <Truck className="w-4 h-4 text-blue-600" />
                  <span>Overwrite Doorstep Proof of Delivery (POD)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FileUploadField
                    label="Delivery Photo (POD)"
                    required={true}
                    value={delPhoto}
                    onChange={(u) => setDelPhoto(u)}
                    folder="deliveries"
                  />
                  <FileUploadField
                    label="Photo with Customer"
                    required={false}
                    badge="Optional"
                    value={delPhotoCustomer}
                    onChange={(u) => setDelPhotoCustomer(u)}
                    folder="deliveries"
                  />
                  <FileUploadField
                    label="Signed Delivery Receipt / Report"
                    required={false}
                    badge="Optional"
                    value={delSignedReport}
                    onChange={(u) => setDelSignedReport(u)}
                    folder="deliveries"
                  />
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer ID Captured / OTP</label>
                      <input
                        type="text"
                        value={delCustomerIdCaptured}
                        onChange={(e) => setDelCustomerIdCaptured(e.target.value)}
                        placeholder="e.g. Aadhaar Last 4 / OTP"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Acknowledgement</label>
                      <input
                        type="text"
                        value={delAck}
                        onChange={(e) => setDelAck(e.target.value)}
                        placeholder="Signed & verified"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Handover Date &amp; Time</label>
                    <input
                      type="datetime-local"
                      value={delDateTime}
                      onChange={(e) => setDelDateTime(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Order Status After Save</label>
                    <select
                      value={delTargetStatus}
                      onChange={(e) => setDelTargetStatus(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white font-semibold"
                    >
                      {ALL_ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || !delPhoto}
                    className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Saving POD...' : 'Overwrite Delivery POD'}
                  </button>
                </div>
              </form>

              {/* Unified Financial Overwrite Form: Customer Payments, Refunds & Breeder / Seller Payouts */}
              <form onSubmit={handleSaveFinancials} className="space-y-4 p-4 rounded-md border border-emerald-200 bg-emerald-50/20">
                <div className="font-extrabold text-emerald-950 flex items-center gap-2 border-b border-emerald-200 pb-2">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span>Overwrite All Financials — Customer Payments, Refunds &amp; Breeder / Seller Payouts</span>
                </div>

                {/* Customer Billing Section */}
                <div className="p-3 rounded-md bg-white border border-slate-200 space-y-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                    1. Customer Payment &amp; Billing Overwrite
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Payment Status</label>
                      <select
                        value={paymentStatus}
                        onChange={(e) => setPaymentStatus(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-bold bg-white"
                      >
                        <option value="PAID">PAID</option>
                        <option value="PENDING">PENDING</option>
                        <option value="FAILED">FAILED</option>
                        <option value="REFUNDED">REFUNDED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Payment Mode</label>
                      <select
                        value={paymentMode}
                        onChange={(e) => setPaymentMode(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                      >
                        <option value="FULL_PREPAID">FULL_PREPAID</option>
                        <option value="ADVANCE_COD">ADVANCE_COD</option>
                        <option value="COD">COD</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Full Order Amount (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={totalAmount}
                        onChange={(e) => setTotalAmount(e.target.value)}
                        placeholder="e.g. 45000"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Customer Paid / Advance (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={advancePaid}
                        onChange={(e) => setAdvancePaid(e.target.value)}
                        placeholder="e.g. 25000"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono font-bold bg-white"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyCustomerPayment}
                      onChange={(e) => setNotifyCustomerPayment(e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <span>Send updated payment confirmation email to Customer (White-Label Furora)</span>
                  </label>
                </div>

                {/* Breeder Payout Section */}
                <div className="p-3 rounded-md bg-white border border-slate-200 space-y-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                    2. Breeder / Seller Procurement Cost &amp; Settlement UTR Overwrite
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Discussed Payout (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={procurementCost}
                        onChange={(e) => setProcurementCost(e.target.value)}
                        placeholder="e.g. 25000"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Payout Status</label>
                      <select
                        value={vendorPayoutStatus}
                        onChange={(e) => setVendorPayoutStatus(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-bold bg-white"
                      >
                        <option value="UNASSIGNED">UNASSIGNED</option>
                        <option value="PENDING_PICKUP">PENDING_PICKUP</option>
                        <option value="HELD_IN_ESCROW">HELD_IN_ESCROW</option>
                        <option value="ELIGIBLE_FOR_PAYOUT">ELIGIBLE_FOR_PAYOUT</option>
                        <option value="APPROVED_FOR_PAYOUT">APPROVED_FOR_PAYOUT</option>
                        <option value="SETTLED">SETTLED (Paid)</option>
                        <option value="REFUNDED">REFUNDED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bank UTR / Ref #</label>
                      <input
                        type="text"
                        value={vendorPayoutRef}
                        onChange={(e) => setVendorPayoutRef(e.target.value)}
                        placeholder="e.g. UTR2026..."
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Settled Date &amp; Time</label>
                      <input
                        type="datetime-local"
                        value={vendorPayoutAt}
                        onChange={(e) => setVendorPayoutAt(e.target.value)}
                        className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Settlement Notes</label>
                    <input
                      type="text"
                      value={vendorPayoutNotes}
                      onChange={(e) => setVendorPayoutNotes(e.target.value)}
                      placeholder="Admin bank transfer memo..."
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                    />
                  </div>
                  <FileUploadField
                    label="Breeder Payment Proof (Optional)"
                    badge="Visible to Breeder"
                    badgeColor="bg-emerald-50 text-emerald-700 border border-emerald-200"
                    value={vendorPayoutProofUrl}
                    onChange={(url) => setVendorPayoutProofUrl(url)}
                    folder="orders/payouts"
                    required={false}
                  />
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resendPayoutEmail}
                      onChange={(e) => setResendPayoutEmail(e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <span>Send / Re-send Payout Disbursal Advice Email to Breeder / Seller (if Settled)</span>
                  </label>
                </div>

                {/* Customer Refund Overwrite Section */}
                <div className="p-3 rounded-md bg-rose-50/40 border border-rose-200 space-y-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 block">
                    3. Customer Refund Details Overwrite (Optional)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Refund Amount (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        placeholder="0"
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono font-bold bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Refund Bank / Gateway Ref</label>
                      <input
                        type="text"
                        value={refundRef}
                        onChange={(e) => setRefundRef(e.target.value)}
                        placeholder="e.g. rfnd_..."
                        className="w-full border border-slate-200 rounded-md p-2 text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Refund Reason</label>
                      <input
                        type="text"
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        placeholder="Reason if refunded..."
                        className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                  <FileUploadField
                    label="Customer Refund Payment Proof (Optional)"
                    required={false}
                    value={refundProofUrl}
                    onChange={setRefundProofUrl}
                    folder="refunds/proofs"
                  />
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-rose-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendRefundEmail}
                      onChange={(e) => setSendRefundEmail(e.target.checked)}
                      className="rounded text-rose-600"
                    />
                    <span>Send / Re-send Customer Refund Confirmation Email</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Updating All Financials...' : 'Overwrite Payment, Refund & Payout Records'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            /* TAB 5: ALL ORDER DOCUMENTS MANAGER */
            <div className="space-y-4">
              {/* Add Document Form */}
              <form onSubmit={handleAddDocument} className="p-4 rounded-md border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-slate-700" />
                  <span>Attach / Upload New Order Document</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Document Type</label>
                    <select
                      value={newDocType}
                      onChange={(e) => setNewDocType(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                    >
                      {DOC_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Visibility</label>
                    <select
                      value={newDocVis}
                      onChange={(e) => setNewDocVis(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                    >
                      {VISIBILITY_OPTIONS.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Display Name</label>
                    <input
                      type="text"
                      value={newDocName}
                      onChange={(e) => setNewDocName(e.target.value)}
                      placeholder="Optional custom label"
                      className="w-full border border-slate-200 rounded-md p-2 text-xs bg-white"
                    />
                  </div>
                </div>
                <FileUploadField
                  label="Select File to Upload"
                  required={false}
                  badge="Secure Storage"
                  value={newDocUrl}
                  onChange={(url, fname) => {
                    setNewDocUrl(url);
                    if (fname && !newDocName) setNewDocName(fname);
                  }}
                  folder="orders/documents"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || !newDocUrl}
                    className="px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-40"
                  >
                    Attach Document to Order
                  </button>
                </div>
              </form>

              {/* Existing Documents List with Inline Replace/Edit/Delete */}
              <div className="space-y-2">
                <h4 className="font-extrabold text-slate-900">Existing Order Documents ({order.documents?.length || 0})</h4>
                {(!order.documents || order.documents.length === 0) ? (
                  <p className="text-slate-400 italic p-4 border border-dashed rounded-md text-center">No documents attached yet.</p>
                ) : (
                  order.documents.map((doc: any) => {
                    const isEditing = editingDocId === doc.id;
                    return (
                      <div key={doc.id} className="p-3 rounded-md border border-slate-200 bg-white space-y-2.5">
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={editDocName}
                                onChange={(e) => setEditDocName(e.target.value)}
                                className="border border-slate-200 rounded-md px-3 py-2 text-xs"
                              />
                              <select
                                value={editDocType}
                                onChange={(e) => setEditDocType(e.target.value)}
                                className="border border-slate-200 rounded-md px-3 py-2 text-xs bg-white cursor-pointer"
                              >
                                {DOC_TYPES.map((t) => (
                                  <option key={t} value={t}>{t}</option>
                                ))}
                              </select>
                              <select
                                value={editDocVis}
                                onChange={(e) => setEditDocVis(e.target.value)}
                                className="border border-slate-200 rounded-md px-3 py-2 text-xs bg-white cursor-pointer"
                              >
                                {VISIBILITY_OPTIONS.map((v) => (
                                  <option key={v} value={v}>{v}</option>
                                ))}
                              </select>
                            </div>
                            <FileUploadField
                              label="Replace Uploaded File"
                              required={false}
                              value={editDocUrl}
                              onChange={(u, fn) => {
                                setEditDocUrl(u);
                                if (fn) setEditDocName(fn);
                              }}
                              folder="orders/documents"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingDocId(null)}
                                className="px-3 py-1 rounded border border-slate-200 text-slate-600 font-semibold"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateDocument(doc.id)}
                                disabled={saving}
                                className="px-3 py-1 rounded bg-amber-600 text-white font-bold cursor-pointer"
                              >
                                Save Overwrite
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{doc.fileName}</div>
                              <div className="text-[10px] text-slate-400">
                                {doc.type} • {doc.visibility} • {new Date(doc.uploadedAt).toLocaleString('en-IN')}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <a
                                href={doc.fileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3 h-3" /> View
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDocId(doc.id);
                                  setEditDocName(doc.fileName);
                                  setEditDocType(doc.type);
                                  setEditDocVis(doc.visibility);
                                  setEditDocUrl(doc.fileUrl);
                                }}
                                className="px-2.5 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-[10px] cursor-pointer"
                              >
                                Replace / Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDocument(doc.id)}
                                className="p-1 rounded text-rose-500 hover:bg-rose-50 cursor-pointer"
                                title="Delete document"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-400">All Admin overwrites are logged to the immutable system audit trail.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
          >
            Close Studio
          </button>
        </div>
      </div>
    </div>
  );
}
