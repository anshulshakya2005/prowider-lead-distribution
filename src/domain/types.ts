export type ServiceCode = 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3';

export type LeadStatus = 'ASSIGNED' | 'PENDING_ALLOCATION';

export type SubscriptionStatus = 'ACTIVE' | 'INACTIVE' | 'PENDING_PAYMENT';

export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export type PaymentEventStatus = 'PROCESSING' | 'PROCESSED' | 'FAILED' | 'DUPLICATE' | 'INVALID_SIGNATURE';

export type NotificationStatus = 'PENDING' | 'SENT' | 'FAILED';

export type NotificationChannel = 'EMAIL' | 'AUDIT_LOG';

export type AllocationStrategyType =
  | 'MANDATORY_PLUS_ROUND_ROBIN'
  | 'QUOTA_BALANCED'
  | 'STRICT_ROUND_ROBIN';

export type DomainEventType =
  | 'LEAD_CREATED'
  | 'LEAD_ASSIGNED'
  | 'LEAD_PENDING'
  | 'QUOTA_RESET'
  | 'PAYMENT_UPDATED'
  | 'PROVIDER_UPDATED'
  | 'NOTIFICATION_UPDATED';

export interface ServiceRecord {
  code: ServiceCode;
  name: string;
  description: string;
}

export interface ProviderRecord {
  code: string; // e.g., 'P1' .. 'P8'
  name: string; // e.g., 'Provider 1' .. 'Provider 8'
  email: string;
  servicesOffered: ServiceCode[];
  monthlyQuota: number;
  leadsReceivedCount: number;
  isActive: boolean;
  subscriptionStatus: SubscriptionStatus;
  quotaResetAt: Date | null;
  updatedAt: Date;
}

export interface AllocationRuleRecord {
  serviceCode: ServiceCode;
  requiredAssigneeCount: number;
  mandatoryProviderCodes: string[];
  poolProviderCodes: string[];
  strategyType: AllocationStrategyType;
  rotationPointer: number; // Persisted in MongoDB so fairness survives restarts
  updatedAt: Date;
}

export interface LeadRecord {
  id: string;
  customerName: string;
  mobileNumber: string; // Normalized digits only
  city: string;
  serviceCode: ServiceCode;
  description: string;
  status: LeadStatus;
  pendingReason: string | null;
  assignedProviderCodes: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface LeadAssignmentRecord {
  id: string;
  leadId: string;
  providerCode: string;
  serviceCode: ServiceCode;
  assignmentType: 'MANDATORY' | 'ROTATED';
  createdAt: Date;
}

export interface NotificationRecord {
  id: string;
  leadId: string;
  providerCode: string;
  providerEmail: string;
  channel: NotificationChannel;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: Date | null;
  nextRetryAt: Date | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentRecord {
  id: string;
  paymentRef: string;
  providerCode: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  planName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentEventRecord {
  id: string;
  eventId: string;
  paymentRef: string;
  providerCode: string;
  eventType: string;
  status: PaymentEventStatus;
  signatureValid: boolean;
  reason: string | null;
  rawPayload: Record<string, unknown>;
  processedAt: Date | null;
  createdAt: Date;
}

export interface DomainEvent<TPayload = Record<string, unknown>> {
  id: string;
  type: DomainEventType;
  timestamp: string;
  payload: TPayload;
}

export interface SubmitEnquiryInput {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceCode: string;
  description: string;
  simulateEmailFailure?: boolean;
}

export interface ValidatedEnquiryInput {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceCode: ServiceCode;
  description: string;
  simulateEmailFailure: boolean;
}

export interface AllocationSelectionResult {
  kind: 'SELECTED';
  selected: Array<{
    providerCode: string;
    assignmentType: 'MANDATORY' | 'ROTATED';
  }>;
  nextRotationPointer: number;
}

export interface AllocationPendingResult {
  kind: 'PENDING';
  reason: string;
}

export type AllocationDecision = AllocationSelectionResult | AllocationPendingResult;

export interface NotificationMessage {
  leadId: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceCode: ServiceCode;
  description: string;
  providerCode: string;
  providerName: string;
  providerEmail: string;
  simulateFailure?: boolean;
}

export interface NotificationSendResult {
  ok: boolean;
  channel: NotificationChannel;
  error?: string;
  externalMessageId?: string;
  durationMs: number;
}

export interface NormalizedPaymentEvent {
  eventId: string;
  paymentRef: string;
  providerCode: string;
  eventType: string;
  outcome: 'SUCCESS' | 'FAILED';
  amount?: number;
  rawPayload: Record<string, unknown>;
}
