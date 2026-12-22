import { NextResponse } from 'next/server';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await prowider.ensureReady();
    const leads = await prowider.leadRepo.listRecent(30);
    return NextResponse.json({ ok: true, leads });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
        { status: 400 }
      );
    }

    const result = await prowider.submitEnquiry({
      customerName: String(body.customerName ?? ''),
      mobileNumber: String(body.mobileNumber ?? ''),
      city: String(body.city ?? ''),
      serviceCode: String(body.serviceCode ?? ''),
      description: String(body.description ?? ''),
      simulateEmailFailure: Boolean(body.simulateEmailFailure),
    });

    const failedNotifications = result.notificationResults.filter((n) => !n.result.ok);

    return NextResponse.json(
      {
        ok: true,
        lead: result.lead,
        assignedProviders: result.assignedProviders.map((p) => ({
          code: p.code,
          name: p.name,
          leadsReceivedCount: p.leadsReceivedCount,
          remainingQuota: Math.max(0, p.monthlyQuota - p.leadsReceivedCount),
        })),
        notificationSummary: {
          sent: result.notificationResults.length - failedNotifications.length,
          failed: failedNotifications.length,
        },
        message:
          result.lead.status === 'ASSIGNED'
            ? `Enquiry submitted and automatically distributed to ${result.lead.assignedProviderCodes.join(', ')}.`
            : `Enquiry saved as PENDING ALLOCATION: ${result.lead.pendingReason}`,
      },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
