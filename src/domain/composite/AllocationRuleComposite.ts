import type { ProviderEntity } from '../entities';
import type { ServiceCode } from '../types';

export interface EligibilityContext {
  serviceCode: ServiceCode;
  alreadyAssignedCodes: Set<string>;
}

/**
 * Composite Pattern:
 * Uniformly evaluates single eligibility rules (leaves) and compound logical rule trees
 * (AllOf / AnyOf composites) against a ProviderEntity.
 */
export interface AllocationRuleNode {
  readonly description: string;
  evaluate(provider: ProviderEntity, context: EligibilityContext): { ok: boolean; reason?: string };
}

export class ActiveProviderLeaf implements AllocationRuleNode {
  public readonly description = 'Provider must be active';

  evaluate(provider: ProviderEntity): { ok: boolean; reason?: string } {
    if (!provider.isActive) {
      return { ok: false, reason: `${provider.name} is inactive` };
    }
    return { ok: true };
  }
}

export class OffersServiceLeaf implements AllocationRuleNode {
  public readonly description = 'Provider must offer the requested service';

  evaluate(provider: ProviderEntity, context: EligibilityContext): { ok: boolean; reason?: string } {
    if (!provider.offersService(context.serviceCode)) {
      return {
        ok: false,
        reason: `${provider.name} does not offer ${context.serviceCode.replace('_', ' ')}`,
      };
    }
    return { ok: true };
  }
}

export class HasRemainingQuotaLeaf implements AllocationRuleNode {
  public readonly description = 'Provider must have remaining monthly lead quota';

  evaluate(provider: ProviderEntity): { ok: boolean; reason?: string } {
    if (!provider.hasRemainingQuota()) {
      return {
        ok: false,
        reason: `${provider.name} has exhausted its monthly quota (${provider.leadsReceivedCount}/${provider.monthlyQuota})`,
      };
    }
    return { ok: true };
  }
}

export class NotAlreadyAssignedLeaf implements AllocationRuleNode {
  public readonly description = 'Provider must not already be assigned to this lead';

  evaluate(provider: ProviderEntity, context: EligibilityContext): { ok: boolean; reason?: string } {
    if (context.alreadyAssignedCodes.has(provider.code)) {
      return {
        ok: false,
        reason: `${provider.name} is already assigned to this lead`,
      };
    }
    return { ok: true };
  }
}

export class AllOfRuleComposite implements AllocationRuleNode {
  public readonly description: string;

  constructor(private readonly children: AllocationRuleNode[], label = 'AllOf') {
    this.description = `${label}(${children.map((c) => c.description).join(' AND ')})`;
  }

  evaluate(provider: ProviderEntity, context: EligibilityContext): { ok: boolean; reason?: string } {
    for (const node of this.children) {
      const result = node.evaluate(provider, context);
      if (!result.ok) {
        return result;
      }
    }
    return { ok: true };
  }
}

export class AnyOfRuleComposite implements AllocationRuleNode {
  public readonly description: string;

  constructor(private readonly children: AllocationRuleNode[], label = 'AnyOf') {
    this.description = `${label}(${children.map((c) => c.description).join(' OR ')})`;
  }

  evaluate(provider: ProviderEntity, context: EligibilityContext): { ok: boolean; reason?: string } {
    const reasons: string[] = [];
    for (const node of this.children) {
      const result = node.evaluate(provider, context);
      if (result.ok) {
        return { ok: true };
      }
      if (result.reason) {
        reasons.push(result.reason);
      }
    }
    return {
      ok: false,
      reason: reasons.length > 0 ? reasons.join('; ') : 'No rule branch satisfied',
    };
  }
}

/**
 * Standard eligibility rule tree shared by all allocation strategies.
 */
export function buildStandardEligibilityRuleTree(): AllocationRuleNode {
  return new AllOfRuleComposite(
    [
      new ActiveProviderLeaf(),
      new OffersServiceLeaf(),
      new HasRemainingQuotaLeaf(),
      new NotAlreadyAssignedLeaf(),
    ],
    'StandardProviderEligibility'
  );
}
