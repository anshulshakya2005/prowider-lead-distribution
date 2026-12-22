import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      { getOverview: () => prowider.getTestToolsOverview() }
    );

    const overview = await proxy.execute((svc) => svc.getOverview());
    return NextResponse.json({ ok: true, ...overview });
  } catch (error) {
    return toErrorResponse(error);
  }
}
