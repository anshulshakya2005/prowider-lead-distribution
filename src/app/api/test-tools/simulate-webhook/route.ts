import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

/**
 * Protected simulator endpoint so evaluators can test:
 *  - success (creates pending payment + signs valid HMAC webhook)
 *  - failed (creates pending payment + signs failed payment webhook)
 *  - duplicate (re-sends the exact same eventId twice and compares responses)
 *  - invalid-signature (sends tampered HMAC signature and proves 401 rejection)
 */
export async function POST(request: Request) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const body = await request.json().catch(() => ({}));

    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      {
        run: async () => {
          const mode = String(body.mode ?? 'success');
          const providerCode = String(body.providerCode ?? 'P1');

          if (mode === 'duplicate') {
            let targetEventId = typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : null;
            let targetPaymentRef = typeof body.paymentRef === 'string' && body.paymentRef.trim() ? body.paymentRef.trim() : null;
            let targetProviderCode = providerCode;
            let targetStatus = 'SUCCEEDED';

            if (!targetEventId || !targetPaymentRef) {
              const payment = await prowider.createSubscription({ providerCode });
              targetPaymentRef = payment.paymentRef;
              targetProviderCode = payment.providerCode;
              targetEventId = `evt-dup-${randomUUID().slice(0, 10)}`;

              const payload = JSON.stringify({
                eventId: targetEventId,
                paymentRef: targetPaymentRef,
                providerCode: targetProviderCode,
                eventType: 'payment.succeeded',
                status: targetStatus,
                amount: payment.amount,
              });
              const sig = prowider.signatureVerifier.sign(payload);
              const firstCall = await prowider.processPaymentWebhook({ rawBody: payload, signatureHeader: sig });
              const secondCall = await prowider.processPaymentWebhook({ rawBody: payload, signatureHeader: sig });

              return {
                mode,
                paymentRef: targetPaymentRef,
                eventId: targetEventId,
                firstCall,
                secondCall,
              };
            }

            const replayPayload = JSON.stringify({
              eventId: targetEventId,
              paymentRef: targetPaymentRef,
              providerCode: targetProviderCode,
              eventType: 'payment.succeeded',
              status: targetStatus,
            });
            const sig = prowider.signatureVerifier.sign(replayPayload);
            const replayCall = await prowider.processPaymentWebhook({ rawBody: replayPayload, signatureHeader: sig });

            return {
              mode,
              paymentRef: targetPaymentRef,
              eventId: targetEventId,
              replayCall,
            };
          }

          // Create pending payment record first (never activates directly!)
          const payment = await prowider.createSubscription({ providerCode });
          const eventId = `evt-${mode}-${randomUUID().slice(0, 10)}`;

          const payloadObj =
            mode === 'failed'
              ? {
                  eventId,
                  paymentRef: payment.paymentRef,
                  providerCode: payment.providerCode,
                  eventType: 'payment.failed',
                  status: 'FAILED',
                  amount: payment.amount,
                }
              : {
                  eventId,
                  paymentRef: payment.paymentRef,
                  providerCode: payment.providerCode,
                  eventType: 'payment.succeeded',
                  status: 'SUCCEEDED',
                  amount: payment.amount,
                };

          const rawBody = JSON.stringify(payloadObj);
          const signatureHeader =
            mode === 'invalid-signature'
              ? 'deadbeef'.repeat(8)
              : prowider.signatureVerifier.sign(rawBody);

          const webhookResult = await prowider.processPaymentWebhook({
            rawBody,
            signatureHeader,
          });

          return {
            mode,
            payment,
            eventId,
            webhookResult,
          };
        },
      }
    );

    const result = await proxy.execute((svc) => svc.run());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
}
