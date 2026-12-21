export const INDIAN_ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/;
export const INDIAN_IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function sanitizeAccountNumberInput(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, 18);
}

export function normalizeAccountNumber(raw: string | null | undefined): string {
  return String(raw || '').replace(/\s+/g, '').trim();
}

export function normalizeIfsc(raw: string | null | undefined): string {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

export function isValidAccountNumber(raw: string | null | undefined): boolean {
  const clean = normalizeAccountNumber(raw);
  return INDIAN_ACCOUNT_NUMBER_REGEX.test(clean);
}

export function isValidIfsc(raw: string | null | undefined): boolean {
  const clean = normalizeIfsc(raw);
  return INDIAN_IFSC_REGEX.test(clean);
}

export function getIfscValidationError(raw: string | null | undefined): string | null {
  const clean = normalizeIfsc(raw);
  if (!clean) return 'IFSC Code is required.';
  if (clean.length !== 11) {
    return `IFSC Code must be exactly 11 characters (entered ${clean.length}). Example: HDFC0001234.`;
  }
  if (!INDIAN_IFSC_REGEX.test(clean)) {
    return 'Invalid IFSC format. Must be 4 letters, followed by 0, then 6 letters/digits (e.g. HDFC0001234).';
  }
  return null;
}

export function getAccountNumberValidationError(raw: string | null | undefined): string | null {
  const clean = normalizeAccountNumber(raw);
  if (!clean) return 'Bank Account Number is required.';
  if (!/^\d+$/.test(clean)) {
    return 'Bank Account Number must contain digits only.';
  }
  if (clean.length < 9 || clean.length > 18) {
    return `Bank Account Number must be between 9 and 18 digits (entered ${clean.length}).`;
  }
  return null;
}

export function validateBankAccountFields(input: {
  bankAccountNumber?: string | null;
  confirmAccountNumber?: string | null;
  bankIfsc?: string | null;
  requireConfirm?: boolean;
}): { valid: boolean; error?: string; accountNumber?: string; ifsc?: string } {
  const cleanAcc = normalizeAccountNumber(input.bankAccountNumber);
  const cleanIfsc = normalizeIfsc(input.bankIfsc);

  const accErr = getAccountNumberValidationError(cleanAcc);
  if (accErr) return { valid: false, error: accErr };

  if (input.requireConfirm) {
    const cleanConfirm = normalizeAccountNumber(input.confirmAccountNumber);
    if (!cleanConfirm) {
      return { valid: false, error: 'Please re-enter your Bank Account Number to confirm.' };
    }
    if (cleanAcc !== cleanConfirm) {
      return { valid: false, error: 'Bank Account Numbers do not match. Please double-check every digit.' };
    }
  }

  const ifscErr = getIfscValidationError(cleanIfsc);
  if (ifscErr) return { valid: false, error: ifscErr };

  return { valid: true, accountNumber: cleanAcc, ifsc: cleanIfsc };
}

export interface IfscDirectoryDetails {
  ifsc: string;
  bank: string;
  branch: string;
  city: string;
  state: string;
  address: string;
}

export type IfscLookupOutcome =
  | { status: 'FOUND'; data: IfscDirectoryDetails }
  | { status: 'NOT_FOUND' }
  | { status: 'UNAVAILABLE' };

export async function lookupIfscDirectory(rawIfsc: string): Promise<IfscLookupOutcome> {
  const ifsc = normalizeIfsc(rawIfsc);
  if (!isValidIfsc(ifsc)) {
    return { status: 'NOT_FOUND' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://ifsc.razorpay.com/${encodeURIComponent(ifsc)}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (res.status === 404) {
      return { status: 'NOT_FOUND' };
    }
    if (!res.ok) {
      return { status: 'UNAVAILABLE' };
    }

    const json = await res.json();
    if (!json || !json.IFSC || !json.BANK) {
      return { status: 'NOT_FOUND' };
    }

    return {
      status: 'FOUND',
      data: {
        ifsc: String(json.IFSC).toUpperCase(),
        bank: String(json.BANK || '').trim(),
        branch: String(json.BRANCH || '').trim(),
        city: String(json.CITY || '').trim(),
        state: String(json.STATE || '').trim(),
        address: String(json.ADDRESS || '').trim(),
      },
    };
  } catch {
    return { status: 'UNAVAILABLE' };
  }
}
