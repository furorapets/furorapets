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
} from 'lucide-react';
import { useSession } from '@/context/session-context';
import Link from 'next/link';

interface Clinic {
  id: string;
  name: string;
  address: string;
  googleMapsUrl?: string | null;
  certificateNum?: string | null;
  doctorName?: string | null;
  phone?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    orders: number;
  };
}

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
  const [formIsActive, setFormIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Delete modal state
  const [deletingClinic, setDeletingClinic] = useState<Clinic | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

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
    setFormIsActive(true);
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
    setFormIsActive(clinic.isActive);
    setFormError('');
    setIsModalOpen(true);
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
        isActive: formIsActive,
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

      setToastMessage(editingClinic ? 'Clinic updated successfully.' : 'Clinic added to dispatch presets.');
      setTimeout(() => setToastMessage(null), 4000);
      setIsModalOpen(false);
      await fetchClinics();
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

      setToastMessage('Clinic deleted successfully.');
      setTimeout(() => setToastMessage(null), 4000);
      setDeletingClinic(null);
      await fetchClinics();
    } catch (err: any) {
      alert(err.message || 'Failed to delete clinic');
    } finally {
      setDeleteSubmitting(false);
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
    () => clinics.reduce((acc, c) => acc + (c._count?.orders || 0), 0),
    [clinics]
  );

  return (
    <div className="space-y-6 animate-fadeIn pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-emerald-600 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2 animate-bounce">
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
                Manage certified veterinary centers, live Google Maps locations, and doctor presets for order dispatch.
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-soft">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Registered Clinics</span>
            <Building2 className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{clinics.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">Certified pet medical inspection facilities</div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-soft">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Active in Presets</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">{activeCount}</div>
          <div className="text-[11px] text-slate-400 mt-1">Available for instant order selection</div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-soft">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Orders Handled</span>
            <ClipboardList className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">{totalOrdersAssigned}</div>
          <div className="text-[11px] text-slate-400 mt-1">Total physical 10-point fitness checks</div>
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
          Showing <strong>{filteredClinics.length}</strong> of {clinics.length} clinics
        </div>
      </div>

      {/* Table of Clinics */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Clinic & Doctor</th>
                <th className="py-3.5 px-4">Address & Location</th>
                <th className="py-3.5 px-4">Certificate / VCI Reg</th>
                <th className="py-3.5 px-4">Contact Phone</th>
                <th className="py-3.5 px-4">Orders Checked</th>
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
                      {searchQuery ? 'Try clearing your search query' : 'Click "Add Veterinary Clinic" to create your first medical hub preset'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredClinics.map((clinic) => (
                  <tr key={clinic.id} className="hover:bg-slate-50/60 transition">
                    {/* Clinic Name & Doctor */}
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 leading-tight flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        <span>{clinic.name}</span>
                      </div>
                      {clinic.doctorName ? (
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <User className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{clinic.doctorName}</span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400 italic">Chief Doctor Pending</span>
                      )}
                    </td>

                    {/* Address & Live Location */}
                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="text-slate-700 font-medium text-[11px] line-clamp-2">
                        {clinic.address}
                      </div>
                      {clinic.googleMapsUrl ? (
                        <a
                          href={clinic.googleMapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline mt-1"
                        >
                          <MapPin className="w-3 h-3 text-blue-500" />
                          <span>Open Google Maps ↗</span>
                        </a>
                      ) : (
                        <span className="text-[10px] text-slate-400 italic">No Maps link</span>
                      )}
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

                    {/* Phone */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {clinic.phone ? (
                        <a
                          href={`tel:${clinic.phone}`}
                          className="font-mono text-slate-700 hover:text-blue-600 flex items-center gap-1 font-semibold"
                        >
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{clinic.phone}</span>
                        </a>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">—</span>
                      )}
                    </td>

                    {/* Orders Handled */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="font-bold text-slate-900 bg-teal-50 text-teal-800 border border-teal-200/60 px-2 py-0.5 rounded-full text-[11px]">
                        {clinic._count?.orders || 0} checks
                      </span>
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
                          onClick={() => openEditModal(clinic)}
                          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                          title="Edit Clinic Details"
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Clinic Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto overscroll-contain animate-fadeIn"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="card-clean max-w-lg w-full p-6 shadow-2xl space-y-4 rounded-3xl max-h-[90vh] overflow-y-auto overscroll-contain my-auto bg-white border border-slate-200 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {editingClinic ? 'Edit Veterinary Clinic' : 'Add New Veterinary Clinic'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Set up clinical presets for 1-click order assignment and Google Maps directions.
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

            <form onSubmit={handleSaveClinic} className="space-y-3.5 text-xs">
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

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Google Maps Live Location URL (Optional)
                </label>
                <input
                  type="url"
                  value={formMapsUrl}
                  onChange={(e) => setFormMapsUrl(e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Allows delivery agents to navigate directly to the clinic with 1 click.
                </p>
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

              <div className="flex items-center gap-2 pt-1">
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
                    <span>{editingClinic ? 'Update Clinic' : 'Create Clinic Preset'}</span>
                  )}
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
