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

/**
 * Resolves the active deliverable customer email for an order, ignoring any
 * synthetic placeholder on Order.customerEmail so synced User.email always wins.
 */
export function resolveOrderCustomerEmail(order?: {
  customerEmail?: string | null;
  customerContact?: string | null;
  customer?: { email?: string | null } | null;
} | null): string | null {
  if (!order) return null;
  const fromOrder = getRealEmail(order.customerEmail);
  if (fromOrder) return fromOrder.toLowerCase();
  const fromContact =
    order.customerContact && order.customerContact.includes('@')
      ? getRealEmail(order.customerContact)
      : null;
  if (fromContact) return fromContact.toLowerCase();
  const fromUser = getRealEmail(order.customer?.email);
  return fromUser ? fromUser.toLowerCase() : null;
}
