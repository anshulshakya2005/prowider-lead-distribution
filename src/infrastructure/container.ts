import {
  IdempotencyClaimHandler,
  PaymentOutcomeHandler,
} from '@/application/chains/webhook/WebhookProcessingChain';
import {
  CommandBus,
  CreateSubscriptionCommand,
  RetryFailedNotificationsCommand,
  RetryPendingAllocationCommand,
  SubmitEnquiryCommand,
  ToggleProviderStatusCommand,
} from '@/application/commands';
import { StandardLeadAllocationWorkflow } from '@/application/templates/LeadAllocationTemplate';
import { StandardWebhookProcessor } from '@/application/templates/WebhookProcessorTemplate';
import { AllocationStrategyFactory } from '@/domain/factories/AllocationStrategyFactory';
import { DomainEventFactory } from '@/domain/factories/DomainEventFactory';
import type { EventPublisher, WebhookProcessor, WebhookSignatureVerifier } from '@/domain/interfaces';
import type { ServiceCode, SubmitEnquiryInput } from '@/domain/types';
import { PaymentGatewayWebhookAdapter } from '@/infrastructure/adapters/PaymentGatewayWebhookAdapter';
import { ensureSeededDatabase } from '@/infrastructure/db/seedData';
import { MongooseTransactionRunner } from '@/infrastructure/db/MongooseTransactionRunner';
import { InProcessEventBus } from '@/infrastructure/events/InProcessEventBus';
import { NotificationChannelFactory } from '@/infrastructure/notifications/decorators/NotifierDecorators';
import {
  CachedAllocationRuleProxy,
  ProtectedTestToolsProxy,
  WebhookSecurityProxy,
} from '@/infrastructure/proxies';
import {
  MongooseLeadAssignmentRepository,
  MongooseLeadRepository,
  MongooseNotificationRepository,
  MongoosePaymentEventRepository,
  MongoosePaymentRepository,
  MongooseProviderRepository,
  MongooseRuleRepository,
  MongooseServiceRepository,
} from '@/infrastructure/repositories';
import { HmacWebhookSignatureVerifier } from '@/infrastructure/security/HmacWebhookSignatureVerifier';

/**
 * Dependency Inversion Composition Root & Facade (Principle of Least Knowledge / Law of Demeter).
 */
class ProwiderContainer {
  public readonly eventBus: EventPublisher = new InProcessEventBus();
  public readonly eventFactory = new DomainEventFactory();
  public readonly commandBus = new CommandBus();

  public readonly serviceRepo = new MongooseServiceRepository();
  public readonly providerRepo = new MongooseProviderRepository();
  public readonly rawRuleRepo = new MongooseRuleRepository();
  public readonly ruleStore = new CachedAllocationRuleProxy(this.rawRuleRepo, 1500);
  public readonly leadRepo = new MongooseLeadRepository();
  public readonly assignmentRepo = new MongooseLeadAssignmentRepository();
  public readonly notificationRepo = new MongooseNotificationRepository();
  public readonly paymentRepo = new MongoosePaymentRepository();
  public readonly paymentEventRepo = new MongoosePaymentEventRepository();
  public readonly txRunner = new MongooseTransactionRunner();

  public readonly strategyFactory = new AllocationStrategyFactory();
  public readonly notifierFactory = new NotificationChannelFactory(this.notificationRepo);
  public readonly leadNotifier = this.notifierFactory.createLeadNotifier();

  public readonly signatureVerifier: WebhookSignatureVerifier = new HmacWebhookSignatureVerifier();
  public readonly webhookAdapter = new PaymentGatewayWebhookAdapter();

  public readonly allocationWorkflow = new StandardLeadAllocationWorkflow({
    txRunner: this.txRunner,
    ruleStore: this.ruleStore,
    providerReader: this.providerRepo,
    providerMutator: this.providerRepo,
    leadWriter: this.leadRepo,
    assignmentStore: this.assignmentRepo,
    eventPublisher: this.eventBus,
    eventFactory: this.eventFactory,
    notifier: this.leadNotifier,
    strategyFactory: this.strategyFactory,
  });

  public readonly webhookProcessor: WebhookProcessor;

  constructor() {
    const idempotencyHandler = new IdempotencyClaimHandler(this.paymentEventRepo);
    const outcomeHandler = new PaymentOutcomeHandler(
      this.paymentRepo,
      this.paymentEventRepo,
      this.providerRepo,
      this.txRunner,
      this.eventBus,
      this.eventFactory
    );
    idempotencyHandler.setNext(outcomeHandler);

    const realWebhookProcessor = new StandardWebhookProcessor(
      this.webhookAdapter,
      idempotencyHandler
    );

    this.webhookProcessor = new WebhookSecurityProxy(
      realWebhookProcessor,
      this.signatureVerifier,
      this.paymentEventRepo
    );
  }

  async ensureReady(): Promise<void> {
    await ensureSeededDatabase();
  }

  async submitEnquiry(input: SubmitEnquiryInput) {
    await this.ensureReady();
    return this.commandBus.execute(
      new SubmitEnquiryCommand(input, this.leadRepo, this.allocationWorkflow)
    );
  }

  async retryPendingAllocations(leadId?: string) {
    await this.ensureReady();
    return this.commandBus.execute(
      new RetryPendingAllocationCommand(this.leadRepo, this.allocationWorkflow, leadId)
    );
  }

  async retryFailedNotifications(notificationId?: string) {
    await this.ensureReady();
    return this.commandBus.execute(
      new RetryFailedNotificationsCommand(
        this.notificationRepo,
        this.leadRepo,
        this.providerRepo,
        this.leadNotifier,
        this.eventBus,
        this.eventFactory,
        notificationId
      )
    );
  }

  async createSubscription(input: { providerCode: string; amount?: number; planName?: string }) {
    await this.ensureReady();
    return this.commandBus.execute(
      new CreateSubscriptionCommand(
        input,
        this.providerRepo,
        this.paymentRepo,
        this.eventBus,
        this.eventFactory
      )
    );
  }

  async processPaymentWebhook(input: { rawBody: string; signatureHeader: string | null }) {
    await this.ensureReady();
    return this.webhookProcessor.process(input);
  }

  async toggleProviderStatus(providerCode: string, isActive: boolean) {
    await this.ensureReady();
    return this.commandBus.execute(
      new ToggleProviderStatusCommand(
        { providerCode, isActive },
        this.providerRepo,
        this.eventBus,
        this.eventFactory
      )
    );
  }

  async getDashboardData(params: {
    search?: string;
    serviceCode?: ServiceCode | '';
    page?: number;
    pageSize?: number;
  }) {
    await this.ensureReady();
    const [services, providers, rules, pendingLeads, failedNotifications] = await Promise.all([
      this.serviceRepo.listAll(),
      this.providerRepo.listAll(),
      this.ruleStore.listAll(),
      this.leadRepo.listPending(),
      this.notificationRepo.listFailed(20),
    ]);

    const providerSections = await Promise.all(
      providers.map(async (provider) => {
        const leads = await this.leadRepo.listForProvider({
          providerCode: provider.code,
          search: params.search,
          serviceCode: params.serviceCode,
          page: params.page,
          pageSize: params.pageSize,
        });
        return {
          ...provider,
          remainingQuota: Math.max(0, provider.monthlyQuota - provider.leadsReceivedCount),
          leads: leads.items,
          pagination: {
            total: leads.total,
            page: leads.page,
            pageSize: leads.pageSize,
            totalPages: leads.totalPages,
          },
        };
      })
    );

    return {
      services,
      rules,
      providers: providerSections,
      summary: {
        totalProviders: providers.length,
        activeProviders: providers.filter((p) => p.isActive).length,
        pendingAllocationsCount: pendingLeads.length,
        failedNotificationsCount: failedNotifications.length,
        totalLeadsAllocated: providers.reduce((sum, p) => sum + p.leadsReceivedCount, 0),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  async getTestToolsOverview() {
    await this.ensureReady();
    const [providers, rules, pendingLeads, failedNotifications, recentPayments, recentEvents] =
      await Promise.all([
        this.providerRepo.listAll(),
        this.ruleStore.listAll(),
        this.leadRepo.listPending(),
        this.notificationRepo.listFailed(50),
        this.paymentRepo.listRecent(20),
        this.paymentEventRepo.listRecent(25),
      ]);

    return {
      providers: providers.map((p) => ({
        ...p,
        remainingQuota: Math.max(0, p.monthlyQuota - p.leadsReceivedCount),
      })),
      rules,
      pendingLeads,
      failedNotifications,
      recentPayments,
      recentEvents,
    };
  }

  createProtectedTestTools<T extends object>(isAuthorized: () => boolean, service: T) {
    return new ProtectedTestToolsProxy(isAuthorized, service);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __prowiderContainer: ProwiderContainer | undefined;
}

export const prowider = globalThis.__prowiderContainer ?? new ProwiderContainer();
globalThis.__prowiderContainer = prowider;
