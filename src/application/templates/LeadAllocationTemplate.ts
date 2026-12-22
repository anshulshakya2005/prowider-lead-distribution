import { ProviderEntity } from '@/domain/entities';
import { AllocationStrategyFactory } from '@/domain/factories/AllocationStrategyFactory';
import { DomainEventFactory } from '@/domain/factories/DomainEventFactory';
import type {
  EventPublisher,
  LeadAssignmentStore,
  LeadWriter,
  Notifier,
  ProviderQuotaMutator,
  ProviderReader,
  RuleStore,
  TransactionContext,
  TransactionRunner,
} from '@/domain/interfaces';
import type {
  AllocationDecision,
  AllocationRuleRecord,
  LeadRecord,
  NotificationSendResult,
  ProviderRecord,
  ServiceCode,
} from '@/domain/types';

export interface AllocationWorkflowResult {
  lead: LeadRecord;
  assignedProviders: ProviderRecord[];
  notificationResults: Array<{ providerCode: string; result: NotificationSendResult }>;
}

/**
 * Template Method Pattern:
 * Defines the invariant skeleton algorithm for atomic lead distribution:
 *   1. Persist (or reload) lead record safely
 *   2. Load persisted allocation rule from MongoDB
 *   3. Load candidate providers & wrap in rich ProviderEntity objects
 *   4. Run selection hook (Strategy + Composite)
 *   5. Enforce exact-count invariant & atomically increment quotas inside transaction
 *   6. Record lead assignments (unique {leadId, providerCode}) & persist rotation pointer
 *   7. Commit transaction BEFORE sending notifications (so email failure never loses leads!)
 *   8. Post-allocation hook: publish real-time event & dispatch notifications
 */
export abstract class AbstractLeadAllocationTemplate {
  protected constructor(
    protected readonly txRunner: TransactionRunner,
    protected readonly ruleStore: RuleStore,
    protected readonly providerReader: ProviderReader,
    protected readonly providerMutator: ProviderQuotaMutator,
    protected readonly leadWriter: LeadWriter,
    protected readonly assignmentStore: LeadAssignmentStore,
    protected readonly eventPublisher: EventPublisher,
    protected readonly eventFactory: DomainEventFactory,
    protected readonly notifier: Notifier
  ) {}

  async execute(params: {
    leadCreatorOrExisting: (tx: TransactionContext) => Promise<LeadRecord>;
    simulateEmailFailure?: boolean;
  }): Promise<AllocationWorkflowResult> {
    const txOutcome = await this.txRunner.runInTransaction(async (tx) => {
      // Step 1: Create or load the lead inside the transaction
      const lead = await params.leadCreatorOrExisting(tx);

      // Step 2: Load persistent allocation rule directly inside transaction snapshot
      const rule = await this.ruleStore.getByServiceCode(lead.serviceCode, tx);
      if (!rule) {
        const pending = await this.leadWriter.updateAllocationOutcome(
          lead.id,
          {
            status: 'PENDING_ALLOCATION',
            pendingReason: `No persisted allocation rule found for ${lead.serviceCode}.`,
            assignedProviderCodes: [],
          },
          tx
        );
        return { lead: pending, assignedProviders: [] as ProviderRecord[] };
      }

      // Step 3: Load all relevant providers from MongoDB inside the transaction
      const candidateCodes = Array.from(
        new Set([...rule.mandatoryProviderCodes, ...rule.poolProviderCodes])
      );
      const rawProviders = await this.providerReader.findByCodes(candidateCodes, tx);
      const providerMap = new Map<string, ProviderEntity>();
      for (const p of rawProviders) {
        providerMap.set(p.code, new ProviderEntity(p));
      }

      const existingAssignments = await this.assignmentStore.listByLeadId(lead.id, tx);
      const alreadyAssignedCodes = new Set(existingAssignments.map((a) => a.providerCode));

      // Step 4: Delegate selection to concrete subclass hook (Strategy + Composite)
      const decision = this.selectProviders(lead.serviceCode, rule, providerMap, alreadyAssignedCodes);

      if (decision.kind === 'PENDING') {
        const pendingLead = await this.leadWriter.updateAllocationOutcome(
          lead.id,
          {
            status: 'PENDING_ALLOCATION',
            pendingReason: decision.reason,
            assignedProviderCodes: [],
          },
          tx
        );
        return { lead: pendingLead, assignedProviders: [] as ProviderRecord[] };
      }

      // Step 5: Verify exact assignee count invariant (NO partial allocations allowed!)
      const uniqueCodes = new Set(decision.selected.map((s) => s.providerCode));
      if (
        decision.selected.length !== rule.requiredAssigneeCount ||
        uniqueCodes.size !== rule.requiredAssigneeCount
      ) {
        const pendingLead = await this.leadWriter.updateAllocationOutcome(
          lead.id,
          {
            status: 'PENDING_ALLOCATION',
            pendingReason: `Allocation invariant failed: expected ${rule.requiredAssigneeCount} unique providers, got ${uniqueCodes.size}.`,
            assignedProviderCodes: [],
          },
          tx
        );
        return { lead: pendingLead, assignedProviders: [] as ProviderRecord[] };
      }

      // Step 6: Atomically increment monthly lead count for each selected provider
      // Conditional update ensures leadsReceivedCount < monthlyQuota at DB level!
      const updatedProviders: ProviderRecord[] = [];
      for (const pick of decision.selected) {
        const updated = await this.providerMutator.tryIncrementLeadCount(pick.providerCode, tx);
        if (!updated) {
          // Throw inside transaction to roll back ALL partial quota increments if any provider lost a race!
          throw new QuotaRaceAbortError(pick.providerCode);
        }
        updatedProviders.push(updated);
      }

      // Step 7: Insert assignments atomically (protected by unique {leadId, providerCode})
      await this.assignmentStore.createMany(
        decision.selected.map((pick) => ({
          leadId: lead.id,
          providerCode: pick.providerCode,
          serviceCode: lead.serviceCode,
          assignmentType: pick.assignmentType,
        })),
        tx
      );

      // Step 8: Persist rotation pointer & update lead status
      await this.ruleStore.updateRotationPointer(
        lead.serviceCode,
        decision.nextRotationPointer,
        tx
      );

      const assignedCodes = decision.selected.map((s) => s.providerCode);
      const assignedLead = await this.leadWriter.updateAllocationOutcome(
        lead.id,
        {
          status: 'ASSIGNED',
          pendingReason: null,
          assignedProviderCodes: assignedCodes,
        },
        tx
      );

      return { lead: assignedLead, assignedProviders: updatedProviders };
    });

    // Step 9 (Outside Transaction!): Emit real-time event and send notifications.
    // Even if email notification fails, the lead and its 3 assignments are safely committed!
    const notificationResults = await this.afterAllocation(
      txOutcome.lead,
      txOutcome.assignedProviders,
      Boolean(params.simulateEmailFailure)
    );

    return {
      lead: txOutcome.lead,
      assignedProviders: txOutcome.assignedProviders,
      notificationResults,
    };
  }

  protected abstract selectProviders(
    serviceCode: ServiceCode,
    rule: AllocationRuleRecord,
    providerMap: Map<string, ProviderEntity>,
    alreadyAssignedCodes: Set<string>
  ): AllocationDecision;

  protected async afterAllocation(
    lead: LeadRecord,
    assignedProviders: ProviderRecord[],
    simulateEmailFailure: boolean
  ): Promise<Array<{ providerCode: string; result: NotificationSendResult }>> {
    this.eventPublisher.publish(
      this.eventFactory.create(
        lead.status === 'ASSIGNED' ? 'LEAD_ASSIGNED' : 'LEAD_PENDING',
        {
          leadId: lead.id,
          serviceCode: lead.serviceCode,
          status: lead.status,
          assignedProviderCodes: lead.assignedProviderCodes,
          pendingReason: lead.pendingReason,
        }
      )
    );

    if (lead.status !== 'ASSIGNED' || assignedProviders.length === 0) {
      return [];
    }

    const notificationResults: Array<{ providerCode: string; result: NotificationSendResult }> = [];
    for (const provider of assignedProviders) {
      try {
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
          simulateFailure: simulateEmailFailure,
        });
        notificationResults.push({ providerCode: provider.code, result });
      } catch (err) {
        notificationResults.push({
          providerCode: provider.code,
          result: {
            ok: false,
            channel: 'EMAIL',
            error: err instanceof Error ? err.message : 'Unexpected notification error',
            durationMs: 0,
          },
        });
      }
    }

    this.eventPublisher.publish(
      this.eventFactory.create('NOTIFICATION_UPDATED', {
        leadId: lead.id,
        failedCount: notificationResults.filter((n) => !n.result.ok).length,
      })
    );

    return notificationResults;
  }
}

class QuotaRaceAbortError extends Error {
  public readonly code = 112; // Signals MongooseTransactionRunner to retry snapshot cleanly!
  public readonly errorLabels = ['TransientTransactionError'];

  constructor(providerCode: string) {
    super(`Concurrent quota race detected for ${providerCode}; retrying transaction.`);
  }
}

/**
 * Concrete Template implementation using AllocationStrategyFactory (Factory + Strategy + Composite).
 */
export class StandardLeadAllocationWorkflow extends AbstractLeadAllocationTemplate {
  private readonly strategyFactory: AllocationStrategyFactory;

  constructor(
    deps: {
      txRunner: TransactionRunner;
      ruleStore: RuleStore;
      providerReader: ProviderReader;
      providerMutator: ProviderQuotaMutator;
      leadWriter: LeadWriter;
      assignmentStore: LeadAssignmentStore;
      eventPublisher: EventPublisher;
      eventFactory: DomainEventFactory;
      notifier: Notifier;
      strategyFactory?: AllocationStrategyFactory;
    }
  ) {
    super(
      deps.txRunner,
      deps.ruleStore,
      deps.providerReader,
      deps.providerMutator,
      deps.leadWriter,
      deps.assignmentStore,
      deps.eventPublisher,
      deps.eventFactory,
      deps.notifier
    );
    this.strategyFactory = deps.strategyFactory ?? new AllocationStrategyFactory();
  }

  protected selectProviders(
    serviceCode: ServiceCode,
    rule: AllocationRuleRecord,
    providerMap: Map<string, ProviderEntity>,
    alreadyAssignedCodes: Set<string>
  ): AllocationDecision {
    const strategy = this.strategyFactory.create(rule.strategyType);
    return strategy.selectProviders({
      serviceCode,
      rule,
      providerMap,
      alreadyAssignedCodes,
    });
  }
}
