'use client';

import React, { useEffect, useState } from 'react';
import { useSession } from '@/context/session-context';
import BreederCertRenewalModal from '@/components/vendor/BreederCertRenewalModal';
import {
  ShieldCheck,
  Key,
  Lock,
  Mail,
  User,
  Phone,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  FileText,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Settings as SettingsIcon,
  Award,
} from 'lucide-react';

interface AttachedStaffDoc {
  id?: string;
  name?: string;
  fileName?: string;
  category?: string;
  type?: string;
  url?: string;
  fileUrl?: string;
  uploadedAt?: string;
  createdAt?: string;
}

interface SettingsProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  address?: string | null;
  assignedHub?: string | null;
  twoFactorEnabled: boolean;
  kennelRegNumber?: string | null;
  onboardingStatus?: string | null;
  encryptionScheme?: string;
  parsedStaffDocs?: AttachedStaffDoc[];
  attachedDocuments?: AttachedStaffDoc[];
}

export default function AccountSettingsPage() {
  const { currentUser, refreshSession } = useSession();

  const [profile, setProfile] = useState<SettingsProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Profile Form State
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // 2FA Toggle State
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [toggling2FA, setToggling2FA] = useState(false);
  const [isCertModalOpen, setIsCertModalOpen] = useState(false);

  // Password Change Tabs: 'CURRENT_PW' | 'EMAIL_OTP'
  const [pwMode, setPwMode] = useState<'CURRENT_PW' | 'EMAIL_OTP'>('CURRENT_PW');

  // Mode 1: Direct Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);

  // Mode 2: Email OTP Password Change
  const [otpSent, setOtpSent] = useState(false);
  const [otpToken, setOtpToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpNewPassword, setOtpNewPassword] = useState('');
  const [otpConfirmPassword, setOtpConfirmPassword] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtpPw, setVerifyingOtpPw] = useState(false);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/auth/settings');
      const data = await res.json();
      if (data.success && data.data) {
        const p: SettingsProfile = data.data;
        setProfile(p);
        setNameInput(p.name || '');
        setPhoneInput(p.phone || '');
        setAddressInput(p.address || '');
        setTwoFactorEnabled(Boolean(p.twoFactorEnabled));
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const showToast = (type: 'success' | 'error', text: string) => {
    setStatusBanner({ type, text });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      showToast('error', 'Full name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nameInput.trim(),
          phone: phoneInput.trim(),
          address: addressInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast('error', data.error || 'Failed to save profile details.');
      } else {
        showToast('success', 'Profile details saved cleanly.');
        await loadSettings();
        await refreshSession();
      }
    } catch {
      showToast('error', 'Network error saving profile details.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggle2FA = async () => {
    const nextState = !twoFactorEnabled;
    setToggling2FA(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ twoFactorEnabled: nextState }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast('error', data.error || 'Failed to update 2-Factor Verification setting.');
      } else {
        setTwoFactorEnabled(nextState);
        showToast(
          'success',
          nextState
            ? '2-Factor Verification enabled! You will enter an Email OTP code on every login.'
            : '2-Factor Verification disabled for this account.'
        );
        await loadSettings();
        await refreshSession();
      }
    } catch {
      showToast('error', 'Network error updating 2FA setting.');
    } finally {
      setToggling2FA(false);
    }
  };

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let result = 'Fur!';
    for (let i = 0; i < 10; i++) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
    if (pwMode === 'CURRENT_PW') {
      setNewPassword(result);
      setConfirmPassword(result);
      setShowNewPw(true);
    } else {
      setOtpNewPassword(result);
      setOtpConfirmPassword(result);
      setShowNewPw(true);
    }
  };

  const handleDirectPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner(null);
    if (!currentPassword.trim()) {
      showToast('error', 'Enter your current password to verify.');
      return;
    }
    if (newPassword.trim().length < 6) {
      showToast('error', 'New password must be at least 6 characters.');
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      showToast('error', 'New password and confirmation do not match.');
      return;
    }

    setUpdatingPassword(true);
    try {
      const res = await fetch('/api/auth/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
          confirmPassword: confirmPassword.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast('error', data.error || 'Failed to update password.');
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        showToast('success', data.message || 'Password updated and encrypted cleanly!');
      }
    } catch {
      showToast('error', 'Network error updating password.');
    } finally {
      setUpdatingPassword(false);
    }
  };

  const handleSendPasswordOtp = async () => {
    const targetEmail = profile?.email || currentUser?.email;
    if (!targetEmail) {
      showToast('error', 'Account email not found.');
      return;
    }
    setSendingOtp(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth/password/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast('error', data.error || 'Could not send OTP email.');
      } else {
        setOtpSent(true);
        setOtpToken(data.otpToken || '');
        showToast('success', `Verification code sent to ${targetEmail}.`);
      }
    } catch {
      showToast('error', 'Network error sending verification OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleOtpPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = profile?.email || currentUser?.email;
    if (!targetEmail || !otpToken) {
      showToast('error', 'Request an OTP code first.');
      return;
    }
    if (!otpCode.trim()) {
      showToast('error', 'Enter the 6-digit OTP code from your email.');
      return;
    }
    if (otpNewPassword.trim().length < 6) {
      showToast('error', 'New password must be at least 6 characters.');
      return;
    }
    if (otpNewPassword.trim() !== otpConfirmPassword.trim()) {
      showToast('error', 'Passwords do not match.');
      return;
    }

    setVerifyingOtpPw(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth/password/change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: targetEmail,
          otp: otpCode.trim(),
          otpToken,
          newPassword: otpNewPassword.trim(),
          confirmPassword: otpConfirmPassword.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast('error', data.error || 'OTP verification failed.');
      } else {
        setOtpSent(false);
        setOtpToken('');
        setOtpCode('');
        setOtpNewPassword('');
        setOtpConfirmPassword('');
        showToast('success', data.message || 'Password changed and encrypted via Email OTP!');
      }
    } catch {
      showToast('error', 'Network error changing password.');
    } finally {
      setVerifyingOtpPw(false);
    }
  };

  // Merge parsedStaffDocs + Document audit rows (deduplicated by URL)
  const combinedDocs: Array<{ title: string; category: string; url: string; date?: string }> = [];
  const seenUrls = new Set<string>();
  for (const d of profile?.parsedStaffDocs || []) {
    const u = d.url || d.fileUrl || '';
    if (u && !seenUrls.has(u)) {
      seenUrls.add(u);
      combinedDocs.push({
        title: d.name || d.fileName || 'Staff Document',
        category: d.category || d.type || 'Staff Compliance',
        url: u,
        date: d.uploadedAt || d.createdAt,
      });
    }
  }
  for (const d of profile?.attachedDocuments || []) {
    const u = d.fileUrl || d.url || '';
    if (u && !seenUrls.has(u)) {
      seenUrls.add(u);
      combinedDocs.push({
        title: d.fileName || d.name || 'Account Document',
        category: d.type || d.category || 'Compliance Record',
        url: u,
        date: d.createdAt || d.uploadedAt,
      });
    }
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-6 text-white shadow-lg border border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-bold border border-white/10">
            <SettingsIcon className="w-3.5 h-3.5" />
            <span>ACCOUNT SECURITY &amp; SETTINGS</span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            {profile?.name || currentUser?.name || 'My Account'} — Settings
          </h1>
          <p className="text-xs text-slate-300 flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              Login Email: <strong className="text-white font-mono">{profile?.email || currentUser?.email}</strong>
            </span>
            <span className="text-slate-500">•</span>
            <span className="px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-200 font-bold uppercase text-[10px]">
              {(profile?.role || currentUser?.role || 'USER').replace('_', ' ')}
            </span>
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
              twoFactorEnabled
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-slate-700/60 text-slate-300 border-slate-600'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>2-Factor Verification: {twoFactorEnabled ? 'ACTIVE' : 'OFF'}</span>
          </div>
          <span className="text-[11px] text-emerald-300/90 flex items-center gap-1">
            <Lock className="w-3 h-3" /> Salted Scrypt + AES-256-GCM Protected
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusBanner && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 text-sm font-medium ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {statusBanner.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">{statusBanner.text}</div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 flex items-center justify-center gap-3 text-slate-500 text-sm">
          <RefreshCw className="w-4 h-4 animate-spin" /> Loading encrypted account settings...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Card 1: Change / Update Password */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Key className="w-5 h-5 text-amber-600" /> Update Login Password
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Your password is encrypted with a per-account cryptographic salt (scrypt). Never stored in plaintext.
                </p>
              </div>
              <button
                type="button"
                onClick={generateStrongPassword}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" /> Suggest Strong
              </button>
            </div>

            {/* Method Switch Tabs */}
            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPwMode('CURRENT_PW')}
                className={`py-2 px-3 rounded-lg transition cursor-pointer ${
                  pwMode === 'CURRENT_PW'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Current Password
              </button>
              <button
                type="button"
                onClick={() => setPwMode('EMAIL_OTP')}
                className={`py-2 px-3 rounded-lg transition cursor-pointer ${
                  pwMode === 'EMAIL_OTP'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Via Email OTP
              </button>
            </div>

            {pwMode === 'CURRENT_PW' ? (
              <form onSubmit={handleDirectPasswordChange} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter your existing password"
                      required
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw(!showCurrentPw)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    New Encrypted Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      required
                      minLength={6}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw(!showNewPw)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    required
                    minLength={6}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={updatingPassword}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  {updatingPassword ? 'Encrypting & Updating...' : 'Update Password'}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div className="text-xs">
                    <div className="font-bold text-slate-800">Registered Email</div>
                    <div className="font-mono text-slate-600">{profile?.email || currentUser?.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSendPasswordOtp}
                    disabled={sendingOtp}
                    className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                  >
                    {sendingOtp ? 'Sending...' : otpSent ? 'Resend OTP' : 'Send OTP Code'}
                  </button>
                </div>

                {otpSent && (
                  <form onSubmit={handleOtpPasswordChange} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        6-Digit Email OTP
                      </label>
                      <input
                        type="text"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="Enter 6-digit code"
                        maxLength={6}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        New Encrypted Password
                      </label>
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        value={otpNewPassword}
                        onChange={(e) => setOtpNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        required
                        minLength={6}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Confirm New Password
                      </label>
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        value={otpConfirmPassword}
                        onChange={(e) => setOtpConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        required
                        minLength={6}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={verifyingOtpPw}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
                    >
                      {verifyingOtpPw ? 'Verifying & Saving...' : 'Verify OTP & Update Password'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Card 2: 2-Factor Verification + Security Architecture */}
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-600" /> 2-Factor Verification (Email OTP)
                  </h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Add a second layer of protection. When turned on, logging in requires both your{' '}
                    <strong>Email + Password</strong> and a fresh 6-digit single-use verification code emailed to{' '}
                    <span className="font-mono text-slate-700">{profile?.email || currentUser?.email}</span>.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleToggle2FA}
                  disabled={toggling2FA}
                  aria-label="Toggle 2-Factor Verification"
                  className={`relative inline-flex h-7 w-13 shrink-0 items-center rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 ${
                    twoFactorEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition ${
                      twoFactorEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`p-3.5 rounded-xl border text-xs ${
                  twoFactorEnabled
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {twoFactorEnabled ? (
                  <p className="font-semibold">
                    ✓ Active: Every sign-in on your account is protected by encrypted AES-256-GCM Email OTP 2-Factor Verification.
                  </p>
                ) : (
                  <p>
                    Optional protection is currently OFF. Toggle the switch above anytime to require Email OTP verification when signing in.
                  </p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-slate-900 text-slate-200 text-[11px] space-y-1">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Encryption Posture
                </div>
                <p className="text-slate-300">
                  {profile?.encryptionScheme ||
                    'Salted Scrypt Password Hash + AES-256-GCM 2FA Vault + HMAC-SHA256 Session'}
                </p>
              </div>
            </div>

            {/* Card 3: Contact Details */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <User className="w-4 h-4 text-blue-600" /> Account Details
              </h2>
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Login Email (Primary Account ID)
                  </label>
                  <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono text-slate-600 flex items-center justify-between">
                    <span>{profile?.email || currentUser?.email}</span>
                    <span className="text-[10px] font-sans font-bold uppercase text-slate-400">Verified</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Display Name</label>
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      required
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-400" /> Phone Number
                    </label>
                    <input
                      type="text"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+91 ..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-slate-400" /> Address / Station Location
                  </label>
                  <input
                    type="text"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                    placeholder="Operational address"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="py-2 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  {savingProfile ? 'Saving...' : 'Save Account Details'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Admin-Uploaded Documents Card (Visible whenever Admin uploaded documents on this account) */}
      {!loading && combinedDocs.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600" /> Account Compliance &amp; HR Documents ({combinedDocs.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Verification, ID, or onboarding documents filed on your account by Administration.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {combinedDocs.map((doc, idx) => (
              <a
                key={`${doc.url}-${idx}`}
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition group"
              >
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-bold text-slate-800 truncate group-hover:text-indigo-700">
                    {doc.title}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide mt-0.5">
                    {doc.category}
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Breeder / Seller Certificates & Expiry Renewal Section */}
      {!loading && (profile?.role === 'VENDOR' || currentUser?.role === 'VENDOR') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-600" /> Breeder / Seller Compliance Certificates &amp; Renewals
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload renewed AWBI, KCI, or Trade License documents and expiry dates to keep your facility active.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCertModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Update / Renew Certificates
            </button>
          </div>

          {currentUser?.breederCompliance?.hasExpiredCert && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
              Expired Certificate Detected — Update your renewed certificate now so you can accept orders again.
            </div>
          )}
        </div>
      )}

      {isCertModalOpen && (
        <BreederCertRenewalModal
          blocking={false}
          onClose={() => setIsCertModalOpen(false)}
          onSuccess={() => loadSettings()}
        />
      )}
    </div>
  );
}
