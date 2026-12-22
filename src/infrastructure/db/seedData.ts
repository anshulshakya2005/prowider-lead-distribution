import type { AllocationRuleRecord, ProviderRecord, ServiceRecord } from '@/domain/types';
import { connectToDatabase, markIndexesEnsured } from './connection';
import {
  AllocationRuleModel,
  ensureAllIndexes,
  ProviderModel,
  ServiceModel,
} from './models';

export const INITIAL_SERVICES: ServiceRecord[] = [
  {
    code: 'SERVICE_1',
    name: 'Service 1',
    description: 'Mandatory allocation to Provider 1 + 2 rotated from Providers 2, 3, and 4.',
  },
  {
    code: 'SERVICE_2',
    name: 'Service 2',
    description: 'Mandatory allocation to Provider 5 + 2 rotated from Providers 6, 7, and 8.',
  },
  {
    code: 'SERVICE_3',
    name: 'Service 3',
    description: 'Mandatory allocation to Providers 1 & 4 + 1 rotated from Providers 2, 3, 5, 6, 7, and 8.',
  },
];

export const INITIAL_PROVIDERS: Array<
  Pick<ProviderRecord, 'code' | 'name' | 'email' | 'servicesOffered' | 'monthlyQuota'>
> = [
  { code: 'P1', name: 'Provider 1', email: 'provider1@prowider.local', servicesOffered: ['SERVICE_1', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P2', name: 'Provider 2', email: 'provider2@prowider.local', servicesOffered: ['SERVICE_1', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P3', name: 'Provider 3', email: 'provider3@prowider.local', servicesOffered: ['SERVICE_1', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P4', name: 'Provider 4', email: 'provider4@prowider.local', servicesOffered: ['SERVICE_1', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P5', name: 'Provider 5', email: 'provider5@prowider.local', servicesOffered: ['SERVICE_2', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P6', name: 'Provider 6', email: 'provider6@prowider.local', servicesOffered: ['SERVICE_2', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P7', name: 'Provider 7', email: 'provider7@prowider.local', servicesOffered: ['SERVICE_2', 'SERVICE_3'], monthlyQuota: 10 },
  { code: 'P8', name: 'Provider 8', email: 'provider8@prowider.local', servicesOffered: ['SERVICE_2', 'SERVICE_3'], monthlyQuota: 10 },
];

export const INITIAL_ALLOCATION_RULES: Array<Omit<AllocationRuleRecord, 'updatedAt'>> = [
  {
    serviceCode: 'SERVICE_1',
    requiredAssigneeCount: 3,
    mandatoryProviderCodes: ['P1'],
    poolProviderCodes: ['P2', 'P3', 'P4'],
    strategyType: 'MANDATORY_PLUS_ROUND_ROBIN',
    rotationPointer: 0,
  },
  {
    serviceCode: 'SERVICE_2',
    requiredAssigneeCount: 3,
    mandatoryProviderCodes: ['P5'],
    poolProviderCodes: ['P6', 'P7', 'P8'],
    strategyType: 'MANDATORY_PLUS_ROUND_ROBIN',
    rotationPointer: 0,
  },
  {
    serviceCode: 'SERVICE_3',
    requiredAssigneeCount: 3,
    mandatoryProviderCodes: ['P1', 'P4'],
    poolProviderCodes: ['P2', 'P3', 'P5', 'P6', 'P7', 'P8'],
    strategyType: 'MANDATORY_PLUS_ROUND_ROBIN',
    rotationPointer: 0,
  },
];

let bootstrapPromise: Promise<void> | null = null;

/**
 * Idempotent database seed:
 * - Inserts missing services, providers, and allocation rules using `$setOnInsert`
 *   so restarting the app NEVER overwrites live quotas, active flags, or rotation pointers!
 * - Ensures all unique compound indexes exist in MongoDB.
 */
export async function ensureSeededDatabase(forceIndexes = false): Promise<void> {
  if (bootstrapPromise && !forceIndexes) {
    return bootstrapPromise;
  }

  const run = async () => {
    await connectToDatabase();

    if (forceIndexes || markIndexesEnsured()) {
      await ensureAllIndexes();
    }

    for (const svc of INITIAL_SERVICES) {
      await ServiceModel.updateOne(
        { code: svc.code },
        { $setOnInsert: svc },
        { upsert: true }
      );
    }

    for (const prov of INITIAL_PROVIDERS) {
      await ProviderModel.updateOne(
        { code: prov.code },
        {
          $setOnInsert: {
            ...prov,
            leadsReceivedCount: 0,
            isActive: true,
            subscriptionStatus: 'ACTIVE',
            quotaResetAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    for (const rule of INITIAL_ALLOCATION_RULES) {
      await AllocationRuleModel.updateOne(
        { serviceCode: rule.serviceCode },
        { $setOnInsert: rule },
        { upsert: true }
      );
    }
  };

  if (forceIndexes) {
    await run();
    return;
  }

  bootstrapPromise = run().catch((err) => {
    bootstrapPromise = null;
    throw err;
  });

  return bootstrapPromise;
}
