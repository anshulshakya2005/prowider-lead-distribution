import type { NotificationStore, Notifier } from '@/domain/interfaces';
import type { NotificationChannel, NotificationMessage, NotificationSendResult } from '@/domain/types';
import {
  AuditLogNotifierAdapter,
  SmtpEmailAdapter,
} from '@/infrastructure/adapters/EmailTransportAdapter';

/**
 * Base Decorator class following the Decorator Pattern.
 * Wraps any Notifier and delegates by default while preserving the exact contract (LSP).
 */
export abstract class BaseNotifierDecorator implements Notifier {
  constructor(protected readonly wrapped: Notifier) {}

  get channel(): NotificationChannel {
    return this.wrapped.channel;
  }

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    return this.wrapped.send(message);
  }
}

/**
 * Decorator #1: Structured logging & latency measurement around notification delivery.
 */
export class LoggingNotifierDecorator extends BaseNotifierDecorator {
  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    const start = Date.now();
    const result = await this.wrapped.send(message);
    const elapsed = Date.now() - start;
    if (result.ok) {
      console.info(
        `[Notifier:${this.channel}] SENT lead=${message.leadId} provider=${message.providerCode} (${elapsed}ms)`
      );
    } else {
      console.warn(
        `[Notifier:${this.channel}] FAILED lead=${message.leadId} provider=${message.providerCode}: ${result.error} (${elapsed}ms)`
      );
    }
    return result;
  }
}

/**
 * Decorator #2: Enables deterministic failure simulation for testing Feature 7
 * (Error Handling & Recovery) without polluting the real email adapter.
 */
export class FailureSimulationNotifierDecorator extends BaseNotifierDecorator {
  constructor(wrapped: Notifier, private readonly defaultFail = false) {
    super(wrapped);
  }

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    if (message.simulateFailure || this.defaultFail) {
      return {
        ok: false,
        channel: this.channel,
        error: 'Simulated SMTP gateway timeout (503 Service Unavailable).',
        durationMs: 5,
      };
    }
    return this.wrapped.send(message);
  }
}

/**
 * Decorator #3: Persists notification delivery outcome, attempt count, and retry schedule
 * into MongoDB so failed notifications are never lost and can be retried safely.
 */
export class RetryTrackingNotifierDecorator extends BaseNotifierDecorator {
  constructor(wrapped: Notifier, private readonly notificationStore: NotificationStore) {
    super(wrapped);
  }

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    const result = await this.wrapped.send(message);

    if (result.ok) {
      await this.notificationStore.upsertAttempt({
        leadId: message.leadId,
        providerCode: message.providerCode,
        providerEmail: message.providerEmail,
        channel: this.channel,
        status: 'SENT',
        lastError: null,
        nextRetryAt: null,
        sentAt: new Date(),
      });
    } else {
      await this.notificationStore.upsertAttempt({
        leadId: message.leadId,
        providerCode: message.providerCode,
        providerEmail: message.providerEmail,
        channel: this.channel,
        status: 'FAILED',
        lastError: result.error ?? 'Unknown delivery failure',
        nextRetryAt: new Date(Date.now() + 60_000),
        sentAt: null,
      });
    }

    return result;
  }
}

/**
 * Composite Pattern:
 * Fans out a notification to multiple Notifier channels uniformly through the same Notifier interface.
 */
export class NotificationComposite implements Notifier {
  public readonly channel: NotificationChannel = 'EMAIL';

  constructor(private readonly notifiers: Notifier[]) {}

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    const results = await Promise.all(this.notifiers.map((n) => n.send(message)));
    const primaryFailure = results.find((r) => r.channel === 'EMAIL' && !r.ok) ?? results.find((r) => !r.ok);
    const totalDuration = results.reduce((sum, r) => sum + r.durationMs, 0);

    if (primaryFailure) {
      return {
        ok: false,
        channel: primaryFailure.channel,
        error: primaryFailure.error,
        durationMs: totalDuration,
      };
    }

    return {
      ok: true,
      channel: 'EMAIL',
      externalMessageId: results.find((r) => r.externalMessageId)?.externalMessageId,
      durationMs: totalDuration,
    };
  }
}

/**
 * Factory Pattern:
 * Assembles the decorated, composite notification pipeline.
 */
export class NotificationChannelFactory {
  constructor(private readonly notificationStore: NotificationStore) {}

  createLeadNotifier(): Notifier {
    const defaultFail = process.env.SIMULATE_EMAIL_FAILURE === 'true';

    // Email pipeline wrapped with FailureSimulation -> RetryTracking -> Logging decorators
    const emailPipeline = new LoggingNotifierDecorator(
      new RetryTrackingNotifierDecorator(
        new FailureSimulationNotifierDecorator(new SmtpEmailAdapter(), defaultFail),
        this.notificationStore
      )
    );

    const auditNotifier = new AuditLogNotifierAdapter();

    return new NotificationComposite([emailPipeline, auditNotifier]);
  }
}
