import { NextRequest, NextResponse } from 'next/server';
import { isR2Configured, uploadToR2 } from '@/lib/r2';
import { isOptimizableImage, optimizeImage } from '@/lib/image-optimizer';
import { getCurrentUser } from '@/lib/auth';
import { checkPublicUploadRateLimit } from '@/lib/rate-limiter';
import path from 'path';
import fs from 'fs';

export const dynamic = 'force-dynamic';

const MAX_STANDARD_BYTES = 20 * 1024 * 1024; // 20 MB images / PDFs
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB video clips
const ALLOWED_MIME_TYPES = new Set([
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
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.pdf', '.mp4', '.webm', '.mov']);
const PUBLIC_ONBOARDING_FOLDERS = new Set([
  'compliance',
  'onboarding',
  'vendor-onboarding',
  'kennel-certs',
  'breeder-kyc',
  'trade-licenses',
  'other-docs',
  'bank-proofs',
  'vet-certs',
]);

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawFolder = (formData.get('folder') as string) || 'compliance';
    const folder = rawFolder
      .split('/')
      .map((seg) => seg.replace(/[^a-zA-Z0-9_-]/g, ''))
      .filter(Boolean)
      .join('/') || 'compliance';
    const rootFolder = folder.split('/')[0];

    if (!user) {
      if (!PUBLIC_ONBOARDING_FOLDERS.has(rootFolder)) {
        return NextResponse.json(
          { success: false, error: 'Authentication required to upload files to this folder.' },
          { status: 401 }
        );
      }
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const rate = checkPublicUploadRateLimit(ip);
      if (!rate.allowed) {
        return NextResponse.json(
          { success: false, error: `Too many uploads from this IP. Retry in ${rate.retryAfterSeconds}s.` },
          { status: 429 }
        );
      }
    }

    if (!file) {
      return NextResponse.json({ success: false, error: 'No file uploaded' }, { status: 400 });
    }

    let buffer: any = Buffer.from(await file.arrayBuffer());
    let mimeType = (file.type || 'application/octet-stream').toLowerCase();
    let originalName = file.name || 'upload';
    const ext = path.extname(originalName).toLowerCase();

    if (
      (mimeType && mimeType !== 'application/octet-stream' && !ALLOWED_MIME_TYPES.has(mimeType)) ||
      (ext && !ALLOWED_EXTENSIONS.has(ext))
    ) {
      return NextResponse.json(
        { success: false, error: 'Unsupported file format. Only JPG, PNG, WEBP, HEIC, PDF, MP4, WEBM, and MOV files are allowed.' },
        { status: 400 }
      );
    }

    const isVideo = mimeType.startsWith('video/') || ['.mp4', '.webm', '.mov'].includes(ext);
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_STANDARD_BYTES;
    if (file.size > maxBytes) {
      return NextResponse.json(
        { success: false, error: `File size exceeds maximum limit (${isVideo ? '100 MB' : '20 MB'}).` },
        { status: 413 }
      );
    }

    const originalSize = buffer.length;
    let savingsPercent = 0;
    let isOptimized = false;

    // 1. Super-compress and optimize raster images using Sharp
    if (isOptimizableImage(mimeType, originalName)) {
      try {
        const optimizationResult = await optimizeImage(buffer, {
          maxWidth: 1600,
          maxHeight: 1600,
          quality: 80,
          effort: 6,
        });

        if (optimizationResult.isOptimized) {
          buffer = optimizationResult.buffer;
          mimeType = optimizationResult.contentType; // 'image/webp'
          savingsPercent = optimizationResult.savingsPercent;
          isOptimized = true;

          // Replace extension with .webp
          const baseName = originalName.substring(0, originalName.lastIndexOf('.')) || originalName;
          originalName = `${baseName}.webp`;

          console.log(
            `[Image Optimizer] Compressed ${file.name}: ${(originalSize / 1024).toFixed(1)} KB -> ${(
              buffer.length / 1024
            ).toFixed(1)} KB (${savingsPercent}% saved)`
          );
        }
      } catch (optErr: any) {
        console.warn('[Image Optimizer] Compression skipped due to error:', optErr.message);
      }
    }

    const sanitizedName = originalName.replace(/[^a-zA-Z0-9.-]/g, '_');
    const uniqueKey = `${folder}/${Date.now()}-${sanitizedName}`;

    // 2. Stream to Cloudflare R2 Cloud Storage
    if (isR2Configured()) {
      try {
        const { fileUrl } = await uploadToR2(uniqueKey, buffer, mimeType, {
          'original-filename': encodeURIComponent(file.name),
          'optimized': String(isOptimized),
          'savings-percent': `${savingsPercent}%`,
        });

        return NextResponse.json({
          success: true,
          url: fileUrl,
          fileName: originalName,
          fileSize: buffer.length,
          originalSize,
          savingsPercent,
          isOptimized,
          mimeType,
          storage: 'CLOUDFLARE_R2',
        });
      } catch (r2Err: any) {
        console.warn('R2 upload failed, falling back to local disk:', r2Err);
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json(
            { success: false, error: 'Document storage service is temporarily unavailable. Please try again.' },
            { status: 503 }
          );
        }
      }
    }

    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Cloud document storage is not configured in production.' },
        { status: 503 }
      );
    }

    // 3. Local Disk Fallback in dev
    const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const localFileName = `${Date.now()}-${sanitizedName}`;
    const localFilePath = path.join(uploadsDir, localFileName);
    await fs.promises.writeFile(localFilePath, buffer);

    const localUrl = `/uploads/${localFileName}`;

    return NextResponse.json({
      success: true,
      url: localUrl,
      fileName: originalName,
      fileSize: buffer.length,
      originalSize,
      savingsPercent,
      isOptimized,
      mimeType,
      storage: 'LOCAL_DISK',
    });
  } catch (error: any) {
    console.error('File upload error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to upload document' },
      { status: 500 }
    );
  }
}
