import { NextResponse } from 'next/server';
import { connectToDatabase, supportsNativeTransactions } from '@/infrastructure/db/connection';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await connectToDatabase();
    await prowider.ensureReady();
    const txSupported = await supportsNativeTransactions();

    return NextResponse.json({
      ok: true,
      database: 'connected',
      transactionMode: txSupported ? 'native_replica_set_acid' : 'mongodb_lease_lock',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
