import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req, { includeDocs: true });
    
    if (!currentUser) {
      return NextResponse.json(
        {
          success: true,
          user: null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        user: currentUser,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('Auth /me error:', error);
    return NextResponse.json({
      success: false,
      error: error?.message || 'Authentication lookup failed',
      user: null,
    }, { status: 500 });
  }
}
