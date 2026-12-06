import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { checkAndSendBreederExpiryAlerts } from '@/lib/breeder-compliance';

export const dynamic = 'force-dynamic';

/**
 * GET / POST /api/alerts/breeder-certificates
 * Runs the 7-day pre-expiry & expiry-day alert sweep across all breeders/sellers.
 * Accessible by logged-in ADMIN or scheduled cron with CRON_SECRET bearer token.
 */
async function handleAlertSweep(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const cronSecret = process.env.CRON_SECRET || '';
    const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (!isCronAuthorized) {
      const user = await getCurrentUser(req);
      if (!user || user.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, error: 'Admin authorization required to run compliance alert sweep' },
          { status: 403 }
        );
      }
    }

    const result = await checkAndSendBreederExpiryAlerts({ force: true });
    return NextResponse.json({
      success: true,
      data: result,
      message: `Checked ${result.checked} breeder accounts; dispatched ${result.sent} expiry alert emails.`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Certificate expiry sweep failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleAlertSweep(req);
}

export async function POST(req: NextRequest) {
  return handleAlertSweep(req);
}
