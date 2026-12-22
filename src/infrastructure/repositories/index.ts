import type { ClientSession } from 'mongoose';
import mongoose from 'mongoose';
import type {
  LeadAssignmentStore,
  LeadReader,
  LeadWriter,
  NotificationStore,
  PaymentEventStore,
  PaymentStore,
  ProviderQuotaMutator,
  ProviderReader,
  RuleStore,
  ServiceReader,
  TransactionContext,
} from '@/domain/interfaces';
import type {
  AllocationRuleRecord,
  LeadAssignmentRecord,
  LeadRecord,
  NotificationChannel,
  NotificationRecord,
  PaymentEventRecord,
  PaymentEventStatus,
  PaymentRecord,
  PaymentStatus,
  ProviderRecord,
  ServiceCode,
  ServiceRecord,
  SubscriptionStatus,
} from '@/domain/types';
import { MongooseErrorAdapter } from '@/infrastructure/adapters/MongooseErrorAdapter';
import { connectToDatabase } from '@/infrastructure/db/connection';
import {
  AllocationRuleModel,
  LeadAssignmentModel,
  LeadModel,
  NotificationModel,
  PaymentEventModel,
  PaymentModel,
  ProviderModel,
  ServiceModel,
  type IAllocationRuleDoc,
  type ILeadAssignmentDoc,
  type ILeadDoc,
  type INotificationDoc,
  type IPaymentDoc,
  type IPaymentEventDoc,
  type IProviderDoc,
} from '@/infrastructure/db/models';

function getSession(tx?: TransactionContext): ClientSession | undefined {
  return tx?.nativeSession as ClientSession | undefined;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toProviderRecord(doc: IProviderDoc): ProviderRecord {
  return {
    code: doc.code,
    name: doc.name,
    email: doc.email,
    servicesOffered: [...doc.servicesOffered],
    monthlyQuota: doc.monthlyQuota,
    leadsReceivedCount: doc.leadsReceivedCount,
    isActive: doc.isActive,
    subscriptionStatus: doc.subscriptionStatus,
    quotaResetAt: doc.quotaResetAt ?? null,
    updatedAt: doc.updatedAt,
  };
}

function toRuleRecord(doc: IAllocationRuleDoc): AllocationRuleRecord {
  return {
    serviceCode: doc.serviceCode,
    requiredAssigneeCount: doc.requiredAssigneeCount,
    mandatoryProviderCodes: [...doc.mandatoryProviderCodes],
    poolProviderCodes: [...doc.poolProviderCodes],
    strategyType: doc.strategyType,
    rotationPointer: doc.rotationPointer,
    updatedAt: doc.updatedAt,
  };
}

function toLeadRecord(doc: ILeadDoc): LeadRecord {
  return {
    id: String(doc._id),
    customerName: doc.customerName,
    mobileNumber: doc.mobileNumber,
    city: doc.city,
    serviceCode: doc.serviceCode,
    description: doc.description,
    status: doc.status,
    pendingReason: doc.pendingReason ?? null,
    assignedProviderCodes: [...doc.assignedProviderCodes],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toAssignmentRecord(doc: ILeadAssignmentDoc): LeadAssignmentRecord {
  return {
    id: String(doc._id),
    leadId: String(doc.leadId),
    providerCode: doc.providerCode,
    serviceCode: doc.serviceCode,
    assignmentType: doc.assignmentType,
    createdAt: doc.createdAt,
  };
}

function toNotificationRecord(doc: INotificationDoc): NotificationRecord {
  return {
    id: String(doc._id),
    leadId: String(doc.leadId),
    providerCode: doc.providerCode,
    providerEmail: doc.providerEmail,
    channel: doc.channel,
    status: doc.status,
    attempts: doc.attempts,
    lastError: doc.lastError ?? null,
    lastAttemptAt: doc.lastAttemptAt ?? null,
    nextRetryAt: doc.nextRetryAt ?? null,
    sentAt: doc.sentAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toPaymentRecord(doc: IPaymentDoc): PaymentRecord {
  return {
    id: String(doc._id),
    paymentRef: doc.paymentRef,
    providerCode: doc.providerCode,
    amount: doc.amount,
    currency: doc.currency,
    status: doc.status,
    planName: doc.planName,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toPaymentEventRecord(doc: IPaymentEventDoc): PaymentEventRecord {
  return {
    id: String(doc._id),
    eventId: doc.eventId,
    paymentRef: doc.paymentRef,
    providerCode: doc.providerCode,
    eventType: doc.eventType,
    status: doc.status,
    signatureValid: doc.signatureValid,
    reason: doc.reason ?? null,
    rawPayload: (doc.rawPayload ?? {}) as Record<string, unknown>,
    processedAt: doc.processedAt ?? null,
    createdAt: doc.createdAt,
  };
}

export class MongooseServiceRepository implements ServiceReader {
  async listAll(): Promise<ServiceRecord[]> {
    await connectToDatabase();
    const docs = await ServiceModel.find().sort({ code: 1 }).lean();
    return docs.map((d) => ({ code: d.code, name: d.name, description: d.description }));
  }

  async findByCode(code: ServiceCode): Promise<ServiceRecord | null> {
    await connectToDatabase();
    const doc = await ServiceModel.findOne({ code }).lean();
    return doc ? { code: doc.code, name: doc.name, description: doc.description } : null;
  }
}

export class MongooseProviderRepository implements ProviderReader, ProviderQuotaMutator {
  async listAll(tx?: TransactionContext): Promise<ProviderRecord[]> {
    await connectToDatabase();
    const docs = await ProviderModel.find()
      .sort({ code: 1 })
      .session(getSession(tx) ?? null);
    return docs.map(toProviderRecord);
  }

  async findByCodes(codes: string[], tx?: TransactionContext): Promise<ProviderRecord[]> {
    await connectToDatabase();
    const docs = await ProviderModel.find({ code: { $in: codes } })
      .session(getSession(tx) ?? null);
    return docs.map(toProviderRecord);
  }

  async findByCode(code: string, tx?: TransactionContext): Promise<ProviderRecord | null> {
    await connectToDatabase();
    const doc = await ProviderModel.findOne({ code }).session(getSession(tx) ?? null);
    return doc ? toProviderRecord(doc) : null;
  }

  /**
   * ATOMIC QUOTA ENFORCEMENT:
   * Conditional update ensures leadsReceivedCount NEVER exceeds monthlyQuota,
   * even under simultaneous concurrent requests.
   */
  async tryIncrementLeadCount(providerCode: string, tx: TransactionContext): Promise<ProviderRecord | null> {
    await connectToDatabase();
    const doc = await ProviderModel.findOneAndUpdate(
      {
        code: providerCode,
        isActive: true,
        $expr: { $lt: ['$leadsReceivedCount', '$monthlyQuota'] },
      },
      { $inc: { leadsReceivedCount: 1 } },
      { new: true, session: getSession(tx) }
    );
    return doc ? toProviderRecord(doc) : null;
  }

  async resetQuotaAndActivate(providerCode: string, tx: TransactionContext): Promise<ProviderRecord | null> {
    await connectToDatabase();
    const doc = await ProviderModel.findOneAndUpdate(
      { code: providerCode },
      {
        $set: {
          monthlyQuota: 10,
          leadsReceivedCount: 0,
          isActive: true,
          subscriptionStatus: 'ACTIVE',
          quotaResetAt: new Date(),
        },
      },
      { new: true, session: getSession(tx) }
    );
    return doc ? toProviderRecord(doc) : null;
  }

  async setActiveStatus(
    providerCode: string,
    isActive: boolean,
    subscriptionStatus?: SubscriptionStatus
  ): Promise<ProviderRecord | null> {
    await connectToDatabase();
    const update: Record<string, unknown> = { isActive };
    if (subscriptionStatus) {
      update.subscriptionStatus = subscriptionStatus;
    }
    const doc = await ProviderModel.findOneAndUpdate(
      { code: providerCode },
      { $set: update },
      { new: true }
    );
    return doc ? toProviderRecord(doc) : null;
  }
}

export class MongooseRuleRepository implements RuleStore {
  async getByServiceCode(serviceCode: ServiceCode, tx?: TransactionContext): Promise<AllocationRuleRecord | null> {
    await connectToDatabase();
    const doc = await AllocationRuleModel.findOne({ serviceCode }).session(getSession(tx) ?? null);
    return doc ? toRuleRecord(doc) : null;
  }

  async listAll(tx?: TransactionContext): Promise<AllocationRuleRecord[]> {
    await connectToDatabase();
    const docs = await AllocationRuleModel.find()
      .sort({ serviceCode: 1 })
      .session(getSession(tx) ?? null);
    return docs.map(toRuleRecord);
  }

  async updateRotationPointer(
    serviceCode: ServiceCode,
    newPointer: number,
    tx: TransactionContext
  ): Promise<void> {
    await connectToDatabase();
    await AllocationRuleModel.updateOne(
      { serviceCode },
      { $set: { rotationPointer: newPointer } },
      { session: getSession(tx) }
    );
  }
}

export class MongooseLeadRepository implements LeadReader, LeadWriter {
  async findById(id: string, tx?: TransactionContext): Promise<LeadRecord | null> {
    await connectToDatabase();
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await LeadModel.findById(id).session(getSession(tx) ?? null);
    return doc ? toLeadRecord(doc) : null;
  }

  async listPending(): Promise<LeadRecord[]> {
    await connectToDatabase();
    const docs = await LeadModel.find({ status: 'PENDING_ALLOCATION' }).sort({ createdAt: 1 });
    return docs.map(toLeadRecord);
  }

  async listRecent(limit = 30): Promise<LeadRecord[]> {
    await connectToDatabase();
    const docs = await LeadModel.find().sort({ createdAt: -1 }).limit(limit);
    return docs.map(toLeadRecord);
  }

  async listForProvider(params: {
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
  }> {
    await connectToDatabase();
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 5));

    const matchStage: Record<string, unknown> = { providerCode: params.providerCode };
    if (params.serviceCode) {
      matchStage.serviceCode = params.serviceCode;
    }

    const searchRegex = params.search && params.search.trim().length > 0
      ? new RegExp(escapeRegex(params.search.trim()), 'i')
      : null;

    const basePipeline: mongoose.PipelineStage[] = [
      { $match: matchStage },
      {
        $lookup: {
          from: 'leads',
          localField: 'leadId',
          foreignField: '_id',
          as: 'lead',
        },
      },
      { $unwind: '$lead' },
    ];

    if (searchRegex) {
      basePipeline.push({
        $match: {
          $or: [
            { 'lead.customerName': searchRegex },
            { 'lead.mobileNumber': searchRegex },
            { 'lead.city': searchRegex },
            { 'lead.description': searchRegex },
          ],
        },
      });
    }

    const [facetResult] = await LeadAssignmentModel.aggregate([
      ...basePipeline,
      { $sort: { createdAt: -1 } },
      {
        $facet: {
          total: [{ $count: 'count' }],
          rows: [
            { $skip: (page - 1) * pageSize },
            { $limit: pageSize },
            {
              $lookup: {
                from: 'notifications',
                let: { lId: '$leadId', pCode: '$providerCode' },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ['$leadId', '$$lId'] },
                          { $eq: ['$providerCode', '$$pCode'] },
                          { $eq: ['$channel', 'EMAIL'] },
                        ],
                      },
                    },
                  },
                  { $project: { status: 1 } },
                ],
                as: 'notif',
              },
            },
          ],
        },
      },
    ]);

    const total = facetResult?.total?.[0]?.count ?? 0;
    const rows = facetResult?.rows ?? [];

    const items = rows.map((row: Record<string, unknown>) => {
      const lead = row.lead as ILeadDoc & { _id: mongoose.Types.ObjectId };
      const notifArr = (row.notif ?? []) as Array<{ status?: string }>;
      return {
        id: String(lead._id),
        customerName: lead.customerName,
        mobileNumber: lead.mobileNumber,
        city: lead.city,
        serviceCode: lead.serviceCode,
        description: lead.description,
        status: lead.status,
        pendingReason: lead.pendingReason ?? null,
        assignedProviderCodes: [...(lead.assignedProviderCodes ?? [])],
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
        assignmentType: row.assignmentType as 'MANDATORY' | 'ROTATED',
        assignedAt: row.createdAt as Date,
        notificationStatus: notifArr[0]?.status ?? null,
      };
    });

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async create(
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
  ): Promise<LeadRecord> {
    await connectToDatabase();
    try {
      const session = getSession(tx);
      const [doc] = await LeadModel.create([input], session ? { session } : undefined);
      return toLeadRecord(doc);
    } catch (error) {
      throw MongooseErrorAdapter.toDomainError(error);
    }
  }

  async updateAllocationOutcome(
    leadId: string,
    outcome: {
      status: LeadRecord['status'];
      pendingReason: string | null;
      assignedProviderCodes: string[];
    },
    tx: TransactionContext
  ): Promise<LeadRecord> {
    await connectToDatabase();
    const doc = await LeadModel.findByIdAndUpdate(
      leadId,
      { $set: outcome },
      { new: true, session: getSession(tx) }
    );
    if (!doc) {
      throw new Error(`Lead ${leadId} not found during allocation update`);
    }
    return toLeadRecord(doc);
  }
}

export class MongooseLeadAssignmentRepository implements LeadAssignmentStore {
  async createMany(
    assignments: Array<{
      leadId: string;
      providerCode: string;
      serviceCode: ServiceCode;
      assignmentType: 'MANDATORY' | 'ROTATED';
    }>,
    tx: TransactionContext
  ): Promise<LeadAssignmentRecord[]> {
    await connectToDatabase();
    try {
      const payload = assignments.map((a) => ({
        leadId: new mongoose.Types.ObjectId(a.leadId),
        providerCode: a.providerCode,
        serviceCode: a.serviceCode,
        assignmentType: a.assignmentType,
      }));
      const docs = await LeadAssignmentModel.insertMany(payload, { session: getSession(tx) });
      return docs.map((d) => toAssignmentRecord(d as ILeadAssignmentDoc));
    } catch (error) {
      throw MongooseErrorAdapter.toDomainError(error);
    }
  }

  async listByLeadId(leadId: string, tx?: TransactionContext): Promise<LeadAssignmentRecord[]> {
    await connectToDatabase();
    if (!mongoose.Types.ObjectId.isValid(leadId)) return [];
    const docs = await LeadAssignmentModel.find({
      leadId: new mongoose.Types.ObjectId(leadId),
    }).session(getSession(tx) ?? null);
    return docs.map(toAssignmentRecord);
  }
}

export class MongooseNotificationRepository implements NotificationStore {
  async upsertAttempt(input: {
    leadId: string;
    providerCode: string;
    providerEmail: string;
    channel: NotificationChannel;
    status: NotificationRecord['status'];
    lastError: string | null;
    nextRetryAt: Date | null;
    sentAt: Date | null;
  }): Promise<NotificationRecord> {
    await connectToDatabase();
    const now = new Date();
    const doc = await NotificationModel.findOneAndUpdate(
      {
        leadId: new mongoose.Types.ObjectId(input.leadId),
        providerCode: input.providerCode,
        channel: input.channel,
      },
      {
        $set: {
          providerEmail: input.providerEmail,
          status: input.status,
          lastError: input.lastError,
          lastAttemptAt: now,
          nextRetryAt: input.nextRetryAt,
          sentAt: input.sentAt,
        },
        $inc: { attempts: 1 },
      },
      { upsert: true, new: true }
    );
    return toNotificationRecord(doc);
  }

  async findById(id: string): Promise<NotificationRecord | null> {
    await connectToDatabase();
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await NotificationModel.findById(id);
    return doc ? toNotificationRecord(doc) : null;
  }

  async listFailed(limit = 50): Promise<NotificationRecord[]> {
    await connectToDatabase();
    const docs = await NotificationModel.find({ status: 'FAILED' })
      .sort({ updatedAt: -1 })
      .limit(limit);
    return docs.map(toNotificationRecord);
  }

  async listRecent(limit = 30): Promise<NotificationRecord[]> {
    await connectToDatabase();
    const docs = await NotificationModel.find().sort({ updatedAt: -1 }).limit(limit);
    return docs.map(toNotificationRecord);
  }
}

export class MongoosePaymentRepository implements PaymentStore {
  async createPayment(input: {
    paymentRef: string;
    providerCode: string;
    amount: number;
    currency: string;
    planName: string;
    status: PaymentStatus;
  }): Promise<PaymentRecord> {
    await connectToDatabase();
    const doc = await PaymentModel.create(input);
    return toPaymentRecord(doc);
  }

  async findByRef(paymentRef: string, tx?: TransactionContext): Promise<PaymentRecord | null> {
    await connectToDatabase();
    const doc = await PaymentModel.findOne({ paymentRef }).session(getSession(tx) ?? null);
    return doc ? toPaymentRecord(doc) : null;
  }

  async findLatestByProvider(providerCode: string): Promise<PaymentRecord | null> {
    await connectToDatabase();
    const doc = await PaymentModel.findOne({ providerCode }).sort({ createdAt: -1 });
    return doc ? toPaymentRecord(doc) : null;
  }

  async listRecent(limit = 30): Promise<PaymentRecord[]> {
    await connectToDatabase();
    const docs = await PaymentModel.find().sort({ createdAt: -1 }).limit(limit);
    return docs.map(toPaymentRecord);
  }

  async updateStatus(
    paymentRef: string,
    status: PaymentStatus,
    tx?: TransactionContext
  ): Promise<PaymentRecord | null> {
    await connectToDatabase();
    const doc = await PaymentModel.findOneAndUpdate(
      { paymentRef },
      { $set: { status } },
      { new: true, session: getSession(tx) }
    );
    return doc ? toPaymentRecord(doc) : null;
  }
}

export class MongoosePaymentEventRepository implements PaymentEventStore {
  /**
   * ATOMIC IDEMPOTENCY CLAIM:
   * Inserts a unique `eventId` document. Duplicate webhook calls fail with code 11000
   * and are cleanly detected without mutating provider quotas or payment status.
   */
  async tryClaimEvent(input: {
    eventId: string;
    paymentRef: string;
    providerCode: string;
    eventType: string;
    rawPayload: Record<string, unknown>;
  }): Promise<{ claimed: true; event: PaymentEventRecord } | { claimed: false; existing: PaymentEventRecord }> {
    await connectToDatabase();
    try {
      const doc = await PaymentEventModel.create({
        eventId: input.eventId,
        paymentRef: input.paymentRef,
        providerCode: input.providerCode,
        eventType: input.eventType,
        status: 'PROCESSING',
        signatureValid: true,
        reason: null,
        rawPayload: input.rawPayload,
        processedAt: null,
      });
      return { claimed: true, event: toPaymentEventRecord(doc) };
    } catch (error) {
      const err = error as { code?: number };
      if (err.code === 11000) {
        const existing = await PaymentEventModel.findOne({ eventId: input.eventId });
        if (existing) {
          return { claimed: false, existing: toPaymentEventRecord(existing) };
        }
      }
      throw MongooseErrorAdapter.toDomainError(error);
    }
  }

  async recordRejectedEvent(input: {
    eventId: string;
    paymentRef: string;
    providerCode: string;
    eventType: string;
    status: PaymentEventStatus;
    signatureValid: boolean;
    reason: string;
    rawPayload: Record<string, unknown>;
  }): Promise<PaymentEventRecord> {
    await connectToDatabase();
    const doc = await PaymentEventModel.create({
      eventId: input.eventId,
      paymentRef: input.paymentRef,
      providerCode: input.providerCode,
      eventType: input.eventType,
      status: input.status,
      signatureValid: input.signatureValid,
      reason: input.reason,
      rawPayload: input.rawPayload,
      processedAt: new Date(),
    });
    return toPaymentEventRecord(doc);
  }

  async markEventStatus(
    eventId: string,
    status: PaymentEventStatus,
    reason: string | null,
    tx?: TransactionContext
  ): Promise<void> {
    await connectToDatabase();
    await PaymentEventModel.updateOne(
      { eventId },
      { $set: { status, reason, processedAt: new Date() } },
      { session: getSession(tx) }
    );
  }

  async listRecent(limit = 30): Promise<PaymentEventRecord[]> {
    await connectToDatabase();
    const docs = await PaymentEventModel.find().sort({ createdAt: -1 }).limit(limit);
    return docs.map(toPaymentEventRecord);
  }
}
