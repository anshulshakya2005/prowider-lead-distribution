import {
  MandatoryPlusRoundRobinStrategy,
  QuotaBalancedStrategy,
  StrictRoundRobinStrategy,
} from '../strategies/AllocationStrategy';
import type { AllocationStrategy } from '../interfaces';
import type { AllocationRuleRecord } from '../types';

/**
 * Factory Pattern:
 * Creates the appropriate AllocationStrategy from a persisted rule configuration.
 * Open/Closed: register additional strategies without modifying callers.
 */
export class AllocationStrategyFactory {
  private readonly registry = new Map<
    AllocationRuleRecord['strategyType'],
    () => AllocationStrategy
  >();

  constructor() {
    this.register('MANDATORY_PLUS_ROUND_ROBIN', () => new MandatoryPlusRoundRobinStrategy());
    this.register('QUOTA_BALANCED', () => new QuotaBalancedStrategy());
    this.register('STRICT_ROUND_ROBIN', () => new StrictRoundRobinStrategy());
  }

  register(
    type: AllocationRuleRecord['strategyType'],
    creator: () => AllocationStrategy
  ): void {
    this.registry.set(type, creator);
  }

  create(type: AllocationRuleRecord['strategyType']): AllocationStrategy {
    const creator = this.registry.get(type);
    if (!creator) {
      return new MandatoryPlusRoundRobinStrategy();
    }
    return creator();
  }
}
