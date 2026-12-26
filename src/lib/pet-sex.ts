export type NormalizedPetSex = 'MALE' | 'FEMALE';

/**
 * Normalizes order preferredGender to a strict required sex ('MALE' | 'FEMALE'),
 * or null when unrestricted ('ANY', empty, undefined, null).
 */
export function normalizeRequiredSex(value?: string | null): NormalizedPetSex | null {
  const s = String(value || '').trim().toUpperCase();
  if (s === 'MALE' || s === 'M') return 'MALE';
  if (s === 'FEMALE' || s === 'F') return 'FEMALE';
  return null;
}

export function normalizePetSex(value?: string | null): NormalizedPetSex | null {
  const s = String(value || '').trim().toUpperCase();
  if (s === 'MALE' || s === 'M') return 'MALE';
  if (s === 'FEMALE' || s === 'F') return 'FEMALE';
  return null;
}

/**
 * Returns true if the order requires a specific sex ('MALE' | 'FEMALE')
 * and the given pet has a different sex.
 */
export function hasSexMismatch(
  preferredGender?: string | null,
  petSex?: string | null
): boolean {
  const req = normalizeRequiredSex(preferredGender);
  const actual = normalizePetSex(petSex);
  if (!req || !actual) return false;
  return req !== actual;
}
