/**
 * Detects internal non-routable placeholder emails stored solely to satisfy
 * SQLite's NOT NULL UNIQUE constraint on User.email for phone-only buyers.
 */
export function isSyntheticPlaceholderEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  return clean.endsWith('@customer.furora.in') || /^customer_wc_.*@furora\.in$/.test(clean);
}

/**
 * Returns the real user-provided email address, or null if blank/invalid/synthetic.
 */
export function getRealEmail(email?: string | null): string | null {
  const clean = String(email || '').trim();
  if (!clean || !clean.includes('@')) return null;
  if (isSyntheticPlaceholderEmail(clean)) return null;
  return clean;
}
