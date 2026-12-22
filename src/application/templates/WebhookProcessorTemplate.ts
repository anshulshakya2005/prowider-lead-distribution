import type { WebhookProcessor } from '@/domain/interfaces';
import type { NormalizedPaymentEvent } from '@/domain/types';
import { PaymentGatewayWebhookAdapter } from '@/infrastructure/adapters/PaymentGatewayWebhookAdapter';
import type { AbstractWebhookHandler } from '@/application/chains/webhook/WebhookProcessingChain';

/**
 * Template Method Pattern:
 * Fixed invariant skeleton for processing an authenticated payment webhook:
 *   1. Parse raw JSON body
 *   2. Adapt external gateway format -> canonical NormalizedPaymentEvent (Adapter hook)
 *   3. Execute Chain of Responsibility (idempotency claim -> payment transition -> quota reset)
 *   4. Return normalized HTTP result
 */
export abstract class AbstractWebhookProcessorTemplate implements WebhookProcessor {
  async process(input: { rawBody: string; signatureHeader: string | null }) {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(input.rawBody);
    } catch {
      return {
        statusCode: 400,
        body: {
          ok: false,
          status: 'INVALID_JSON',
          message: 'Webhook body must be valid JSON.',
        },
      };
    }

    let normalized: NormalizedPaymentEvent;
    try {
      normalized = this.adaptPayload(rawJson);
    } catch (err) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          status: 'INVALID_PAYLOAD',
          message: err instanceof Error ? err.message : 'Invalid webhook payload.',
        },
      };
    }

    return this.executeChain(normalized);
  }

  protected abstract adaptPayload(rawJson: unknown): NormalizedPaymentEvent;

  protected abstract executeChain(normalized: NormalizedPaymentEvent): Promise<{
    statusCode: number;
    body: {
      ok: boolean;
      status: string;
      message: string;
      eventId?: string;
      paymentRef?: string;
      providerCode?: string;
      normalized?: NormalizedPaymentEvent;
    };
  }>;
}

export class StandardWebhookProcessor extends AbstractWebhookProcessorTemplate {
  constructor(
    private readonly adapter: PaymentGatewayWebhookAdapter,
    private readonly chainHead: AbstractWebhookHandler
  ) {
    super();
  }

  protected adaptPayload(rawJson: unknown): NormalizedPaymentEvent {
    return this.adapter.adapt(rawJson);
  }

  protected async executeChain(normalized: NormalizedPaymentEvent) {
    const resultCtx = await this.chainHead.handle({ normalized });
    return (
      resultCtx.response ?? {
        statusCode: 500,
        body: {
          ok: false,
          status: 'UNHANDLED_WEBHOOK',
          message: 'Webhook chain completed without producing a response.',
          eventId: normalized.eventId,
        },
      }
    );
  }
}
