'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  Truck,
  ShoppingBag,
  Store,
  Sparkles,
  Check,
  Mail,
  ArrowLeft,
} from 'lucide-react';
import Link from 'next/link';
import ChangePasswordModal from '@/components/ChangePasswordModal';
import { clearCachedSession, broadcastAuthChange } from '@/context/session-context';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [pendingTrackUrl, setPendingTrackUrl] = useState('');
  const [showPasswordResetModal, setShowPasswordResetModal] = useState(false);

  // 2-Factor Verification Challenge State
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<{
    challengeToken: string;
    maskedEmail: string;
    message?: string;
  } | null>(null);
  const [twoFactorOtp, setTwoFactorOtp] = useState('');

  const handleLogin = async (e?: React.FormEvent, customEmail?: string, customPass?: string) => {
    if (e) e.preventDefault();

    const emailInput = customEmail || email;
    const passInput = customPass || password;

    if (!emailInput.trim()) {
      setErrorMessage('Please enter your registered email address.');
      return;
    }
    if (!passInput) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setPendingTrackUrl('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput.trim(),
          password: passInput,
        }),
      });

      const data = await res.json();

      if (data.success && data.requiresTwoFactor) {
        setTwoFactorChallenge({
          challengeToken: data.challengeToken,
          maskedEmail: data.maskedEmail || emailInput.trim(),
          message: data.message,
        });
        setTwoFactorOtp('');
        return;
      }

      if (data.success) {
        clearCachedSession();
        broadcastAuthChange(data.user || null);
        // Full navigation ensures all React session contexts, headers, and cookies re-initialize cleanly
        window.location.href = data.redirectTo || '/admin';
      } else {
        setErrorMessage(data.error || 'Invalid email or password. Please try again.');
        if (data.onboardingStatus === 'PENDING' || data.onboardingStatus === 'REJECTED') {
          const targetEmail = data.email || emailInput.trim();
          setPendingTrackUrl(
            `/partner/onboard?email=${encodeURIComponent(targetEmail)}&tab=track`
          );
        }
      }
    } catch (err: any) {
      setErrorMessage('Failed to connect to authentication server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorChallenge) return;
    if (!twoFactorOtp.trim()) {
      setErrorMessage('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setPendingTrackUrl('');
    try {
      const res = await fetch('/api/auth/login/verify-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: twoFactorChallenge.challengeToken,
          otp: twoFactorOtp.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        clearCachedSession();
        broadcastAuthChange(data.user || null);
        window.location.href = data.redirectTo || '/admin';
      } else {
        setErrorMessage(data.error || 'Verification code invalid or expired.');
      }
    } catch {
      setErrorMessage('Network error during 2-Factor verification.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-50 flex flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 select-none">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center space-y-3">
        <Link href="/" className="inline-block group">
          <img
            src="/logo.png"
            alt="Furora"
            className="h-11 w-auto mx-auto object-contain transition-transform group-hover:scale-105"
          />
        </Link>
        <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Staff & Operations Portal
        </h2>
        <p className="text-xs text-slate-500">
          {twoFactorChallenge
            ? `2-Factor Verification active — enter the OTP code sent to ${twoFactorChallenge.maskedEmail}`
            : 'Sign in with your registered Email Address and encrypted Password.'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md space-y-6">
        <div className="card-clean p-6 sm:p-8 bg-white border border-slate-200/90 rounded-md space-y-5">
          {twoFactorChallenge ? (
            <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
              <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                  <ShieldCheck className="w-4 h-4" /> 2-Factor Email OTP Verification
                </div>
                <p>
                  {twoFactorChallenge.message ||
                    `Enter the 6-digit verification code sent to ${twoFactorChallenge.maskedEmail}.`}
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-md text-xs font-semibold">
                  {errorMessage}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  6-Digit Verification Code
                </label>
                <input
                  type="text"
                  value={twoFactorOtp}
                  onChange={(e) => {
                    setTwoFactorOtp(e.target.value.replace(/[^0-9]/g, ''));
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="123456"
                  maxLength={6}
                  required
                  autoFocus
                  className="w-full px-4 py-3 text-center text-lg font-mono font-bold tracking-[0.4em] bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-md transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? 'Verifying...' : 'Verify & Complete Sign In'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setTwoFactorChallenge(null);
                  setTwoFactorOtp('');
                  setErrorMessage('');
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Email &amp; Password
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
            {/* Login Email */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="e.g. breeder@furora.in"
                  autoComplete="email"
                  required
                  className="w-full pl-10 pr-4 py-2.5 text-xs bg-slate-50/60 border border-slate-200 rounded-md text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-900 focus:bg-white transition"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswordResetModal(true)}
                  className="text-[11px] font-bold text-amber-600 hover:text-amber-700 hover:underline transition cursor-pointer"
                >
                  Forgot or Change Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  required
                  className="w-full pl-10 pr-10 py-2.5 text-xs bg-slate-50/60 border border-slate-200 rounded-md text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-900 focus:bg-white transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Error Message */}
            {errorMessage && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold leading-relaxed space-y-2">
                <p>{errorMessage}</p>
                {pendingTrackUrl && (
                  <Link
                    href={pendingTrackUrl}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:text-amber-800 underline"
                  >
                    <span>Check Application Status</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                )}
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin"></div>
                  <span>Signing In...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {/* Quick 1-Click Access for Testing & Staff */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 text-center">
                1-Click Quick Access
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setEmail('breeder@furora.in');
                    setPassword('admin123');
                    handleLogin(undefined, 'breeder@furora.in', 'admin123');
                  }}
                  className="px-3 py-2 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md transition flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0"></span>
                  <span className="truncate">HQ Admin</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setEmail('vendor@furora.in');
                    setPassword('vendor123');
                    handleLogin(undefined, 'vendor@furora.in', 'vendor123');
                  }}
                  className="px-3 py-2 text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-md transition flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                  <span className="truncate">Breeder / Seller</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setEmail('sales@furora.in');
                    setPassword('sales123');
                    handleLogin(undefined, 'sales@furora.in', 'sales123');
                  }}
                  className="px-3 py-2 text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 rounded-md transition flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                  <span className="truncate">Sales Team</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setEmail('delivery@furora.in');
                    setPassword('delivery123');
                    handleLogin(undefined, 'delivery@furora.in', 'delivery123');
                  }}
                  className="px-3 py-2 text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-md transition flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
                  <span className="truncate">Delivery Agent</span>
                </button>
              </div>
            </div>
          </form>
          )}
        </div>

        {/* External / Public Links */}
        <div className="text-center space-y-2 text-xs text-slate-500">
          <p>
            Looking to track a companion pet order?{' '}
            <Link href="/track" className="font-bold text-slate-900 hover:underline">
              Live Pet Tracking &rarr;
            </Link>
          </p>
          <p>
            Are you a certified breeder kennel?{' '}
            <Link href="/partner/onboard" className="font-bold text-slate-900 hover:underline">
              Apply for Kennel Onboarding &rarr;
            </Link>
          </p>
        </div>
      </div>

      <ChangePasswordModal
        isOpen={showPasswordResetModal}
        onClose={() => setShowPasswordResetModal(false)}
        initialEmail={email.includes('@') ? email.trim() : ''}
      />
    </div>
  );
}
