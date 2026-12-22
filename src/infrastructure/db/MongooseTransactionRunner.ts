import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { TransactionContext, TransactionRunner } from '@/domain/interfaces';
import { MongooseErrorAdapter } from '@/infrastructure/adapters/MongooseErrorAdapter';
import { connectToDatabase, supportsNativeTransactions } from './connection';
import { DbLockModel } from './models';

const MAX_TX_RETRIES = 6;

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes critical sections inside native MongoDB multi-document ACID transactions
 * when running on a replica set / Atlas, retrying automatically on transient WriteConflicts (112).
 *
 * When running against a standalone local MongoDB without a replica set, falls back to
 * a MongoDB-backed atomic lease lock (`db_locks`) to serialize allocation writes.
 */
export class MongooseTransactionRunner implements TransactionRunner {
  async runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    await connectToDatabase();
    const canUseTransactions = await supportsNativeTransactions();

    if (canUseTransactions) {
      return this.runWithNativeTransaction(work);
    }

    return this.runWithMongoLock(work);
  }

  private async runWithNativeTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt++) {
      const session = await mongoose.startSession();
      try {
        let result!: T;
        await session.withTransaction(
          async () => {
            result = await work({ nativeSession: session });
          },
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary',
          }
        );
        return result;
      } catch (error) {
        lastError = error;
        if (MongooseErrorAdapter.isTransientTransactionError(error) && attempt < MAX_TX_RETRIES) {
          const jitter = Math.floor(Math.random() * 40);
          await sleep(25 * attempt + jitter);
          continue;
        }
        throw MongooseErrorAdapter.toDomainError(error);
      } finally {
        await session.endSession();
      }
    }

    throw MongooseErrorAdapter.toDomainError(lastError);
  }

  private async runWithMongoLock<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const lockKey = 'prowider_critical_section';
    const owner = randomUUID();
    const leaseMs = 15_000;
    const deadline = Date.now() + 20_000;
    let acquired = false;

    while (!acquired && Date.now() < deadline) {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + leaseMs);
      try {
        const doc = await DbLockModel.findOneAndUpdate(
          { key: lockKey, expiresAt: { $lte: now } },
          { $set: { owner, expiresAt } },
          { upsert: true, new: true }
        );
        if (doc && doc.owner === owner) {
          acquired = true;
          break;
        }
      } catch (err) {
        const e = err as { code?: number };
        if (e.code !== 11000) {
          throw MongooseErrorAdapter.toDomainError(err);
        }
      }
      await sleep(25 + Math.floor(Math.random() * 35));
    }

    if (!acquired) {
      throw new Error('Could not acquire database concurrency lock in time.');
    }

    try {
      return await work({});
    } catch (error) {
      throw MongooseErrorAdapter.toDomainError(error);
    } finally {
      await DbLockModel.deleteOne({ key: lockKey, owner }).catch(() => undefined);
    }
  }
}
