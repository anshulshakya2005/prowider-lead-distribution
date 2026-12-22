import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { DomainError } from '@/domain/errors';
import {
  TEST_TOOLS_COOKIE_NAME,
  verifyTestToolsPasscode,
  verifyTestToolsSessionToken,
} from '@/infrastructure/security/SessionTokenService';

export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof DomainError) {
    return NextResponse.json(
      {
        ok: false,
        code: error.code,
        message: error.message,
      },
      { status: error.statusCode }
    );
  }

  console.error('[API Error]', error);
  return NextResponse.json(
    {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: error instanceof Error ? error.message : 'An unexpected server error occurred.',
    },
    { status: 500 }
  );
}

/**
 * Checks whether the current request is authenticated for privileged /test-tools operations.
 * Accepts either:
 *   1. Valid HMAC-signed HTTP-only session cookie (`prowider_test_session`)
 *   2. Valid `x-test-tools-key` header (for automated verification / CI scripts)
 */
export async function isTestToolsAuthorized(request?: Request): Promise<boolean> {
  if (request) {
    const headerKey = request.headers.get('x-test-tools-key');
    if (headerKey && verifyTestToolsPasscode(headerKey)) {
      return true;
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(TEST_TOOLS_COOKIE_NAME)?.value;
  return verifyTestToolsSessionToken(token);
}
