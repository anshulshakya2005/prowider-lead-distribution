import { randomUUID } from 'node:crypto';
import { ForbiddenError } from '@/domain/errors';
import type {
  PaymentEventStore,
  RuleStore,
  TransactionContext,
  WebhookProcessor,
  WebhookSignatureVerifier,
} from '@/domain/interfaces';
import type { AllocationRuleRecord, ServiceCode } from '@/domain/types';

/**
 * Proxy Pattern #1 — Caching Proxy:
 * Caches persistent AllocationRule reads briefly to reduce read load,
 * while strictly writing through to MongoDB and invalidating on updates.
 * (During active transactions, always bypasses cache for snapshot isolation!)
 */
export class CachedAllocationRuleProxy implements RuleStore {
  private readonly cache = new Map<ServiceCode, { rule: AllocationRuleRecord; expiresAt: number }>();

  constructor(
    private readonly inner: RuleStore,
    private readonly ttlMs = 2000
  ) {}

  async getByServiceCode(
    serviceCode: ServiceCode,
    tx?: TransactionContext
  ): Promise<AllocationRuleRecord | null> {
    if (tx) {
      // Never serve stale cache inside an ACID transaction.
      return this.inner.getByServiceCode(serviceCode, tx);
    }

    const cached = this.cache.get(serviceCode);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.rule };
    }

    const rule = await this.inner.getByServiceCode(serviceCode);
    if (rule) {
      this.cache.set(serviceCode, { rule, expiresAt: Date.now() + this.ttlMs });
    }
    return rule;
  }

  async listAll(tx?: TransactionContext): Promise<AllocationRuleRecord[]> {
    return this.inner.listAll(tx);
  }

  async updateRotationPointer(
    serviceCode: ServiceCode,
    newPointer: number,
    tx: TransactionContext
  ): Promise<void> {
    this.cache.delete(serviceCode);
    await this.inner.updateRotationPointer(serviceCode, newPointer, tx);
  }

  invalidate(serviceCode?: ServiceCode): void {
    if (serviceCode) {
      this.cache.delete(serviceCode);
    } else {
      this.cache.clear();
    }
  }
}

/**
 * Proxy Pattern #2 — Security & Audit Proxy for Payment Webhooks:
 * Validates HMAC-SHA256 signature BEFORE forwarding to the real WebhookProcessor.
 * Logs invalid-signature attempts to `payment_events` for security visibility.
 */
export class WebhookSecurityProxy implements WebhookProcessor {
  constructor(
    private readonly realProcessor: WebhookProcessor,
    private readonly signatureVerifier: WebhookSignatureVerifier,
    private readonly paymentEventStore: PaymentEventStore
  ) {}

  async process(input: { rawBody: string; signatureHeader: string | null }) {
    const isValid = this.signatureVerifier.verify(input.rawBody, input.signatureHeader);

    if (!isValid) {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(input.rawBody) as Record<string, unknown>;
      } catch {
        parsed = { rawPreview: input.rawBody.slice(0, 200) };
      }

      const eventId = `invalid-${randomUUID()}`;
      await this.paymentEventStore.recordRejectedEvent({
        eventId,
        paymentRef: String(parsed.paymentRef ?? parsed.payment_ref ?? 'UNKNOWN'),
        providerCode: String(parsed.providerCode ?? parsed.provider_code ?? 'UNKNOWN'),
        eventType: String(parsed.eventType ?? parsed.event_type ?? 'unknown'),
        status: 'INVALID_SIGNATURE',
        signatureValid: false,
        reason: 'HMAC-SHA256 signature verification failed.',
        rawPayload: parsed,
      });

      return {
        statusCode: 401,
        body: {
          ok: false,
          status: 'INVALID_SIGNATURE',
          message: 'Webhook rejected: invalid or missing HMAC-SHA256 signature.',
          eventId,
        },
      };
    }

    return this.realProcessor.process(input);
  }
}

/**
 * Proxy Pattern #3 — Protection Proxy for Privileged Test Tools:
 * Blocks ordinary visitors from executing privileged testing/simulation actions
 * (like triggering signed payment webhooks, toggling provider status, or resetting quotas).
 */
export class ProtectedTestToolsProxy<TService extends object> {
  constructor(
    private readonly isAuthorized: () => boolean,
    private readonly target: TService
  ) {}

  execute<TResult>(action: (service: TService) => Promise<TResult>): Promise<TResult> {
    if (!this.isAuthorized()) {
      throw new ForbiddenError(
        'Protected testing endpoint: valid admin test-tools session or secret key is required.'
      );
    }
    return action(this.target);
  }
}
