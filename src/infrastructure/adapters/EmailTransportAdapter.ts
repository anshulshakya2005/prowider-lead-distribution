import { randomUUID } from 'node:crypto';
import type { Notifier } from '@/domain/interfaces';
import type { NotificationChannel, NotificationMessage, NotificationSendResult } from '@/domain/types';

/**
 * Adapter Pattern:
 * Adapts an underlying email dispatch gateway (simulated SMTP adapter ready to swap
 * with Nodemailer / Resend / SES) to our domain Notifier interface.
 */
export class SmtpEmailAdapter implements Notifier {
  public readonly channel: NotificationChannel = 'EMAIL';

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    const start = Date.now();
    // Simulate lightweight network dispatch latency.
    await new Promise((resolve) => setTimeout(resolve, 15));

    if (!message.providerEmail || !message.providerEmail.includes('@')) {
      return {
        ok: false,
        channel: this.channel,
        error: `Invalid provider email address: ${message.providerEmail}`,
        durationMs: Date.now() - start,
      };
    }

    return {
      ok: true,
      channel: this.channel,
      externalMessageId: `smtp-${randomUUID().slice(0, 12)}`,
      durationMs: Date.now() - start,
    };
  }
}

/**
 * Secondary Notifier Adapter used inside NotificationComposite for audit trail fan-out.
 */
export class AuditLogNotifierAdapter implements Notifier {
  public readonly channel: NotificationChannel = 'AUDIT_LOG';

  async send(message: NotificationMessage): Promise<NotificationSendResult> {
    const start = Date.now();
    console.info(
      `[AUDIT_NOTIFICATION] Lead ${message.leadId} (${message.serviceCode}) -> ${message.providerCode} (${message.providerEmail})`
    );
    return {
      ok: true,
      channel: this.channel,
      externalMessageId: `audit-${randomUUID().slice(0, 8)}`,
      durationMs: Date.now() - start,
    };
  }
}
