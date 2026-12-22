import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webhook/payment-success
 * Authenticated ONLY via HMAC-SHA256 signature header (`x-webhook-signature`).
 * Protected by WebhookSecurityProxy + atomic eventId idempotency + MongoDB transaction.
 */
export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signatureHeader =
      request.headers.get('x-webhook-signature') ??
      request.headers.get('x-prowider-signature');

    const result = await prowider.processPaymentWebhook({
      rawBody,
      signatureHeader,
    });

    return NextResponse.json(result.body, { status: result.statusCode });
  } catch (error) {
    return toErrorResponse(error);
  }
}
