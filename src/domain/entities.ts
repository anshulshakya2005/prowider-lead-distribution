import type {
  LeadRecord,
  LeadStatus,
  PaymentRecord,
  ProviderRecord,
  ServiceCode,
} from './types';

/**
 * Rich domain entity enforcing encapsulation & Principle of Least Knowledge (Law of Demeter).
 * Callers ask the entity intention-revealing questions instead of inspecting raw fields.
 */
export class ProviderEntity {
  constructor(private readonly state: ProviderRecord) {}

  get code(): string {
    return this.state.code;
  }

  get name(): string {
    return this.state.name;
  }

  get email(): string {
    return this.state.email;
  }

  get monthlyQuota(): number {
    return this.state.monthlyQuota;
  }

  get leadsReceivedCount(): number {
    return this.state.leadsReceivedCount;
  }

  get isActive(): boolean {
    return this.state.isActive;
  }

  get subscriptionStatus(): ProviderRecord['subscriptionStatus'] {
    return this.state.subscriptionStatus;
  }

  get servicesOffered(): ServiceCode[] {
    return [...this.state.servicesOffered];
  }

  remainingQuota(): number {
    return Math.max(0, this.state.monthlyQuota - this.state.leadsReceivedCount);
  }

  hasRemainingQuota(): boolean {
    return this.remainingQuota() > 0;
  }

  offersService(serviceCode: ServiceCode): boolean {
    return this.state.servicesOffered.includes(serviceCode);
  }

  isEligibleFor(serviceCode: ServiceCode): boolean {
    return this.state.isActive && this.hasRemainingQuota() && this.offersService(serviceCode);
  }

  ineligibilityReason(serviceCode: ServiceCode): string | null {
    if (!this.state.isActive) {
      return `${this.state.name} is inactive`;
    }
    if (!this.offersService(serviceCode)) {
      return `${this.state.name} does not offer ${serviceCode.replace('_', ' ')}`;
    }
    if (!this.hasRemainingQuota()) {
      return `${this.state.name} has exhausted its monthly quota (${this.state.leadsReceivedCount}/${this.state.monthlyQuota})`;
    }
    return null;
  }

  toRecord(): ProviderRecord {
    return { ...this.state, servicesOffered: [...this.state.servicesOffered] };
  }
}

export class LeadEntity {
  private status: LeadStatus;
  private pendingReason: string | null;
  private assignedProviderCodes: string[];

  constructor(private readonly state: LeadRecord) {
    this.status = state.status;
    this.pendingReason = state.pendingReason;
    this.assignedProviderCodes = [...state.assignedProviderCodes];
  }

  get id(): string {
    return this.state.id;
  }

  get serviceCode(): ServiceCode {
    return this.state.serviceCode;
  }

  isPendingAllocation(): boolean {
    return this.status === 'PENDING_ALLOCATION';
  }

  markAssigned(providerCodes: string[]): void {
    this.status = 'ASSIGNED';
    this.pendingReason = null;
    this.assignedProviderCodes = [...providerCodes];
  }

  markPending(reason: string): void {
    this.status = 'PENDING_ALLOCATION';
    this.pendingReason = reason;
    this.assignedProviderCodes = [];
  }

  toRecord(): LeadRecord {
    return {
      ...this.state,
      status: this.status,
      pendingReason: this.pendingReason,
      assignedProviderCodes: [...this.assignedProviderCodes],
    };
  }
}

export class PaymentEntity {
  constructor(private readonly state: PaymentRecord) {}

  get paymentRef(): string {
    return this.state.paymentRef;
  }

  get providerCode(): string {
    return this.state.providerCode;
  }

  get status(): PaymentRecord['status'] {
    return this.state.status;
  }

  isAlreadySucceeded(): boolean {
    return this.state.status === 'SUCCEEDED';
  }

  canBeActivated(): boolean {
    return this.state.status === 'PENDING';
  }

  canBeMarkedFailed(): boolean {
    return this.state.status === 'PENDING';
  }

  toRecord(): PaymentRecord {
    return { ...this.state };
  }
}
