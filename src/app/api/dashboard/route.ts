import { NextResponse } from 'next/server';
import type { ServiceCode } from '@/domain/types';
import { prowider } from '@/infrastructure/container';
import { toErrorResponse } from '@/infrastructure/http/apiHelpers';

export const dynamic = 'force-dynamic';

const VALID_SERVICES = new Set<string>(['SERVICE_1', 'SERVICE_2', 'SERVICE_3']);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') ?? '';
    const rawService = searchParams.get('serviceCode') ?? '';
    const serviceCode = VALID_SERVICES.has(rawService) ? (rawService as ServiceCode) : '';
    const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
    const pageSize = Math.min(25, Math.max(1, Number(searchParams.get('pageSize') ?? 5) || 5));

    const data = await prowider.getDashboardData({
      search,
      serviceCode,
      page,
      pageSize,
    });

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
