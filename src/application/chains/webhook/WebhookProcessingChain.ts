import { PaymentEntity } from '@/domain/entities';
import type {
  EventPublisher,
  PaymentEventStore,
  PaymentStore,
  ProviderQuotaMutator,
  TransactionRunner,
} from '@/domain/interfaces';
import type { DomainEventFactory } from '@/domain/factories/DomainEventFactory';
import type { NormalizedPaymentEvent } from '@/domain/types';

export interface WebhookChainContext {
  normalized: NormalizedPaymentEvent;
  response?: {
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
  };
}

/**
 * Chain of Responsibility Pattern for Payment Webhook Processing:
 * IdempotencyClaimHandler -> PaymentLookupHandler -> PaymentOutcomeHandler
 * Guarantees duplicate webhooks never reset quotas twice and failed payments never activate subscriptions.
 */
export abstract class AbstractWebhookHandler {
  private nextHandler: AbstractWebhookHandler | null = null;

  setNext(handler: AbstractWebhookHandler): AbstractWebhookHandler {
    this.nextHandler = handler;
    return handler;
  }

  async handle(context: WebhookChainContext): Promise<WebhookChainContext> {
    const shouldContinue = await this.process(context);
    if (shouldContinue && this.nextHandler) {
      return this.nextHandler.handle(context);
    }
    return context;
  }

  protected abstract process(context: WebhookChainContext): Promise<boolean>;
}

export class IdempotencyClaimHandler extends AbstractWebhookHandler {
  constructor(private readonly paymentEventStore: PaymentEventStore) {
    super();
  }

  protected async process(ctx: WebhookChainContext): Promise<boolean> {
    const { normalized } = ctx;
    const claim = await this.paymentEventStore.tryClaimEvent({
      eventId: normalized.eventId,
      paymentRef: normalized.paymentRef,
      providerCode: normalized.providerCode,
      eventType: normalized.eventType,
      rawPayload: normalized.rawPayload,
    });

    if (!claim.claimed) {
      ctx.response = {
        statusCode: 409,
        body: {
          ok: false,
          status: 'DUPLICATE_EVENT',
          message: `Duplicate webhook event "${normalized.eventId}" ignored. Original status: ${claim.existing.status}. Quota was NOT reset again.`,
          eventId: normalized.eventId,
          paymentRef: normalized.paymentRef,
          providerCode: normalized.providerCode,
          normalized,
        },
      };
      return false;
    }

    return true;
  }
}

export class PaymentOutcomeHandler extends AbstractWebhookHandler {
  constructor(
    private readonly paymentStore: PaymentStore,
    private readonly paymentEventStore: PaymentEventStore,
    private readonly providerMutator: ProviderQuotaMutator,
    private readonly txRunner: TransactionRunner,
    private readonly eventPublisher: EventPublisher,
    private readonly eventFactory: DomainEventFactory
  ) {
    super();
  }

  protected async process(ctx: WebhookChainContext): Promise<boolean> {
    const { normalized } = ctx;

    const outcome = await this.txRunner.runInTransaction(async (tx) => {
      const paymentRecord = await this.paymentStore.findByRef(normalized.paymentRef, tx);

      if (!paymentRecord) {
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'FAILED',
          `Payment reference "${normalized.paymentRef}" not found.`,
          tx
        );
        return {
          statusCode: 404,
          status: 'PAYMENT_NOT_FOUND',
          message: `No pending payment record found for reference "${normalized.paymentRef}".`,
          ok: false,
          shouldEmit: false,
          resetProviderCode: null as string | null,
        };
      }

      if (paymentRecord.providerCode !== normalized.providerCode) {
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'FAILED',
          `Provider mismatch: payment belongs to ${paymentRecord.providerCode}, webhook sent ${normalized.providerCode}.`,
          tx
        );
        return {
          statusCode: 400,
          status: 'PROVIDER_MISMATCH',
          message: 'Webhook providerCode does not match payment record.',
          ok: false,
          shouldEmit: false,
          resetProviderCode: null as string | null,
        };
      }

      const payment = new PaymentEntity(paymentRecord);

      if (normalized.outcome === 'FAILED') {
        if (payment.canBeMarkedFailed()) {
          await this.paymentStore.updateStatus(payment.paymentRef, 'FAILED', tx);
        }
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'FAILED',
          'Payment gateway reported a failed payment. Subscription not activated.',
          tx
        );
        return {
          statusCode: 200,
          status: 'PAYMENT_FAILED_RECORDED',
          message: `Payment ${payment.paymentRef} marked as FAILED. Provider quota unchanged.`,
          ok: true,
          shouldEmit: true,
          resetProviderCode: null as string | null,
        };
      }

      // SUCCESS outcome — guard against double-activation even across different eventIds for the same paymentRef!
      if (payment.isAlreadySucceeded()) {
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'DUPLICATE',
          `Payment ${payment.paymentRef} was already succeeded earlier; quota was NOT reset again.`,
          tx
        );
        return {
          statusCode: 409,
          status: 'PAYMENT_ALREADY_PROCESSED',
          message: `Payment ${payment.paymentRef} was already processed earlier. Quota was NOT reset again.`,
          ok: false,
          shouldEmit: false,
          resetProviderCode: null as string | null,
        };
      }

      if (!payment.canBeActivated()) {
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'FAILED',
          `Payment ${payment.paymentRef} is in state ${payment.status} and cannot be activated.`,
          tx
        );
        return {
          statusCode: 409,
          status: 'INVALID_PAYMENT_STATE',
          message: `Payment ${payment.paymentRef} is ${payment.status} and cannot activate subscription.`,
          ok: false,
          shouldEmit: false,
          resetProviderCode: null as string | null,
        };
      }

      // Atomic transition: payment -> SUCCEEDED, provider -> ACTIVE + quota reset to 10 (leadsReceivedCount = 0), event -> PROCESSED
      await this.paymentStore.updateStatus(payment.paymentRef, 'SUCCEEDED', tx);
      const updatedProvider = await this.providerMutator.resetQuotaAndActivate(
        payment.providerCode,
        tx
      );
      if (!updatedProvider) {
        await this.paymentEventStore.markEventStatus(
          normalized.eventId,
          'FAILED',
          `Provider ${payment.providerCode} not found during quota reset.`,
          tx
        );
        return {
          statusCode: 404,
          status: 'PROVIDER_NOT_FOUND',
          message: `Provider ${payment.providerCode} was not found.`,
          ok: false,
          shouldEmit: false,
          resetProviderCode: null as string | null,
        };
      }

      await this.paymentEventStore.markEventStatus(
        normalized.eventId,
        'PROCESSED',
        `Subscription activated and monthly quota reset to 10 for ${updatedProvider.name}.`,
        tx
      );

      return {
        statusCode: 200,
        status: 'SUBSCRIPTION_ACTIVATED',
        message: `Webhook verified. ${updatedProvider.name} subscription is now ACTIVE and quota reset to 10.`,
        ok: true,
        shouldEmit: true,
        resetProviderCode: updatedProvider.code,
      };
    });

    if (outcome.shouldEmit) {
      this.eventPublisher.publish(
        this.eventFactory.create(
          outcome.resetProviderCode ? 'QUOTA_RESET' : 'PAYMENT_UPDATED',
          {
            paymentRef: normalized.paymentRef,
            providerCode: normalized.providerCode,
            eventId: normalized.eventId,
            status: outcome.status,
          }
        )
      );
    }

    ctx.response = {
      statusCode: outcome.statusCode,
      body: {
        ok: outcome.ok,
        status: outcome.status,
        message: outcome.message,
        eventId: normalized.eventId,
        paymentRef: normalized.paymentRef,
        providerCode: normalized.providerCode,
        normalized,
      },
    };

    return true;
  }
}
