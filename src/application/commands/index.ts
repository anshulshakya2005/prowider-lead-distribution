import { randomUUID } from 'node:crypto';
import { NotFoundError, ValidationError } from '@/domain/errors';
import type { DomainEventFactory } from '@/domain/factories/DomainEventFactory';
import type {
  Command,
  EventPublisher,
  LeadReader,
  LeadWriter,
  NotificationStore,
  Notifier,
  PaymentStore,
  ProviderQuotaMutator,
  ProviderReader,
} from '@/domain/interfaces';
import type {
  NotificationRecord,
  PaymentRecord,
  ProviderRecord,
  SubmitEnquiryInput,
} from '@/domain/types';
import { buildEnquiryValidationChain } from '@/application/chains/enquiry/EnquiryValidationChain';
import type {
  AllocationWorkflowResult,
  StandardLeadAllocationWorkflow,
} from '@/application/templates/LeadAllocationTemplate';

/**
 * Command Bus (Invoker) executing encapsulated business Commands.
 * Provides consistent execution boundary and structured logging.
 */
export class CommandBus {
  async execute<TResult>(command: Command<TResult>): Promise<TResult> {
    return command.execute();
  }
}

export class SubmitEnquiryCommand implements Command<AllocationWorkflowResult> {
  public readonly name = 'SubmitEnquiryCommand';

  constructor(
    private readonly rawInput: SubmitEnquiryInput,
    private readonly leadWriter: LeadWriter,
    private readonly allocationWorkflow: StandardLeadAllocationWorkflow
  ) {}

  async execute(): Promise<AllocationWorkflowResult> {
    // Chain of Responsibility validates & normalizes every enquiry field
    const validated = buildEnquiryValidationChain().handle({
      raw: this.rawInput,
      normalized: {},
    });

    return this.allocationWorkflow.execute({
      simulateEmailFailure: validated.simulateEmailFailure,
      leadCreatorOrExisting: async (tx) =>
        this.leadWriter.create(
          {
            customerName: validated.customerName,
            mobileNumber: validated.mobileNumber,
            city: validated.city,
            serviceCode: validated.serviceCode,
            description: validated.description,
            status: 'PENDING_ALLOCATION',
            pendingReason: null,
            assignedProviderCodes: [],
          },
          tx
        ),
    });
  }
}

export class RetryPendingAllocationCommand implements Command<{
  attempted: number;
  assigned: number;
  stillPending: number;
  results: Array<{ leadId: string; status: string; assignedProviderCodes: string[]; reason: string | null }>;
}> {
  public readonly name = 'RetryPendingAllocationCommand';

  constructor(
    private readonly leadReader: LeadReader,
    private readonly allocationWorkflow: StandardLeadAllocationWorkflow,
    private readonly targetLeadId?: string
  ) {}

  async execute() {
    const leadsToRetry = this.targetLeadId
      ? await this.leadReader.findById(this.targetLeadId).then((l) => (l ? [l] : []))
      : await this.leadReader.listPending();

    const results: Array<{
      leadId: string;
      status: string;
      assignedProviderCodes: string[];
      reason: string | null;
    }> = [];
    let assigned = 0;
    let stillPending = 0;

    for (const candidate of leadsToRetry) {
      if (candidate.status !== 'PENDING_ALLOCATION') {
        continue;
      }

      const outcome = await this.allocationWorkflow.execute({
        leadCreatorOrExisting: async (tx) => {
          const fresh = await this.leadReader.findById(candidate.id, tx);
          if (!fresh) {
            throw new NotFoundError('Lead', candidate.id);
          }
          return fresh;
        },
      });

      if (outcome.lead.status === 'ASSIGNED') {
        assigned += 1;
      } else {
        stillPending += 1;
      }

      results.push({
        leadId: outcome.lead.id,
        status: outcome.lead.status,
        assignedProviderCodes: outcome.lead.assignedProviderCodes,
        reason: outcome.lead.pendingReason,
      });
    }

    return {
      attempted: results.length,
      assigned,
      stillPending,
      results,
    };
  }
}

export class RetryFailedNotificationsCommand implements Command<{
  attempted: number;
  sent: number;
  failed: number;
  details: Array<{ notificationId: string; leadId: string; providerCode: string; status: string; error: string | null }>;
}> {
  public readonly name = 'RetryFailedNotificationsCommand';

  constructor(
    private readonly notificationStore: NotificationStore,
    private readonly leadReader: LeadReader,
    private readonly providerReader: ProviderReader,
    private readonly notifier: Notifier,
    private readonly eventPublisher: EventPublisher,
    private readonly eventFactory: DomainEventFactory,
    private readonly targetNotificationId?: string
  ) {}

  async execute() {
    let failedList: NotificationRecord[];
    if (this.targetNotificationId) {
      const one = await this.notificationStore.findById(this.targetNotificationId);
      if (!one) {
        throw new NotFoundError('Notification', this.targetNotificationId);
      }
      failedList = [one];
    } else {
      failedList = await this.notificationStore.listFailed(50);
    }

    let sent = 0;
    let failed = 0;
    const details: Array<{
      notificationId: string;
      leadId: string;
      providerCode: string;
      status: string;
      error: string | null;
    }> = [];

    for (const notif of failedList) {
      const lead = await this.leadReader.findById(notif.leadId);
      const provider = await this.providerReader.findByCode(notif.providerCode);
      if (!lead || !provider) {
        failed += 1;
        details.push({
          notificationId: notif.id,
          leadId: notif.leadId,
          providerCode: notif.providerCode,
          status: 'FAILED',
          error: 'Associated lead or provider no longer exists.',
        });
        continue;
      }

      // Notice: Retrying notification NEVER creates duplicate lead assignments!
      const result = await this.notifier.send({
        leadId: lead.id,
        customerName: lead.customerName,
        mobileNumber: lead.mobileNumber,
        city: lead.city,
        serviceCode: lead.serviceCode,
        description: lead.description,
        providerCode: provider.code,
        providerName: provider.name,
        providerEmail: provider.email,
        simulateFailure: false,
      });

      if (result.ok) {
        sent += 1;
        details.push({
          notificationId: notif.id,
          leadId: lead.id,
          providerCode: provider.code,
          status: 'SENT',
          error: null,
        });
      } else {
        failed += 1;
        details.push({
          notificationId: notif.id,
          leadId: lead.id,
          providerCode: provider.code,
          status: 'FAILED',
          error: result.error ?? 'Unknown error',
        });
      }
    }

    this.eventPublisher.publish(
      this.eventFactory.create('NOTIFICATION_UPDATED', {
        attempted: failedList.length,
        sent,
        failed,
      })
    );

    return { attempted: failedList.length, sent, failed, details };
  }
}

export class CreateSubscriptionCommand implements Command<PaymentRecord> {
  public readonly name = 'CreateSubscriptionCommand';

  constructor(
    private readonly input: { providerCode: string; amount?: number; planName?: string },
    private readonly providerReader: ProviderReader,
    private readonly paymentStore: PaymentStore,
    private readonly eventPublisher: EventPublisher,
    private readonly eventFactory: DomainEventFactory
  ) {}

  async execute(): Promise<PaymentRecord> {
    const providerCode = this.input.providerCode?.trim();
    if (!providerCode) {
      throw new ValidationError('providerCode is required.', 'providerCode');
    }

    const provider = await this.providerReader.findByCode(providerCode);
    if (!provider) {
      throw new NotFoundError('Provider', providerCode);
    }

    const amount = typeof this.input.amount === 'number' && this.input.amount > 0 ? this.input.amount : 999;
    const planName = this.input.planName?.trim() || 'Monthly Lead Pack (10 Leads)';
    const paymentRef = `PAY-${providerCode}-${Date.now()}-${randomUUID().slice(0, 6).toUpperCase()}`;

    // IMPORTANT: Subscription is NEVER activated here! Only a PENDING payment record is created.
    const payment = await this.paymentStore.createPayment({
      paymentRef,
      providerCode,
      amount,
      currency: 'INR',
      planName,
      status: 'PENDING',
    });

    this.eventPublisher.publish(
      this.eventFactory.create('PAYMENT_UPDATED', {
        paymentRef: payment.paymentRef,
        providerCode: payment.providerCode,
        status: payment.status,
      })
    );

    return payment;
  }
}

export class ToggleProviderStatusCommand implements Command<ProviderRecord> {
  public readonly name = 'ToggleProviderStatusCommand';

  constructor(
    private readonly input: { providerCode: string; isActive: boolean },
    private readonly providerMutator: ProviderQuotaMutator,
    private readonly eventPublisher: EventPublisher,
    private readonly eventFactory: DomainEventFactory
  ) {}

  async execute(): Promise<ProviderRecord> {
    const updated = await this.providerMutator.setActiveStatus(
      this.input.providerCode,
      this.input.isActive,
      this.input.isActive ? 'ACTIVE' : 'INACTIVE'
    );
    if (!updated) {
      throw new NotFoundError('Provider', this.input.providerCode);
    }

    this.eventPublisher.publish(
      this.eventFactory.create('PROVIDER_UPDATED', {
        providerCode: updated.code,
        isActive: updated.isActive,
      })
    );

    return updated;
  }
}
