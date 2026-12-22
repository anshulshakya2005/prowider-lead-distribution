import { ValidationError } from '@/domain/errors';
import type { NormalizedPaymentEvent } from '@/domain/types';

/**
 * Adapter Pattern:
 * Translates heterogeneous external payment-gateway webhook payloads
 * (Razorpay/Stripe-style snake_case OR camelCase) into Prowider's canonical NormalizedPaymentEvent.
 */
export class PaymentGatewayWebhookAdapter {
  adapt(rawPayload: unknown): NormalizedPaymentEvent {
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      throw new ValidationError('Webhook payload must be a JSON object.');
    }

    const p = rawPayload as Record<string, unknown>;
    const eventId = this.pickString(p, ['eventId', 'event_id', 'id']);
    const paymentRef = this.pickString(p, ['paymentRef', 'payment_ref', 'payment_id', 'paymentId']);
    const providerCode = this.pickString(p, ['providerCode', 'provider_code']);
    const eventType = this.pickString(p, ['eventType', 'event_type', 'type', 'event']) ?? 'payment.updated';
    const rawStatus = (this.pickString(p, ['status', 'payment_status', 'outcome']) ?? '').toUpperCase();

    if (!eventId) {
      throw new ValidationError('Webhook payload is missing eventId.', 'eventId');
    }
    if (!paymentRef) {
      throw new ValidationError('Webhook payload is missing paymentRef.', 'paymentRef');
    }
    if (!providerCode) {
      throw new ValidationError('Webhook payload is missing providerCode.', 'providerCode');
    }

    const isSuccess =
      rawStatus === 'SUCCESS' ||
      rawStatus === 'SUCCEEDED' ||
      rawStatus === 'PAID' ||
      eventType.toLowerCase().includes('success') ||
      eventType.toLowerCase().includes('succeeded');

    const isFailed =
      rawStatus === 'FAILED' ||
      rawStatus === 'FAILURE' ||
      rawStatus === 'DECLINED' ||
      eventType.toLowerCase().includes('fail');

    if (!isSuccess && !isFailed) {
      throw new ValidationError(
        `Unable to determine payment outcome from status "${rawStatus}" / eventType "${eventType}".`,
        'status'
      );
    }

    const amountVal = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : undefined;

    return {
      eventId,
      paymentRef,
      providerCode,
      eventType,
      outcome: isFailed ? 'FAILED' : 'SUCCESS',
      amount: amountVal,
      rawPayload: p,
    };
  }

  private pickString(obj: Record<string, unknown>, keys: string[]): string | null {
    for (const key of keys) {
      const val = obj[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
    }
    return null;
  }
}
