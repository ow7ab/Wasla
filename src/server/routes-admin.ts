import { Router } from 'express';
import { desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  abuseReports,
  auditLogs,
  blockedDomains,
  invoices,
  links,
  paymentEvents,
  payments,
  platformSettings,
  qrCodes,
  subscriptionPlans,
  subscriptions,
  users,
  workspaces,
} from '../db/schema.ts';
import { requireAuth, requireSuperAdmin, type AuthRequest } from '../middleware/auth.ts';
import { createNotification, recordAuditLog } from './helpers.ts';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireSuperAdmin);

adminRouter.get('/overview', async (_req, res) => {
  const [userStats] = await db
    .select({
      totalUsers: sql<number>`count(*)::int`,
      activeUsers: sql<number>`count(*) filter (where ${users.status} = 'active')::int`,
    })
    .from(users);

  const [linkStats] = await db
    .select({
      totalLinks: sql<number>`count(*)::int`,
      totalClicks: sql<number>`coalesce(sum(${links.clickCount}), 0)::int`,
    })
    .from(links)
    .where(isNull(links.deletedAt));

  const [qrStats] = await db
    .select({ totalQr: sql<number>`count(*)::int` })
    .from(qrCodes);

  const [subStats] = await db
    .select({
      activePaidSubscriptions: sql<number>`count(*) filter (where ${subscriptions.planSlug} <> 'free' and ${subscriptions.status} = 'active')::int`,
      pendingPayments: sql<number>`(select count(*)::int from ${payments} where ${payments.status} = 'pending_review')`,
      openAbuseReports: sql<number>`(select count(*)::int from ${abuseReports} where ${abuseReports.status} = 'open')`,
    })
    .from(subscriptions);

  const [revenue] = await db
    .select({
      totalSdg: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.currency} = 'SDG' and ${payments.status} in ('approved', 'completed')), 0)::int`,
      totalUsd: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.currency} = 'USD' and ${payments.status} in ('approved', 'completed')), 0)::int`,
    })
    .from(payments);

  res.json({
    users: userStats,
    links: linkStats,
    qr: qrStats,
    subscriptions: subStats,
    revenue,
  });
});

adminRouter.get('/users', async (req, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      status: users.status,
      emailVerified: users.emailVerified,
      twoFactorEnabled: users.twoFactorEnabled,
      deletionRequestedAt: users.deletionRequestedAt,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(q ? or(ilike(users.email, `%${q}%`), ilike(users.role, `%${q}%`)) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(100);
  res.json({ users: rows });
});

adminRouter.patch('/users/:id/status', async (req: AuthRequest, res) => {
  const targetId = Number(req.params['id']);
  const status = req.body?.status;
  if (!Number.isFinite(targetId) || !['active', 'suspended'].includes(status)) {
    res.status(400).json({ error: 'Invalid user ID or status' });
    return;
  }

  if (targetId === req.authUser!.id && status === 'suspended') {
    res.status(400).json({ error: 'You cannot suspend your own Super Admin account.' });
    return;
  }

  const [updated] = await db
    .update(users)
    .set({ status, updatedAt: new Date() })
    .where(eq(users.id, targetId))
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: `admin.user.${status}`,
    targetType: 'user',
    targetId,
    ip: req.ip,
  });

  res.json({ user: updated });
});

// Configurable Subscription Plans
adminRouter.get('/plans', async (_req, res) => {
  const plans = await db.select().from(subscriptionPlans).orderBy(subscriptionPlans.sortOrder);
  res.json({ plans });
});

adminRouter.patch('/plans/:id', async (req: AuthRequest, res) => {
  const planId = Number(req.params['id']);
  if (!Number.isFinite(planId)) {
    res.status(400).json({ error: 'Invalid plan ID' });
    return;
  }

  const schema = z.object({
    priceMonthlySdg: z.number().int().min(0).optional(),
    priceAnnualSdg: z.number().int().min(0).optional(),
    priceMonthlyUsd: z.number().int().min(0).optional(),
    priceAnnualUsd: z.number().int().min(0).optional(),
    maxMonthlyLinks: z.number().int().min(1).optional(),
    maxDynamicQr: z.number().int().min(0).optional(),
    maxBioPages: z.number().int().min(0).optional(),
    maxCustomDomains: z.number().int().min(0).optional(),
    maxTeamMembers: z.number().int().min(1).optional(),
    apiAccess: z.boolean().optional(),
    advancedAnalytics: z.boolean().optional(),
    customBranding: z.boolean().optional(),
    trialDays: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan values' });
    return;
  }

  const [updated] = await db
    .update(subscriptionPlans)
    .set(parsed.data)
    .where(eq(subscriptionPlans.id, planId))
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'admin.plan.update',
    targetType: 'subscription_plan',
    targetId: planId,
    details: parsed.data,
    ip: req.ip,
  });

  res.json({ plan: updated });
});

// Payments & Manual Bank Transfer Verification
adminRouter.get('/payments', async (_req, res) => {
  const rows = await db
    .select({
      payment: payments,
      invoice: invoices,
      workspaceName: workspaces.name,
    })
    .from(payments)
    .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
    .leftJoin(workspaces, eq(payments.workspaceId, workspaces.id))
    .orderBy(desc(payments.createdAt))
    .limit(100);
  res.json({ payments: rows });
});

adminRouter.post('/payments/:id/review', async (req: AuthRequest, res) => {
  const paymentId = Number(req.params['id']);
  const decision = req.body?.decision;
  const reviewNote = typeof req.body?.reviewNote === 'string' ? req.body.reviewNote.trim() : '';

  if (!Number.isFinite(paymentId) || !['approved', 'rejected'].includes(decision)) {
    res.status(400).json({ error: 'Invalid payment review decision' });
    return;
  }

  const [paymentRow] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!paymentRow) {
    res.status(404).json({ error: 'Payment not found' });
    return;
  }

  const [updatedPayment] = await db
    .update(payments)
    .set({
      status: decision,
      reviewedByUserId: req.authUser!.id,
      reviewedAt: new Date(),
      reviewNote,
    })
    .where(eq(payments.id, paymentId))
    .returning();

  await db.insert(paymentEvents).values({
    paymentId,
    eventType: `payment.${decision}`,
    payload: { reviewedBy: req.authUser!.email, reviewNote },
  });

  if (decision === 'approved' && paymentRow.invoiceId) {
    const [inv] = await db
      .update(invoices)
      .set({ status: 'paid', paidAt: new Date() })
      .where(eq(invoices.id, paymentRow.invoiceId))
      .returning();

    if (inv) {
      const days = inv.billingCycle === 'annual' ? 365 : 30;
      const periodEnd = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      await db.insert(subscriptions).values({
        workspaceId: paymentRow.workspaceId,
        planSlug: inv.planSlug,
        billingCycle: inv.billingCycle,
        status: 'active',
        currentPeriodEnd: periodEnd,
      });

      await db
        .update(workspaces)
        .set({ planSlug: inv.planSlug, updatedAt: new Date() })
        .where(eq(workspaces.id, paymentRow.workspaceId));

      const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, paymentRow.workspaceId)).limit(1);
      if (ws) {
        await createNotification({
          userId: ws.ownerId,
          workspaceId: ws.id,
          titleEn: 'Subscription Activated',
          titleAr: 'تم تفعيل الاشتراك بنجاح',
          bodyEn: `Your payment (${paymentRow.referenceCode}) was approved and ${inv.planSlug} plan is now active.`,
          bodyAr: `تم اعتماد الدفع (${paymentRow.referenceCode}) وتفعيل باقة ${inv.planSlug}.`,
          category: 'billing',
        });
      }
    }
  }

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    workspaceId: paymentRow.workspaceId,
    action: `admin.payment.${decision}`,
    targetType: 'payment',
    targetId: paymentId,
    details: { reviewNote, referenceCode: paymentRow.referenceCode },
    ip: req.ip,
  });

  res.json({ payment: updatedPayment });
});

// Abuse & Blocked Domains
adminRouter.get('/abuse', async (_req, res) => {
  const reports = await db.select().from(abuseReports).orderBy(desc(abuseReports.createdAt)).limit(100);
  const blocked = await db.select().from(blockedDomains).orderBy(desc(blockedDomains.createdAt));
  res.json({ reports, blockedDomains: blocked });
});

adminRouter.patch('/abuse/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const status = req.body?.status;
  const resolutionNote = typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote : '';
  if (!Number.isFinite(id) || !['open', 'investigating', 'resolved_blocked', 'dismissed'].includes(status)) {
    res.status(400).json({ error: 'Invalid abuse report status' });
    return;
  }

  const [report] = await db
    .update(abuseReports)
    .set({ status, resolutionNote, reviewedByUserId: req.authUser!.id, updatedAt: new Date() })
    .where(eq(abuseReports.id, id))
    .returning();

  if (status === 'resolved_blocked' && report?.linkId) {
    await db.update(links).set({ isActive: false }).where(eq(links.id, report.linkId));
  }

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: `admin.abuse.${status}`,
    targetType: 'abuse_report',
    targetId: id,
    ip: req.ip,
  });

  res.json({ report });
});

adminRouter.post('/blocked-domains', async (req: AuthRequest, res) => {
  const domain = typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Blocked by Super Admin';
  if (!domain) {
    res.status(400).json({ error: 'Domain is required' });
    return;
  }

  const [created] = await db
    .insert(blockedDomains)
    .values({ domain, reason, addedByUserId: req.authUser!.id })
    .onConflictDoUpdate({ target: blockedDomains.domain, set: { reason } })
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'admin.domain.block',
    targetType: 'blocked_domain',
    targetId: domain,
    ip: req.ip,
  });

  res.status(201).json({ blockedDomain: created });
});

adminRouter.delete('/blocked-domains/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  await db.delete(blockedDomains).where(eq(blockedDomains.id, id));
  res.json({ ok: true });
});

// Platform Settings & Audit Logs
adminRouter.get('/settings', async (_req, res) => {
  const rows = await db.select().from(platformSettings);
  res.json({ settings: rows });
});

adminRouter.put('/settings/:key', async (req: AuthRequest, res) => {
  const key = String(req.params['key']);
  const value = req.body?.value;
  if (!value || typeof value !== 'object') {
    res.status(400).json({ error: 'Settings object required' });
    return;
  }

  const [updated] = await db
    .insert(platformSettings)
    .values({ key, value, updatedByUserId: req.authUser!.id, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { value, updatedByUserId: req.authUser!.id, updatedAt: new Date() },
    })
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'admin.settings.update',
    targetType: 'platform_settings',
    targetId: key,
    ip: req.ip,
  });

  res.json({ setting: updated });
});

adminRouter.get('/audit-logs', async (_req, res) => {
  const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(150);
  res.json({ auditLogs: rows });
});
