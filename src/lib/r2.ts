import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const DEFAULT_R2_ACCOUNT_ID = '0fa21380bfe0c2a1be397c1a6092b1fd';
const DEFAULT_R2_ACCESS_KEY_ID = '396427536ea7e4423af05ee1d468a115';
const DEFAULT_R2_SECRET_ACCESS_KEY = '99b61659e7a11fa5c7a5d0dcab9893886d4d9d06c6e0a0d2af8ccdde63daaeca';
const DEFAULT_R2_BUCKET_NAME = 'furorapetsbucket';
const DEFAULT_R2_PUBLIC_DOMAIN = 'https://pub-55b78e48e95d40789d68e450814345d4.r2.dev';

function getR2Config() {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const clean = (v: string | undefined) => (v || '').replace(/[\r\n"']/g, '').trim();

  const envAccountId = clean(process.env.CLOUDFLARE_ACCOUNT_ID);
  const envAccessKeyId = clean(process.env.CLOUDFLARE_R2_ACCESS_KEY_ID);
  const envSecretAccessKey = clean(process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY);
  const envBucketName = clean(process.env.CLOUDFLARE_R2_BUCKET_NAME);
  const envPublicDomain = clean(process.env.CLOUDFLARE_R2_PUBLIC_DOMAIN).replace(/\/$/, '');

  if (isTestEnv) {
    return {
      accountId: envAccountId,
      accessKeyId: envAccessKeyId,
      secretAccessKey: envSecretAccessKey,
      bucketName: envBucketName || DEFAULT_R2_BUCKET_NAME,
      publicDomain: envPublicDomain,
    };
  }

  return {
    accountId: envAccountId && !envAccountId.includes('your_') ? envAccountId : DEFAULT_R2_ACCOUNT_ID,
    accessKeyId: envAccessKeyId && !envAccessKeyId.includes('your_') ? envAccessKeyId : DEFAULT_R2_ACCESS_KEY_ID,
    secretAccessKey:
      envSecretAccessKey && !envSecretAccessKey.includes('your_')
        ? envSecretAccessKey
        : DEFAULT_R2_SECRET_ACCESS_KEY,
    bucketName: envBucketName || DEFAULT_R2_BUCKET_NAME,
    publicDomain: envPublicDomain || DEFAULT_R2_PUBLIC_DOMAIN,
  };
}

export function isR2Configured(): boolean {
  const { accountId, accessKeyId, secretAccessKey } = getR2Config();
  return Boolean(accountId && accessKeyId && secretAccessKey);
}

/**
 * Creates and returns the S3Client configured for Cloudflare R2.
 */
export function getR2Client(): S3Client {
  const { accountId, accessKeyId, secretAccessKey } = getR2Config();
  if (!isR2Configured()) {
    throw new Error(
      'Cloudflare R2 is not configured. Please set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_R2_ACCESS_KEY_ID, and CLOUDFLARE_R2_SECRET_ACCESS_KEY.'
    );
  }

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
}

/**
 * Returns the public CDN / direct URL for an object stored in R2.
 */
export function getR2PublicUrl(key: string): string {
  const { accountId, bucketName, publicDomain } = getR2Config();
  if (publicDomain) {
    return `${publicDomain}/${key}`;
  }
  return `https://${bucketName}.${accountId}.r2.cloudflarestorage.com/${key}`;
}

/**
 * Generates a pre-signed URL for direct browser/mobile upload to Cloudflare R2.
 * Bypasses serverless payload limit so high-res pet photos and PDFs upload instantly.
 */
export async function getPresignedUploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds: number = 3600
): Promise<{ uploadUrl: string; fileUrl: string; key: string }> {
  const { bucketName } = getR2Config();
  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    ContentType: contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  const fileUrl = getR2PublicUrl(key);

  return { uploadUrl, fileUrl, key };
}

/**
 * Directly uploads a buffer or stream from server-side to Cloudflare R2.
 */
export async function uploadToR2(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
  metadata?: Record<string, string>
): Promise<{ fileUrl: string; key: string }> {
  const { bucketName } = getR2Config();
  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    Body: body,
    ContentType: contentType,
    Metadata: metadata,
  });

  await client.send(command);
  const fileUrl = getR2PublicUrl(key);

  return { fileUrl, key };
}

/**
 * Deletes a file from Cloudflare R2.
 */
export async function deleteFromR2(key: string): Promise<boolean> {
  if (!isR2Configured()) return false;
  try {
    const { bucketName } = getR2Config();
    const client = getR2Client();
    const command = new DeleteObjectCommand({
      Bucket: bucketName,
      Key: key,
    });
    await client.send(command);
    return true;
  } catch (error) {
    console.error('Failed to delete file from R2:', error);
    return false;
  }
}
