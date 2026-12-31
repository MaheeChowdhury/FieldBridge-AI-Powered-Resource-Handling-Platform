import crypto from 'node:crypto';
import type { Request } from 'express';
import type {
  AuthAccountRecord,
  AuthAccountSummary,
  AuthSessionRecord,
  AuthUser,
  PersistedState,
} from '../src/types';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSession(accountId: string): {
  rawToken: string;
  session: AuthSessionRecord;
} {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  return {
    rawToken,
    session: {
      id: `sess-${now}-${crypto.randomBytes(4).toString('hex')}`,
      accountId,
      tokenHash: hashToken(rawToken),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    },
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+([A-Za-z0-9._-]+)$/);
  return match ? match[1] : null;
}

export function toAuthUser(account: AuthAccountRecord): AuthUser {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    organization: account.organization,
    role: account.role,
    partnerId: account.partnerId,
    ngoProjectIds: account.ngoProjectIds ? [...account.ngoProjectIds] : undefined,
  };
}

export function toAccountSummary(account: AuthAccountRecord): AuthAccountSummary {
  return {
    ...toAuthUser(account),
    claimed: account.claimed,
  };
}

export function pruneExpiredSessions(store: PersistedState): void {
  const now = Date.now();
  store.authSessions = store.authSessions.filter((s) => new Date(s.expiresAt).getTime() > now);
}

export const ADMIN_ACCOUNT_ID = 'acct-admin';

export function buildAdminUser(): AuthUser {
  return {
    id: ADMIN_ACCOUNT_ID,
    email: 'admin@fieldbridge.local',
    name: 'Network Administrator',
    organization: 'Fieldbridge Administration',
    role: 'admin',
  };
}

export function isAdminConfiguredFromEnv(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured || !input) return false;
  const inputDigest = crypto.createHash('sha256').update(input).digest();
  const configuredDigest = crypto.createHash('sha256').update(configured).digest();
  return crypto.timingSafeEqual(inputDigest, configuredDigest);
}

export function getAuthenticatedUser(req: Request, store: PersistedState): AuthUser | null {
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const session = store.authSessions.find(
    (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now
  );
  if (!session) return null;
  if (session.accountId === ADMIN_ACCOUNT_ID) {
    return buildAdminUser();
  }
  const account = store.authAccounts.find((a) => a.id === session.accountId);
  if (!account) return null;
  return toAuthUser(account);
}

export function isPartnerListingRole(role: AuthUser['role']): boolean {
  return role === 'donor' || role === 'provider' || role === 'expert';
}

export const OPEN_WORKSPACE_USER_ID = 'workspace-open';

export function buildOpenWorkspaceUser(): AuthUser {
  return {
    id: OPEN_WORKSPACE_USER_ID,
    email: 'workspace@fieldbridge.org',
    name: 'Fieldbridge Coordinator',
    organization: 'Fieldbridge Network',
    role: 'admin',
  };
}

/**
 * Returns the authenticated user if a valid Bearer session is attached,
 * otherwise returns an open workspace actor (sign-in & admin verification disabled).
 */
export function getWorkspaceActor(req: Request, store: PersistedState): AuthUser {
  return getAuthenticatedUser(req, store) ?? buildOpenWorkspaceUser();
}
