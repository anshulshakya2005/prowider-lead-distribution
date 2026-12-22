import { NextResponse } from 'next/server';
import { isTestToolsAuthorized } from '@/infrastructure/http/apiHelpers';
import {
  createTestToolsSessionToken,
  TEST_TOOLS_COOKIE_NAME,
  verifyTestToolsPasscode,
} from '@/infrastructure/security/SessionTokenService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const authorized = await isTestToolsAuthorized(request);
  return NextResponse.json({ ok: true, authenticated: authorized });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const passcode = typeof body?.passcode === 'string' ? body.passcode : '';

  if (!verifyTestToolsPasscode(passcode)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PASSCODE', message: 'Invalid testing panel passcode.' },
      { status: 401 }
    );
  }

  const token = createTestToolsSessionToken();
  const response = NextResponse.json({ ok: true, authenticated: true });
  response.cookies.set({
    name: TEST_TOOLS_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 8,
  });

  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true, authenticated: false });
  response.cookies.delete(TEST_TOOLS_COOKIE_NAME);
  return response;
}
