'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Store,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Upload,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Phone,
  Mail,
  MapPin,
  Building,
  Heart,
  Truck,
  DollarSign,
  Search,
  ExternalLink,
  ChevronRight,
  Info,
  Check,
  Layers,
  FileCheck,
  UserCheck,
  Lock,
  ChevronDown,
  HelpCircle,
  Award,
  RotateCw,
  KeyRound,
  Eye,
  EyeOff,
  Trash2,
  Calendar,
  Plus,
} from 'lucide-react';
import FileUploadField from '@/components/FileUploadField';
import {
  sanitizeAccountNumberInput,
  normalizeIfsc,
  getAccountNumberValidationError,
  getIfscValidationError,
  isValidAccountNumber,
  isValidIfsc,
} from '@/lib/bank-validation';

export default function PartnerOnboardPage() {
  // Page Mode: 'LANDING' (default) or 'WIZARD' (filling onboarding details) or 'TRACK'
  const [resumeBanner, setResumeBanner] = useState<string>('');
  const [pageMode, setPageMode] = useState<'LANDING' | 'WIZARD' | 'TRACK'>('LANDING');

  // Quick Register Form State (Landing Page)
  const [regForm, setRegForm] = useState({
    kennelName: '',
    contactName: '',
    password: '',
    confirmPassword: '',
    email: '',
    phone: '',
    city: '',
    address: '',
    mapUrl: '',
    hasSecondaryLocation: false,
    secondaryAddress: '',
    secondaryMapUrl: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState('');

  // Captcha & Email OTP State
  const [captchaSvg, setCaptchaSvg] = useState<string>('');
  const [captchaToken, setCaptchaToken] = useState<string>('');
  const [captchaInput, setCaptchaInput] = useState<string>('');
  const [captchaLoading, setCaptchaLoading] = useState<boolean>(false);

  const [otpSent, setOtpSent] = useState<boolean>(false);
  const [otpCode, setOtpCode] = useState<string>('');
  const [otpToken, setOtpToken] = useState<string>('');
  const [otpLoading, setOtpLoading] = useState<boolean>(false);
  const [otpResendCountdown, setOtpResendCountdown] = useState<number>(0);
  const [otpSuccessMessage, setOtpSuccessMessage] = useState<string>('');

  // Active Registered Vendor Session State
  const [registeredVendor, setRegisteredVendor] = useState<any | null>(null);

  // Wizard Step State (1: Documents, 2: Bank Settlement, 3: Review & Submit, 4: Success)
  const [wizardStep, setWizardStep] = useState<number>(1);

  // Compliance Documents & Bank Form State
  const [formData, setFormData] = useState({
    kennelRegNumber: '',
    kennelRegExpiry: '',
    tradeLicenseNumber: '',
    tradeLicenseExpiry: '',
    kennelRegDoc: '',
    govIdDoc: '',
    tradeLicenseDoc: '',
    vetAffiliationDoc: '',
    otherDocs: [] as Array<{ name: string; url: string; uploadedAt: string }>,
    bankDetailsDoc: '',
    bankAccountName: '',
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifscCode: '',
    ethicalDeclaration: false,
    address: '',
    mapUrl: '',
    hasSecondaryLocation: false,
    secondaryAddress: '',
    secondaryMapUrl: '',
  });

  // State for adding optional other docs
  const [newDocName, setNewDocName] = useState('');
  const [newDocUrl, setNewDocUrl] = useState('');

  const [wizardSubmitting, setWizardSubmitting] = useState(false);
  const [wizardError, setWizardError] = useState('');
  const [draftSaveState, setDraftSaveState] = useState<'IDLE' | 'SAVING' | 'SAVED' | 'ERROR'>('IDLE');
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');
  const [draftSaveError, setDraftSaveError] = useState<string>('');
  const [ifscLookupState, setIfscLookupState] = useState<'IDLE' | 'LOADING' | 'VERIFIED' | 'NOT_FOUND' | 'UNAVAILABLE'>('IDLE');
  const [ifscBranchInfo, setIfscBranchInfo] = useState<{ bank: string; branch: string; city: string; state: string } | null>(null);
  const [ifscLookupError, setIfscLookupError] = useState<string>('');
  const hydratedIfscRef = useRef<string>('');

  const formDataRef = useRef(formData);
  formDataRef.current = formData;
  const lastSavedPayloadRef = useRef<string>('');

  // Live IFSC directory lookup when a valid 11-character IFSC code is entered
  useEffect(() => {
    const cleanIfsc = normalizeIfsc(formData.ifscCode);
    if (!isValidIfsc(cleanIfsc)) {
      setIfscLookupState('IDLE');
      setIfscBranchInfo(null);
      setIfscLookupError('');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIfscLookupState('LOADING');
      setIfscLookupError('');
      try {
        const res = await fetch(`/api/bank/verify-ifsc?ifsc=${encodeURIComponent(cleanIfsc)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (res.ok && data.success && data.data) {
          setIfscLookupState('VERIFIED');
          setIfscBranchInfo({
            bank: data.data.bank,
            branch: data.data.branch,
            city: data.data.city,
            state: data.data.state,
          });
          // Auto-fill official bank name when blank or when user entered a new IFSC
          if (!formDataRef.current.bankName.trim() || hydratedIfscRef.current !== cleanIfsc) {
            hydratedIfscRef.current = cleanIfsc;
            const next = { ...formDataRef.current, bankName: data.data.bank };
            formDataRef.current = next;
            setFormData(next);
          }
        } else if (res.status === 404) {
          setIfscLookupState('NOT_FOUND');
          setIfscBranchInfo(null);
          setIfscLookupError(data.error || 'IFSC code was not found in the banking directory.');
        } else {
          setIfscLookupState('UNAVAILABLE');
          setIfscBranchInfo(null);
          setIfscLookupError(data.error || 'Live IFSC lookup temporarily unavailable.');
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setIfscLookupState('UNAVAILABLE');
        setIfscBranchInfo(null);
        setIfscLookupError('Could not reach IFSC directory check. Format is valid — please double-check against your cheque.');
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [formData.ifscCode]);

  // Status Lookup State (Track tab / modal)
  const [trackEmail, setTrackEmail] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResult, setTrackResult] = useState<any | null>(null);

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  // Check URL query parameters for pre-fill / direct status check
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const emailParam = params.get('email');
      const tabParam = params.get('tab');
      const resumeParam = params.get('resume');
      if (emailParam) {
        setTrackEmail(emailParam);
        setRegForm((prev) => ({ ...prev, email: prev.email || emailParam }));
        if (tabParam === 'track') {
          setPageMode('TRACK');
        }
        handleLookupStatus(emailParam, resumeParam === 'true');
      }
    }
  }, []);

  // Fetch security captcha on component mount
  const fetchCaptcha = async () => {
    setCaptchaLoading(true);
    try {
      const res = await fetch('/api/auth/captcha');
      const data = await res.json();
      if (data.success) {
        setCaptchaSvg(data.svg);
        setCaptchaToken(data.token);
        setCaptchaInput('');
      }
    } catch (err) {
      console.error('Failed to load captcha:', err);
    } finally {
      setCaptchaLoading(false);
    }
  };

  useEffect(() => {
    fetchCaptcha();
  }, []);

  // OTP Resend Countdown Timer
  useEffect(() => {
    if (otpResendCountdown > 0) {
      const timer = setTimeout(() => setOtpResendCountdown((c) => c - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [otpResendCountdown]);

  // 1. Initial Step: Send Email OTP (Validates inputs & Captcha)
  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setRegError('');

    if (!resumeBanner && !regForm.kennelName.trim()) {
      setRegError('Please enter your Kennel / Facility name');
      return;
    }
    if (!resumeBanner && (!regForm.phone.trim() || regForm.phone.trim().length < 10)) {
      setRegError('Please enter a valid 10-digit mobile number');
      return;
    }
    if (resumeBanner && regForm.phone.trim() && regForm.phone.trim().length < 10) {
      setRegError('Mobile number must be at least 10 digits if entered');
      return;
    }
    if (!regForm.email.trim() || !regForm.email.includes('@')) {
      setRegError('Please enter a valid contact email address');
      return;
    }
    if (!resumeBanner && !regForm.city.trim()) {
      setRegError('Please enter your Kennel city/location');
      return;
    }
    if (!registeredVendor) {
      if (regForm.password && regForm.password.length < 6) {
        setRegError('Password must be at least 6 characters');
        return;
      }
      if (regForm.password && regForm.password !== regForm.confirmPassword) {
        setRegError('Passwords do not match. Please verify your password.');
        return;
      }
      if (!captchaInput.trim()) {
        setRegError('Please enter the security verification captcha code');
        return;
      }
    }

    setRegLoading(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regForm.email.trim(),
          phone: regForm.phone.trim(),
          kennelName: regForm.kennelName.trim(),
          captchaToken,
          captchaInput: captchaInput.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fetchCaptcha();
        throw new Error(data.error || 'Failed to send verification code');
      }

      setOtpToken(data.otpToken);
      setOtpSent(true);
      setOtpCode('');
      setOtpResendCountdown(30);
      setOtpSuccessMessage(data.message || `Code dispatched to ${regForm.email.trim()}`);
    } catch (err: any) {
      setRegError(err.message);
    } finally {
      setRegLoading(false);
    }
  };

  // 1.5 Quick Update Basic Details if returning from Wizard
  const handleUpdateBasicDetails = (e: React.FormEvent) => {
    e.preventDefault();
    const rawKennel = regForm.kennelName.trim();
    const contact = regForm.contactName.trim();
    const fullName = contact && !rawKennel.includes(`(${contact})`)
      ? `${rawKennel} (${contact})`
      : rawKennel;
    const formattedAddress = regForm.address.trim()
      ? (regForm.city.trim() && !regForm.address.trim().toLowerCase().includes(regForm.city.trim().toLowerCase())
          ? `${regForm.address.trim()}, ${regForm.city.trim()}`
          : regForm.address.trim())
      : regForm.city.trim();

    const updatedBasic = {
      name: fullName,
      contactPerson: contact,
      phone: regForm.phone.trim(),
      address: formattedAddress,
      mapUrl: regForm.mapUrl.trim(),
      secondaryAddress: regForm.hasSecondaryLocation ? regForm.secondaryAddress.trim() : '',
      secondaryMapUrl: regForm.hasSecondaryLocation ? regForm.secondaryMapUrl.trim() : '',
    };

    setRegisteredVendor((prev: any) => ({
      ...prev,
      ...updatedBasic,
    }));
    const mergedForm = {
      ...formDataRef.current,
      address: formattedAddress || formDataRef.current.address,
      mapUrl: regForm.mapUrl.trim() || formDataRef.current.mapUrl,
    };
    formDataRef.current = mergedForm;
    setFormData(mergedForm);
    void saveDraftToServer(mergedForm, updatedBasic);
    setPageMode('WIZARD');
  };

  // 2. Final Step: Confirm OTP & Transition directly to Wizard
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');

    if (!otpCode.trim() || otpCode.trim().length !== 6) {
      setRegError('Please enter the 6-digit verification code sent to your email');
      return;
    }

    setOtpLoading(true);
    try {
      const rawKennel = regForm.kennelName.trim();
      const contact = regForm.contactName.trim();
      const fullName = contact && !rawKennel.includes(`(${contact})`)
        ? `${rawKennel} (${contact})`
        : rawKennel;
      const formattedAddress = regForm.address.trim()
        ? (regForm.city.trim() && !regForm.address.trim().toLowerCase().includes(regForm.city.trim().toLowerCase())
            ? `${regForm.address.trim()}, ${regForm.city.trim()}`
            : regForm.address.trim())
        : regForm.city.trim();

      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regForm.email.trim(),
          otp: otpCode.trim(),
          otpToken,
          registrationData: {
            kennelName: regForm.kennelName.trim(),
            contactName: regForm.contactName.trim(),
            name: fullName,
            phone: regForm.phone.trim(),
            city: regForm.city.trim(),
            address: formattedAddress,
            password: regForm.password ? regForm.password.trim() : undefined,
            mapUrl: regForm.mapUrl.trim(),
            secondaryAddress: regForm.hasSecondaryLocation ? regForm.secondaryAddress.trim() : '',
            secondaryMapUrl: regForm.hasSecondaryLocation ? regForm.secondaryMapUrl.trim() : '',
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Verification failed. Please check the code or resend.');
      }

      setRegisteredVendor(data.data);
      setTrackResult(data.data);

      if (data.data) {
        let parsedOtherDocs = [];
        try {
          if (data.data.otherDocs) {
            parsedOtherDocs = typeof data.data.otherDocs === 'string' ? JSON.parse(data.data.otherDocs) : data.data.otherDocs;
          }
        } catch {
          parsedOtherDocs = [];
        }

        const hydratedForm = {
          ...formDataRef.current,
          kennelRegNumber: data.data.kennelRegNumber || '',
          kennelRegExpiry: data.data.kennelRegExpiry ? new Date(data.data.kennelRegExpiry).toISOString().split('T')[0] : '',
          tradeLicenseNumber: data.data.tradeLicenseNumber || '',
          tradeLicenseExpiry: data.data.tradeLicenseExpiry ? new Date(data.data.tradeLicenseExpiry).toISOString().split('T')[0] : '',
          kennelRegDoc: data.data.kennelRegDoc || '',
          govIdDoc: data.data.govIdDoc || '',
          tradeLicenseDoc: data.data.tradeLicenseDoc || '',
          vetAffiliationDoc: data.data.vetAffiliationDoc || '',
          otherDocs: Array.isArray(parsedOtherDocs) ? parsedOtherDocs : [],
          bankDetailsDoc: data.data.bankDetailsDoc || '',
          bankAccountName: data.data.bankAccountName || formDataRef.current.bankAccountName || '',
          bankName: data.data.bankName || formDataRef.current.bankName || '',
          accountNumber: data.data.bankAccountNumber || formDataRef.current.accountNumber || '',
          confirmAccountNumber: data.data.bankAccountNumber || formDataRef.current.confirmAccountNumber || '',
          ifscCode: normalizeIfsc(data.data.bankIfsc || formDataRef.current.ifscCode || ''),
          address: data.data.address || formDataRef.current.address || '',
          mapUrl: data.data.mapUrl || formDataRef.current.mapUrl || '',
          hasSecondaryLocation: Boolean(data.data.secondaryAddress || data.data.secondaryMapUrl),
          secondaryAddress: data.data.secondaryAddress || '',
          secondaryMapUrl: data.data.secondaryMapUrl || '',
        };
        hydratedIfscRef.current = hydratedForm.ifscCode;
        formDataRef.current = hydratedForm;
        setFormData(hydratedForm);
      }

      // Transition smoothly from landing page into the details wizard!
      setPageMode('WIZARD');
      setWizardStep(1);
      setResumeBanner('');
    } catch (err: any) {
      setRegError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  // 2. Lookup Existing Application (Resume / Track)
  const handleLookupStatus = async (emailToSearch?: string, forceWizard: boolean = false) => {
    const email = emailToSearch || trackEmail;
    if (!email || !email.trim()) {
      setTrackError('Please enter your registered mobile or email');
      return;
    }

    setTrackingLoading(true);
    setTrackError('');
    try {
      const res = await fetch(`/api/vendor-onboarding?email=${encodeURIComponent(email.trim())}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No partner application found for this email');

      setTrackResult(data.data);

      // Only cache active onboarding vendor session & prefill editable documents/bank fields when authenticated (phone present);
      // privacy-redacted unauthenticated TRACK lookups must stay in TRACK/OTP flow without populating Landing shortcut.
      if (data.data.phone) {
        setRegisteredVendor(data.data);

        let parsedOtherDocs = [];
        try {
          if (data.data.otherDocs) {
            parsedOtherDocs = typeof data.data.otherDocs === 'string' ? JSON.parse(data.data.otherDocs) : data.data.otherDocs;
          }
        } catch {
          parsedOtherDocs = [];
        }

        // Pre-fill form state
        const hydratedForm = {
          ...formDataRef.current,
          kennelRegNumber: data.data.kennelRegNumber || '',
          kennelRegExpiry: data.data.kennelRegExpiry ? new Date(data.data.kennelRegExpiry).toISOString().split('T')[0] : '',
          tradeLicenseNumber: data.data.tradeLicenseNumber || '',
          tradeLicenseExpiry: data.data.tradeLicenseExpiry ? new Date(data.data.tradeLicenseExpiry).toISOString().split('T')[0] : '',
          kennelRegDoc: data.data.kennelRegDoc || '',
          govIdDoc: data.data.govIdDoc || '',
          tradeLicenseDoc: data.data.tradeLicenseDoc || '',
          vetAffiliationDoc: data.data.vetAffiliationDoc || '',
          otherDocs: Array.isArray(parsedOtherDocs) ? parsedOtherDocs : [],
          bankDetailsDoc: data.data.bankDetailsDoc || '',
          bankAccountName: data.data.bankAccountName || data.data.name || '',
          bankName: data.data.bankName || '',
          accountNumber: data.data.bankAccountNumber || '',
          confirmAccountNumber: data.data.bankAccountNumber || '',
          ifscCode: normalizeIfsc(data.data.bankIfsc || ''),
          ethicalDeclaration: true,
          address: data.data.address || '',
          mapUrl: data.data.mapUrl || '',
          hasSecondaryLocation: Boolean(data.data.secondaryAddress || data.data.secondaryMapUrl),
          secondaryAddress: data.data.secondaryAddress || '',
          secondaryMapUrl: data.data.secondaryMapUrl || '',
        };
        hydratedIfscRef.current = hydratedForm.ifscCode;
        formDataRef.current = hydratedForm;
        setFormData(hydratedForm);
        setRegForm((prev) => ({
          ...prev,
          kennelName: data.data.name || prev.kennelName,
          email: data.data.email || prev.email,
          phone: data.data.phone || prev.phone,
          address: data.data.address || prev.address,
          mapUrl: data.data.mapUrl || prev.mapUrl,
          hasSecondaryLocation: Boolean(data.data.secondaryAddress || data.data.secondaryMapUrl),
          secondaryAddress: data.data.secondaryAddress || prev.secondaryAddress,
          secondaryMapUrl: data.data.secondaryMapUrl || prev.secondaryMapUrl,
        }));
      } else {
        setRegisteredVendor(null);
      }

      // Only jump straight into WIZARD if full authenticated profile (with phone) was returned;
      // otherwise show TRACK mode with OTP / Sign-In prompt so privacy-redacted GETs don't submit blank fields.
      if (data.data.phone && (forceWizard || data.data.onboardingStatus === 'CHANGES_REQUESTED' || data.data.onboardingStatus === 'DRAFT')) {
        setPageMode('WIZARD');
        setWizardStep(1);
      } else {
        setPageMode('TRACK');
      }
    } catch (err: any) {
      setTrackError(err.message);
      setTrackResult(null);
    } finally {
      setTrackingLoading(false);
    }
  };

  // Check admin notes to flag specific documents
  const getDocCompliance = (docKey: string) => {
    if (trackResult?.onboardingStatus !== 'CHANGES_REQUESTED') {
      return { status: 'NONE' as const, feedback: '' };
    }
    const notes = trackResult?.onboardingNotes || '';
    if (!notes) return { status: 'NONE' as const, feedback: '' };

    const keywords: { [k: string]: string[] } = {
      kennelRegDoc: ['awbi', 'registration certificate', 'kennelregdoc'],
      govIdDoc: ['govt id', 'aadhaar', 'pan', 'identity proof', 'goviddoc'],
      tradeLicenseDoc: ['trade license', 'municipal', 'pet shop', 'tradelicensedoc'],
      vetAffiliationDoc: ['vet', 'veterinary', 'healthcare mou', 'clinic', 'vetaffiliationdoc'],
      bankDetailsDoc: ['bank', 'cheque', 'passbook', 'ifsc', 'account', 'bankdetailsdoc'],
    };

    const list = keywords[docKey] || [];
    const lowerNotes = notes.toLowerCase();
    const isFlagged = list.some((term) => lowerNotes.includes(term.toLowerCase()));

    if (isFlagged) {
      const lines = notes.split('\n');
      const matchedLine = lines.find((line: string) =>
        list.some((term) => line.toLowerCase().includes(term.toLowerCase()))
      );
      const feedback = matchedLine ? matchedLine.replace(/^[•\-\*]\s*/, '').trim() : notes;
      return { status: 'NEEDS_UPDATE' as const, feedback };
    }

    return { status: 'APPROVED' as const, feedback: '' };
  };

  // Wizard Step Validations
  const validateStep1 = () => {
    if (!formData.kennelRegNumber.trim()) return 'AWBI registration number is required';
    if (!formData.kennelRegExpiry) return 'AWBI registration expiry date is required';
    if (!formData.kennelRegDoc) return 'Please upload your AWBI Registration Certificate';
    if (!formData.govIdDoc) return 'Please upload your Breeder Government Photo ID';
    if (!formData.tradeLicenseDoc) return 'Please upload your Municipal / AWBI Pet Shop Trade License';
    return null;
  };

  const validateStep2 = () => {
    const isResumingWithSavedProof = Boolean(registeredVendor?.bankDetailsDoc && formData.bankDetailsDoc === registeredVendor.bankDetailsDoc);
    const hasAccount = Boolean(formData.accountNumber.trim());
    const hasIfsc = Boolean(formData.ifscCode.trim());

    if (!isResumingWithSavedProof) {
      if (!formData.bankAccountName.trim()) return 'Please enter the Account Holder / Beneficiary Name';
      if (!formData.bankName.trim()) return 'Please enter the Bank Name';
      if (!hasAccount) return 'Please enter your Bank Account Number';
      if (!hasIfsc) return 'Please enter your Bank IFSC Code';
    }

    if (hasAccount || !isResumingWithSavedProof) {
      const accErr = getAccountNumberValidationError(formData.accountNumber);
      if (accErr) return accErr;
      const cleanAcc = sanitizeAccountNumberInput(formData.accountNumber);
      const cleanConfirm = sanitizeAccountNumberInput(formData.confirmAccountNumber);
      if (!cleanConfirm) return 'Please re-enter your Bank Account Number to confirm.';
      if (cleanAcc !== cleanConfirm) {
        return 'Bank Account Numbers do not match. Please double-check every digit.';
      }
    }

    if (hasIfsc || !isResumingWithSavedProof) {
      const ifscErr = getIfscValidationError(formData.ifscCode);
      if (ifscErr) return ifscErr;
      if (ifscLookupState === 'NOT_FOUND') {
        return ifscLookupError || 'IFSC code was not found in the banking directory. Please verify against your cheque or passbook.';
      }
    }

    if (!formData.bankDetailsDoc) return 'Please upload Bank Account Proof (Canceled Cheque / Passbook)';
    return null;
  };

  const saveDraftToServer = async (
    snapshot = formDataRef.current,
    basicOverrides?: {
      name?: string;
      phone?: string;
      address?: string;
      mapUrl?: string;
      secondaryAddress?: string;
      secondaryMapUrl?: string;
    },
    force = false
  ): Promise<boolean> => {
    const targetEmail = (registeredVendor?.email || regForm.email || '').trim();
    if (!targetEmail) return false;

    const payloadObj = {
      action: 'SAVE_DRAFT',
      email: targetEmail,
      name: basicOverrides?.name || registeredVendor?.name || regForm.kennelName,
      phone: basicOverrides?.phone || registeredVendor?.phone || regForm.phone,
      address: basicOverrides?.address ?? snapshot.address ?? registeredVendor?.address ?? regForm.city,
      mapUrl: basicOverrides?.mapUrl ?? snapshot.mapUrl ?? registeredVendor?.mapUrl ?? '',
      secondaryAddress:
        basicOverrides?.secondaryAddress ??
        (snapshot.hasSecondaryLocation ? snapshot.secondaryAddress : ''),
      secondaryMapUrl:
        basicOverrides?.secondaryMapUrl ??
        (snapshot.hasSecondaryLocation ? snapshot.secondaryMapUrl : ''),
      kennelRegNumber: snapshot.kennelRegNumber,
      kennelRegExpiry: snapshot.kennelRegExpiry || null,
      tradeLicenseNumber: snapshot.tradeLicenseNumber || null,
      tradeLicenseExpiry: snapshot.tradeLicenseExpiry || null,
      kennelRegDoc: snapshot.kennelRegDoc,
      govIdDoc: snapshot.govIdDoc,
      tradeLicenseDoc: snapshot.tradeLicenseDoc,
      vetAffiliationDoc: snapshot.vetAffiliationDoc || null,
      otherDocs: snapshot.otherDocs,
      bankDetailsDoc: snapshot.bankDetailsDoc,
      bankAccountName: snapshot.bankAccountName,
      bankAccountNumber: snapshot.accountNumber,
      bankIfsc: snapshot.ifscCode,
      bankName: snapshot.bankName,
    };
    const serialized = JSON.stringify(payloadObj);
    if (!force && !basicOverrides && serialized === lastSavedPayloadRef.current) {
      return true;
    }

    setDraftSaveState('SAVING');
    setDraftSaveError('');
    try {
      const res = await fetch('/api/vendor-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not auto-save onboarding draft.');
      }
      lastSavedPayloadRef.current = serialized;
      if (data.data) {
        setRegisteredVendor(data.data);
        setTrackResult(data.data);
      }
      setDraftSaveState('SAVED');
      setDraftSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      return true;
    } catch (err: any) {
      setDraftSaveState('ERROR');
      setDraftSaveError(err?.message || 'Could not save draft progress.');
      return false;
    }
  };

  const updateFormFields = (
    patchOrUpdater: Partial<typeof formData> | ((prev: typeof formData) => typeof formData),
    options?: { save?: boolean }
  ) => {
    const next =
      typeof patchOrUpdater === 'function'
        ? patchOrUpdater(formDataRef.current)
        : { ...formDataRef.current, ...patchOrUpdater };
    formDataRef.current = next;
    setFormData(next);
    if (options?.save) {
      void saveDraftToServer(next);
    }
  };

  const nextWizardStep = () => {
    setWizardError('');
    if (wizardStep === 1) {
      const err = validateStep1();
      if (err) {
        setWizardError(err);
        return;
      }
      void saveDraftToServer(formDataRef.current);
      setWizardStep(2);
    } else if (wizardStep === 2) {
      const err = validateStep2();
      if (err) {
        setWizardError(err);
        return;
      }
      void saveDraftToServer(formDataRef.current);
      setWizardStep(3);
    }
  };

  const prevWizardStep = () => {
    setWizardError('');
    if (wizardStep > 1) {
      void saveDraftToServer(formDataRef.current);
      setWizardStep(wizardStep - 1);
    }
  };

  // 3. Submit Full Onboarding Application
  const handleWizardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWizardSubmitting(true);
    setWizardError('');

    if (!formData.ethicalDeclaration) {
      setWizardError('Please check and accept the ethical breeding declaration.');
      setWizardSubmitting(false);
      return;
    }

    try {
      const res = await fetch('/api/vendor-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SUBMIT_APPLICATION',
          name: registeredVendor?.name || regForm.kennelName,
          email: registeredVendor?.email || regForm.email,
          phone: registeredVendor?.phone || regForm.phone,
          password: regForm.password || undefined,
          address: formData.address || registeredVendor?.address || regForm.city,
          city: regForm.city,
          mapUrl: formData.mapUrl || registeredVendor?.mapUrl || '',
          secondaryAddress: formData.hasSecondaryLocation ? (formData.secondaryAddress || registeredVendor?.secondaryAddress || '') : '',
          secondaryMapUrl: formData.hasSecondaryLocation ? (formData.secondaryMapUrl || registeredVendor?.secondaryMapUrl || '') : '',
          kennelRegNumber: formData.kennelRegNumber,
          kennelRegExpiry: formData.kennelRegExpiry,
          tradeLicenseNumber: formData.tradeLicenseNumber || null,
          tradeLicenseExpiry: formData.tradeLicenseExpiry || null,
          kennelRegDoc: formData.kennelRegDoc,
          govIdDoc: formData.govIdDoc,
          tradeLicenseDoc: formData.tradeLicenseDoc,
          vetAffiliationDoc: formData.vetAffiliationDoc || null,
          otherDocs: formData.otherDocs,
          bankDetailsDoc: formData.bankDetailsDoc,
          bankAccountName: formData.bankAccountName || registeredVendor?.name || regForm.kennelName,
          bankAccountNumber: formData.accountNumber,
          confirmAccountNumber: formData.confirmAccountNumber,
          bankIfsc: normalizeIfsc(formData.ifscCode),
          bankName: formData.bankName,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit application');

      setRegisteredVendor(data.data);
      setTrackResult(data.data);
      setDraftSaveState('SAVED');
      setWizardStep(4); // Success screen
    } catch (err: any) {
      setWizardError(err.message);
    } finally {
      setWizardSubmitting(false);
    }
  };

  // FAQs List
  const faqs = [
    {
      q: 'Who is eligible to register as a breeder on Furora?',
      a: 'Any ethical breeder or kennel operating in India with a valid Animal Welfare Board of India (AWBI) registration, local municipal trade license, and a registered veterinary clinic affiliation can partner with Furora.',
    },
    {
      q: 'How does the onboarding and approval process work?',
      a: '1) Quick registration with your mobile and email. 2) Upload your 4 legal documents and bank account proof. 3) Our compliance team verifies your AWBI credentials within 24 to 48 hours. 4) Once approved, your dedicated Breeder Dashboard is activated to add pets and receive orders.',
    },
    {
      q: 'What happens if one of my documents needs update or correction?',
      a: 'You will immediately receive an email detailing the exact document that needs clarification. When you open your onboarding link, only the flagged document will be highlighted in orange for easy re-upload without losing any other data.',
    },
    {
      q: 'How and when are payments transferred to my bank account?',
      a: 'Furora holds customer funds safely in escrow. As soon as the delivery agent completes customer handover and proof of delivery (POD), the agreed payout is settled directly to your verified bank account.',
    },
    {
      q: 'Does Furora charge any upfront onboarding fees?',
      a: 'No. Registration and onboarding verification on the Furora Partner Network are 100% free of charge.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#fafbfc] text-slate-800 font-sans">
      {/* Top Header / Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center group">
              <img
                src="/logo.png"
                alt="Furora"
                className="h-10 w-auto object-contain transition-transform group-hover:scale-105"
              />
            </Link>
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
              <Sparkles className="w-3 h-3 text-amber-600" />
              Partner Network
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 text-xs font-semibold">
            {pageMode === 'TRACK' && (
              <button
                onClick={() => setPageMode('LANDING')}
                className="px-3 py-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition"
              >
                &larr; Back to Home
              </button>
            )}

            <button
              onClick={() => {
                setPageMode('TRACK');
                setTrackError('');
              }}
              className={`px-3.5 py-1.5 rounded transition flex items-center gap-1.5 ${
                pageMode === 'TRACK'
                  ? 'bg-slate-900 text-white font-bold'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100 font-semibold'
              }`}
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span>Track / Resume Application</span>
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded font-bold transition"
            >
              <span>Breeder Login</span>
              <ArrowRight className="w-3 h-3 text-slate-300" />
            </Link>
          </div>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* VIEW 1: THE PUBLIC LANDING PAGE (Clean, high-conversion B2B portal)        */}
      {/* ========================================================================= */}
      {pageMode === 'LANDING' && (
        <div>
          {/* Hero Section with Quick Registration Card */}
          <section className="relative overflow-hidden bg-gradient-to-b from-amber-500/10 via-amber-500/5 to-transparent pt-10 pb-16 border-b border-slate-200/60">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                {/* Left Column: Headlines & Value Propositions */}
                <div className="lg:col-span-7 space-y-6 text-left">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100/80 text-amber-900 border border-amber-300/60">
                    <Award className="w-3.5 h-3.5 text-amber-700" />
                    <span>India&apos;s #1 Ethical Breeder & Kennel Ecosystem</span>
                  </div>

                  <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-[1.15]">
                    Grow Your Kennel with <span className="text-amber-600">Furora</span>
                  </h1>

                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                    Connect directly with verified pet parents across India. We manage order placement, doorstep AC cab pickup, comprehensive veterinary medical clearance, and prompt escrow bank payouts.
                  </p>

                  {/* 4 Value Pillars */}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="bg-white p-3.5 rounded-md border border-slate-200/80">
                      <div className="w-8 h-8 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center mb-2">
                        <DollarSign className="w-4 h-4" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900">Guaranteed Payouts</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">Prompt bank transfer upon customer delivery sign-off.</p>
                    </div>

                    <div className="bg-white p-3.5 rounded-md border border-slate-200/80">
                      <div className="w-8 h-8 rounded-md bg-sky-50 text-sky-600 flex items-center justify-center mb-2">
                        <Truck className="w-4 h-4" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900">100% Logistics Covered</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">Doorstep pickup by Furora agents in temperature-controlled cabs.</p>
                    </div>

                    <div className="bg-white p-3.5 rounded-md border border-slate-200/80">
                      <div className="w-8 h-8 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900">Free Medical Checks</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">Full veterinary fitness exam & health reports at no cost to you.</p>
                    </div>

                    <div className="bg-white p-3.5 rounded-md border border-slate-200/80">
                      <div className="w-8 h-8 rounded-md bg-purple-50 text-purple-600 flex items-center justify-center mb-2">
                        <Heart className="w-4 h-4" />
                      </div>
                      <h3 className="text-xs font-bold text-slate-900">Ethical Accreditation</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">Verified breeder badge recognizing ethical AWBI standards.</p>
                    </div>
                  </div>
                </div>

                {/* Right Column: Swiggy/Zomato style Registration Card with Captcha & Email OTP */}
                <div className="lg:col-span-5">
                  <div className="bg-white rounded-md border border-slate-200/90 p-6 sm:p-7">
                    {!otpSent ? (
                      <>
                        <div className="text-left mb-5">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 inline-block mb-2">
                            Partner Registration
                          </span>
                          <h2 className="text-lg font-black text-slate-900">
                            {registeredVendor ? 'Edit Kennel Profile' : 'Register Your Kennel'}
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {registeredVendor
                              ? 'Update your kennel and contact details below, then return to document upload.'
                              : 'Register with your mobile & email to start your onboarding application.'}
                          </p>
                        </div>

                        {registeredVendor && (
                          <div className="mb-4 p-3.5 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-extrabold text-slate-900">Active Application: {registeredVendor.name}</div>
                              <div className="text-[11px] text-slate-600">You are currently in Step {wizardStep} of document verification.</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPageMode('WIZARD')}
                              className="px-3 py-1.5 bg-amber-600 text-white rounded-md text-xs font-bold hover:bg-amber-700 transition shrink-0 cursor-pointer"
                            >
                              Return to Documents &rarr;
                            </button>
                          </div>
                        )}

                        {resumeBanner && (
                          <div className="mb-4 p-3 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                            <Info className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                            <span>{resumeBanner}</span>
                          </div>
                        )}

                        {regError && (
                          <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5" />
                            <span>{regError}</span>
                          </div>
                        )}

                        <form onSubmit={registeredVendor ? handleUpdateBasicDetails : handleSendOtp} className="space-y-3.5 text-left text-xs">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Kennel / Facility Name <span className="text-rose-500">*</span>
                            </label>
                            <div className="relative">
                              <Building className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                required
                                placeholder="e.g. Royal Paws Kennels"
                                value={regForm.kennelName}
                                onChange={(e) => setRegForm({ ...regForm, kennelName: e.target.value })}
                                className="w-full pl-9 pr-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Proprietor / Contact Name
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Rajesh Sharma"
                              value={regForm.contactName}
                              onChange={(e) => setRegForm({ ...regForm, contactName: e.target.value })}
                              className="w-full px-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                Mobile Number {!resumeBanner && <span className="text-rose-500">*</span>}
                              </label>
                              <div className="relative">
                                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                  type="tel"
                                  required={!resumeBanner}
                                  placeholder={resumeBanner ? 'Optional' : '9876543210'}
                                  value={regForm.phone}
                                  onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                                  className="w-full pl-9 pr-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                City / State {!resumeBanner && <span className="text-rose-500">*</span>}
                              </label>
                              <div className="relative">
                                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  required={!resumeBanner}
                                  placeholder={resumeBanner ? 'Optional' : 'e.g. Pune, MH'}
                                  value={regForm.city}
                                  onChange={(e) => setRegForm({ ...regForm, city: e.target.value })}
                                  className="w-full pl-9 pr-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Contact Email Address <span className="text-rose-500">*</span>
                            </label>
                            <div className="relative">
                              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="email"
                                required
                                placeholder="breeder@royalpaws.com"
                                value={regForm.email}
                                onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                                className="w-full pl-9 pr-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                              />
                            </div>
                          </div>

                          {/* Vendor Login Credentials Creation */}
                          {!registeredVendor && (
                            <div className="pt-2 border-t border-slate-100 space-y-3">
                              <div className="md:col-span-2 p-2.5 rounded-md bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-900">
                                Your <strong>Registered Email Address</strong> and the <strong>Password</strong> below will serve as your login credentials once Furora Admin approves your kennel.
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                    {resumeBanner ? 'New Password (Optional)' : 'Create Password'}{' '}
                                    {!resumeBanner && <span className="text-rose-500">*</span>}
                                  </label>
                                  <div className="relative">
                                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                      type={showPassword ? 'text' : 'password'}
                                      required={!registeredVendor && !resumeBanner}
                                      minLength={6}
                                      placeholder={resumeBanner ? 'Keep existing password' : 'Min. 6 chars'}
                                      value={regForm.password}
                                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                                      className="w-full pl-9 pr-8 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowPassword(!showPassword)}
                                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    >
                                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                    Confirm Password {!resumeBanner && <span className="text-rose-500">*</span>}
                                  </label>
                                  <div className="relative">
                                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                      type={showPassword ? 'text' : 'password'}
                                      required={!registeredVendor && !resumeBanner}
                                      minLength={6}
                                      placeholder={resumeBanner ? 'Optional on resume' : 'Repeat password'}
                                      value={regForm.confirmPassword}
                                      onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                                      className="w-full pl-9 pr-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs transition"
                                    />
                                  </div>
                                </div>
                              </div>
                              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 leading-relaxed">
                                ℹ️ Note: You will be able to log in with these credentials once your kennel is verified and approved by Furora Admin HQ.
                              </p>
                            </div>
                          )}

                          {/* Security Verification Captcha (Only on initial registration) */}
                          {!registeredVendor && (
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-[11px] font-bold text-slate-700">
                                  Security Captcha <span className="text-rose-500">*</span>
                                </label>
                                <span className="text-[10px] text-slate-400">Case-insensitive</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="flex-shrink-0 border border-slate-200 rounded-md overflow-hidden bg-slate-50">
                                  {captchaSvg ? (
                                    <div dangerouslySetInnerHTML={{ __html: captchaSvg }} />
                                  ) : (
                                    <div className="w-[130px] h-[42px] flex items-center justify-center text-[10px] text-slate-400">
                                      Loading...
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={fetchCaptcha}
                                  className="p-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition flex-shrink-0 cursor-pointer"
                                  title="Refresh Captcha"
                                >
                                  <RotateCw className={`w-4 h-4 ${captchaLoading ? 'animate-spin' : ''}`} />
                                </button>
                                <input
                                  type="text"
                                  required={!registeredVendor}
                                  maxLength={5}
                                  placeholder="Code"
                                  value={captchaInput}
                                  onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
                                  className="w-full px-3 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-slate-800 text-xs font-mono font-bold tracking-widest uppercase transition"
                                />
                              </div>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={regLoading}
                            className="w-full mt-2 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
                          >
                            {regLoading ? (
                              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                              <>
                                <span>{registeredVendor ? 'Save Details & Return to Documents' : 'Confirm with Email OTP'}</span>
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>

                          <div className="text-center pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPageMode('TRACK');
                                setTrackError('');
                              }}
                              className="text-[11px] text-slate-500 hover:text-amber-600 font-semibold transition"
                            >
                              Already started an application? <span className="underline font-bold text-slate-800">Resume / Track</span>
                            </button>
                          </div>
                        </form>
                      </>
                    ) : (
                      /* OTP Verification Screen */
                      <div className="text-left">
                        <div className="text-left mb-5">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 inline-block mb-2">
                            Email Verification Required
                          </span>
                          <h2 className="text-lg font-black text-slate-900">Enter Verification Code</h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            We&apos;ve sent a 6-digit verification code to{' '}
                            <strong className="text-slate-800 font-bold">{regForm.email}</strong>.
                          </p>
                        </div>

                        {resumeBanner && (
                          <div className="mb-4 p-3 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                            <Info className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                            <span>{resumeBanner}</span>
                          </div>
                        )}

                        {regError && (
                          <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5" />
                            <span>{regError}</span>
                          </div>
                        )}

                        {otpSuccessMessage && !regError && (
                          <div className="mb-4 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                            <span>{otpSuccessMessage}</span>
                          </div>
                        )}

                        <form onSubmit={handleVerifyOtp} className="space-y-4">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1 text-center">
                              Enter 6-Digit OTP Code <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              maxLength={6}
                              required
                              autoFocus
                              placeholder="• • • • • •"
                              value={otpCode}
                              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                              className="w-full py-3.5 px-4 text-center text-2xl font-mono font-extrabold tracking-[0.45em] rounded-md border-2 border-amber-500/40 bg-amber-50/20 text-slate-900 focus:border-slate-900 focus:border-amber-500 focus:outline-none transition"
                            />
                            <p className="text-[10px] text-slate-400 text-center mt-1.5">
                              Check your inbox and spam folder &bull; Valid for 10 minutes
                            </p>
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setOtpSent(false);
                                setRegError('');
                                fetchCaptcha();
                              }}
                              className="text-slate-500 hover:text-slate-800 font-semibold transition"
                            >
                              &larr; Change Email
                            </button>

                            {otpResendCountdown > 0 ? (
                              <span className="text-slate-400 font-mono text-[11px]">
                                Resend in 0:{otpResendCountdown < 10 ? '0' : ''}{otpResendCountdown}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={handleSendOtp}
                                disabled={regLoading}
                                className="text-amber-600 hover:text-amber-700 font-bold hover:underline transition"
                              >
                                Resend Code
                              </button>
                            )}
                          </div>

                          <button
                            type="submit"
                            disabled={otpLoading || otpCode.length !== 6}
                            className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50"
                          >
                            {otpLoading ? (
                              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                              <>
                                <span>Verify Code & Start Onboarding</span>
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: How It Works in 4 Steps */}
          <section className="py-14 bg-white border-b border-slate-200/80">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
              <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 uppercase tracking-wider">
                Simple 4-Step Process
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 mt-2">
                How Onboarding Works on Furora
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 max-w-xl mx-auto mt-1">
                Fast, transparent, and completely digital. No physical paperwork required.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-10 text-left">
                <div className="bg-[#fafbfc] p-5 rounded-md border border-slate-200 relative">
                  <div className="w-8 h-8 rounded-md bg-amber-500 text-white font-black text-xs flex items-center justify-center mb-3">
                    1
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">Quick Registration</h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Register with your kennel name, mobile number, and email to create your partner account.
                  </p>
                </div>

                <div className="bg-[#fafbfc] p-5 rounded-md border border-slate-200 relative">
                  <div className="w-8 h-8 rounded-md bg-amber-500 text-white font-black text-xs flex items-center justify-center mb-3">
                    2
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">Upload Documents</h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Submit your AWBI registration, government ID, trade license, vet clinic MoU, and bank cheque.
                  </p>
                </div>

                <div className="bg-[#fafbfc] p-5 rounded-md border border-slate-200 relative">
                  <div className="w-8 h-8 rounded-md bg-amber-500 text-white font-black text-xs flex items-center justify-center mb-3">
                    3
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">Admin Verification</h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Furora compliance team verifies your credentials within 24 to 48 hours and notifies you.
                  </p>
                </div>

                <div className="bg-[#fafbfc] p-5 rounded-md border border-slate-200 relative">
                  <div className="w-8 h-8 rounded-md bg-emerald-600 text-white font-black text-xs flex items-center justify-center mb-3">
                    4
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">Start Earning</h3>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Activate your Breeder Dashboard, add available puppies/kittens, and receive guaranteed escrow payouts.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: 5 Documents Required Checklist */}
          <section className="py-14 bg-[#f8fafc] border-b border-slate-200/80">
            <div className="max-w-4xl mx-auto px-4 sm:px-6">
              <div className="text-center mb-8">
                <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 uppercase tracking-wider">
                  Checklist
                </span>
                <h2 className="text-2xl font-black text-slate-900 mt-2">
                  4 Mandatory Documents (+ Optional Supporting Docs)
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Keep photos or PDF scans of your 4 mandatory documents ready on your device for instant upload.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                <div className="bg-white p-4 rounded-md border border-slate-200 flex items-start gap-3">
                  <div className="w-8 h-8 rounded bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    1
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">AWBI Registration Certificate</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">Proof of breeder / kennel registration with the Animal Welfare Board of India (AWBI).</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-md border border-slate-200 flex items-start gap-3">
                  <div className="w-8 h-8 rounded bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    2
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Breeder Government ID Proof</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">Aadhaar Card, Passport, or PAN card of the kennel proprietor.</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-md border border-slate-200 flex items-start gap-3">
                  <div className="w-8 h-8 rounded bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    3
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Municipal / AWBI Trade License</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">Local municipal corporation or AWBI pet shop / breeding establishment trade license.</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-md border border-slate-200 flex items-start gap-3">
                  <div className="w-8 h-8 rounded bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    4
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Bank Account Proof / Canceled Cheque <span className="text-[10px] font-semibold text-amber-700">(Mandatory)</span></h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">Canceled cheque or bank passbook copy for direct escrow payout settlements.</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-md border border-slate-200 flex items-start gap-3 sm:col-span-2">
                  <div className="w-8 h-8 rounded bg-slate-100 text-slate-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    5
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Registered Vet Clinic MoU <span className="text-[10px] font-semibold text-slate-400">(Optional)</span></h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">Optional healthcare tie-up agreement with a registered veterinary practitioner.</p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Section 4: Frequently Asked Questions */}
          <section className="py-14 bg-white border-b border-slate-200/80">
            <div className="max-w-3xl mx-auto px-4 sm:px-6">
              <div className="text-center mb-8">
                <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 uppercase tracking-wider">
                  FAQs
                </span>
                <h2 className="text-2xl font-black text-slate-900 mt-2">
                  Frequently Asked Questions
                </h2>
              </div>

              <div className="space-y-2.5 text-left">
                {faqs.map((faq, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div
                      key={idx}
                      className="border border-slate-200 rounded-md overflow-hidden transition bg-[#fafbfc]"
                    >
                      <button
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        className="w-full p-4 text-left flex items-center justify-between gap-4 text-xs font-bold text-slate-900 hover:text-amber-600 transition"
                      >
                        <span>{faq.q}</span>
                        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-amber-600' : ''}`} />
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 text-xs text-slate-600 leading-relaxed border-t border-slate-100">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Footer Call to Action */}
          <footer className="py-10 bg-slate-900 text-white text-center">
            <div className="max-w-4xl mx-auto px-4 space-y-4">
              <img
                src="/logo-white.png"
                alt="Furora"
                className="h-9 w-auto mx-auto object-contain opacity-95"
              />
              <h3 className="text-xl font-black">Ready to scale your kennel nationwide?</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Join India&apos;s most trusted verified breeder community. Register above to start receiving orders.
              </p>
              <div className="pt-2">
                <button
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-xs transition"
                >
                  Register Your Kennel &uarr;
                </button>
              </div>
              <p className="text-[11px] text-slate-500 pt-4 border-t border-slate-800">
                Furora Partner Network &bull; breeder@furora.in &bull; Chennai HQ
              </p>
            </div>
          </footer>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 2: DEDICATED ONBOARDING DETAILS WIZARD                                */}
      {/* (Visible ONLY after the vendor registers with mobile & email)              */}
      {/* ========================================================================= */}
      {pageMode === 'WIZARD' && (
        <div className="max-w-3xl mx-auto px-4 py-8">
          {/* Active Vendor Profile Ribbon */}
          <div className="bg-white rounded-md border border-slate-200 p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center font-black text-sm">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900">
                    {registeredVendor?.name || regForm.kennelName || 'Registered Kennel'}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                    {registeredVendor?.onboardingStatus === 'CHANGES_REQUESTED' ? 'ACTION REQUIRED' : 'ONBOARDING ACTIVE'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-3">
                  <span>📧 {registeredVendor?.email || regForm.email}</span>
                  <span>📱 {registeredVendor?.phone || regForm.phone}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
              <button
                type="button"
                onClick={() => setPageMode('LANDING')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer border border-slate-200"
                title="Return to initial registration form to edit kennel or contact details"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-slate-500" />
                <span>Edit Basic Details</span>
              </button>
              <button
                type="button"
                onClick={() => void saveDraftToServer(formDataRef.current, undefined, true)}
                disabled={draftSaveState === 'SAVING'}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-[11px] font-semibold cursor-pointer transition ${
                  draftSaveState === 'ERROR'
                    ? 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                    : draftSaveState === 'SAVED'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
                title="Save your uploaded files, expiry dates, and bank details to cloud draft"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    draftSaveState === 'SAVING'
                      ? 'bg-amber-500 animate-spin'
                      : draftSaveState === 'ERROR'
                      ? 'bg-rose-500'
                      : 'bg-emerald-500'
                  }`}
                />
                <span>
                  {draftSaveState === 'SAVING'
                    ? 'Saving Draft...'
                    : draftSaveState === 'SAVED'
                    ? `Draft Saved${draftSavedAt ? ` · ${draftSavedAt}` : ''}`
                    : draftSaveState === 'ERROR'
                    ? 'Save Failed — Retry'
                    : 'Save Draft'}
                </span>
              </button>
            </div>
          </div>

          {draftSaveState === 'ERROR' && draftSaveError && (
            <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{draftSaveError}</span>
              </div>
              <button
                type="button"
                onClick={() => void saveDraftToServer(formDataRef.current)}
                className="px-2.5 py-1 bg-rose-700 text-white rounded text-[11px] font-bold hover:bg-rose-800 cursor-pointer shrink-0"
              >
                Retry Save
              </button>
            </div>
          )}

          {/* Admin Changes Requested Alert Banner */}
          {registeredVendor?.onboardingStatus === 'CHANGES_REQUESTED' && registeredVendor?.onboardingNotes && (
            <div className="mb-6 p-4 rounded-md bg-orange-50 border border-orange-300 text-xs text-orange-950 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-orange-600 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-bold text-orange-900">Compliance Verification Feedback from Admin:</strong>
                <p className="text-orange-900/90 whitespace-pre-wrap leading-relaxed">
                  {registeredVendor.onboardingNotes}
                </p>
                <p className="text-[11px] text-orange-800 font-semibold pt-1">
                  Only the flagged documents below have been highlighted in orange. Please replace them and resubmit.
                </p>
              </div>
            </div>
          )}

          {/* Step Progress Indicators */}
          <div className="bg-white rounded-md border border-slate-200 p-4 mb-6 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span className="text-slate-900">Step {wizardStep} of 3</span>
              <span className="text-amber-800 font-extrabold">
                {wizardStep === 1
                  ? 'Legal Accreditation & Documents'
                  : wizardStep === 2
                  ? 'Bank Settlement Details'
                  : wizardStep === 3
                  ? 'Review & Submit'
                  : 'Submitted'}
              </span>
            </div>

            {/* Clickable Step Pills for Seamless Back / Next Navigation */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <button
                type="button"
                onClick={() => setWizardStep(1)}
                className={`py-2 px-2.5 rounded-md border font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  wizardStep === 1
                    ? 'bg-amber-500 text-white border-amber-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title="Jump to Step 1: Legal Accreditation & Documents"
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="truncate">1. Documents</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const err = validateStep1();
                  if (!err || wizardStep > 2) {
                    void saveDraftToServer(formDataRef.current);
                    setWizardStep(2);
                  } else {
                    nextWizardStep();
                  }
                }}
                className={`py-2 px-2.5 rounded-md border font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  wizardStep === 2
                    ? 'bg-amber-500 text-white border-amber-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title="Jump to Step 2: Bank Settlement Details"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span className="truncate">2. Bank Details</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const err1 = validateStep1();
                  if (err1) {
                    setWizardStep(1);
                    setWizardError(err1);
                    return;
                  }
                  const err2 = validateStep2();
                  if (err2) {
                    setWizardStep(2);
                    setWizardError(err2);
                    return;
                  }
                  void saveDraftToServer(formDataRef.current);
                  setWizardStep(3);
                }}
                className={`py-2 px-2.5 rounded-md border font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  wizardStep === 3
                    ? 'bg-amber-500 text-white border-amber-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
                title="Jump to Step 3: Review & Submit"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="truncate">3. Review & Submit</span>
              </button>
            </div>

            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
              <div
                className="h-full bg-amber-500 transition-all duration-300"
                style={{ width: `${Math.min(100, (wizardStep / 3) * 100)}%` }}
              />
            </div>
          </div>

          {wizardError && (
            <div className="mb-6 p-3.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>{wizardError}</span>
            </div>
          )}

          {/* WIZARD STEP 1: Accreditation & 4 Documents */}
          {wizardStep === 1 && (
            <div className="bg-white rounded-md border border-slate-200 p-6 sm:p-8 space-y-6">
              <div className="text-left border-b border-slate-100 pb-4">
                <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Step 1 of 3: Documents
                </span>
                <h2 className="text-lg font-black text-slate-900 mt-2">Accreditation & Legal Documents</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload clear photos or PDF copies of your kennel certifications. All images are automatically compressed to save space.
                </p>
              </div>

              <div className="space-y-4 text-left">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      AWBI Registration Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. AWBI-TN-2026-8841"
                      value={formData.kennelRegNumber}
                      onChange={(e) => updateFormFields({ kennelRegNumber: e.target.value })}
                      onBlur={() => void saveDraftToServer(formDataRef.current)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      AWBI Registration Expiry Date <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="date"
                        required
                        value={formData.kennelRegExpiry}
                        onChange={(e) => updateFormFields({ kennelRegExpiry: e.target.value })}
                        onBlur={() => void saveDraftToServer(formDataRef.current)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                      />
                    </div>
                      <p className="text-[10px] text-slate-400 mt-1">
                        Furora Admin HQ monitors expiration dates and alerts you before renewal is due.
                      </p>
                    </div>
                  </div>

                  {/* Optional Municipal / Trade License Details */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Municipal / Trade License Number <span className="text-[10px] font-medium text-slate-400">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. MUN-TL-2026-1234"
                        value={formData.tradeLicenseNumber}
                        onChange={(e) => updateFormFields({ tradeLicenseNumber: e.target.value })}
                        onBlur={() => void saveDraftToServer(formDataRef.current)}
                        className="w-full px-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Municipal / Trade License Expiry <span className="text-[10px] font-medium text-slate-400">(Optional)</span>
                      </label>
                      <input
                        type="date"
                        value={formData.tradeLicenseExpiry}
                        onChange={(e) => updateFormFields({ tradeLicenseExpiry: e.target.value })}
                        onBlur={() => void saveDraftToServer(formDataRef.current)}
                        className="w-full px-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                      />
                    </div>
                  </div>

                {/* Kennel Facility Address & Google Maps Dispatch Pin */}
                <div className="pt-3 border-t border-slate-100 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">Kennel Facility Address & Google Maps Pin</h3>
                      <p className="text-[11px] text-slate-500">Provide your detailed physical kennel address and Google Maps pin so agents can drive directly to your location.</p>
                    </div>
                    <span className="text-[10px] text-emerald-600 font-semibold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 flex-shrink-0">
                      Enables Fast Dispatch 📍
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Detailed Kennel / Facility Address
                    </label>
                    <div className="relative">
                      <Building className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="e.g. Survey No. 42, Baner Road, Baner"
                        value={formData.address}
                        onChange={(e) => updateFormFields({ address: e.target.value })}
                        onBlur={() => void saveDraftToServer(formDataRef.current)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-800">
                        Google Maps Location Link (Primary Facility Pin)
                      </label>
                      <span className="text-[10px] text-emerald-600 font-semibold">Enables fast agent dispatch 📍</span>
                    </div>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        placeholder="https://maps.app.goo.gl/... or https://maps.google.com/?q=..."
                        value={formData.mapUrl}
                        onChange={(e) => updateFormFields({ mapUrl: e.target.value })}
                        onBlur={() => void saveDraftToServer(formDataRef.current)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-emerald-500 text-slate-800 text-xs transition font-mono"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Paste your kennel&apos;s Google Maps link so delivery agents can drive directly to your location.
                    </p>
                  </div>

                  {/* Secondary / Alternative Facility Toggle */}
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200/80 space-y-2">
                    <label
                      onClick={() => setFormData({ ...formData, hasSecondaryLocation: !formData.hasSecondaryLocation })}
                      className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={formData.hasSecondaryLocation}
                        onChange={() => {}}
                        className="rounded border-slate-300 text-amber-600 focus:border-slate-900 cursor-pointer"
                      />
                      <span>+ Add Secondary / Alternative Kennel Location (Optional)</span>
                    </label>

                    {formData.hasSecondaryLocation && (
                      <div className="space-y-2 pt-1 animate-fadeIn">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                            Alternative Facility Address (Branch / Kennel #2)
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. Kennel Branch 2, Hinjewadi Phase 3, Pune"
                            value={formData.secondaryAddress}
                            onChange={(e) => setFormData({ ...formData, secondaryAddress: e.target.value })}
                            className="w-full px-3 py-2 rounded-md border border-slate-200 text-xs text-slate-800 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                            Secondary Google Maps Location Link (Alternative Pin)
                          </label>
                          <input
                            type="url"
                            placeholder="https://maps.app.goo.gl/..."
                            value={formData.secondaryMapUrl}
                            onChange={(e) => setFormData({ ...formData, secondaryMapUrl: e.target.value })}
                            className="w-full px-3 py-2 rounded-md border border-slate-200 text-xs text-slate-800 bg-white font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <FileUploadField
                  label="1. AWBI Registration Certificate (PDF/Image)"
                  badge="Accreditation Proof"
                  badgeColor="bg-amber-50 text-amber-700 border border-amber-200"
                  description="Registration certificate issued by the Animal Welfare Board of India (AWBI)."
                  value={formData.kennelRegDoc}
                  folder="kennel-certs"
                  onChange={(url) => updateFormFields({ kennelRegDoc: url }, { save: true })}
                  complianceStatus={getDocCompliance('kennelRegDoc').status}
                  complianceFeedback={getDocCompliance('kennelRegDoc').feedback}
                />

                <FileUploadField
                  label="2. Breeder Govt Identity Proof (Aadhaar / PAN Card)"
                  badge="Proprietor Identity"
                  badgeColor="bg-slate-100 text-slate-700"
                  description="Government photo ID proof of the primary breeder / kennel proprietor."
                  value={formData.govIdDoc}
                  folder="breeder-kyc"
                  onChange={(url) => updateFormFields({ govIdDoc: url }, { save: true })}
                  complianceStatus={getDocCompliance('govIdDoc').status}
                  complianceFeedback={getDocCompliance('govIdDoc').feedback}
                />

                <FileUploadField
                  label="3. Municipal / AWBI Pet Shop Trade License"
                  badge="Business License"
                  badgeColor="bg-slate-100 text-slate-700"
                  description="Current municipal pet shop/breeding establishment operating trade license."
                  value={formData.tradeLicenseDoc}
                  folder="trade-licenses"
                  onChange={(url) => updateFormFields({ tradeLicenseDoc: url }, { save: true })}
                  complianceStatus={getDocCompliance('tradeLicenseDoc').status}
                  complianceFeedback={getDocCompliance('tradeLicenseDoc').feedback}
                />

                {/* Other Supporting Documents (Optional) */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">Other Supporting Documents (Optional)</h3>
                      <p className="text-[11px] text-slate-500">
                        Upload pedigree certificates, vaccination records, bloodline proofs, awards, or clinic affiliation agreements.
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-500 font-semibold bg-slate-100 px-2.5 py-0.5 rounded-full">
                      Optional &bull; Add Anytime
                    </span>
                  </div>

                  {formData.otherDocs && formData.otherDocs.length > 0 && (
                    <div className="space-y-2">
                      {formData.otherDocs.map((doc, idx) => (
                        <div key={idx} className="flex items-center justify-between p-2.5 rounded-md border border-slate-200 bg-slate-50 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-amber-600 flex-shrink-0" />
                            <div className="truncate">
                              <span className="font-semibold text-slate-800">{doc.name}</span>
                              <a
                                href={doc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ml-2 text-[10px] text-amber-700 hover:underline font-bold"
                              >
                                View File &rarr;
                              </a>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              updateFormFields(
                                (prev) => ({
                                  ...prev,
                                  otherDocs: prev.otherDocs.filter((_, i) => i !== idx),
                                }),
                                { save: true }
                              );
                            }}
                            className="text-slate-400 hover:text-rose-600 p-1 rounded transition cursor-pointer"
                            title="Remove Document"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="p-3.5 rounded-md border border-dashed border-slate-300 bg-slate-50/60 space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Add New Supporting Document
                      </label>
                      <input
                        type="text"
                        placeholder="Document Title (e.g. Champion Bloodline Certificate, Clinic MoU)"
                        value={newDocName}
                        onChange={(e) => setNewDocName(e.target.value)}
                        className="w-full px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <FileUploadField
                      label="Upload Document File"
                      badge="Optional Document"
                      badgeColor="bg-slate-100 text-slate-600"
                      description="Supported formats: PDF, JPG, PNG (Max 15MB)"
                      value={newDocUrl}
                      folder="other-docs"
                      onChange={(url) => {
                        setNewDocUrl(url);
                        if (url) {
                          const docTitle = newDocName.trim() || 'Supporting Document';
                          updateFormFields(
                            (prev) => ({
                              ...prev,
                              otherDocs: [
                                ...(prev.otherDocs || []),
                                { name: docTitle, url, uploadedAt: new Date().toISOString() },
                              ],
                            }),
                            { save: true }
                          );
                          setNewDocName('');
                          setNewDocUrl('');
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPageMode('LANDING')}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-bold text-xs flex items-center gap-2 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Basic Details</span>
                </button>
                <button
                  type="button"
                  onClick={nextWizardStep}
                  className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-bold text-xs flex items-center gap-2 transition cursor-pointer"
                >
                  <span>Continue to Bank Details</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* WIZARD STEP 2: Bank Settlement Details */}
          {wizardStep === 2 && (
            <div className="bg-white rounded-md border border-slate-200 p-6 sm:p-8 space-y-6">
              <div className="text-left border-b border-slate-100 pb-4">
                <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Step 2 of 3: Bank Settlement
                </span>
                <h2 className="text-lg font-black text-slate-900 mt-2">Payout & Bank Settlement Details</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Provide your business or proprietor bank account where order escrow funds will be transferred upon customer delivery.
                </p>
              </div>

              <div className="space-y-4 text-left">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Account Holder / Beneficiary Name *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Royal Paws Kennel / Ganesan"
                      value={formData.bankAccountName}
                      onChange={(e) => updateFormFields({ bankAccountName: e.target.value })}
                      onBlur={() => void saveDraftToServer(formDataRef.current)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Bank Name *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. HDFC Bank, ICICI Bank, SBI"
                      value={formData.bankName}
                      onChange={(e) => updateFormFields({ bankName: e.target.value })}
                      onBlur={() => void saveDraftToServer(formDataRef.current)}
                      className="w-full px-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-800">
                        Bank Account Number *
                      </label>
                      <span className="text-[10px] font-mono text-slate-400">
                        {formData.accountNumber.replace(/\D/g, '').length}/9–18 digits
                      </span>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={18}
                      autoComplete="off"
                      placeholder="e.g. 50200088991122"
                      value={formData.accountNumber}
                      onChange={(e) => updateFormFields({ accountNumber: sanitizeAccountNumberInput(e.target.value) })}
                      onBlur={() => void saveDraftToServer(formDataRef.current)}
                      className={`w-full px-3.5 py-2.5 rounded-md border text-xs text-slate-800 transition font-mono focus:outline-none ${
                        formData.accountNumber && !isValidAccountNumber(formData.accountNumber)
                          ? 'border-rose-400 focus:border-rose-600'
                          : 'border-slate-200 focus:border-slate-900'
                      }`}
                    />
                    {formData.accountNumber && !isValidAccountNumber(formData.accountNumber) && (
                      <p className="text-[10px] text-rose-600 font-semibold mt-1">
                        {getAccountNumberValidationError(formData.accountNumber)}
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-800">
                        Confirm Bank Account Number *
                      </label>
                      {formData.confirmAccountNumber && (
                        <span
                          className={`text-[10px] font-bold ${
                            formData.confirmAccountNumber === formData.accountNumber
                              ? 'text-emerald-700'
                              : 'text-rose-600'
                          }`}
                        >
                          {formData.confirmAccountNumber === formData.accountNumber ? 'Matched' : 'Mismatch'}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={18}
                      autoComplete="off"
                      onPaste={(e) => e.preventDefault()}
                      onDrop={(e) => e.preventDefault()}
                      placeholder="Re-type account number"
                      value={formData.confirmAccountNumber}
                      onChange={(e) => updateFormFields({ confirmAccountNumber: sanitizeAccountNumberInput(e.target.value) })}
                      className={`w-full px-3.5 py-2.5 rounded-md border text-xs text-slate-800 transition font-mono focus:outline-none ${
                        formData.confirmAccountNumber && formData.confirmAccountNumber !== formData.accountNumber
                          ? 'border-rose-400 focus:border-rose-600'
                          : formData.confirmAccountNumber && formData.confirmAccountNumber === formData.accountNumber
                          ? 'border-emerald-400 focus:border-emerald-600'
                          : 'border-slate-200 focus:border-slate-900'
                      }`}
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Paste is disabled — re-type every digit to prevent payout errors.
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-800">
                      IFSC Code *
                    </label>
                    <span
                      className={`text-[10px] font-mono font-semibold ${
                        formData.ifscCode && !isValidIfsc(formData.ifscCode)
                          ? 'text-rose-600'
                          : ifscLookupState === 'VERIFIED'
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {normalizeIfsc(formData.ifscCode).length}/11 chars
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={11}
                    placeholder="e.g. HDFC0001234"
                    value={formData.ifscCode}
                    onChange={(e) => {
                      const nextIfsc = normalizeIfsc(e.target.value).slice(0, 11);
                      hydratedIfscRef.current = '';
                      setIfscLookupError('');
                      updateFormFields({ ifscCode: nextIfsc });
                    }}
                    onBlur={() => void saveDraftToServer(formDataRef.current)}
                    className={`w-full px-3.5 py-2.5 rounded-md border text-xs text-slate-800 uppercase transition font-mono focus:outline-none ${
                      (formData.ifscCode && !isValidIfsc(formData.ifscCode)) || ifscLookupState === 'NOT_FOUND'
                        ? 'border-rose-400 focus:border-rose-600'
                        : ifscLookupState === 'VERIFIED'
                        ? 'border-emerald-400 focus:border-emerald-600'
                        : 'border-slate-200 focus:border-slate-900'
                    }`}
                  />
                  {formData.ifscCode && !isValidIfsc(formData.ifscCode) && (
                    <p className="text-[10px] text-rose-600 font-semibold mt-1">
                      {getIfscValidationError(formData.ifscCode)}
                    </p>
                  )}
                  {ifscLookupState === 'LOADING' && (
                    <div className="mt-2 p-2.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                      <div className="w-3.5 h-3.5 border-2 border-slate-300 border-t-slate-700 rounded-full animate-spin shrink-0" />
                      <span>Verifying IFSC code &amp; fetching bank branch...</span>
                    </div>
                  )}
                  {ifscLookupState === 'VERIFIED' && ifscBranchInfo && (
                    <div className="mt-2 p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">{ifscBranchInfo.bank}</p>
                        <p className="text-emerald-800">
                          Branch: {ifscBranchInfo.branch}
                          {ifscBranchInfo.city ? `, ${ifscBranchInfo.city}` : ''}
                          {ifscBranchInfo.state ? `, ${ifscBranchInfo.state}` : ''}
                        </p>
                      </div>
                    </div>
                  )}
                  {ifscLookupState === 'NOT_FOUND' && (
                    <div className="mt-2 p-2.5 rounded-md bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{ifscLookupError}</span>
                    </div>
                  )}
                  {ifscLookupState === 'UNAVAILABLE' && (
                    <div className="mt-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                      <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{ifscLookupError}</span>
                    </div>
                  )}
                </div>

                <FileUploadField
                  label="5. Bank Account Proof / Canceled Cheque"
                  badge="Payout Settlement"
                  badgeColor="bg-sky-50 text-sky-700 border border-sky-200"
                  description="Upload a photo or PDF of a canceled cheque or recent bank passbook page confirming your IFSC and Account Number."
                  value={formData.bankDetailsDoc}
                  folder="bank-proofs"
                  onChange={(url) => updateFormFields({ bankDetailsDoc: url }, { save: true })}
                  complianceStatus={getDocCompliance('bankDetailsDoc').status}
                  complianceFeedback={getDocCompliance('bankDetailsDoc').feedback}
                />
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={prevWizardStep}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-bold text-xs flex items-center gap-2 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Documents</span>
                </button>
                <button
                  type="button"
                  onClick={nextWizardStep}
                  className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-bold text-xs flex items-center gap-2 transition"
                >
                  <span>Review & Submit</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* WIZARD STEP 3: Review & Ethical Declaration */}
          {wizardStep === 3 && (
            <form onSubmit={handleWizardSubmit} className="bg-white rounded-md border border-slate-200 p-6 sm:p-8 space-y-6">
              <div className="text-left border-b border-slate-100 pb-4">
                <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Step 3 of 3: Final Review
                </span>
                <h2 className="text-lg font-black text-slate-900 mt-2">Review & Submit Application</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Confirm your kennel information and accept the ethical breeding declaration to submit your application for Admin approval.
                </p>
              </div>

              {/* Summary Review Cards */}
              <div className="space-y-4 text-left text-xs">
                <div className="p-4 rounded-md bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-amber-600" />
                      <span>Facility & Contact Summary</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => setPageMode('LANDING')}
                      className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                    >
                      Edit Basic Details
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-600 text-[11px] pt-1">
                    <div>
                      <span className="text-slate-400 block">Kennel Name:</span>
                      <strong className="text-slate-800">{registeredVendor?.name || regForm.kennelName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">AWBI Reg Number:</span>
                      <strong className="text-slate-800">{formData.kennelRegNumber}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">AWBI Reg Expiry:</span>
                      <strong className="text-slate-800">{formData.kennelRegExpiry || 'Not set'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Municipal License #:</span>
                      <strong className="text-slate-800">{formData.tradeLicenseNumber || 'Not provided'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Trade License Expiry:</span>
                      <strong className="text-slate-800">{formData.tradeLicenseExpiry || 'Not set'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Email Address:</span>
                      <span className="text-slate-800">{registeredVendor?.email || regForm.email}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Mobile:</span>
                      <span className="text-slate-800">{registeredVendor?.phone || regForm.phone}</span>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-slate-200/60">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 block">Facility Address:</span>
                        <button
                          type="button"
                          onClick={() => setWizardStep(1)}
                          className="text-[10px] text-blue-600 hover:underline font-bold"
                        >
                          Edit Location
                        </button>
                      </div>
                      <strong className="text-slate-800">{formData.address || registeredVendor?.address || regForm.city || 'Provided in Step 1'}</strong>
                      {(formData.mapUrl || registeredVendor?.mapUrl) && (
                        <div>
                          <a
                            href={formData.mapUrl || registeredVendor?.mapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-emerald-600 hover:underline font-bold mt-0.5"
                          >
                            <MapPin className="w-2.5 h-2.5 text-emerald-600" />
                            <span>Google Maps Pin 📍</span>
                          </a>
                        </div>
                      )}
                    </div>
                    {(formData.secondaryAddress || registeredVendor?.secondaryAddress) && (
                      <div className="col-span-2 pt-1 border-t border-slate-200/60">
                        <span className="text-slate-400 block text-[10px]">Alternative Facility:</span>
                        <span className="text-slate-800 text-[11px]">{formData.secondaryAddress || registeredVendor?.secondaryAddress}</span>
                        {(formData.secondaryMapUrl || registeredVendor?.secondaryMapUrl) && (
                          <a
                            href={formData.secondaryMapUrl || registeredVendor?.secondaryMapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-sky-600 hover:underline font-bold ml-2"
                          >
                            <span>Alt Maps 📍</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-md bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Uploaded Documents Check</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => setWizardStep(1)}
                      className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                    >
                      Edit Documents
                    </button>
                  </div>
                  <div className="space-y-1.5 text-[11px] pt-1">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>1. AWBI Registration Certificate (Mandatory):</span>
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>2. Breeder Govt ID (Mandatory):</span>
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>3. Municipal / Trade License (Mandatory):</span>
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>4. Bank Proof / Cancelled Cheque (Mandatory):</span>
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                      </span>
                    </div>
                    {formData.vetAffiliationDoc && (
                      <div className="flex items-center justify-between text-slate-700">
                        <span>Vet Clinic Tie-up / MoU:</span>
                        <span className="text-emerald-700 font-bold flex items-center gap-1">
                          <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                        </span>
                      </div>
                    )}
                    {formData.otherDocs.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-200/70">
                        {formData.otherDocs.map((doc, idx) => (
                          <div key={doc.url || idx} className="flex items-center justify-between text-slate-700">
                            <span className="truncate pr-2">{doc.name || `Supporting Document ${idx + 1}`}:</span>
                            <span className="text-emerald-700 font-bold flex items-center gap-1 shrink-0">
                              <Check className="w-3 h-3 text-emerald-600" /> Uploaded Securely
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-md bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-blue-600" />
                      <span>Bank Settlement Account</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => setWizardStep(2)}
                      className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                    >
                      Edit Bank Details
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-600 text-[11px] pt-1">
                    <div>
                      <span className="text-slate-400 block">Beneficiary Name:</span>
                      <strong className="text-slate-800">{formData.bankAccountName || registeredVendor?.bankAccountName || registeredVendor?.name || regForm.contactName || 'Provided via Cheque'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Bank Name:</span>
                      <strong className="text-slate-800">{formData.bankName || 'Provided via Cheque'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Account Number:</span>
                      <strong className="text-slate-800 font-mono">
                        {formData.accountNumber ? `•••• ${formData.accountNumber.slice(-4)}` : 'Attached via Passbook'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">IFSC Code:</span>
                      <strong className="text-slate-800 font-mono uppercase">{formData.ifscCode || 'Attached via Cheque'}</strong>
                      {ifscBranchInfo?.branch && (
                        <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5">
                          {ifscBranchInfo.branch}
                          {ifscBranchInfo.city ? `, ${ifscBranchInfo.city}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Ethical Breeding Declaration Checkbox */}
                <div className="p-4 rounded-md bg-amber-50/70 border border-amber-200">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={formData.ethicalDeclaration}
                      onChange={(e) => setFormData({ ...formData, ethicalDeclaration: e.target.checked })}
                      className="w-4 h-4 rounded text-amber-600 focus:border-slate-900 border-slate-300 mt-0.5"
                    />
                    <div className="text-[11px] text-amber-950 leading-relaxed">
                      <strong className="block text-slate-900 font-bold mb-0.5">Ethical Breeder & AWBI Code Compliance Declaration *</strong>
                      I declare that all submitted details and documents are authentic. Our kennel adheres to the Animal Welfare Board of India (AWBI) ethical breeding codes, ensures 100% deworming and core vaccinations, and agrees to mandatory pre-dispatch veterinary medical clearance for all orders.
                    </div>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={prevWizardStep}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-bold text-xs flex items-center gap-2 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <button
                  type="submit"
                  disabled={wizardSubmitting}
                  className="px-7 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-xs flex items-center gap-2 transition disabled:opacity-50"
                >
                  {wizardSubmitting ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>Submit Application for Admin Approval</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* WIZARD STEP 4: Success & Verification Tracking Screen */}
          {wizardStep === 4 && (
            <div className="bg-white rounded-md border border-slate-200 p-8 sm:p-10 text-center space-y-6">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div>
                <span className="px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-900 border border-amber-300 inline-block mb-3">
                  ⏳ UNDER ADMIN REVIEW
                </span>
                <h2 className="text-2xl font-black text-slate-900">Application Submitted Successfully!</h2>
                <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto mt-2 leading-relaxed">
                  Thank you! Your compliance documents and bank details for{' '}
                  <strong className="text-slate-900">{registeredVendor?.name || regForm.kennelName}</strong> have been securely received.
                </p>
              </div>

              {/* Progress Timeline */}
              <div className="bg-[#fafbfc] border border-slate-200 rounded-md p-5 max-w-md mx-auto text-left text-xs space-y-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-[10px]">
                    ✓
                  </div>
                  <div>
                    <strong className="text-slate-900 block">Step 1: Partner Account Registered</strong>
                    <span className="text-[10px] text-slate-500">Email & phone confirmed</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-[10px]">
                    ✓
                  </div>
                  <div>
                    <strong className="text-slate-900 block">Step 2: Mandatory Compliance Documents Uploaded</strong>
                    <span className="text-[10px] text-slate-500">Stored securely on encrypted cloud storage</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold text-[10px] animate-pulse">
                    ⏳
                  </div>
                  <div>
                    <strong className="text-amber-900 block">Step 3: Furora Admin Document Verification</strong>
                    <span className="text-[10px] text-amber-700">In Progress &bull; Estimated review: 24 to 48 hours</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 opacity-50">
                  <div className="w-6 h-6 rounded-full bg-slate-300 text-slate-600 flex items-center justify-center font-bold text-[10px]">
                    <Lock className="w-3 h-3" />
                  </div>
                  <div>
                    <strong className="text-slate-700 block">Step 4: Breeder Dashboard Activation</strong>
                    <span className="text-[10px] text-slate-400">Add live pet inventory & fulfill orders</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  onClick={() => setPageMode('LANDING')}
                  className="px-5 py-2.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs transition"
                >
                  Return to Home
                </button>
                <Link
                  href="/login"
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-bold text-xs transition"
                >
                  Go to Login Portal
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 3: TRACK / RESUME APPLICATION SCREEN                                  */}
      {/* ========================================================================= */}
      {pageMode === 'TRACK' && (
        <div className="max-w-2xl mx-auto px-4 py-12">
          <div className="bg-white rounded-md border border-slate-200 p-6 sm:p-8 text-left">
            <div className="mb-6 border-b border-slate-100 pb-4">
              <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                Application Status
              </span>
              <h2 className="text-xl font-black text-slate-900 mt-2">Track Your Partner Application</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter your registered mobile number or email address to check your verification status or resume editing.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLookupStatus();
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Registered Email Address or Phone
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    placeholder="Enter email e.g. breeder@royalpaws.com"
                    value={trackEmail}
                    onChange={(e) => setTrackEmail(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-slate-200 focus:outline-none focus:border-slate-900 focus:border-amber-500 text-xs text-slate-800 transition"
                  />
                </div>
              </div>

              {trackError && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {trackError}
                </div>
              )}

              <button
                type="submit"
                disabled={trackingLoading}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-bold text-xs flex items-center justify-center gap-2 transition"
              >
                {trackingLoading ? 'Checking...' : 'Check Status'}
              </button>
            </form>

            {/* Display Application Results */}
            {trackResult && (
              <div className="mt-8 pt-6 border-t border-slate-100 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">{trackResult.name}</h3>
                    {trackResult.email || trackResult.phone ? (
                      <p className="text-xs text-slate-500">
                        {[trackResult.email, trackResult.phone].filter(Boolean).join(' • ')}
                      </p>
                    ) : trackResult.kennelRegNumber ? (
                      <p className="text-xs text-slate-500 font-mono">Reg #{trackResult.kennelRegNumber}</p>
                    ) : null}
                  </div>
                  <div>
                    {trackResult.onboardingStatus === 'APPROVED' ? (
                      <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                        ✓ APPROVED
                      </span>
                    ) : trackResult.onboardingStatus === 'CHANGES_REQUESTED' ? (
                      <span className="px-3 py-1 rounded-full text-xs font-black bg-orange-100 text-orange-900 border border-orange-300 animate-pulse">
                        ⚠️ ACTION REQUIRED
                      </span>
                    ) : trackResult.onboardingStatus === 'REJECTED' ? (
                      <span className="px-3 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-800 border border-rose-300">
                        DECLINED
                      </span>
                    ) : (
                      <span className="px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800 border border-amber-300">
                        ⏳ UNDER REVIEW
                      </span>
                    )}
                  </div>
                </div>

                {trackResult.onboardingStatus === 'APPROVED' && (
                  <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <p className="font-bold">Your kennel is verified and approved!</p>
                    <p className="mt-1">You have full access to add live pets and receive customer assignments.</p>
                    <Link
                      href="/login"
                      className="inline-block mt-3 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-md font-bold transition"
                    >
                      Login to Breeder Dashboard &rarr;
                    </Link>
                  </div>
                )}

                {trackResult.onboardingStatus === 'CHANGES_REQUESTED' && (
                  <div className="p-4 rounded-md bg-orange-50 border border-orange-300 text-xs text-orange-950 space-y-2">
                    <strong className="font-bold text-orange-900">Admin Document Feedback:</strong>
                    <p className="whitespace-pre-wrap">{trackResult.onboardingNotes}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={() => {
                          if (trackResult.phone && trackResult.email) {
                            setRegisteredVendor(trackResult);
                            setPageMode('WIZARD');
                            setWizardStep(1);
                          } else {
                            if (trackEmail.includes('@')) {
                              setRegForm((prev) => ({
                                ...prev,
                                email: trackEmail.trim(),
                                kennelName: trackResult.name || prev.kennelName,
                              }));
                            }
                            setResumeBanner(
                              `Verify your Email OTP below to securely unlock and update flagged compliance documents for ${trackResult.name || trackEmail}.`
                            );
                            setPageMode('LANDING');
                          }
                        }}
                        className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-md font-bold transition flex items-center gap-1.5"
                      >
                        <span>{trackResult.phone ? 'Update Flagged Documents Now' : 'Verify Email & Resume Application'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      {!trackResult.phone && (
                        <Link
                          href="/login"
                          className="px-3.5 py-2 bg-white border border-orange-300 text-orange-900 hover:bg-orange-100 rounded-md font-bold transition"
                        >
                          Already have a password? Sign in
                        </Link>
                      )}
                    </div>
                  </div>
                )}

                {trackResult.onboardingStatus === 'DRAFT' && (
                  <div className="p-4 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <p className="font-bold">Registration in Progress</p>
                    <p className="mt-0.5">Please upload your compliance documents to submit for approval.</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => {
                          if (trackResult.phone && trackResult.email) {
                            setRegisteredVendor(trackResult);
                            setPageMode('WIZARD');
                            setWizardStep(1);
                          } else {
                            if (trackEmail.includes('@')) {
                              setRegForm((prev) => ({
                                ...prev,
                                email: trackEmail.trim(),
                                kennelName: trackResult.name || prev.kennelName,
                              }));
                            }
                            setResumeBanner(
                              `Complete quick registration & Email OTP verification below to unlock document upload for ${trackResult.name || trackEmail}.`
                            );
                            setPageMode('LANDING');
                          }
                        }}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold transition flex items-center gap-1.5"
                      >
                        <span>{trackResult.phone ? 'Continue Filling Documents' : 'Verify Email & Continue'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      {!trackResult.phone && (
                        <Link
                          href="/login"
                          className="px-3.5 py-2 bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 rounded-md font-bold transition"
                        >
                          Already have a password? Sign in
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
