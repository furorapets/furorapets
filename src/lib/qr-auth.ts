import crypto from 'crypto';

const QR_SECRET =
  process.env.QR_TOKEN_SECRET ||
  process.env.SESSION_SECRET ||
  'furora_enterprise_saas_qr_hmac_secret_2026';

export type QrTokenScope = 'RECORD' | 'PET';

function computeHmac(scope: QrTokenScope, subject: string): string {
  const normalized = subject.trim();
  return crypto
    .createHmac('sha256', QR_SECRET)
    .update(`FURORA_QR_V1:${scope}:${normalized}`)
    .digest('base64url');
}

/**
 * Generates a deterministic HMAC-SHA256 access token bound to a specific Order ID or Pet ID.
 */
export function generateQrAccessToken(subject: string, scope: QrTokenScope = 'RECORD'): string {
  if (!subject || !subject.trim()) return '';
  return computeHmac(scope, subject);
}

/**
 * Timing-safe verification of an HMAC QR token against one or more valid subject identifiers
 * (for example, either friendly orderId like FUR-ORD-000123 or internal CUID id).
 */
export function verifyQrAccessToken(
  token: string | null | undefined,
  validSubjects: (string | null | undefined)[],
  scope: QrTokenScope = 'RECORD'
): boolean {
  if (!token || typeof token !== 'string') return false;
  const cleanToken = token.trim();
  if (!cleanToken) return false;

  const tokenBuf = Buffer.from(cleanToken);
  for (const subject of validSubjects) {
    if (!subject || !subject.trim()) continue;
    const expected = computeHmac(scope, subject);
    const expectedBuf = Buffer.from(expected);
    if (
      tokenBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Appends ?t=<hmac> cleanly to a relative or absolute QR URL.
 */
export function appendQrToken(url: string, subject: string, scope: QrTokenScope = 'RECORD'): string {
  const token = generateQrAccessToken(subject, scope);
  if (!token) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}t=${encodeURIComponent(token)}`;
}
