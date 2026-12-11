import type { Request, Response, NextFunction } from 'express';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  apiKeys,
  sessions,
  subscriptions,
  userProfiles,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import { sha256Hex, verifySessionToken } from '../lib/security.ts';
import { ensureSeeded } from '../db/seed.ts';

export interface AuthenticatedDbUser {
  id: number;
  uid: string;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedDbUser;
  sessionKey?: string;
  workspaceContext?: {
    workspaceId: number;
    roleSlug: string;
  };
  apiKeyContext?: {
    apiKeyId: number;
    workspaceId: number;
    scopes: string[];
  };
}

// Role permission matrix
const ROLE_PERMISSIONS: Record<string, Set<string>> = {
  owner: new Set([
    'links:read', 'links:write', 'qr:read', 'qr:write',
    'bio:read', 'bio:write', 'analytics:read', 'analytics:export',
    'domains:manage', 'team:manage', 'api:manage', 'billing:manage',
  ]),
  admin: new Set([
    'links:read', 'links:write', 'qr:read', 'qr:write',
    'bio:read', 'bio:write', 'analytics:read', 'analytics:export',
    'domains:manage', 'team:manage', 'api:manage',
  ]),
  editor: new Set([
    'links:read', 'links:write', 'qr:read', 'qr:write',
    'bio:read', 'bio:write', 'analytics:read',
  ]),
  analyst: new Set(['links:read', 'qr:read', 'bio:read', 'analytics:read', 'analytics:export']),
  viewer: new Set(['links:read', 'qr:read', 'bio:read', 'analytics:read']),
};

export function roleHasPermission(roleSlug: string, permission: string): boolean {
  return ROLE_PERMISSIONS[roleSlug]?.has(permission) ?? false;
}

// Upsert Firebase user + ensure personal workspace exists atomically
export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  avatarUrl?: string;
}): Promise<AuthenticatedDbUser> {
  await ensureSeeded();
  const normalizedEmail = params.email.trim().toLowerCase();

  // Promote configured ADMIN_EMAIL or very first user in the platform to super_admin
  const adminEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
  const existingAdmins = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.role, 'super_admin'));

  const shouldBeAdmin =
    (adminEmail && normalizedEmail === adminEmail) || (existingAdmins[0]?.count ?? 0) === 0;

  // Check if an email account already exists (linking email+Google cleanly)
  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  let dbUser: typeof users.$inferSelect;

  if (existingByEmail[0] && existingByEmail[0].uid !== params.uid) {
    const updated = await db
      .update(users)
      .set({
        uid: params.uid,
        emailVerified: params.emailVerified || existingByEmail[0].emailVerified,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existingByEmail[0].id))
      .returning();
    dbUser = updated[0]!;
  } else {
    const upserted = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: normalizedEmail,
        role: shouldBeAdmin ? 'super_admin' : 'user',
        emailVerified: params.emailVerified,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          emailVerified: params.emailVerified,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();
    dbUser = upserted[0]!;
  }

  await ensureUserOnboarding(dbUser, params.displayName, params.avatarUrl);
  return dbUser;
}

export async function ensureUserOnboarding(
  dbUser: { id: number; email: string },
  displayName?: string,
  avatarUrl?: string,
): Promise<number> {
  const existingProfile = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, dbUser.id))
    .limit(1);

  if (!existingProfile[0]) {
    const fallbackName = displayName || dbUser.email.split('@')[0] || 'User';
    await db
      .insert(userProfiles)
      .values({
        userId: dbUser.id,
        displayName: fallbackName,
        avatarUrl: avatarUrl || '',
        timezone: 'Africa/Khartoum',
        currency: 'SDG',
        language: 'ar',
      })
      .onConflictDoNothing();
  }

  const existingMemberships = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, dbUser.id), eq(workspaceMembers.status, 'active')))
    .limit(1);

  if (existingMemberships[0]) {
    return existingMemberships[0].workspaceId;
  }

  const slug = `ws-${dbUser.id}-${Date.now().toString(36)}`;
  const [ws] = await db
    .insert(workspaces)
    .values({
      ownerId: dbUser.id,
      name: `${displayName || dbUser.email.split('@')[0] || 'Personal'} Workspace`,
      slug,
      country: 'SD',
      defaultCurrency: 'SDG',
      planSlug: 'free',
      isPersonal: true,
    })
    .returning();

  await db.insert(workspaceMembers).values({
    workspaceId: ws!.id,
    userId: dbUser.id,
    invitedEmail: dbUser.email,
    roleSlug: 'owner',
    status: 'active',
  });

  const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await db.insert(subscriptions).values({
    workspaceId: ws!.id,
    planSlug: 'free',
    billingCycle: 'monthly',
    status: 'active',
    currentPeriodEnd: periodEnd,
  });

  return ws!.id;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    // Path 1: Custom signed WASLA session token (email/password login)
    if (token.startsWith('wasla.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
        return;
      }

      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.sessionKey, payload.sessionKey), eq(sessions.isActive, true)))
        .limit(1);

      if (!sessionRow || (sessionRow.expiresAt && sessionRow.expiresAt < new Date())) {
        res.status(401).json({ error: 'Unauthorized: Session revoked or expired' });
        return;
      }

      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.userId))
        .limit(1);

      if (!dbUser || dbUser.status !== 'active') {
        res.status(403).json({ error: 'Account suspended or inactive' });
        return;
      }

      req.authUser = dbUser;
      req.sessionKey = sessionRow.sessionKey;
      next();
      return;
    }

    // Path 2: Firebase ID Token verification
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await syncFirebaseUser({
      uid: decoded.uid,
      email: decoded.email ?? `${decoded.uid}@firebase.local`,
      emailVerified: Boolean(decoded.email_verified),
      displayName: decoded.name,
      avatarUrl: decoded.picture,
    });

    if (dbUser.status !== 'active') {
      res.status(403).json({ error: 'Account suspended or inactive' });
      return;
    }

    req.authUser = dbUser;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Unauthorized: Verification failed' });
  }
};

export const requireSuperAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.authUser || req.authUser.role !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Super Admin access required' });
    return;
  }
  next();
};

export async function resolveWorkspaceAccess(
  userId: number,
  requestedWorkspaceId?: number,
): Promise<{ workspaceId: number; roleSlug: string } | null> {
  if (requestedWorkspaceId) {
    const [member] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, requestedWorkspaceId),
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, 'active'),
        ),
      )
      .limit(1);
    if (!member) return null;
    return { workspaceId: member.workspaceId, roleSlug: member.roleSlug };
  }

  const [firstMember] = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.status, 'active')))
    .limit(1);

  if (!firstMember) return null;
  return { workspaceId: firstMember.workspaceId, roleSlug: firstMember.roleSlug };
}

export function requireWorkspacePermission(permission: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const headerWsId = req.headers['x-workspace-id'];
    const queryWsId = req.query['workspaceId'];
    const rawWsId =
      typeof headerWsId === 'string'
        ? Number(headerWsId)
        : typeof queryWsId === 'string'
          ? Number(queryWsId)
          : undefined;

    try {
      const ctx = await resolveWorkspaceAccess(
        req.authUser.id,
        rawWsId && Number.isFinite(rawWsId) ? rawWsId : undefined,
      );

      if (!ctx) {
        res.status(403).json({ error: 'Forbidden: No access to workspace' });
        return;
      }

      if (!roleHasPermission(ctx.roleSlug, permission)) {
        res.status(403).json({ error: `Forbidden: Missing permission ${permission}` });
        return;
      }

      req.workspaceContext = ctx;
      next();
    } catch (error) {
      console.error('Workspace permission check failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Workspace access check failed. Please try again.' });
    }
  };
}

// Developer API Key middleware
export function requireApiKey(requiredScope: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const xApiKey = req.headers['x-api-key'];
    const rawKey =
      typeof xApiKey === 'string'
        ? xApiKey.trim()
        : authHeader?.startsWith('Bearer ws_')
          ? authHeader.slice('Bearer '.length).trim()
          : '';

    if (!rawKey) {
      res.status(401).json({ error: 'Missing API key (use x-api-key or Authorization: Bearer ws_...)' });
      return;
    }

    try {
      const keyHash = sha256Hex(rawKey);
      const [keyRow] = await db
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
        .limit(1);

      if (!keyRow) {
        res.status(401).json({ error: 'Invalid or revoked API key' });
        return;
      }

      if (!keyRow.scopes.includes(requiredScope)) {
        res.status(403).json({ error: `API key missing scope: ${requiredScope}` });
        return;
      }

      // Per-key rate limit check
      const limit = checkRateLimit(`apikey:${keyRow.id}`, keyRow.rateLimitPerMin, 60_000);
      if (!limit.allowed) {
        res.status(429).json({ error: 'API rate limit exceeded', retryAfterSec: limit.retryAfterSec });
        return;
      }

      await db
        .update(apiKeys)
        .set({
          usageCount: sql`${apiKeys.usageCount} + 1`,
          lastUsedAt: new Date(),
        })
        .where(eq(apiKeys.id, keyRow.id));

      req.apiKeyContext = {
        apiKeyId: keyRow.id,
        workspaceId: keyRow.workspaceId,
        scopes: keyRow.scopes,
      };
      next();
    } catch (error) {
      console.error('API key auth error:', error);
      res.status(500).json({ error: 'Internal API authentication error' });
    }
  };
}

// In-memory sliding window rate limiter
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = rateBuckets.get(bucketKey) ?? [];
  const filtered = existing.filter((ts) => ts > cutoff);

  if (filtered.length >= maxRequests) {
    const oldest = filtered[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, filtered);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  filtered.push(now);
  rateBuckets.set(bucketKey, filtered);
  return { allowed: true, remaining: maxRequests - filtered.length, retryAfterSec: 0 };
}
