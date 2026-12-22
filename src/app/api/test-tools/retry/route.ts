import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const body = await request.json().catch(() => ({}));

    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      {
        run: async () => {
          const target = String(body.target ?? 'all');
          const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined;

          const output: Record<string, unknown> = {};
          if (target === 'pending' || target === 'all') {
            output.pendingAllocations = await prowider.retryPendingAllocations(
              target === 'pending' ? id : undefined
            );
          }
          if (target === 'notifications' || target === 'all') {
            output.notifications = await prowider.retryFailedNotifications(
              target === 'notifications' ? id : undefined
            );
          }
          return output;
        },
      }
    );

    const result = await proxy.execute((svc) => svc.run());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
}
