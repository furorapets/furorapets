import { NextRequest, NextResponse } from 'next/server';
import { isR2Configured, getPresignedUploadUrl } from '@/lib/r2';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const ALLOWED_UPLOAD_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const { fileName, fileType, folder = 'uploads' } = body;

    if (!fileName || !fileType) {
      return NextResponse.json(
        { success: false, error: 'fileName and fileType are required' },
        { status: 400 }
      );
    }

    const normalizedMime = String(fileType).trim().toLowerCase();
    if (!ALLOWED_UPLOAD_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        { success: false, error: `Unsupported file type '${normalizedMime}'. Allowed: JPG, PNG, WEBP, PDF, MP4, MOV.` },
        { status: 400 }
      );
    }

    const safeFolder = String(folder).replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
    const sanitizedFileName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const uniqueKey = `${safeFolder}/${Date.now()}-${sanitizedFileName}`;

    // If Cloudflare R2 is configured, return true presigned S3 upload URL
    if (isR2Configured()) {
      const { uploadUrl, fileUrl, key } = await getPresignedUploadUrl(uniqueKey, normalizedMime, 3600);
      return NextResponse.json({
        success: true,
        data: {
          uploadUrl,
          fileUrl,
          key,
          storageProvider: 'CLOUDFLARE_R2',
        },
      });
    }

    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
      return NextResponse.json(
        { success: false, error: 'Cloud object storage is not configured on this server.' },
        { status: 503 }
      );
    }

    // Fallback in dev/test mode only
    const fallbackUrl = `https://r2-mock.furora.com/${uniqueKey}`;
    return NextResponse.json({
      success: true,
      data: {
        uploadUrl: fallbackUrl,
        fileUrl: fallbackUrl,
        key: uniqueKey,
        storageProvider: 'LOCAL_MOCK',
        note: 'Cloudflare R2 keys not set; returning development mock URL.',
      },
    });
  } catch (error: any) {
    console.error('Storage presigned URL error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to generate storage upload URL' },
      { status: 500 }
    );
  }
}
