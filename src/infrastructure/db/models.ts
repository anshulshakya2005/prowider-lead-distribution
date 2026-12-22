import mongoose, { Schema, type Model, type Document } from 'mongoose';
import type {
  AllocationStrategyType,
  LeadStatus,
  NotificationChannel,
  NotificationStatus,
  PaymentEventStatus,
  PaymentStatus,
  ServiceCode,
  SubscriptionStatus,
} from '@/domain/types';

export interface IServiceDoc extends Document {
  code: ServiceCode;
  name: string;
  description: string;
}

const ServiceSchema = new Schema<IServiceDoc>(
  {
    code: { type: String, required: true, unique: true, enum: ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'] },
    name: { type: String, required: true },
    description: { type: String, required: true },
  },
  { timestamps: true, collection: 'services' }
);

export interface IProviderDoc extends Document {
  code: string;
  name: string;
  email: string;
  servicesOffered: ServiceCode[];
  monthlyQuota: number;
  leadsReceivedCount: number;
  isActive: boolean;
  subscriptionStatus: SubscriptionStatus;
  quotaResetAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderSchema = new Schema<IProviderDoc>(
  {
    code: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    servicesOffered: {
      type: [String],
      required: true,
      enum: ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'],
    },
    monthlyQuota: { type: Number, required: true, default: 10, min: 0 },
    leadsReceivedCount: { type: Number, required: true, default: 0, min: 0 },
    isActive: { type: Boolean, required: true, default: true },
    subscriptionStatus: {
      type: String,
      required: true,
      enum: ['ACTIVE', 'INACTIVE', 'PENDING_PAYMENT'],
      default: 'ACTIVE',
    },
    quotaResetAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'providers' }
);

export interface IAllocationRuleDoc extends Document {
  serviceCode: ServiceCode;
  requiredAssigneeCount: number;
  mandatoryProviderCodes: string[];
  poolProviderCodes: string[];
  strategyType: AllocationStrategyType;
  rotationPointer: number;
  createdAt: Date;
  updatedAt: Date;
}

const AllocationRuleSchema = new Schema<IAllocationRuleDoc>(
  {
    serviceCode: {
      type: String,
      required: true,
      unique: true,
      enum: ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'],
    },
    requiredAssigneeCount: { type: Number, required: true, default: 3, min: 1 },
    mandatoryProviderCodes: { type: [String], required: true, default: [] },
    poolProviderCodes: { type: [String], required: true, default: [] },
    strategyType: {
      type: String,
      required: true,
      enum: ['MANDATORY_PLUS_ROUND_ROBIN', 'QUOTA_BALANCED', 'STRICT_ROUND_ROBIN'],
      default: 'MANDATORY_PLUS_ROUND_ROBIN',
    },
    rotationPointer: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, collection: 'allocation_rules' }
);

export interface ILeadDoc extends Document {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceCode: ServiceCode;
  description: string;
  status: LeadStatus;
  pendingReason: string | null;
  assignedProviderCodes: string[];
  createdAt: Date;
  updatedAt: Date;
}

const LeadSchema = new Schema<ILeadDoc>(
  {
    customerName: { type: String, required: true, trim: true },
    mobileNumber: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    serviceCode: {
      type: String,
      required: true,
      enum: ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'],
      index: true,
    },
    description: { type: String, required: true, trim: true },
    status: {
      type: String,
      required: true,
      enum: ['ASSIGNED', 'PENDING_ALLOCATION'],
      default: 'PENDING_ALLOCATION',
      index: true,
    },
    pendingReason: { type: String, default: null },
    assignedProviderCodes: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'leads' }
);

// DATABASE-LEVEL DUPLICATE ENQUIRY PROTECTION (survives concurrent requests!)
LeadSchema.index({ mobileNumber: 1, serviceCode: 1 }, { unique: true, name: 'uniq_mobile_service' });
LeadSchema.index({ createdAt: -1 });

export interface ILeadAssignmentDoc extends Document {
  leadId: mongoose.Types.ObjectId;
  providerCode: string;
  serviceCode: ServiceCode;
  assignmentType: 'MANDATORY' | 'ROTATED';
  createdAt: Date;
}

const LeadAssignmentSchema = new Schema<ILeadAssignmentDoc>(
  {
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    providerCode: { type: String, required: true, index: true },
    serviceCode: {
      type: String,
      required: true,
      enum: ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'],
    },
    assignmentType: { type: String, required: true, enum: ['MANDATORY', 'ROTATED'] },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'lead_assignments' }
);

// DATABASE-LEVEL DUPLICATE PROVIDER ASSIGNMENT PROTECTION
LeadAssignmentSchema.index({ leadId: 1, providerCode: 1 }, { unique: true, name: 'uniq_lead_provider' });
LeadAssignmentSchema.index({ providerCode: 1, createdAt: -1 });

export interface INotificationDoc extends Document {
  leadId: mongoose.Types.ObjectId;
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

const NotificationSchema = new Schema<INotificationDoc>(
  {
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    providerCode: { type: String, required: true, index: true },
    providerEmail: { type: String, required: true },
    channel: { type: String, required: true, enum: ['EMAIL', 'AUDIT_LOG'], default: 'EMAIL' },
    status: { type: String, required: true, enum: ['PENDING', 'SENT', 'FAILED'], default: 'PENDING', index: true },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    lastError: { type: String, default: null },
    lastAttemptAt: { type: Date, default: null },
    nextRetryAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'notifications' }
);

NotificationSchema.index(
  { leadId: 1, providerCode: 1, channel: 1 },
  { unique: true, name: 'uniq_notification_lead_provider_channel' }
);

export interface IPaymentDoc extends Document {
  paymentRef: string;
  providerCode: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  planName: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPaymentDoc>(
  {
    paymentRef: { type: String, required: true, unique: true, index: true },
    providerCode: { type: String, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: 'INR' },
    status: { type: String, required: true, enum: ['PENDING', 'SUCCEEDED', 'FAILED'], default: 'PENDING' },
    planName: { type: String, required: true, default: 'Monthly Lead Pack (10 Leads)' },
  },
  { timestamps: true, collection: 'payments' }
);

export interface IPaymentEventDoc extends Document {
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
  updatedAt: Date;
}

const PaymentEventSchema = new Schema<IPaymentEventDoc>(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    paymentRef: { type: String, required: true, index: true },
    providerCode: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ['PROCESSING', 'PROCESSED', 'FAILED', 'DUPLICATE', 'INVALID_SIGNATURE'],
      index: true,
    },
    signatureValid: { type: Boolean, required: true, default: false },
    reason: { type: String, default: null },
    rawPayload: { type: Schema.Types.Mixed, default: {} },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'payment_events' }
);

export interface IDbLockDoc extends Document {
  key: string;
  owner: string;
  expiresAt: Date;
}

const DbLockSchema = new Schema<IDbLockDoc>(
  {
    key: { type: String, required: true, unique: true },
    owner: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'db_locks' }
);

export const ServiceModel: Model<IServiceDoc> =
  mongoose.models.Service || mongoose.model<IServiceDoc>('Service', ServiceSchema);

export const ProviderModel: Model<IProviderDoc> =
  mongoose.models.Provider || mongoose.model<IProviderDoc>('Provider', ProviderSchema);

export const AllocationRuleModel: Model<IAllocationRuleDoc> =
  mongoose.models.AllocationRule ||
  mongoose.model<IAllocationRuleDoc>('AllocationRule', AllocationRuleSchema);

export const LeadModel: Model<ILeadDoc> =
  mongoose.models.Lead || mongoose.model<ILeadDoc>('Lead', LeadSchema);

export const LeadAssignmentModel: Model<ILeadAssignmentDoc> =
  mongoose.models.LeadAssignment ||
  mongoose.model<ILeadAssignmentDoc>('LeadAssignment', LeadAssignmentSchema);

export const NotificationModel: Model<INotificationDoc> =
  mongoose.models.Notification ||
  mongoose.model<INotificationDoc>('Notification', NotificationSchema);

export const PaymentModel: Model<IPaymentDoc> =
  mongoose.models.Payment || mongoose.model<IPaymentDoc>('Payment', PaymentSchema);

export const PaymentEventModel: Model<IPaymentEventDoc> =
  mongoose.models.PaymentEvent ||
  mongoose.model<IPaymentEventDoc>('PaymentEvent', PaymentEventSchema);

export const DbLockModel: Model<IDbLockDoc> =
  mongoose.models.DbLock || mongoose.model<IDbLockDoc>('DbLock', DbLockSchema);

export async function ensureAllIndexes(): Promise<void> {
  await Promise.all([
    ServiceModel.syncIndexes(),
    ProviderModel.syncIndexes(),
    AllocationRuleModel.syncIndexes(),
    LeadModel.syncIndexes(),
    LeadAssignmentModel.syncIndexes(),
    NotificationModel.syncIndexes(),
    PaymentModel.syncIndexes(),
    PaymentEventModel.syncIndexes(),
    DbLockModel.syncIndexes(),
  ]);
}
