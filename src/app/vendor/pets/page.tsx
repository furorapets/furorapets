'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { Plus, ShieldAlert, X, Sparkles, Clock, AlertCircle, XCircle, ArrowRight, Image as ImageIcon, QrCode, Eye, ExternalLink, Copy, Check, Edit2, Lock } from 'lucide-react';
import { useSession } from '@/context/session-context';
import PetMediaUpload from '@/components/media/PetMediaUpload';
import LineageProvenanceUpload from '@/components/media/LineageProvenanceUpload';
import KciDocumentsUpload from '@/components/media/KciDocumentsUpload';

function getSpeciesRegistrationConfig(categoryName?: string) {
  const norm = (categoryName || '').toLowerCase().trim();
  if (norm.includes('dog')) {
    return {
      checkboxLabel: 'Kennel Club of India (KCI) Registered',
      docTitle: 'KCI Registration Certificate & Pedigree',
      docLabel: 'KCI Certificate',
      badgeLabel: 'KCI Certified',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    };
  }
  if (norm.includes('cat')) {
    return {
      checkboxLabel: 'Feline Registry (TICA / CFA / WCF Certified)',
      docTitle: 'Feline Pedigree & Lineage Document',
      docLabel: 'Feline Pedigree Document',
      badgeLabel: 'TICA/CFA Certified',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    };
  }
  if (norm.includes('bird')) {
    return {
      checkboxLabel: 'Avian Provenance & Closed-Ring Banded / CITES',
      docTitle: 'Leg Band & Health Documentation',
      docLabel: 'Leg Band & Health Documentation',
      badgeLabel: 'Closed-Ring Banded',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }
  return {
    checkboxLabel: 'Species Health & Lineage Certification',
    docTitle: 'Species Health & Lineage Certification',
    docLabel: 'Health & Lineage Document',
    badgeLabel: 'Species Certified',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toTitleLabel(status: string): string {
  const map: Record<string, string> = {
    AVAILABLE: 'Available',
    RESERVED: 'Reserved',
    ASSIGNED_TO_ORDER: 'Assigned',
    PICKUP_PENDING: 'Pickup Pending',
    IN_TRANSIT: 'In Transit',
    MEDICAL_PENDING: 'Medical Pending',
    MEDICAL_APPROVED: 'Medical Cleared',
    MEDICAL_FAILED: 'Medical Failed',
    RETURNED: 'Returned',
    UNAVAILABLE: 'Unavailable',
    DELIVERED: 'Delivered',
  };
  return map[status] || status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatBreederPetStatus(status: string): string {
  if (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(status)) {
    return 'MEDICAL_APPROVED';
  }
  return status;
}

function getBreederPetStatusLabel(status: string): string {
  return toTitleLabel(formatBreederPetStatus(status));
}

function getBreederPetStatusStyle(status: string): { pill: string; dot: string } {
  const display = formatBreederPetStatus(status);
  if (display === 'RETURNED') {
    return { pill: 'bg-rose-50 border-rose-200 text-rose-700', dot: 'bg-rose-500' };
  }
  if (display === 'AVAILABLE') {
    return { pill: 'bg-emerald-50 border-emerald-200 text-emerald-700', dot: 'bg-emerald-500' };
  }
  if (display === 'MEDICAL_APPROVED') {
    return { pill: 'bg-teal-50 border-teal-200 text-teal-700', dot: 'bg-teal-500' };
  }
  return { pill: 'bg-indigo-50 border-indigo-200 text-indigo-700', dot: 'bg-indigo-500' };
}

export default function VendorPetsPage() {
  const { currentUser } = useSession();
  const [pets, setPets] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [breeds, setBreeds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPet, setSelectedPet] = useState<any | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Create / Edit Pet modal
  const [creatingPet, setCreatingPet] = useState(false);
  const [editingPet, setEditingPet] = useState<any | null>(null);
  const [savingPet, setSavingPet] = useState(false);
  const [petFormError, setPetFormError] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newBreedId, setNewBreedId] = useState('');
  const selectedCatRef = useRef('');
  selectedCatRef.current = newCatId;
  const [newDob, setNewDob] = useState('2026-07-01');
  const [newSex, setNewSex] = useState('Female');
  const [newColour, setNewColour] = useState('White & Grey');
  const [newMicrochipNumber, setNewMicrochipNumber] = useState('');
  const [newOtherDetails, setNewOtherDetails] = useState('');
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [newVideos, setNewVideos] = useState<string[]>([]);
  const [newFatherName, setNewFatherName] = useState('');
  const [newFatherPhoto, setNewFatherPhoto] = useState('');
  const [newFatherDocs, setNewFatherDocs] = useState<string[]>([]);
  const [newMotherName, setNewMotherName] = useState('');
  const [newMotherPhoto, setNewMotherPhoto] = useState('');
  const [newMotherDocs, setNewMotherDocs] = useState<string[]>([]);
  const [newKci, setNewKci] = useState(false);
  const [newKciDocs, setNewKciDocs] = useState<string[]>([]);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [petsRes, catRes] = await Promise.all([
        fetch('/api/pets'),
        fetch('/api/categories?compact=true'),
      ]);

      const petsData = await petsRes.json();
      const catData = await catRes.json();

      if (petsData.success) setPets(petsData.data);
      if (catData.success) {
        setCategories(catData.data);
        if (catData.data.length > 0 && !selectedCatRef.current) {
          setNewCatId(catData.data[0].id);
          const activeBreeds = catData.data[0].breeds?.filter((b: any) => b.active) || [];
          setBreeds(activeBreeds);
          if (activeBreeds.length > 0) setNewBreedId(activeBreeds[0].id);
        } else if (selectedCatRef.current) {
          const currentCat = catData.data.find((c: any) => c.id === selectedCatRef.current);
          if (currentCat) {
            setBreeds(currentCat.breeds?.filter((b: any) => b.active) || []);
          }
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData(false);
    const onFocus = () => loadData(true);
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadData(true);
    }, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, []);

  const handleCatChange = (catId: string) => {
    setNewCatId(catId);
    const cat = categories.find((c) => c.id === catId);
    const activeBreeds = cat?.breeds?.filter((b: any) => b.active) || [];
    setBreeds(activeBreeds);
    if (activeBreeds.length > 0) setNewBreedId(activeBreeds[0].id);
    else setNewBreedId('');
  };

  const openCreatePetModal = () => {
    setEditingPet(null);
    setPetFormError('');
    if (categories.length > 0) {
      const defaultCat = categories[0];
      setNewCatId(defaultCat.id);
      const activeBreeds = defaultCat.breeds?.filter((b: any) => b.active) || [];
      setBreeds(activeBreeds);
      setNewBreedId(activeBreeds[0]?.id || '');
    } else {
      setNewCatId('');
      setBreeds([]);
      setNewBreedId('');
    }
    setNewDob('2026-07-01');
    setNewSex('Female');
    setNewColour('White & Grey');
    setNewMicrochipNumber('');
    setNewOtherDetails('');
    setNewPhotos([]);
    setNewVideos([]);
    setNewFatherName('');
    setNewFatherPhoto('');
    setNewFatherDocs([]);
    setNewMotherName('');
    setNewMotherPhoto('');
    setNewMotherDocs([]);
    setNewKci(false);
    setNewKciDocs([]);
    setCreatingPet(true);
  };

  const canVendorEditPet = (pet: any) =>
    Boolean(pet) && ['AVAILABLE', 'RETURNED'].includes(pet.status);

  const openEditPetModal = (pet: any) => {
    if (!canVendorEditPet(pet)) return;
    setSelectedPet(null);
    setEditingPet(pet);
    setPetFormError('');
    const catId = pet.categoryId || pet.category?.id || '';
    const catObj = categories.find((c) => c.id === catId);
    const activeBreeds = catObj?.breeds?.filter((b: any) => b.active) || [];
    setNewCatId(catId);
    setBreeds(activeBreeds);
    setNewBreedId(pet.breedId || pet.breed?.id || activeBreeds[0]?.id || '');
    setNewDob(pet.dob ? new Date(pet.dob).toISOString().split('T')[0] : '2026-07-01');
    setNewSex(pet.sex || 'Female');
    setNewColour(pet.colour || '');
    setNewMicrochipNumber(pet.microchipNumber || '');
    setNewOtherDetails(pet.otherDetails || '');
    setNewPhotos(parseStringArray(pet.photos));
    setNewVideos(parseStringArray(pet.videos));
    setNewFatherName(pet.fatherName || '');
    setNewFatherPhoto(pet.fatherPhoto || '');
    setNewFatherDocs(parseStringArray(pet.fatherDocs));
    setNewMotherName(pet.motherName || '');
    setNewMotherPhoto(pet.motherPhoto || '');
    setNewMotherDocs(parseStringArray(pet.motherDocs));
    setNewKci(Boolean(pet.kciRegistered));
    setNewKciDocs(parseStringArray(pet.kciDocuments));
    setCreatingPet(true);
  };

  const handleSavePet = async (e: React.FormEvent) => {
    e.preventDefault();
    setPetFormError('');
    if (!newCatId || !newBreedId) {
      setPetFormError('Please select a category and breed.');
      return;
    }
    setSavingPet(true);
    try {
      const payload = {
        categoryId: newCatId,
        breedId: newBreedId,
        dob: newDob,
        sex: newSex,
        colour: newColour.trim(),
        microchipNumber: newMicrochipNumber ? newMicrochipNumber.trim().toUpperCase() : null,
        otherDetails: newOtherDetails || '',
        fatherName: newFatherName || null,
        fatherPhoto: newFatherPhoto || null,
        fatherDocs: newFatherDocs,
        motherName: newMotherName || null,
        motherPhoto: newMotherPhoto || null,
        motherDocs: newMotherDocs,
        kciRegistered: newKci,
        kciDocuments: newKciDocs,
        photos: newPhotos,
        videos: newVideos,
        ...(editingPet ? {} : { inventoryOwner: 'VENDOR' }),
      };
      const url = editingPet ? `/api/pets/${encodeURIComponent(editingPet.id)}` : '/api/pets';
      const method = editingPet ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save pet details');

      setCreatingPet(false);
      setEditingPet(null);
      setPetFormError('');
      await loadData();
    } catch (err: any) {
      setPetFormError(err.message || 'Could not save pet details.');
    } finally {
      setSavingPet(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-8 h-8 rounded-full border-2 border-slate-900 border-t-transparent animate-spin"></div>
      </div>
    );
  }

  if (currentUser && currentUser.role !== 'VENDOR' && currentUser.role !== 'ADMIN') {
    return (
      <div className="card-clean p-8 text-center max-w-lg mx-auto mt-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Breeder / Seller Portal (Kennel Inventory)</h2>
          <p className="text-xs text-slate-500 mt-1">
            Access to live facility pet inventory is restricted to verified Breeders / Sellers and Admins.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex items-center px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-md hover:bg-slate-800 transition cursor-pointer"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  // Vendor Onboarding Compliance Gate
  if (currentUser?.role === 'VENDOR' && currentUser?.onboardingStatus && currentUser.onboardingStatus !== 'APPROVED') {
    const isPending = currentUser.onboardingStatus === 'PENDING';
    const isChangesRequested = currentUser.onboardingStatus === 'CHANGES_REQUESTED';

    return (
      <div className="card-clean p-8 max-w-xl mx-auto mt-12 text-center space-y-5">
        <div
          className={`w-14 h-14 rounded-md mx-auto flex items-center justify-center ${
            isPending
              ? 'bg-amber-50 text-amber-600 border border-amber-200'
              : isChangesRequested
              ? 'bg-orange-50 text-orange-600 border border-orange-200'
              : 'bg-rose-50 text-rose-600 border border-rose-200'
          }`}
        >
          {isPending ? (
            <Clock className="w-7 h-7 animate-pulse" />
          ) : isChangesRequested ? (
            <AlertCircle className="w-7 h-7" />
          ) : (
            <XCircle className="w-7 h-7" />
          )}
        </div>

        <div>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-2 ${
              isPending
                ? 'bg-amber-100 text-amber-800'
                : isChangesRequested
                ? 'bg-orange-100 text-orange-800'
                : 'bg-rose-100 text-rose-800'
            }`}
          >
            {isPending
              ? 'Verification Under Review'
              : isChangesRequested
              ? 'Action Required: Re-submission'
              : 'Application Not Approved'}
          </span>
          <h2 className="text-lg font-extrabold text-slate-900">
            {isPending
              ? 'Breeder Partner Account Pending Review'
              : isChangesRequested
              ? 'Document Re-submission Requested'
              : 'Application Not Approved'}
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Facility: <strong>{currentUser.name}</strong> • AWBI Reg:{' '}
            <span className="font-mono">{currentUser.kennelRegNumber || 'Under Review'}</span>
          </p>
        </div>

        {isChangesRequested && currentUser.onboardingNotes && (
          <div className="p-3.5 rounded-md bg-orange-50 border border-orange-200 text-left text-xs text-orange-950 space-y-1">
            <span className="font-bold text-orange-800 block">Furora Admin Correction Notes:</span>
            <p className="italic">&ldquo;{currentUser.onboardingNotes}&rdquo;</p>
          </div>
        )}

        {isPending && (
          <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
            Your breeding facility is currently undergoing document verification. Listing pets is enabled once your
            kennel accreditation is verified by Furora compliance.
          </p>
        )}

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href={`/partner/onboard?email=${encodeURIComponent(currentUser.email)}&tab=track`}
            className="w-full sm:w-auto px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition flex items-center justify-center gap-2"
          >
            <span>{isChangesRequested ? 'Update & Re-submit Documents' : 'Track Status on Partner Portal'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full pb-16 space-y-4">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Kennel Pet Inventory
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-900"></span>
              Facility Stock
            </span>
          </div>
          <p className="text-xs text-slate-400 font-medium mt-0.5">
            Isolated pet inventory registered for {currentUser?.name || 'your kennel'}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={openCreatePetModal}
            className="inline-flex items-center px-3.5 py-1.5 rounded-md text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition active:scale-95 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            Add Pet to Inventory
          </button>
        </div>
      </div>

      {/* Authorized Categories Banner */}
      <div className="card-clean p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Authorized Pet Categories:
          </span>
          {categories.length > 0 ? (
            categories.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
              >
                ✓ {c.name}
              </span>
            ))
          ) : (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
              ⚠️ No Categories Assigned by Admin
            </span>
          )}
        </div>
        <div className="text-[11px] text-slate-400">
          {categories.length > 0 ? (
            <span>
              You are authorized to list pets under{' '}
              <strong className="text-slate-700">{categories.length}</strong> assigned{' '}
              {categories.length === 1 ? 'category' : 'categories'}.
            </span>
          ) : (
            <span className="text-amber-700 font-medium">
              Awaiting admin category assignment before pets can be listed.
            </span>
          )}
        </div>
      </div>

      {/* Pet List */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-xs">
            <thead className="bg-slate-50/60 text-slate-400 uppercase text-[10px] font-bold tracking-wider">
              <tr>
                <th className="px-6 py-3.5 text-left">Pet ID</th>
                <th className="px-6 py-3.5 text-left">Breed & Category</th>
                <th className="px-6 py-3.5 text-left">Age / Sex / Colour</th>
                <th className="px-6 py-3.5 text-left">Parents / Pedigree</th>
                <th className="px-6 py-3.5 text-center">Status</th>
                <th className="px-6 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-slate-400 text-xs">
                    You have no pets in your kennel inventory yet. Click &ldquo;Add Pet to Inventory&rdquo; to add your first pet.
                  </td>
                </tr>
              ) : (
                pets.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPet(p)}
                    className="hover:bg-slate-50/80 transition cursor-pointer group"
                  >
                    <td className="px-6 py-4 font-mono font-bold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        {p.photos && p.photos.length > 0 ? (
                          <img
                            src={p.photos[0]}
                            alt={p.petId}
                            className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                            <ImageIcon className="w-4 h-4" />
                          </div>
                        )}
                        <div>
                          <span className="block leading-tight group-hover:text-indigo-600 transition">{p.petId}</span>
                          {p.microchipNumber && (
                            <span className="text-[10px] text-slate-500 font-mono flex items-center gap-1 mt-0.5" title="RFID Microchip">
                              <span>Chip: {p.microchipNumber}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-900">{p.breed?.name}</div>
                      <div className="text-[11px] text-slate-400">{p.category?.name}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-slate-800">{p.age}</div>
                      <div className="text-[11px] text-slate-400">{p.sex} • {p.colour}</div>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-600">
                      <div className="text-[11px]">Sire: <span className="font-semibold text-slate-800">{p.fatherName || 'Not recorded'}</span></div>
                      <div className="text-[11px]">Dam: <span className="font-semibold text-slate-800">{p.motherName || 'Not recorded'}</span></div>
                      {p.kciRegistered && (() => {
                        const regBadge = getSpeciesRegistrationConfig(p.category?.name);
                        return (
                          <span className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${regBadge.badgeClass}`}>
                            {regBadge.badgeLabel}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-4 text-center">
                      {(() => {
                        const style = getBreederPetStatusStyle(p.status);
                        return (
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight border whitespace-nowrap ${style.pill}`}>
                            <span className={`w-1.5 h-1.5 rounded-full mr-1 inline-block shrink-0 ${style.dot}`}></span>
                            {getBreederPetStatusLabel(p.status)}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canVendorEditPet(p) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditPetModal(p);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 transition cursor-pointer"
                            title="Edit pet details"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPet(p);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-bold bg-slate-100 group-hover:bg-slate-900 group-hover:text-white text-slate-700 transition cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal for Vendor Pet Creation */}
      {creatingPet && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="card-clean max-w-2xl w-full p-6 space-y-4 rounded-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingPet ? `Edit Pet Details (${editingPet.petId})` : 'Add Pet to Your Kennel Inventory'}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {editingPet
                    ? editingPet.status === 'ASSIGNED_TO_ORDER'
                      ? 'Correct mistakes (sex, colour, microchip, photos) before pickup inspection begins. Breed/category are locked while assigned.'
                      : editingPet.status === 'RETURNED'
                      ? 'Update returned pet details before re-listing or reusing it.'
                      : 'Correct any mistake while this pet is AVAILABLE.'
                    : 'Pet ID is auto-generated (FUR-PET-######) and assigned directly to your facility.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreatingPet(false);
                  setEditingPet(null);
                  setPetFormError('');
                }}
                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {petFormError && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{petFormError}</span>
              </div>
            )}

            {categories.length === 0 && (
              <div className="p-4 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-sm text-amber-950">No Pet Categories Assigned</p>
                  <p className="text-[11px] text-amber-800 leading-relaxed">
                    Your breeding facility has not been assigned to any authorized categories by Furora Admin.
                    Administrators assign specific categories (e.g. Dogs, Cats) to each vendor. Please contact Furora Admin to assign authorized categories to your kennel.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSavePet} className="space-y-4 text-xs">
              <div className="space-y-3">
                <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  1. Basic Profile & Identification
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Category</label>
                    <select
                      value={newCatId}
                      onChange={(e) => handleCatChange(e.target.value)}
                      disabled={editingPet?.status === 'ASSIGNED_TO_ORDER'}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Breed (Active Only)</label>
                    <select
                      value={newBreedId}
                      onChange={(e) => setNewBreedId(e.target.value)}
                      disabled={editingPet?.status === 'ASSIGNED_TO_ORDER'}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      {breeds.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">DOB</label>
                    <input
                      type="date"
                      value={newDob}
                      onChange={(e) => setNewDob(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Sex</label>
                    <select
                      value={newSex}
                      onChange={(e) => setNewSex(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Colour</label>
                    <input
                      type="text"
                      value={newColour}
                      onChange={(e) => setNewColour(e.target.value)}
                      className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <QrCode className="w-3.5 h-3.5 text-slate-500" />
                      <span>Microchip Number / RFID Tag</span>
                    </span>
                    <span className="text-[10px] font-normal text-slate-400 lowercase">15-digit ISO or Tag</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 953010002134567"
                    value={newMicrochipNumber}
                    onChange={(e) => setNewMicrochipNumber(e.target.value.toUpperCase())}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-mono font-medium text-slate-800 placeholder:font-sans focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Markings & Identification Traits (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Distinguishing coat markings, eye variations, temperament..."
                    value={newOtherDetails}
                    onChange={(e) => setNewOtherDetails(e.target.value)}
                    className="w-full border border-slate-200 rounded-md p-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* SECTION 2: Media (Photos & Videos) */}
              <div className="pt-2 border-t border-slate-100">
                <PetMediaUpload
                  photos={newPhotos}
                  videos={newVideos}
                  onPhotosChange={setNewPhotos}
                  onVideosChange={setNewVideos}
                  folder="pets"
                />
              </div>

              {/* SECTION 3: Lineage Provenance (Sire & Dam) */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  3. Lineage Provenance (Sire & Dam)
                </h4>
                <LineageProvenanceUpload
                  fatherName={newFatherName}
                  fatherPhoto={newFatherPhoto}
                  fatherDocs={newFatherDocs}
                  motherName={newMotherName}
                  motherPhoto={newMotherPhoto}
                  motherDocs={newMotherDocs}
                  onChange={(updates) => {
                    if (updates.fatherName !== undefined) setNewFatherName(updates.fatherName);
                    if (updates.fatherPhoto !== undefined) setNewFatherPhoto(updates.fatherPhoto);
                    if (updates.fatherDocs !== undefined) setNewFatherDocs(Array.isArray(updates.fatherDocs) ? updates.fatherDocs : []);
                    if (updates.motherName !== undefined) setNewMotherName(updates.motherName);
                    if (updates.motherPhoto !== undefined) setNewMotherPhoto(updates.motherPhoto);
                    if (updates.motherDocs !== undefined) setNewMotherDocs(Array.isArray(updates.motherDocs) ? updates.motherDocs : []);
                  }}
                />
              </div>

              {/* SECTION 4: Species-aware Registration */}
              {(() => {
                const currentCat = categories.find((c) => c.id === newCatId);
                const regConfig = getSpeciesRegistrationConfig(currentCat?.name);
                return (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="vendorKciCheckbox"
                        checked={newKci}
                        onChange={(e) => setNewKci(e.target.checked)}
                        className="w-4 h-4 rounded text-slate-900 focus:border-slate-900 border-slate-300 cursor-pointer"
                      />
                      <label htmlFor="vendorKciCheckbox" className="text-xs font-bold text-slate-800 cursor-pointer">
                        {regConfig.checkboxLabel}
                      </label>
                    </div>

                    {newKci && (
                      <KciDocumentsUpload
                        title={regConfig.docTitle}
                        label={regConfig.docLabel}
                        documents={newKciDocs}
                        onChange={setNewKciDocs}
                      />
                    )}
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingPet(false);
                    setEditingPet(null);
                    setPetFormError('');
                  }}
                  className="px-4 py-2 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPet || (!editingPet && categories.length === 0)}
                  className={`px-4 py-2 rounded-md text-xs font-bold text-white transition ${
                    savingPet || (!editingPet && categories.length === 0)
                      ? 'bg-slate-300 cursor-not-allowed'
                      : 'bg-slate-900 hover:bg-slate-800 active:scale-95 cursor-pointer'
                  }`}
                >
                  {savingPet
                    ? 'Saving...'
                    : editingPet
                    ? 'Save Changes'
                    : 'Save Pet to Kennel Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Pet Inspection & Details Modal */}
      {selectedPet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-md max-w-xl w-full p-6 space-y-5 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs">
                  <QrCode className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <span>{selectedPet.petId}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getBreederPetStatusStyle(selectedPet.status).pill}`}>
                      {getBreederPetStatusLabel(selectedPet.status)}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    {selectedPet.category?.name} • {selectedPet.breed?.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedPet(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Photos Carousel / Grid */}
            {selectedPet.photos && selectedPet.photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {selectedPet.photos.map((url: string, i: number) => (
                  <div key={i} className="aspect-square rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                    <img src={url} alt={`Pet ${i + 1}`} className="w-full h-full object-cover" />
                  </div>
                ))}
              </div>
            )}

            {/* Microchip Banner */}
            <div className="p-3.5 rounded-md bg-emerald-50/80 border border-emerald-200/80 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                  15-Digit RFID Microchip Number
                </span>
                <span className="font-mono font-black text-sm text-emerald-950">
                  {selectedPet.microchipNumber || 'Pending Implantation'}
                </span>
              </div>
              {selectedPet.microchipNumber && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(selectedPet.microchipNumber);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-white border border-emerald-300 text-xs font-bold text-emerald-800 hover:bg-emerald-100/50 transition cursor-pointer"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId ? 'Copied!' : 'Copy Chip'}</span>
                </button>
              )}
            </div>

            {/* Vitals Grid */}
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-md border border-slate-100">
              <div>
                <span className="text-slate-400 text-[10px] font-bold uppercase">Age</span>
                <p className="font-bold text-slate-800">{selectedPet.age}</p>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] font-bold uppercase">Date of Birth</span>
                <p className="font-bold text-slate-800">{new Date(selectedPet.dob).toLocaleDateString()}</p>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] font-bold uppercase">Sex</span>
                <p className="font-bold text-slate-800">{selectedPet.sex}</p>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] font-bold uppercase">Colour</span>
                <p className="font-bold text-slate-800">{selectedPet.colour}</p>
              </div>
            </div>

            {/* Lineage Info */}
            <div className="space-y-2 text-xs bg-slate-50 p-3.5 rounded-md border border-slate-100">
              <span className="text-slate-400 text-[10px] font-bold uppercase tracking-wider block">
                Pedigree & Parentage
              </span>
              <div className="flex justify-between py-1 border-b border-slate-200/50">
                <span className="text-slate-500">Sire (Father):</span>
                <span className="font-bold text-slate-800">{selectedPet.fatherName || 'Not recorded'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/50">
                <span className="text-slate-500">Dam (Mother):</span>
                <span className="font-bold text-slate-800">{selectedPet.motherName || 'Not recorded'}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-500">Registry / Lineage:</span>
                <span className="font-bold text-slate-800">
                  {selectedPet.kciRegistered
                    ? `✓ ${getSpeciesRegistrationConfig(selectedPet.category?.name).badgeLabel}`
                    : 'Standard Purebred'}
                </span>
              </div>
            </div>

            {selectedPet.status === 'RETURNED' && (
              <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5">
                <div className="font-extrabold flex items-center justify-between gap-2 flex-wrap">
                  <span>Failed Inspection / Medical &amp; Returned</span>
                  <Link
                    href="/vendor?tab=medical"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 hover:underline"
                  >
                    <span>View Medical &amp; Returns Tab</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
                {selectedPet.returnConfirmedAt ? (
                  <p className="text-[11px] text-rose-800">
                    Physical return confirmed on{' '}
                    <strong>{new Date(selectedPet.returnConfirmedAt).toLocaleString('en-IN')}</strong>.
                    {selectedPet.returnNotes ? ` ${selectedPet.returnNotes}` : ''}
                  </p>
                ) : (
                  <p className="text-[11px] text-rose-800">
                    Pending physical return confirmation in your <strong>Medical &amp; Returns</strong> tab.
                  </p>
                )}
              </div>
            )}

            {/* Actions (Strictly omit customer provenance/QR links on Breeder side) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {selectedPet.status === 'AVAILABLE' ? (
                <span className="text-[11px] font-semibold text-slate-400">
                  Customer-facing provenance QR is hidden for breeder privacy.
                </span>
              ) : selectedPet.status === 'RETURNED' ? (
                <Link
                  href="/vendor?tab=medical"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:underline"
                >
                  <span>Open Medical &amp; Returns &rarr;</span>
                </Link>
              ) : selectedPet.status === 'ASSIGNED_TO_ORDER' ? (
                <Link
                  href="/vendor/orders"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded"
                >
                  <Lock className="w-3 h-3" />
                  <span>Locked while assigned — Swap on Breeder Orders &rarr;</span>
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded">
                  <Lock className="w-3 h-3" />
                  Medical / delivered record locked — contact Furora Admin HQ for corrections.
                </span>
              )}

              <div className="flex items-center gap-2">
                {canVendorEditPet(selectedPet) && (
                  <button
                    type="button"
                    onClick={() => openEditPetModal(selectedPet)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-xs font-bold transition cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit Pet Details</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedPet(null)}
                  className="px-4 py-2 bg-slate-900 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
