import { NextRequest, NextResponse } from 'next/server';
import {
  getIfscValidationError,
  lookupIfscDirectory,
  normalizeIfsc,
} from '@/lib/bank-validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bank/verify-ifsc?ifsc=HDFC0001234
 * Validates Indian IFSC format (11 chars) and resolves Bank & Branch details from the official directory.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawIfsc = searchParams.get('ifsc') || '';
  const ifsc = normalizeIfsc(rawIfsc);

  const formatError = getIfscValidationError(ifsc);
  if (formatError) {
    return NextResponse.json(
      { success: false, code: 'INVALID_FORMAT', error: formatError },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const outcome = await lookupIfscDirectory(ifsc);
  if (outcome.status === 'NOT_FOUND') {
    return NextResponse.json(
      {
        success: false,
        code: 'IFSC_NOT_FOUND',
        error: `IFSC code "${ifsc}" was not found in the banking directory. Please verify against your cheque or passbook.`,
      },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (outcome.status === 'UNAVAILABLE') {
    return NextResponse.json(
      {
        success: false,
        code: 'LOOKUP_UNAVAILABLE',
        error: 'Live IFSC directory check is temporarily unavailable. Format is valid — please double-check against your cheque.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: outcome.data,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
