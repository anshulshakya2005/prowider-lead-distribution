import { createHmac, timingSafeEqual } from 'node:crypto';

export const TEST_TOOLS_COOKIE_NAME = 'prowider_test_session';

export function getTestToolsSecret(): string {
  return process.env.TEST_TOOLS_SECRET || 'prowider-admin-2026';
}

function getSessionSigningSecret(): string {
  return process.env.SESSION_SECRET || 'prowider-session-secret-dev-1a2b3c4d5e6f';
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function verifyTestToolsPasscode(candidate: string): boolean {
  if (!candidate || candidate.trim().length === 0) {
    return false;
  }
  return safeEqualString(candidate.trim(), getTestToolsSecret());
}

export function createTestToolsSessionToken(ttlSeconds = 60 * 60 * 8): string {
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `admin.${expiresAt}`;
  const sig = createHmac('sha256', getSessionSigningSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyTestToolsSessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [role, expiresRaw, sig] = parts;
  if (role !== 'admin') return false;
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${role}.${expiresRaw}`;
  const expectedSig = createHmac('sha256', getSessionSigningSecret()).update(payload).digest('hex');
  return safeEqualString(sig, expectedSig);
}
