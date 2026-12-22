import { createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookSignatureVerifier } from '@/domain/interfaces';

export function getWebhookSecret(): string {
  return process.env.WEBHOOK_SECRET || 'prowider-webhook-secret-dev-9f8e7d6c5b4a';
}

export class HmacWebhookSignatureVerifier implements WebhookSignatureVerifier {
  constructor(private readonly secret: string = getWebhookSecret()) {}

  sign(rawBody: string): string {
    return createHmac('sha256', this.secret).update(rawBody, 'utf8').digest('hex');
  }

  verify(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader || signatureHeader.trim().length === 0) {
      return false;
    }

    // Support both raw hex digest and "sha256=<hex>" header format
    const normalized = signatureHeader.trim().replace(/^sha256=/i, '');
    if (!/^[0-9a-f]{64}$/i.test(normalized)) {
      return false;
    }

    const expected = this.sign(rawBody);
    const providedBuf = Buffer.from(normalized, 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');

    if (providedBuf.length !== expectedBuf.length) {
      return false;
    }

    return timingSafeEqual(providedBuf, expectedBuf);
  }
}
