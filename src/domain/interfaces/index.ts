import type {
  AllocationDecision,
  AllocationRuleRecord,
  DomainEvent,
  LeadAssignmentRecord,
  LeadRecord,
  NormalizedPaymentEvent,
  NotificationChannel,
  NotificationMessage,
  NotificationRecord,
  NotificationSendResult,
  PaymentEventRecord,
  PaymentEventStatus,
  PaymentRecord,
  PaymentStatus,
  ProviderRecord,
  ServiceCode,
  ServiceRecord,
  SubscriptionStatus,
} from '../types';
import type { ProviderEntity } from '../entities';

/**
 * Opaque database transaction context so high-level domain/application code
 * never depends on Mongoose ClientSession (Dependency Inversion Principle).
 */
export interface TransactionContext {
  readonly nativeSession?: unknown;
}

/**
 * Interface Segregation Principle (ISP):
 * Small, role-focused interfaces rather than one monolithic repository.
 */
export interface TransactionRunner {
  runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T>;
}

export interface ServiceReader {
  listAll(): Promise<ServiceRecord[]>;
  findByCode(code: ServiceCode): Promise<ServiceRecord | null>;
}

export interface ProviderReader {
  listAll(tx?: TransactionContext): Promise<ProviderRecord[]>;
  findByCodes(codes: string[], tx?: TransactionContext): Promise<ProviderRecord[]>;
  findByCode(code: string, tx?: TransactionContext): Promise<ProviderRecord | null>;
}

export interface ProviderQuotaMutator {
  tryIncrementLeadCount(providerCode: string, tx: TransactionContext): Promise<ProviderRecord | null>;
  resetQuotaAndActivate(providerCode: string, tx: TransactionContext): Promise<ProviderRecord | null>;
  setActiveStatus(providerCode: string, isActive: boolean, subscriptionStatus?: SubscriptionStatus): Promise<ProviderRecord | null>;
}

export interface RuleStore {
  getByServiceCode(serviceCode: ServiceCode, tx?: TransactionContext): Promise<AllocationRuleRecord | null>;
  listAll(tx?: TransactionContext): Promise<AllocationRuleRecord[]>;
  updateRotationPointer(
    serviceCode: ServiceCode,
    newPointer: number,
    tx: TransactionContext
  ): Promise<void>;
}

export interface LeadReader {
  findById(id: string, tx?: TransactionContext): Promise<LeadRecord | null>;
  listPending(): Promise<LeadRecord[]>;
  listRecent(limit?: number): Promise<LeadRecord[]>;
  listForProvider(params: {
    providerCode: string;
    search?: string;
    serviceCode?: ServiceCode | '';
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: Array<LeadRecord & { assignmentType: 'MANDATORY' | 'ROTATED'; assignedAt: Date; notificationStatus: string | null }>;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>;
}

export interface LeadWriter {
  create(
    input: {
      customerName: string;
      mobileNumber: string;
      city: string;
      serviceCode: ServiceCode;
      description: string;
      status: LeadRecord['status'];
      pendingReason: string | null;
      assignedProviderCodes: string[];
    },
    tx?: TransactionContext
  ): Promise<LeadRecord>;
  updateAllocationOutcome(
    leadId: string,
    outcome: {
      status: LeadRecord['status'];
      pendingReason: string | null;
      assignedProviderCodes: string[];
    },
    tx: TransactionContext
  ): Promise<LeadRecord>;
}

export interface LeadAssignmentStore {
  createMany(
    assignments: Array<{
      leadId: string;
      providerCode: string;
      serviceCode: ServiceCode;
      assignmentType: 'MANDATORY' | 'ROTATED';
    }>,
    tx: TransactionContext
  ): Promise<LeadAssignmentRecord[]>;
  listByLeadId(leadId: string, tx?: TransactionContext): Promise<LeadAssignmentRecord[]>;
}

export interface NotificationStore {
  upsertAttempt(input: {
    leadId: string;
    providerCode: string;
    providerEmail: string;
    channel: NotificationChannel;
    status: NotificationRecord['status'];
    lastError: string | null;
    nextRetryAt: Date | null;
    sentAt: Date | null;
  }): Promise<NotificationRecord>;
  findById(id: string): Promise<NotificationRecord | null>;
  listFailed(limit?: number): Promise<NotificationRecord[]>;
  listRecent(limit?: number): Promise<NotificationRecord[]>;
}

export interface PaymentStore {
  createPayment(input: {
    paymentRef: string;
    providerCode: string;
    amount: number;
    currency: string;
    planName: string;
    status: PaymentStatus;
  }): Promise<PaymentRecord>;
  findByRef(paymentRef: string, tx?: TransactionContext): Promise<PaymentRecord | null>;
  findLatestByProvider(providerCode: string): Promise<PaymentRecord | null>;
  listRecent(limit?: number): Promise<PaymentRecord[]>;
  updateStatus(paymentRef: string, status: PaymentStatus, tx?: TransactionContext): Promise<PaymentRecord | null>;
}

export interface PaymentEventStore {
  tryClaimEvent(input: {
    eventId: string;
    paymentRef: string;
    providerCode: string;
    eventType: string;
    rawPayload: Record<string, unknown>;
  }): Promise<{ claimed: true; event: PaymentEventRecord } | { claimed: false; existing: PaymentEventRecord }>;
  recordRejectedEvent(input: {
    eventId: string;
    paymentRef: string;
    providerCode: string;
    eventType: string;
    status: PaymentEventStatus;
    signatureValid: boolean;
    reason: string;
    rawPayload: Record<string, unknown>;
  }): Promise<PaymentEventRecord>;
  markEventStatus(
    eventId: string,
    status: PaymentEventStatus,
    reason: string | null,
    tx?: TransactionContext
  ): Promise<void>;
  listRecent(limit?: number): Promise<PaymentEventRecord[]>;
}

/**
 * Strategy Pattern Interface
 */
export interface AllocationContext {
  serviceCode: ServiceCode;
  rule: AllocationRuleRecord;
  providerMap: Map<string, ProviderEntity>;
  alreadyAssignedCodes: Set<string>;
}

export interface AllocationStrategy {
  readonly type: AllocationRuleRecord['strategyType'];
  selectProviders(context: AllocationContext): AllocationDecision;
}

/**
 * Notifier Interface (used by Adapter, Decorator, Composite, and Factory)
 */
export interface Notifier {
  readonly channel: NotificationChannel;
  send(message: NotificationMessage): Promise<NotificationSendResult>;
}

/**
 * Real-time Domain Event Publisher Interface
 */
export interface EventPublisher {
  publish<T>(event: DomainEvent<T>): void;
  subscribe(listener: (event: DomainEvent) => void): () => void;
}

/**
 * Webhook Signature Verifier Interface
 */
export interface WebhookSignatureVerifier {
  sign(rawBody: string): string;
  verify(rawBody: string, signatureHeader: string | null): boolean;
}

/**
 * Webhook Processing Interface (implemented by real processor + Idempotent/Security Proxy)
 */
export interface WebhookProcessor {
  process(input: {
    rawBody: string;
    signatureHeader: string | null;
  }): Promise<{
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

/**
 * Command Pattern Interface
 */
export interface Command<TResult> {
  readonly name: string;
  execute(): Promise<TResult>;
}
