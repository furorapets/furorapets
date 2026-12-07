import QRCode from 'qrcode';
import { appendQrToken } from './qr-auth';

const ALLOWED_PROD_HOSTS = new Set(['breeder.furora.in', 'furora.in', 'www.furora.in']);

function isAllowedOrigin(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const hostname = parsed.hostname.toLowerCase();

    if (ALLOWED_PROD_HOSTS.has(hostname) || hostname.endsWith('.furora.in')) {
      return parsed.protocol === 'https:' || process.env.NODE_ENV !== 'production';
    }

    const configuredHosts = [
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.NEXTAUTH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    ]
      .filter(Boolean)
      .map((u) => {
        try {
          return new URL(String(u)).hostname.toLowerCase();
        } catch {
          return '';
        }
      })
      .filter(Boolean);

    if (configuredHosts.includes(hostname)) {
      return parsed.protocol === 'https:' || process.env.NODE_ENV !== 'production';
    }

    if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL && ['localhost', '127.0.0.1'].includes(hostname)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function resolveBaseUrl(explicitUrl?: string): string {
  if (explicitUrl && isAllowedOrigin(explicitUrl)) {
    const clean = explicitUrl.replace(/\/$/, '');
    if (!clean.includes('localhost') || (process.env.NODE_ENV !== 'production' && !process.env.VERCEL)) {
      return clean;
    }
  }

  // Next.js public app URL
  if (process.env.NEXT_PUBLIC_APP_URL && isAllowedOrigin(process.env.NEXT_PUBLIC_APP_URL) && !process.env.NEXT_PUBLIC_APP_URL.includes('localhost')) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }

  // Vercel deployment URLs
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`.replace(/\/$/, '');
  }

  // In browser context
  if (typeof window !== 'undefined' && window.location?.origin && isAllowedOrigin(window.location.origin)) {
    return window.location.origin.replace(/\/$/, '');
  }

  // Default production domain
  return 'https://breeder.furora.in';
}

export async function generatePetQr(petId: string, baseUrl?: string): Promise<{
  verificationUrl: string;
  qrCodeUrl: string;
}> {
  const rootUrl = resolveBaseUrl(baseUrl);
  const verificationUrl = appendQrToken(`${rootUrl}/pets/${petId}`, petId, 'PET');
  const qrCodeUrl = await QRCode.toDataURL(verificationUrl, {
    width: 360,
    margin: 2,
    color: {
      dark: '#0f172a', // Slate 900
      light: '#ffffff',
    },
    errorCorrectionLevel: 'M',
  });

  return {
    verificationUrl,
    qrCodeUrl,
  };
}
