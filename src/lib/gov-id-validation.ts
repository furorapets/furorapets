export type GovIdType = 'AADHAAR' | 'PAN' | 'DRIVING_LICENSE' | 'VOTER_ID' | 'PASSPORT';

export interface GovIdOption {
  value: GovIdType;
  label: string;
  placeholder: string;
  maxLength: number;
  helper: string;
}

export const GOV_ID_OPTIONS: GovIdOption[] = [
  {
    value: 'AADHAAR',
    label: 'Aadhaar Card (12-digit)',
    placeholder: '2345 6789 0123',
    maxLength: 14, // 12 digits + 2 spaces
    helper: 'Checks 12 digits (starts 2–9) & checksum. Stored masked as XXXX XXXX 1234.',
  },
  {
    value: 'PAN',
    label: 'PAN Card',
    placeholder: 'ABCDE1234F',
    maxLength: 10,
    helper: 'Format: 5 letters, 4 digits, 1 letter.',
  },
  {
    value: 'DRIVING_LICENSE',
    label: 'Driving License',
    placeholder: 'TN0120200012345',
    maxLength: 20,
    helper: 'State code + license number (8–20 characters).',
  },
  {
    value: 'VOTER_ID',
    label: 'Voter ID (EPIC)',
    placeholder: 'ABC1234567',
    maxLength: 10,
    helper: 'Format: 3 letters followed by 7 digits.',
  },
  {
    value: 'PASSPORT',
    label: 'Passport',
    placeholder: 'K1234567',
    maxLength: 8,
    helper: 'Format: 1 letter followed by 7 digits.',
  },
];

// Official Verhoeff dihedral D5 multiplication table
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

// Verhoeff permutation table
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function isValidVerhoeff(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
}

export function formatGovIdInput(type: GovIdType, raw: string): string {
  if (type === 'AADHAAR') {
    const digits = raw.replace(/\D/g, '').slice(0, 12);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  }
  return raw.toUpperCase().replace(/[^A-Z0-9\-/]/g, '');
}

export function validateGovId(
  type: GovIdType,
  raw: string
): { valid: boolean; error?: string; normalized: string; maskedForStorage: string } {
  const input = String(raw || '').trim();
  if (!input) {
    return { valid: false, error: 'Government ID number is required.', normalized: '', maskedForStorage: '' };
  }

  if (type === 'AADHAAR') {
    const digits = input.replace(/\D/g, '');
    if (digits.length !== 12) {
      return {
        valid: false,
        error: `Aadhaar number must be exactly 12 digits (entered ${digits.length}).`,
        normalized: digits,
        maskedForStorage: '',
      };
    }
    if (!/^[2-9]/.test(digits)) {
      return {
        valid: false,
        error: 'Invalid Aadhaar number — valid Aadhaar numbers start with digits 2–9.',
        normalized: digits,
        maskedForStorage: '',
      };
    }
    if (!isValidVerhoeff(digits)) {
      return {
        valid: false,
        error: 'Invalid Aadhaar checksum — please re-check all 12 digits for typos.',
        normalized: digits,
        maskedForStorage: '',
      };
    }
    const formatted = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
    return {
      valid: true,
      normalized: formatted,
      maskedForStorage: `Aadhaar: XXXX XXXX ${digits.slice(-4)}`,
    };
  }

  const clean = input.toUpperCase().replace(/\s+/g, '');

  if (type === 'PAN') {
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(clean)) {
      return {
        valid: false,
        error: 'Invalid PAN format — expected 10 characters like ABCDE1234F.',
        normalized: clean,
        maskedForStorage: '',
      };
    }
    return { valid: true, normalized: clean, maskedForStorage: `PAN: ${clean}` };
  }

  if (type === 'VOTER_ID') {
    if (!/^[A-Z]{3}[0-9]{7}$/.test(clean)) {
      return {
        valid: false,
        error: 'Invalid Voter ID (EPIC) format — expected 3 letters + 7 digits (e.g. ABC1234567).',
        normalized: clean,
        maskedForStorage: '',
      };
    }
    return { valid: true, normalized: clean, maskedForStorage: `Voter ID: ${clean}` };
  }

  if (type === 'PASSPORT') {
    if (!/^[A-Z][0-9]{7}$/.test(clean)) {
      return {
        valid: false,
        error: 'Invalid Indian Passport format — expected 1 letter + 7 digits (e.g. K1234567).',
        normalized: clean,
        maskedForStorage: '',
      };
    }
    return { valid: true, normalized: clean, maskedForStorage: `Passport: ${clean}` };
  }

  // DRIVING_LICENSE
  if (!/^[A-Z]{2}[A-Z0-9\-/]{6,18}$/.test(clean)) {
    return {
      valid: false,
      error: 'Invalid Driving License format — start with 2-letter state code (8–20 chars).',
      normalized: clean,
      maskedForStorage: '',
    };
  }
  return { valid: true, normalized: clean, maskedForStorage: `DL: ${clean}` };
}
