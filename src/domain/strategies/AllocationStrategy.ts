import { buildStandardEligibilityRuleTree, type AllocationRuleNode } from '../composite/AllocationRuleComposite';
import type { AllocationContext, AllocationStrategy } from '../interfaces';
import type { AllocationDecision, AllocationRuleRecord } from '../types';

/**
 * Strategy Pattern #1 (Default Prowider Rule):
 * Mandatory providers must ALL be eligible; remaining slots are filled fairly
 * from the pool using a persistent round-robin pointer saved in MongoDB.
 */
export class MandatoryPlusRoundRobinStrategy implements AllocationStrategy {
  public readonly type: AllocationRuleRecord['strategyType'] = 'MANDATORY_PLUS_ROUND_ROBIN';

  constructor(private readonly eligibilityTree: AllocationRuleNode = buildStandardEligibilityRuleTree()) {}

  selectProviders(context: AllocationContext): AllocationDecision {
    const { rule, providerMap, serviceCode, alreadyAssignedCodes } = context;
    const selected: Array<{ providerCode: string; assignmentType: 'MANDATORY' | 'ROTATED' }> = [];
    const chosenSet = new Set<string>(alreadyAssignedCodes);

    // 1. Validate ALL mandatory providers strictly (never silently skip them).
    const mandatoryFailures: string[] = [];
    for (const code of rule.mandatoryProviderCodes) {
      const provider = providerMap.get(code);
      if (!provider) {
        mandatoryFailures.push(`Mandatory provider ${code} was not found`);
        continue;
      }
      const evaluation = this.eligibilityTree.evaluate(provider, {
        serviceCode,
        alreadyAssignedCodes: chosenSet,
      });
      if (!evaluation.ok) {
        mandatoryFailures.push(evaluation.reason ?? `Mandatory provider ${code} is ineligible`);
        continue;
      }
      selected.push({ providerCode: code, assignmentType: 'MANDATORY' });
      chosenSet.add(code);
    }

    if (mandatoryFailures.length > 0) {
      return {
        kind: 'PENDING',
        reason: `Mandatory provider unavailable: ${mandatoryFailures.join('; ')}.`,
      };
    }

    // 2. Select remaining providers via persistent round-robin rotation.
    const remainingNeeded = rule.requiredAssigneeCount - selected.length;
    if (remainingNeeded < 0) {
      return {
        kind: 'PENDING',
        reason: `Rule misconfiguration: mandatory providers (${selected.length}) exceed required count (${rule.requiredAssigneeCount}).`,
      };
    }

    const pool = rule.poolProviderCodes;
    if (remainingNeeded > 0 && pool.length === 0) {
      return {
        kind: 'PENDING',
        reason: 'No pool providers configured to satisfy remaining slots.',
      };
    }

    let pointer = pool.length > 0 ? rule.rotationPointer % pool.length : 0;
    let checked = 0;

    while (selected.length < rule.requiredAssigneeCount && checked < pool.length) {
      const candidateCode = pool[pointer];
      pointer = (pointer + 1) % pool.length;
      checked += 1;

      if (chosenSet.has(candidateCode)) {
        continue;
      }

      const provider = providerMap.get(candidateCode);
      if (!provider) {
        continue;
      }

      const evaluation = this.eligibilityTree.evaluate(provider, {
        serviceCode,
        alreadyAssignedCodes: chosenSet,
      });

      if (evaluation.ok) {
        selected.push({ providerCode: candidateCode, assignmentType: 'ROTATED' });
        chosenSet.add(candidateCode);
      }
    }

    if (selected.length !== rule.requiredAssigneeCount) {
      return {
        kind: 'PENDING',
        reason: `Insufficient eligible pool providers for ${serviceCode.replace('_', ' ')}: found ${selected.length} of ${rule.requiredAssigneeCount} required (others inactive or quota exhausted).`,
      };
    }

    return {
      kind: 'SELECTED',
      selected,
      nextRotationPointer: pointer,
    };
  }
}

/**
 * Strategy Pattern #2 (Alternative OCP-compliant strategy):
 * Keeps mandatory providers mandatory, then picks eligible pool providers
 * with the lowest leadsReceivedCount first (ties broken by rotation pointer).
 */
export class QuotaBalancedStrategy implements AllocationStrategy {
  public readonly type: AllocationRuleRecord['strategyType'] = 'QUOTA_BALANCED';

  constructor(private readonly eligibilityTree: AllocationRuleNode = buildStandardEligibilityRuleTree()) {}

  selectProviders(context: AllocationContext): AllocationDecision {
    const { rule, providerMap, serviceCode, alreadyAssignedCodes } = context;
    const selected: Array<{ providerCode: string; assignmentType: 'MANDATORY' | 'ROTATED' }> = [];
    const chosenSet = new Set<string>(alreadyAssignedCodes);

    for (const code of rule.mandatoryProviderCodes) {
      const provider = providerMap.get(code);
      if (!provider) {
        return { kind: 'PENDING', reason: `Mandatory provider ${code} was not found.` };
      }
      const evaluation = this.eligibilityTree.evaluate(provider, {
        serviceCode,
        alreadyAssignedCodes: chosenSet,
      });
      if (!evaluation.ok) {
        return {
          kind: 'PENDING',
          reason: `Mandatory provider unavailable: ${evaluation.reason ?? code}.`,
        };
      }
      selected.push({ providerCode: code, assignmentType: 'MANDATORY' });
      chosenSet.add(code);
    }

    const pool = rule.poolProviderCodes;
    const startOffset = pool.length > 0 ? rule.rotationPointer % pool.length : 0;

    const eligiblePool = pool
      .map((code, idx) => ({
        code,
        provider: providerMap.get(code),
        order: pool.length > 0 ? (idx - startOffset + pool.length) % pool.length : idx,
      }))
      .filter((item) => {
        if (!item.provider || chosenSet.has(item.code)) return false;
        return this.eligibilityTree.evaluate(item.provider, {
          serviceCode,
          alreadyAssignedCodes: chosenSet,
        }).ok;
      })
      .sort((a, b) => {
        const diff = (a.provider?.leadsReceivedCount ?? 0) - (b.provider?.leadsReceivedCount ?? 0);
        return diff !== 0 ? diff : a.order - b.order;
      });

    const needed = rule.requiredAssigneeCount - selected.length;
    if (eligiblePool.length < needed) {
      return {
        kind: 'PENDING',
        reason: `Insufficient eligible pool providers for ${serviceCode.replace('_', ' ')}: found ${selected.length + eligiblePool.length} of ${rule.requiredAssigneeCount} required.`,
      };
    }

    for (let i = 0; i < needed; i++) {
      selected.push({ providerCode: eligiblePool[i].code, assignmentType: 'ROTATED' });
    }

    const nextRotationPointer = pool.length > 0 ? (startOffset + 1) % pool.length : 0;
    return { kind: 'SELECTED', selected, nextRotationPointer };
  }
}

/**
 * Strategy Pattern #3 (Pure Round-Robin across entire pool when no mandatory providers exist).
 */
export class StrictRoundRobinStrategy implements AllocationStrategy {
  public readonly type: AllocationRuleRecord['strategyType'] = 'STRICT_ROUND_ROBIN';

  constructor(private readonly eligibilityTree: AllocationRuleNode = buildStandardEligibilityRuleTree()) {}

  selectProviders(context: AllocationContext): AllocationDecision {
    const combinedPool = Array.from(
      new Set([...context.rule.mandatoryProviderCodes, ...context.rule.poolProviderCodes])
    );
    const delegate = new MandatoryPlusRoundRobinStrategy(this.eligibilityTree);
    return delegate.selectProviders({
      ...context,
      rule: {
        ...context.rule,
        mandatoryProviderCodes: [],
        poolProviderCodes: combinedPool,
      },
    });
  }
}
