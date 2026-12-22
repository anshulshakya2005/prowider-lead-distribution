import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

/**
 * POST /api/subscribe
 * Creates a PENDING payment record only.
 * NEVER activates subscription or resets provider quota directly!
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
        { status: 400 }
      );
    }

    const payment = await prowider.createSubscription({
      providerCode: String(body.providerCode ?? ''),
      amount: typeof body.amount === 'number' ? body.amount : undefined,
      planName: typeof body.planName === 'string' ? body.planName : undefined,
    });

    return NextResponse.json(
      {
        ok: true,
        payment,
        message:
          'Pending payment created. Subscription will ONLY activate after a verified payment-success webhook is received.',
      },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
