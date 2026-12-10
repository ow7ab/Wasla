import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { Router } from 'express';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  apiKeys,
  auditLogs,
  customDomains,
  domainVerifications,
  invoices,
  linkClicks,
  links,
  notifications,
  paymentEvents,
  payments,
  qrCodes,
  subscriptionPlans,
  subscriptions,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import {
  requireApiKey,
  requireAuth,
  requireWorkspacePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  generateApiKey,
  generateShortCode,
  sanitizeAlias,
  validateDestinationUrl,
} from '../lib/security.ts';
import {
  buildOpenApiSpec,
  createNotification,
  getWorkspacePlanLimits,
  isHostnameBlocked,
  PAYMENT_ADAPTERS,
  recordAuditLog,
} from './helpers.ts';

export const businessRouter = Router();
export const devApiRouter = Router();

// OpenAPI Documentation JSON (Public)
businessRouter.get('/openapi.json', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  res.json(buildOpenApiSpec(origin));
});

// --- AUTHENTICATED BUSINESS ROUTES ---
businessRouter.use(requireAuth);

// Workspaces & Team Management
businessRouter.get('/workspaces', async (req: AuthRequest, res) => {
  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      description: workspaces.description,
      industry: workspaces.industry,
      country: workspaces.country,
      defaultCurrency: workspaces.defaultCurrency,
      planSlug: workspaces.planSlug,
      isPersonal: workspaces.isPersonal,
      roleSlug: workspaceMembers.roleSlug,
      createdAt: workspaces.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(and(eq(workspaceMembers.userId, req.authUser!.id), eq(workspaceMembers.status, 'active')));
  res.json({ workspaces: rows });
});

businessRouter.post('/workspaces', async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    description: z.string().max(300).optional(),
    industry: z.string().max(60).optional(),
    defaultCurrency: z.enum(['SDG', 'USD', 'AED', 'SAR', 'EGP']).default('SDG'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid workspace name or fields' });
    return;
  }

  const slug = `biz-${req.authUser!.id}-${Date.now().toString(36)}`;
  const [ws] = await db
    .insert(workspaces)
    .values({
      ownerId: req.authUser!.id,
      name: parsed.data.name,
      slug,
      description: parsed.data.description ?? '',
      industry: parsed.data.industry ?? 'business',
      defaultCurrency: parsed.data.defaultCurrency,
      planSlug: 'free',
      isPersonal: false,
    })
    .returning();

  await db.insert(workspaceMembers).values({
    workspaceId: ws!.id,
    userId: req.authUser!.id,
    invitedEmail: req.authUser!.email,
    roleSlug: 'owner',
    status: 'active',
  });

  await db.insert(subscriptions).values({
    workspaceId: ws!.id,
    planSlug: 'free',
    billingCycle: 'monthly',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    workspaceId: ws!.id,
    action: 'workspace.create',
    targetType: 'workspace',
    targetId: ws!.id,
  });

  res.status(201).json({ workspace: ws });
});

businessRouter.patch('/workspaces/current', requireWorkspacePermission('team:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const [updated] = await db
    .update(workspaces)
    .set({
      name: typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : undefined,
      defaultCurrency: typeof req.body?.defaultCurrency === 'string' ? req.body.defaultCurrency : undefined,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, wsId))
    .returning();
  res.json({ workspace: updated });
});

businessRouter.get('/team', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const members = await db
    .select({
      id: workspaceMembers.id,
      userId: workspaceMembers.userId,
      invitedEmail: workspaceMembers.invitedEmail,
      roleSlug: workspaceMembers.roleSlug,
      status: workspaceMembers.status,
      createdAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, wsId))
    .orderBy(workspaceMembers.createdAt);

  const activity = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.workspaceId, wsId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(20);

  res.json({ members, activity });
});

businessRouter.post('/team/invite', requireWorkspacePermission('team:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const schema = z.object({
    email: z.string().email().max(255),
    roleSlug: z.enum(['admin', 'editor', 'analyst', 'viewer']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and role required' });
    return;
  }

  const planCtx = await getWorkspacePlanLimits(wsId);
  const currentMembers = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, wsId), eq(workspaceMembers.status, 'active')));

  if ((currentMembers[0]?.count ?? 0) >= planCtx.plan.maxTeamMembers) {
    res.status(403).json({ error: `Team seat limit (${planCtx.plan.maxTeamMembers}) reached for your plan.` });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [targetUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);

  const [member] = await db
    .insert(workspaceMembers)
    .values({
      workspaceId: wsId,
      userId: targetUser?.id ?? null,
      invitedEmail: email,
      roleSlug: parsed.data.roleSlug,
      status: targetUser ? 'active' : 'pending',
      invitedByUserId: req.authUser!.id,
    })
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    workspaceId: wsId,
    action: 'team.invite',
    targetType: 'workspace_member',
    targetId: member!.id,
    details: { invitedEmail: email, roleSlug: parsed.data.roleSlug },
  });

  res.status(201).json({ member });
});

businessRouter.patch('/team/:memberId', requireWorkspacePermission('team:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const memberId = Number(req.params['memberId']);
  const roleSlug = req.body?.roleSlug;
  if (!Number.isFinite(memberId) || !['admin', 'editor', 'analyst', 'viewer'].includes(roleSlug)) {
    res.status(400).json({ error: 'Invalid member or role' });
    return;
  }
  const [updated] = await db
    .update(workspaceMembers)
    .set({ roleSlug })
    .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, wsId)))
    .returning();
  res.json({ member: updated });
});

businessRouter.delete('/team/:memberId', requireWorkspacePermission('team:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const memberId = Number(req.params['memberId']);
  if (!Number.isFinite(memberId)) {
    res.status(400).json({ error: 'Invalid member ID' });
    return;
  }
  const [target] = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, wsId)))
    .limit(1);

  if (!target || target.roleSlug === 'owner') {
    res.status(400).json({ error: 'Workspace owner cannot be removed.' });
    return;
  }

  await db.delete(workspaceMembers).where(eq(workspaceMembers.id, memberId));
  res.json({ ok: true });
});

// Custom Domains & Real DNS Verification
businessRouter.get('/domains', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(customDomains)
    .where(eq(customDomains.workspaceId, req.workspaceContext!.workspaceId))
    .orderBy(desc(customDomains.createdAt));
  res.json({ domains: rows });
});

businessRouter.post('/domains', requireWorkspacePermission('domains:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase() : '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,15}$/.test(rawDomain)) {
    res.status(400).json({ error: 'Enter a valid domain name (e.g., go.yourbrand.sd).' });
    return;
  }

  const planCtx = await getWorkspacePlanLimits(wsId);
  const [existingCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(customDomains)
    .where(eq(customDomains.workspaceId, wsId));

  if ((existingCount?.count ?? 0) >= planCtx.plan.maxCustomDomains) {
    res.status(403).json({
      error: `Custom domains limit (${planCtx.plan.maxCustomDomains}) reached on ${planCtx.plan.nameEn} plan.`,
    });
    return;
  }

  const verificationToken = `wasla-verify=${crypto.randomBytes(12).toString('hex')}`;
  const [created] = await db
    .insert(customDomains)
    .values({
      workspaceId: wsId,
      domain: rawDomain,
      verificationToken,
      status: 'pending',
      sslStatus: 'pending',
    })
    .returning();

  res.status(201).json({ domain: created });
});

businessRouter.post('/domains/:id/verify', requireWorkspacePermission('domains:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const domainId = Number(req.params['id']);
  const [domainRow] = await db
    .select()
    .from(customDomains)
    .where(and(eq(customDomains.id, domainId), eq(customDomains.workspaceId, wsId)))
    .limit(1);

  if (!domainRow) {
    res.status(404).json({ error: 'Domain not found' });
    return;
  }

  let txtPassed = false;
  let txtObserved = '';
  let cnamePassed = false;
  let cnameObserved = '';

  // Real DNS TXT lookup (_wasla.domain or domain)
  try {
    const txtRecords = await dns.resolveTxt(`_wasla.${domainRow.domain}`);
    const flat = txtRecords.map((r) => r.join(''));
    txtObserved = flat.join('; ');
    txtPassed = flat.some((val) => val.includes(domainRow.verificationToken));
  } catch (err) {
    txtObserved = err instanceof Error ? err.message : 'TXT lookup failed';
  }

  // Real DNS CNAME lookup
  const expectedHost = (req.get('host') || 'edge.wasla.sd').split(':')[0]!;
  try {
    const cnames = await dns.resolveCname(domainRow.domain);
    cnameObserved = cnames.join('; ');
    cnamePassed = cnames.some((c) => c.toLowerCase().includes(expectedHost.toLowerCase()) || c.toLowerCase().endsWith('wasla.sd'));
  } catch (err) {
    cnameObserved = err instanceof Error ? err.message : 'CNAME lookup failed';
  }

  await db.insert(domainVerifications).values([
    {
      domainId: domainRow.id,
      checkType: 'TXT',
      expectedValue: domainRow.verificationToken,
      observedValue: txtObserved.slice(0, 300),
      passed: txtPassed,
    },
    {
      domainId: domainRow.id,
      checkType: 'CNAME',
      expectedValue: expectedHost,
      observedValue: cnameObserved.slice(0, 300),
      passed: cnamePassed,
    },
  ]);

  const verified = txtPassed && cnamePassed;
  const [updated] = await db
    .update(customDomains)
    .set({
      txtVerified: txtPassed,
      cnameVerified: cnamePassed,
      status: verified ? 'verified' : 'failed',
      sslStatus: verified ? 'active' : 'pending',
      lastCheckedAt: new Date(),
    })
    .where(eq(customDomains.id, domainRow.id))
    .returning();

  res.json({
    domain: updated,
    checks: {
      txtPassed,
      txtObserved,
      cnamePassed,
      cnameObserved,
    },
  });
});

businessRouter.patch('/domains/:id/default', requireWorkspacePermission('domains:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const domainId = Number(req.params['id']);
  await db.update(customDomains).set({ isDefault: false }).where(eq(customDomains.workspaceId, wsId));
  const [updated] = await db
    .update(customDomains)
    .set({ isDefault: true })
    .where(and(eq(customDomains.id, domainId), eq(customDomains.workspaceId, wsId)))
    .returning();
  res.json({ domain: updated });
});

businessRouter.delete('/domains/:id', requireWorkspacePermission('domains:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const domainId = Number(req.params['id']);
  await db.delete(customDomains).where(and(eq(customDomains.id, domainId), eq(customDomains.workspaceId, wsId)));
  res.json({ ok: true });
});

// Developer API Keys Management
businessRouter.get('/api-keys', requireWorkspacePermission('api:manage'), async (req: AuthRequest, res) => {
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopes: apiKeys.scopes,
      rateLimitPerMin: apiKeys.rateLimitPerMin,
      usageCount: apiKeys.usageCount,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.workspaceId, req.workspaceContext!.workspaceId))
    .orderBy(desc(apiKeys.createdAt));

  res.json({ apiKeys: rows });
});

businessRouter.post('/api-keys', requireWorkspacePermission('api:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const planCtx = await getWorkspacePlanLimits(wsId);
  if (!planCtx.plan.apiAccess) {
    res.status(403).json({ error: `API access is not included in the ${planCtx.plan.nameEn} plan.` });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 80) {
    res.status(400).json({ error: 'API key name required (1-80 chars)' });
    return;
  }

  const scopes = Array.isArray(req.body?.scopes)
    ? req.body.scopes.map(String)
    : ['links:read', 'links:write', 'qr:write', 'analytics:read'];

  const generated = generateApiKey();
  const [created] = await db
    .insert(apiKeys)
    .values({
      workspaceId: wsId,
      userId: req.authUser!.id,
      name,
      keyPrefix: generated.prefix,
      keyHash: generated.hash,
      scopes,
    })
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    workspaceId: wsId,
    action: 'apikey.create',
    targetType: 'api_key',
    targetId: created!.id,
  });

  // Raw secret shown strictly once upon creation
  res.status(201).json({
    rawKey: generated.rawKey,
    apiKey: {
      id: created!.id,
      name: created!.name,
      keyPrefix: created!.keyPrefix,
      scopes: created!.scopes,
      createdAt: created!.createdAt,
    },
  });
});

businessRouter.delete('/api-keys/:id', requireWorkspacePermission('api:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const id = Number(req.params['id']);
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, wsId)));
  res.json({ ok: true });
});

// Subscriptions & Billing
businessRouter.get('/billing', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const planCtx = await getWorkspacePlanLimits(wsId);
  const plans = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.isActive, true))
    .orderBy(subscriptionPlans.sortOrder);

  const invoiceRows = await db
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, wsId))
    .orderBy(desc(invoices.createdAt))
    .limit(20);

  const paymentRows = await db
    .select()
    .from(payments)
    .where(eq(payments.workspaceId, wsId))
    .orderBy(desc(payments.createdAt))
    .limit(20);

  res.json({
    currentPlan: planCtx.plan,
    subscription: planCtx.subscription,
    usage: planCtx.usage,
    plans,
    invoices: invoiceRows,
    payments: paymentRows,
    paymentAdapters: PAYMENT_ADAPTERS.map((a) => ({
      id: a.id,
      displayNameEn: a.displayNameEn,
      displayNameAr: a.displayNameAr,
      isLiveConfigured: a.isLiveConfigured,
    })),
  });
});

businessRouter.post('/billing/subscribe', requireWorkspacePermission('billing:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const schema = z.object({
    planSlug: z.string().min(2).max(40),
    billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
    currency: z.enum(['SDG', 'USD']).default('SDG'),
    provider: z.string().default('manual_bank_transfer'),
    referenceCode: z.string().max(100).optional(),
    proofNote: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subscription request' });
    return;
  }

  const [targetPlan] = await db
    .select()
    .from(subscriptionPlans)
    .where(and(eq(subscriptionPlans.slug, parsed.data.planSlug), eq(subscriptionPlans.isActive, true)))
    .limit(1);

  if (!targetPlan) {
    res.status(404).json({ error: 'Selected plan not found' });
    return;
  }

  const amount =
    parsed.data.currency === 'SDG'
      ? parsed.data.billingCycle === 'annual'
        ? targetPlan.priceAnnualSdg
        : targetPlan.priceMonthlySdg
      : parsed.data.billingCycle === 'annual'
        ? targetPlan.priceAnnualUsd
        : targetPlan.priceMonthlyUsd;

  const periodDays = parsed.data.billingCycle === 'annual' ? 365 : 30;
  const periodEnd = new Date(Date.now() + periodDays * 24 * 60 * 60 * 1000);

  // Free plan activates immediately
  if (amount === 0) {
    const [sub] = await db
      .insert(subscriptions)
      .values({
        workspaceId: wsId,
        planSlug: targetPlan.slug,
        billingCycle: parsed.data.billingCycle,
        status: 'active',
        currentPeriodEnd: periodEnd,
      })
      .returning();

    await db.update(workspaces).set({ planSlug: targetPlan.slug }).where(eq(workspaces.id, wsId));
    res.json({ subscription: sub, immediate: true });
    return;
  }

  const adapter = PAYMENT_ADAPTERS.find((a) => a.id === parsed.data.provider) ?? PAYMENT_ADAPTERS[0]!;
  if (!adapter.isLiveConfigured) {
    res.status(400).json({
      error: `${adapter.displayNameEn} is not configured with live merchant credentials. Please submit a manual transfer reference instead.`,
    });
    return;
  }

  if (!parsed.data.referenceCode?.trim()) {
    res.status(400).json({ error: 'Bank / wallet transaction reference code is required for verification.' });
    return;
  }

  const invoiceNumber = `WSL-${Date.now().toString(36).toUpperCase()}`;
  const [inv] = await db
    .insert(invoices)
    .values({
      workspaceId: wsId,
      invoiceNumber,
      planSlug: targetPlan.slug,
      billingCycle: parsed.data.billingCycle,
      amount,
      currency: parsed.data.currency,
      status: 'pending',
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    })
    .returning();

  const [payment] = await db
    .insert(payments)
    .values({
      workspaceId: wsId,
      invoiceId: inv!.id,
      provider: adapter.id,
      method: 'manual_reference_submission',
      amount,
      currency: parsed.data.currency,
      referenceCode: parsed.data.referenceCode.trim(),
      proofNote: parsed.data.proofNote?.trim() ?? '',
      status: 'pending_review',
    })
    .returning();

  await db.insert(paymentEvents).values({
    paymentId: payment!.id,
    eventType: 'payment.submitted_for_review',
    payload: { referenceCode: parsed.data.referenceCode.trim(), planSlug: targetPlan.slug },
  });

  await createNotification({
    userId: req.authUser!.id,
    workspaceId: wsId,
    titleEn: 'Payment Submitted for Verification',
    titleAr: 'تم استلام طلب الدفع للمراجعة',
    bodyEn: `Invoice ${invoiceNumber} (${amount} ${parsed.data.currency}) is pending administrator verification.`,
    bodyAr: `الفاتورة ${invoiceNumber} (${amount} ${parsed.data.currency}) قيد المراجعة الإدارية.`,
    category: 'billing',
  });

  res.status(201).json({ invoice: inv, payment, pendingVerification: true });
});

businessRouter.post('/billing/cancel', requireWorkspacePermission('billing:manage'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const [latest] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, wsId))
    .orderBy(desc(subscriptions.id))
    .limit(1);

  if (latest) {
    await db
      .update(subscriptions)
      .set({ cancelAtPeriodEnd: true, updatedAt: new Date() })
      .where(eq(subscriptions.id, latest.id));
  }
  res.json({ ok: true });
});

// Notifications
businessRouter.get('/notifications', async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, req.authUser!.id))
    .orderBy(desc(notifications.createdAt))
    .limit(30);
  res.json({ notifications: rows });
});

businessRouter.post('/notifications/read-all', async (req: AuthRequest, res) => {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(eq(notifications.userId, req.authUser!.id));
  res.json({ ok: true });
});

// --- VERSIONED EXTERNAL DEVELOPER API (/api/v1/dev/*) ---
devApiRouter.get('/links', requireApiKey('links:read'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const page = Math.max(1, Number(req.query['page']) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query['limit']) || 20));
  const offset = (page - 1) * limit;

  const rows = await db
    .select()
    .from(links)
    .where(and(eq(links.workspaceId, wsId), isNull(links.deletedAt)))
    .orderBy(desc(links.createdAt))
    .limit(limit)
    .offset(offset);

  res.json({ page, limit, data: rows.map((r) => ({ ...r, passwordHash: undefined })) });
});

devApiRouter.post('/links', requireApiKey('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const rawUrl = typeof req.body?.destinationUrl === 'string' ? req.body.destinationUrl : '';
  const check = validateDestinationUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl || !check.hostname) {
    res.status(400).json({ error: check.error ?? 'Invalid destinationUrl' });
    return;
  }
  if (await isHostnameBlocked(check.hostname)) {
    res.status(403).json({ error: 'Blocked destination domain' });
    return;
  }

  let shortCode = generateShortCode(7);
  if (typeof req.body?.customAlias === 'string' && req.body.customAlias.trim()) {
    const alias = sanitizeAlias(req.body.customAlias);
    if (!alias.valid) {
      res.status(400).json({ error: alias.error });
      return;
    }
    shortCode = alias.cleaned;
  }

  const [created] = await db
    .insert(links)
    .values({
      workspaceId: wsId,
      shortCode,
      destinationUrl: check.normalizedUrl,
      title: typeof req.body?.title === 'string' ? req.body.title : check.hostname,
      redirectType: req.body?.redirectType === 301 ? 301 : 302,
    })
    .returning();

  const origin = `${req.protocol}://${req.get('host')}`;
  res.status(201).json({ data: created, shortUrl: `${origin}/r/${created!.shortCode}` });
});

devApiRouter.patch('/links/:id', requireApiKey('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const linkId = Number(req.params['id']);
  if (!Number.isFinite(linkId)) {
    res.status(400).json({ error: 'Invalid link id' });
    return;
  }
  const updates: Partial<typeof links.$inferInsert> = { updatedAt: new Date() };
  if (typeof req.body?.destinationUrl === 'string') {
    const check = validateDestinationUrl(req.body.destinationUrl);
    if (!check.valid || !check.normalizedUrl) {
      res.status(400).json({ error: check.error });
      return;
    }
    updates.destinationUrl = check.normalizedUrl;
  }
  if (typeof req.body?.isActive === 'boolean') updates.isActive = req.body.isActive;
  const [updated] = await db
    .update(links)
    .set(updates)
    .where(and(eq(links.id, linkId), eq(links.workspaceId, wsId)))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Link not found' });
    return;
  }
  res.json({ data: updated });
});

devApiRouter.delete('/links/:id', requireApiKey('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const linkId = Number(req.params['id']);
  await db
    .update(links)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(links.id, linkId), eq(links.workspaceId, wsId)));
  res.json({ ok: true });
});

devApiRouter.get('/analytics', requireApiKey('analytics:read'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const days = Math.min(90, Math.max(1, Number(req.query['days']) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [summary] = await db
    .select({
      totalClicks: sql<number>`count(*)::int`,
      uniqueVisitors: sql<number>`count(distinct ${linkClicks.visitorHash})::int`,
    })
    .from(linkClicks)
    .where(and(eq(linkClicks.workspaceId, wsId), gte(linkClicks.clickedAt, since)));

  res.json({ days, data: summary });
});

devApiRouter.post('/qr', requireApiKey('qr:write'), async (req: AuthRequest, res) => {
  const wsId = req.apiKeyContext!.workspaceId;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const payload = typeof req.body?.payload === 'string' ? req.body.payload.trim() : '';
  if (!title || !payload) {
    res.status(400).json({ error: 'title and payload are required' });
    return;
  }

  const [created] = await db
    .insert(qrCodes)
    .values({
      workspaceId: wsId,
      title,
      payload,
      qrType: typeof req.body?.qrType === 'string' ? req.body.qrType : 'url',
      foregroundColor: typeof req.body?.foregroundColor === 'string' ? req.body.foregroundColor : '#17364A',
      backgroundColor: typeof req.body?.backgroundColor === 'string' ? req.body.backgroundColor : '#FFFFFF',
    })
    .returning();

  const svg = await QRCode.toString(payload, { type: 'svg', margin: 2, width: 320 });
  res.status(201).json({ data: created, svg });
});
