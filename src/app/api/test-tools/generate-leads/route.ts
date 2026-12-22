import { NextResponse } from 'next/server';
import type { ServiceCode } from '@/domain/types';
import { prowider } from '@/infrastructure/container';
import { isTestToolsAuthorized, toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

const CITIES = ['Mumbai', 'Bengaluru', 'Delhi', 'Pune', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad'];
const NAMES = [
  'Aarav Sharma',
  'Priya Nair',
  'Rohan Verma',
  'Ananya Patel',
  'Vikram Iyer',
  'Sneha Kulkarni',
  'Karthik Reddy',
  'Meera Joshi',
  'Siddharth Rao',
  'Neha Gupta',
];
const SERVICES: ServiceCode[] = ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'];

export async function POST(request: Request) {
  try {
    const authorized = await isTestToolsAuthorized(request);
    const body = await request.json().catch(() => ({}));

    const proxy = prowider.createProtectedTestTools(
      () => authorized,
      {
        run: async () => {
          const count = Math.min(20, Math.max(1, Number(body.count ?? 1) || 1));
          const requestedService = typeof body.serviceCode === 'string' && SERVICES.includes(body.serviceCode as ServiceCode)
            ? (body.serviceCode as ServiceCode)
            : null;
          const simulateEmailFailure = Boolean(body.simulateEmailFailure);
          const duplicateMobile = Boolean(body.duplicateMobile);

          const baseDigits = String(Date.now()).slice(-6);
          const sharedMobile = `98${baseDigits}00`;

          const tasks = Array.from({ length: count }, (_, idx) => {
            const serviceCode = requestedService ?? SERVICES[idx % SERVICES.length];
            const mobileNumber = duplicateMobile
              ? sharedMobile
              : `9${String((Number(baseDigits) + idx) % 1_000_000).padStart(6, '0')}${String(idx).padStart(3, '0')}`;
            const customerName = `${NAMES[idx % NAMES.length]} #${idx + 1}`;
            const city = CITIES[idx % CITIES.length];
            const description = `Automated load-test enquiry ${idx + 1}/${count} for ${serviceCode.replace('_', ' ')} in ${city}.`;

            return prowider.submitEnquiry({
              customerName,
              mobileNumber,
              city,
              serviceCode,
              description,
              simulateEmailFailure,
            });
          });

          const startMs = Date.now();
          const settled = await Promise.allSettled(tasks);
          const durationMs = Date.now() - startMs;

          let assignedCount = 0;
          let pendingCount = 0;
          let rejectedCount = 0;
          let failedEmailCount = 0;

          const items = settled.map((entry, idx) => {
            if (entry.status === 'fulfilled') {
              const r = entry.value;
              const emailFailures = r.notificationResults.filter((n) => !n.result.ok).length;
              failedEmailCount += emailFailures;
              if (r.lead.status === 'ASSIGNED') assignedCount += 1;
              else pendingCount += 1;
              return {
                index: idx + 1,
                ok: true,
                leadId: r.lead.id,
                mobileNumber: r.lead.mobileNumber,
                serviceCode: r.lead.serviceCode,
                status: r.lead.status,
                assignedProviderCodes: r.lead.assignedProviderCodes,
                pendingReason: r.lead.pendingReason,
                failedEmails: emailFailures,
              };
            } else {
              rejectedCount += 1;
              const err = entry.reason as { code?: string; message?: string };
              return {
                index: idx + 1,
                ok: false,
                code: err?.code ?? 'ERROR',
                message: err?.message ?? 'Unknown error',
              };
            }
          });

          return {
            requestedCount: count,
            durationMs,
            summary: {
              assignedCount,
              pendingCount,
              rejectedCount,
              failedEmailCount,
            },
            items,
          };
        },
      }
    );

    const result = await proxy.execute((svc) => svc.run());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
}
