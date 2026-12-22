import { ensureSeededDatabase } from '../src/infrastructure/db/seedData';
import {
  AllocationRuleModel,
  ProviderModel,
  ServiceModel,
} from '../src/infrastructure/db/models';
import mongoose from 'mongoose';

async function main() {
  console.log('Seeding Prowider MongoDB database (idempotent)...');
  await ensureSeededDatabase(true);

  const [services, providers, rules] = await Promise.all([
    ServiceModel.countDocuments(),
    ProviderModel.countDocuments(),
    AllocationRuleModel.countDocuments(),
  ]);

  console.log(`Done! Services=${services}, Providers=${providers}, AllocationRules=${rules}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
