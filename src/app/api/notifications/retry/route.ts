import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const body = await request.json().catch(() => ({}));
    const notificationId =
      typeof body?.notificationId === 'string' && body.notificationId.trim()
        ? body.notificationId.trim()
        : undefined;

    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      { retry: () => prowider.retryFailedNotifications(notificationId) }
    );

    const result = await proxy.execute((svc) => svc.retry());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
}
