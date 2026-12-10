import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { ensureSeeded } from '../db/seed.ts';
import { sessions, userProfiles, users, workspaceMembers, workspaces } from '../db/schema.ts';
import {
  checkRateLimit,
  ensureUserOnboarding,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  extractPrivacyIpPrefix,
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
} from '../lib/security.ts';
import { recordAuditLog } from './helpers.ts';

export const authRouter = Router();

// Ephemeral in-memory verification/reset tokens (short-lived)
const emailVerifyTokens = new Map<string, { userId: number; exp: number }>();
const resetTokens = new Map<string, { userId: number; exp: number }>();

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(100),
  language: z.enum(['ar', 'en']).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
  totpCode: z.string().optional(),
});

authRouter.post('/register', async (req, res) => {
  const ip = req.ip || 'unknown';
  const rl = checkRateLimit(`auth:reg:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    res.status(429).json({ error: 'Too many registration attempts. Please try again later.' });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data' });
    return;
  }

  try {
    await ensureSeeded();
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const adminEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
    const totalUsers = await db.select().from(users).limit(1);
    const role = (adminEmail && email === adminEmail) || totalUsers.length === 0 ? 'super_admin' : 'user';

    const uid = `local_${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        role,
        status: 'active',
        emailVerified: false,
        passwordHash: hashPassword(parsed.data.password),
        lastLoginAt: new Date(),
      })
      .returning();

    await ensureUserOnboarding(created!, parsed.data.displayName);
    if (parsed.data.language) {
      await db
        .update(userProfiles)
        .set({ language: parsed.data.language })
        .where(eq(userProfiles.userId, created!.id));
    }

    const sessionKey = crypto.randomUUID();
    const ua = req.headers['user-agent'] || 'Browser';
    await db.insert(sessions).values({
      userId: created!.id,
      sessionKey,
      userAgent: ua.slice(0, 240),
      ipPrefix: extractPrivacyIpPrefix(ip),
      deviceLabel: ua.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    const verifyToken = crypto.randomBytes(16).toString('hex');
    emailVerifyTokens.set(verifyToken, { userId: created!.id, exp: Date.now() + 24 * 3600_000 });

    const token = signSessionToken({
      userId: created!.id,
      sessionKey,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    await recordAuditLog({
      actorUserId: created!.id,
      actorEmail: email,
      action: 'auth.register',
      targetType: 'user',
      targetId: created!.id,
      ip,
    });

    res.status(201).json({
      token,
      emailVerificationRequired: true,
      verificationPreviewToken: process.env['NODE_ENV'] !== 'production' ? verifyToken : undefined,
      user: {
        id: created!.id,
        email: created!.email,
        role: created!.role,
        emailVerified: created!.emailVerified,
      },
    });
  } catch (error) {
    console.error('Register failed:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

authRouter.post('/login', async (req, res) => {
  const ip = req.ip || 'unknown';
  const rl = checkRateLimit(`auth:login:${ip}`, 15, 15 * 60_000);
  if (!rl.allowed) {
    res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid credentials format' });
    return;
  }

  try {
    await ensureSeeded();
    const email = parsed.data.email.trim().toLowerCase();
    const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!userRow || !userRow.passwordHash || !verifyPassword(parsed.data.password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.status !== 'active') {
      res.status(403).json({ error: 'This account has been suspended or deactivated.' });
      return;
    }

    if (userRow.twoFactorEnabled) {
      if (!parsed.data.totpCode || sha256Hex(parsed.data.totpCode.trim()) !== userRow.twoFactorSecretHash) {
        res.status(403).json({
          error: 'Two-factor verification code required.',
          requiresTwoFactor: true,
        });
        return;
      }
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userRow.id));

    const sessionKey = crypto.randomUUID();
    const ua = req.headers['user-agent'] || 'Browser';
    await db.insert(sessions).values({
      userId: userRow.id,
      sessionKey,
      userAgent: ua.slice(0, 240),
      ipPrefix: extractPrivacyIpPrefix(ip),
      deviceLabel: ua.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    const token = signSessionToken({
      userId: userRow.id,
      sessionKey,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    await recordAuditLog({
      actorUserId: userRow.id,
      actorEmail: email,
      action: 'auth.login',
      targetType: 'user',
      targetId: userRow.id,
      ip,
    });

    res.json({
      token,
      user: {
        id: userRow.id,
        email: userRow.email,
        role: userRow.role,
        emailVerified: userRow.emailVerified,
        twoFactorEnabled: userRow.twoFactorEnabled,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

authRouter.post('/forgot-password', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) {
    res.status(400).json({ error: 'Email is required' });
    return;
  }

  const [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  let devToken: string | undefined;
  if (userRow) {
    const token = crypto.randomBytes(20).toString('hex');
    resetTokens.set(token, { userId: userRow.id, exp: Date.now() + 30 * 60_000 });
    if (process.env['NODE_ENV'] !== 'production') {
      devToken = token;
    }
  }

  res.json({
    ok: true,
    message: 'If an account matches this email, password recovery instructions have been issued.',
    resetTokenPreview: devToken,
  });
});

authRouter.post('/reset-password', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!token || newPassword.length < 8) {
    res.status(400).json({ error: 'Valid reset token and password (min 8 chars) are required.' });
    return;
  }

  const entry = resetTokens.get(token);
  if (!entry || entry.exp < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }

  await db
    .update(users)
    .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
    .where(eq(users.id, entry.userId));

  // Revoke existing sessions on password reset
  await db.update(sessions).set({ isActive: false }).where(eq(sessions.userId, entry.userId));
  resetTokens.delete(token);

  res.json({ ok: true });
});

authRouter.post('/verify-email', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const entry = emailVerifyTokens.get(token);
  if (!entry || entry.exp < Date.now()) {
    res.status(400).json({ error: 'Verification token invalid or expired.' });
    return;
  }

  await db
    .update(users)
    .set({ emailVerified: true, updatedAt: new Date() })
    .where(eq(users.id, entry.userId));
  emailVerifyTokens.delete(token);

  res.json({ ok: true });
});

authRouter.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  if (req.sessionKey) {
    await db
      .update(sessions)
      .set({ isActive: false })
      .where(and(eq(sessions.userId, req.authUser!.id), eq(sessions.sessionKey, req.sessionKey)));
  }
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [profile] = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId))
      .limit(1);

    const memberships = await db
      .select({
        workspaceId: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        planSlug: workspaces.planSlug,
        defaultCurrency: workspaces.defaultCurrency,
        isPersonal: workspaces.isPersonal,
        roleSlug: workspaceMembers.roleSlug,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.status, 'active')));

    res.json({
      user: {
        id: req.authUser!.id,
        email: req.authUser!.email,
        role: req.authUser!.role,
        status: req.authUser!.status,
        emailVerified: req.authUser!.emailVerified,
        twoFactorEnabled: req.authUser!.twoFactorEnabled,
      },
      profile: profile ?? null,
      workspaces: memberships,
    });
  } catch (error) {
    console.error('Failed to load user context:', error);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    displayName: z.string().min(1).max(100).optional(),
    phone: z.string().max(40).optional(),
    company: z.string().max(120).optional(),
    country: z.string().max(4).optional(),
    timezone: z.string().max(64).optional(),
    currency: z.enum(['SDG', 'USD', 'AED', 'SAR', 'EGP']).optional(),
    language: z.enum(['ar', 'en']).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile fields' });
    return;
  }

  const [updated] = await db
    .update(userProfiles)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(userProfiles.userId, req.authUser!.id))
    .returning();

  res.json({ profile: updated });
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }

  const [u] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
  if (u?.passwordHash && !verifyPassword(currentPassword, u.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  await db
    .update(users)
    .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
    .where(eq(users.id, req.authUser!.id));

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'auth.change_password',
    targetType: 'user',
    targetId: req.authUser!.id,
  });

  res.json({ ok: true });
});

authRouter.post('/2fa', requireAuth, async (req: AuthRequest, res) => {
  const enabled = Boolean(req.body?.enabled);
  const recoveryPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

  if (enabled && !/^\d{6}$/.test(recoveryPin)) {
    res.status(400).json({ error: 'Provide a 6-digit security PIN to enable 2FA.' });
    return;
  }

  await db
    .update(users)
    .set({
      twoFactorEnabled: enabled,
      twoFactorSecretHash: enabled ? sha256Hex(recoveryPin) : null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, req.authUser!.id));

  res.json({ twoFactorEnabled: enabled });
});

authRouter.get('/sessions', requireAuth, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, req.authUser!.id))
    .orderBy(desc(sessions.lastActiveAt))
    .limit(20);

  res.json({
    sessions: rows.map((s) => ({
      id: s.id,
      sessionKey: s.sessionKey,
      deviceLabel: s.deviceLabel,
      ipPrefix: s.ipPrefix,
      isActive: s.isActive,
      isCurrent: req.sessionKey === s.sessionKey,
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
    })),
  });
});

authRouter.delete('/sessions/:sessionKey', requireAuth, async (req: AuthRequest, res) => {
  await db
    .update(sessions)
    .set({ isActive: false })
    .where(
      and(
        eq(sessions.userId, req.authUser!.id),
        eq(sessions.sessionKey, String(req.params['sessionKey'])),
      ),
    );
  res.json({ ok: true });
});

authRouter.post('/delete-request', requireAuth, async (req: AuthRequest, res) => {
  await db
    .update(users)
    .set({ deletionRequestedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, req.authUser!.id));

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'auth.deletion_requested',
    targetType: 'user',
    targetId: req.authUser!.id,
  });

  res.json({
    ok: true,
    message: 'Account deletion request logged for review while preserving active data integrity.',
  });
});
