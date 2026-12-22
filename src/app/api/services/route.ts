import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await prowider.ensureReady();
    const [services, rules] = await Promise.all([
      prowider.serviceRepo.listAll(),
      prowider.ruleStore.listAll(),
    ]);
    return NextResponse.json({ ok: true, services, rules });
  } catch (error) {
    return toErrorResponse(error);
  }
}
