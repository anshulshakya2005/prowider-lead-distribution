import { setServers } from 'node:dns';

import mongoose from 'mongoose';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  transactionsSupported: boolean | null;
  indexesEnsured: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var __prowiderMongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = globalThis.__prowiderMongooseCache ?? {
  conn: null,
  promise: null,
  transactionsSupported: null,
  indexesEnsured: false,
};

globalThis.__prowiderMongooseCache = cache;

export function getMongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    return 'mongodb://127.0.0.1:27017/prowider?replicaSet=rs0';
  }
  return uri;
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (!cache.promise) {
    setServers(['8.8.8.8', '8.8.4.4']);
    const uri = getMongoUri();
    cache.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        maxPoolSize: 25,
        serverSelectionTimeoutMS: 8000,
      })
      .then((m) => m)
      .catch((err) => {
        cache.promise = null;
        throw err;
      });
  }

  cache.conn = await cache.promise;

  if (cache.transactionsSupported === null) {
    try {
      const admin = cache.conn.connection.db?.admin();
      const info = admin ? await admin.command({ hello: 1 }) : null;
      cache.transactionsSupported = Boolean(info && (info.setName || info.msg === 'isdbgrid'));
    } catch {
      cache.transactionsSupported = false;
    }
  }

  return cache.conn;
}

export async function supportsNativeTransactions(): Promise<boolean> {
  await connectToDatabase();
  return cache.transactionsSupported === true;
}

export function markIndexesEnsured(): boolean {
  if (cache.indexesEnsured) {
    return false;
  }
  cache.indexesEnsured = true;
  return true;
}
