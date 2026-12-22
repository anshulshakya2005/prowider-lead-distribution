import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const { code } = await context.params;
    const body = await request.json().catch(() => ({}));
    const isActive = Boolean(body.isActive);

    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      { toggle: () => prowider.toggleProviderStatus(code, isActive) }
    );

    const provider = await proxy.execute((svc) => svc.toggle());
    return NextResponse.json({ ok: true, provider });
  } catch (error) {
    return toErrorResponse(error);
  }
}
