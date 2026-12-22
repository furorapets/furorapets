export interface DocReviewEntry {
  status: 'VERIFIED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW';
  reason?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type DocReviewMap = Record<string, DocReviewEntry>;

export function parseDocReviewStatus(raw: unknown): DocReviewMap {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: DocReviewMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        v &&
        typeof v === 'object' &&
        ['VERIFIED', 'NEEDS_UPDATE', 'PENDING_REVIEW'].includes((v as any).status)
      ) {
        result[k] = {
          status: (v as any).status,
          ...((v as any).reason ? { reason: String((v as any).reason) } : {}),
          ...((v as any).updatedAt ? { updatedAt: String((v as any).updatedAt) } : {}),
          ...((v as any).updatedBy ? { updatedBy: String((v as any).updatedBy) } : {}),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function getFlaggedDocKeys(map: DocReviewMap): string[] {
  return Object.entries(map)
    .filter(([, entry]) => entry?.status === 'NEEDS_UPDATE')
    .map(([key]) => key);
}

export function getOtherDocKey(doc: { id?: string | null } | null | undefined, idx: number): string {
  const rawId = doc?.id ? String(doc.id).trim() : '';
  return rawId ? `other:${rawId}` : `other:${idx}`;
}

export function isExpiryDatePassed(input: string | Date | null | undefined): boolean {
  if (!input) return false;
  const rawStr = typeof input === 'string' ? input.trim() : '';
  let expiryDay = '';
  if (/^\d{4}-\d{2}-\d{2}/.test(rawStr)) {
    expiryDay = rawStr.slice(0, 10);
  } else {
    const d = typeof input === 'string' ? new Date(input) : input;
    if (Number.isNaN(d.getTime())) return false;
    expiryDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  }
  if (!expiryDay) return false;
  const todayDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return expiryDay <= todayDay;
}
