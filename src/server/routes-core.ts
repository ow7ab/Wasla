import { Router } from 'express';
import { and, desc, eq, gte, ilike, isNull, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  abuseReports,
  bioPageItems,
  bioPages,
  contactMessages,
  customDomains,
  linkClicks,
  linkFolders,
  links,
  qrCodes,
  subscriptionPlans,
  users,
  workspaces,
} from '../db/schema.ts';
import {
  checkRateLimit,
  requireAuth,
  requireWorkspacePermission,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  appendUtmParameters,
  generateShortCode,
  hashPassword,
  sanitizeAlias,
  validateBioActionUrl,
  validateDestinationUrl,
} from '../lib/security.ts';
import {
  getPlatformSetting,
  getWorkspacePlanLimits,
  isHostnameBlocked,
  recordAuditLog,
} from './helpers.ts';

export const publicRouter = Router();
export const coreRouter = Router();

// --- PUBLIC ROUTES ---
publicRouter.get('/plans', async (_req, res) => {
  await ensureSeeded();
  const rows = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.isActive, true))
    .orderBy(subscriptionPlans.sortOrder);
  res.json({ plans: rows });
});

publicRouter.get('/settings', async (_req, res) => {
  await ensureSeeded();
  const branding = await getPlatformSetting('branding');
  const localization = await getPlatformSetting('localization');
  const limits = await getPlatformSetting('limits');
  res.json({ branding, localization, limits });
});

publicRouter.post('/shorten', async (req, res) => {
  const ip = req.ip || 'unknown';
  await ensureSeeded();
  const limitsSetting = await getPlatformSetting<{ publicShortenPerHour?: number }>('limits');
  const maxPerHour = limitsSetting?.publicShortenPerHour ?? 15;

  const rl = checkRateLimit(`public:shorten:${ip}`, maxPerHour, 60 * 60_000);
  if (!rl.allowed) {
    res.status(429).json({ error: 'Public free shortener hourly limit reached. Sign in to create more links.' });
    return;
  }

  const rawUrl = typeof req.body?.destinationUrl === 'string' ? req.body.destinationUrl : '';
  const validation = validateDestinationUrl(rawUrl);
  if (!validation.valid || !validation.normalizedUrl || !validation.hostname) {
    res.status(400).json({ error: validation.error ?? 'Invalid URL' });
    return;
  }

  if (await isHostnameBlocked(validation.hostname)) {
    res.status(403).json({ error: 'Destination domain is blocked for safety reasons.' });
    return;
  }

  // Ensure a system public workspace exists for anonymous public short links
  let [publicWs] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.slug, 'wasla-public'))
    .limit(1);

  if (!publicWs) {
    const [systemUser] = await db
      .insert(users)
      .values({ uid: 'system_public_shortener', email: 'public@wasla.sd', role: 'user', status: 'active' })
      .onConflictDoUpdate({ target: users.uid, set: { email: 'public@wasla.sd' } })
      .returning();

    const [createdWs] = await db
      .insert(workspaces)
      .values({
        ownerId: systemUser!.id,
        name: 'Public Quick Links',
        slug: 'wasla-public',
        isPersonal: false,
      })
      .onConflictDoNothing()
      .returning();

    if (createdWs) {
      publicWs = createdWs;
    } else {
      const [refetched] = await db.select().from(workspaces).where(eq(workspaces.slug, 'wasla-public')).limit(1);
      publicWs = refetched;
    }
  }

  const shortCode = generateShortCode(7);
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

  const [createdLink] = await db
    .insert(links)
    .values({
      workspaceId: publicWs!.id,
      shortCode,
      destinationUrl: validation.normalizedUrl,
      title: validation.hostname,
      redirectType: 302,
      isPublicQuickLink: true,
      expiresAt,
    })
    .returning();

  const origin = `${req.protocol}://${req.get('host')}`;
  res.status(201).json({
    id: createdLink!.id,
    shortCode: createdLink!.shortCode,
    shortUrl: `${origin}/r/${createdLink!.shortCode}`,
    destinationUrl: createdLink!.destinationUrl,
    expiresAt: createdLink!.expiresAt,
  });
});

publicRouter.post('/contact', async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email().max(255),
    organization: z.string().max(150).optional(),
    subject: z.string().min(2).max(160),
    message: z.string().min(10).max(3000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid contact form data' });
    return;
  }

  const [row] = await db.insert(contactMessages).values(parsed.data).returning();
  res.status(201).json({ id: row!.id, ok: true });
});

publicRouter.post('/abuse-report', async (req, res) => {
  const schema = z.object({
    shortCode: z.string().max(60).optional(),
    targetUrl: z.string().min(4).max(2048),
    reporterEmail: z.string().email().optional().or(z.literal('')),
    reason: z.string().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide target URL and reason.' });
    return;
  }

  let linkId: number | null = null;
  if (parsed.data.shortCode) {
    const [found] = await db
      .select({ id: links.id })
      .from(links)
      .where(eq(links.shortCode, parsed.data.shortCode.trim()))
      .limit(1);
    linkId = found?.id ?? null;
  }

  const [report] = await db
    .insert(abuseReports)
    .values({
      linkId,
      shortCode: parsed.data.shortCode ?? '',
      targetUrl: parsed.data.targetUrl,
      reporterEmail: parsed.data.reporterEmail ?? '',
      reason: parsed.data.reason,
      status: 'open',
    })
    .returning();

  res.status(201).json({ id: report!.id, ok: true });
});

publicRouter.get('/bio/:slug', async (req, res) => {
  const slug = String(req.params['slug']).trim().toLowerCase();
  const [page] = await db
    .select()
    .from(bioPages)
    .where(and(eq(bioPages.slug, slug), eq(bioPages.isPublished, true)))
    .limit(1);

  if (!page) {
    res.status(404).json({ error: 'Bio page not found' });
    return;
  }

  await db
    .update(bioPages)
    .set({ viewCount: sql`${bioPages.viewCount} + 1` })
    .where(eq(bioPages.id, page.id));

  const items = await db
    .select()
    .from(bioPageItems)
    .where(and(eq(bioPageItems.bioPageId, page.id), eq(bioPageItems.isEnabled, true)))
    .orderBy(bioPageItems.sortOrder, bioPageItems.id);

  res.json({ page, items });
});

publicRouter.post('/bio/:slug/click/:itemId', async (req, res) => {
  const itemId = Number(req.params['itemId']);
  if (!Number.isFinite(itemId)) {
    res.status(400).json({ error: 'Invalid item id' });
    return;
  }
  await db
    .update(bioPageItems)
    .set({ clickCount: sql`${bioPageItems.clickCount} + 1` })
    .where(eq(bioPageItems.id, itemId));
  res.json({ ok: true });
});

// --- AUTHENTICATED CORE ROUTES ---
coreRouter.use(requireAuth);

// Dashboard Overview
coreRouter.get('/dashboard/overview', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  try {
    const [linkAgg] = await db
      .select({
        totalLinks: sql<number>`count(*)::int`,
        activeLinks: sql<number>`count(*) filter (where ${links.isActive} = true and ${links.isArchived} = false)::int`,
        totalClicks: sql<number>`coalesce(sum(${links.clickCount}), 0)::int`,
        uniqueVisitors: sql<number>`coalesce(sum(${links.uniqueClickCount}), 0)::int`,
      })
      .from(links)
      .where(and(eq(links.workspaceId, wsId), isNull(links.deletedAt)));

    const [qrAgg] = await db
      .select({
        totalQr: sql<number>`count(*)::int`,
        totalQrScans: sql<number>`coalesce(sum(${qrCodes.scanCount}), 0)::int`,
      })
      .from(qrCodes)
      .where(eq(qrCodes.workspaceId, wsId));

    const topLinks = await db
      .select()
      .from(links)
      .where(and(eq(links.workspaceId, wsId), isNull(links.deletedAt)))
      .orderBy(desc(links.clickCount))
      .limit(5);

    const recentQr = await db
      .select()
      .from(qrCodes)
      .where(eq(qrCodes.workspaceId, wsId))
      .orderBy(desc(qrCodes.createdAt))
      .limit(4);

    const recentClicks = await db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${linkClicks.clickedAt}), 'YYYY-MM-DD')`,
        clicks: sql<number>`count(*)::int`,
        uniqueCount: sql<number>`count(distinct ${linkClicks.visitorHash})::int`,
      })
      .from(linkClicks)
      .where(
        and(
          eq(linkClicks.workspaceId, wsId),
          gte(linkClicks.clickedAt, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000)),
        ),
      )
      .groupBy(sql`date_trunc('day', ${linkClicks.clickedAt})`)
      .orderBy(sql`date_trunc('day', ${linkClicks.clickedAt})`);

    const planInfo = await getWorkspacePlanLimits(wsId);

    res.json({
      stats: {
        totalLinks: linkAgg?.totalLinks ?? 0,
        activeLinks: linkAgg?.activeLinks ?? 0,
        totalClicks: linkAgg?.totalClicks ?? 0,
        uniqueVisitors: linkAgg?.uniqueVisitors ?? 0,
        totalQr: qrAgg?.totalQr ?? 0,
        totalQrScans: qrAgg?.totalQrScans ?? 0,
      },
      topLinks,
      recentQr,
      dailySeries: recentClicks,
      planInfo,
    });
  } catch (error) {
    console.error('Overview failed:', error);
    res.status(500).json({ error: 'Failed to load dashboard overview' });
  }
});

// Folders
coreRouter.get('/folders', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(linkFolders)
    .where(eq(linkFolders.workspaceId, req.workspaceContext!.workspaceId))
    .orderBy(linkFolders.name);
  res.json({ folders: rows });
});

coreRouter.post('/folders', requireWorkspacePermission('links:write'), async (req: AuthRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const color = typeof req.body?.color === 'string' ? req.body.color.trim() : '#2878C8';
  if (!name || name.length > 60) {
    res.status(400).json({ error: 'Folder name (1-60 chars) required' });
    return;
  }
  const [folder] = await db
    .insert(linkFolders)
    .values({ workspaceId: req.workspaceContext!.workspaceId, name, color })
    .returning();
  res.status(201).json({ folder });
});

// Links CRUD
coreRouter.get('/links', requireWorkspacePermission('links:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const search = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  const archived = req.query['archived'] === 'true';

  const conditions = [
    eq(links.workspaceId, wsId),
    isNull(links.deletedAt),
    eq(links.isArchived, archived),
  ];

  if (search) {
    conditions.push(
      or(
        ilike(links.shortCode, `%${search}%`),
        ilike(links.title, `%${search}%`),
        ilike(links.destinationUrl, `%${search}%`),
      )!,
    );
  }

  const rows = await db
    .select()
    .from(links)
    .where(and(...conditions))
    .orderBy(desc(links.createdAt))
    .limit(100);

  const domains = await db.select().from(customDomains).where(eq(customDomains.workspaceId, wsId));
  const domainMap = new Map(domains.map((d) => [d.id, d.domain]));

  res.json({
    links: rows.map((l) => ({
      ...l,
      passwordHash: undefined,
      hasPassword: Boolean(l.passwordHash),
      customDomain: l.domainId ? domainMap.get(l.domainId) ?? null : null,
    })),
  });
});

coreRouter.post('/links', requireWorkspacePermission('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const schema = z.object({
    destinationUrl: z.string().min(1).max(2048),
    customAlias: z.string().optional(),
    title: z.string().max(180).optional(),
    description: z.string().max(500).optional(),
    redirectType: z.union([z.literal(301), z.literal(302)]).optional(),
    folderId: z.number().int().positive().nullable().optional(),
    domainId: z.number().int().positive().nullable().optional(),
    expiresAt: z.string().nullable().optional(),
    activatesAt: z.string().nullable().optional(),
    maxClicks: z.number().int().positive().nullable().optional(),
    password: z.string().max(100).optional(),
    utmSource: z.string().max(100).optional(),
    utmMedium: z.string().max(100).optional(),
    utmCampaign: z.string().max(100).optional(),
    utmTerm: z.string().max(100).optional(),
    utmContent: z.string().max(100).optional(),
    tags: z.array(z.string().max(40)).max(10).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid link input' });
    return;
  }

  const urlCheck = validateDestinationUrl(parsed.data.destinationUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.hostname) {
    res.status(400).json({ error: urlCheck.error ?? 'Invalid URL' });
    return;
  }

  if (await isHostnameBlocked(urlCheck.hostname)) {
    res.status(403).json({ error: 'This destination domain is blocked by safety policies.' });
    return;
  }

  const planCtx = await getWorkspacePlanLimits(wsId);
  if (planCtx.usage.monthlyLinks >= planCtx.plan.maxMonthlyLinks) {
    res.status(403).json({
      error: `Monthly link quota (${planCtx.plan.maxMonthlyLinks}) reached for ${planCtx.plan.nameEn} plan.`,
    });
    return;
  }

  let shortCode = generateShortCode(7);
  if (parsed.data.customAlias && parsed.data.customAlias.trim()) {
    const aliasCheck = sanitizeAlias(parsed.data.customAlias);
    if (!aliasCheck.valid) {
      res.status(400).json({ error: aliasCheck.error });
      return;
    }
    shortCode = aliasCheck.cleaned;
  }

  const existingCode = await db.select({ id: links.id }).from(links).where(eq(links.shortCode, shortCode)).limit(1);
  if (existingCode[0]) {
    res.status(409).json({ error: 'That short alias is already in use.' });
    return;
  }

  const finalDestination = appendUtmParameters(urlCheck.normalizedUrl, {
    source: parsed.data.utmSource,
    medium: parsed.data.utmMedium,
    campaign: parsed.data.utmCampaign,
    term: parsed.data.utmTerm,
    content: parsed.data.utmContent,
  });

  const [created] = await db
    .insert(links)
    .values({
      workspaceId: wsId,
      userId: req.authUser!.id,
      folderId: parsed.data.folderId ?? null,
      domainId: parsed.data.domainId ?? null,
      shortCode,
      destinationUrl: finalDestination,
      title: parsed.data.title?.trim() || urlCheck.hostname,
      description: parsed.data.description?.trim() || '',
      redirectType: parsed.data.redirectType ?? 302,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      activatesAt: parsed.data.activatesAt ? new Date(parsed.data.activatesAt) : null,
      maxClicks: parsed.data.maxClicks ?? null,
      passwordHash: parsed.data.password?.trim() ? hashPassword(parsed.data.password.trim()) : null,
      utmSource: parsed.data.utmSource ?? '',
      utmMedium: parsed.data.utmMedium ?? '',
      utmCampaign: parsed.data.utmCampaign ?? '',
      utmTerm: parsed.data.utmTerm ?? '',
      utmContent: parsed.data.utmContent ?? '',
      tags: parsed.data.tags ?? [],
    })
    .returning();

  await recordAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    workspaceId: wsId,
    action: 'link.create',
    targetType: 'link',
    targetId: created!.id,
    details: { shortCode },
    ip: req.ip,
  });

  res.status(201).json({ link: { ...created, passwordHash: undefined, hasPassword: Boolean(created!.passwordHash) } });
});

coreRouter.patch('/links/:id', requireWorkspacePermission('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const linkId = Number(req.params['id']);
  if (!Number.isFinite(linkId)) {
    res.status(400).json({ error: 'Invalid link ID' });
    return;
  }

  const [existing] = await db
    .select()
    .from(links)
    .where(and(eq(links.id, linkId), eq(links.workspaceId, wsId), isNull(links.deletedAt)))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: 'Link not found' });
    return;
  }

  const updates: Partial<typeof links.$inferInsert> = { updatedAt: new Date() };

  if (typeof req.body?.destinationUrl === 'string') {
    const check = validateDestinationUrl(req.body.destinationUrl);
    if (!check.valid || !check.normalizedUrl || !check.hostname) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (await isHostnameBlocked(check.hostname)) {
      res.status(403).json({ error: 'Destination domain is blocked.' });
      return;
    }
    updates.destinationUrl = check.normalizedUrl;
  }

  if (typeof req.body?.title === 'string') updates.title = req.body.title.trim().slice(0, 180);
  if (typeof req.body?.description === 'string') updates.description = req.body.description.trim().slice(0, 500);
  if (typeof req.body?.isActive === 'boolean') updates.isActive = req.body.isActive;
  if (typeof req.body?.isArchived === 'boolean') updates.isArchived = req.body.isArchived;
  if (req.body?.redirectType === 301 || req.body?.redirectType === 302) updates.redirectType = req.body.redirectType;
  if (req.body?.expiresAt !== undefined) updates.expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : null;
  if (req.body?.maxClicks !== undefined) updates.maxClicks = req.body.maxClicks ? Number(req.body.maxClicks) : null;
  if (Array.isArray(req.body?.tags)) updates.tags = req.body.tags.slice(0, 10).map(String);

  const [updated] = await db.update(links).set(updates).where(eq(links.id, linkId)).returning();
  res.json({ link: { ...updated, passwordHash: undefined, hasPassword: Boolean(updated!.passwordHash) } });
});

coreRouter.delete('/links/:id', requireWorkspacePermission('links:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const linkId = Number(req.params['id']);
  if (!Number.isFinite(linkId)) {
    res.status(400).json({ error: 'Invalid link ID' });
    return;
  }

  const [updated] = await db
    .update(links)
    .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
    .where(and(eq(links.id, linkId), eq(links.workspaceId, wsId)))
    .returning();

  if (!updated) {
    res.status(404).json({ error: 'Link not found' });
    return;
  }

  res.json({ ok: true });
});

// QR Studio
coreRouter.get('/qr', requireWorkspacePermission('qr:read'), async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(qrCodes)
    .where(eq(qrCodes.workspaceId, req.workspaceContext!.workspaceId))
    .orderBy(desc(qrCodes.createdAt))
    .limit(100);
  res.json({ qrCodes: rows });
});

coreRouter.post('/qr', requireWorkspacePermission('qr:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const schema = z.object({
    title: z.string().min(1).max(120),
    qrType: z.enum(['url', 'whatsapp', 'phone', 'email', 'text', 'vcard', 'social', 'location', 'shortlink']),
    mode: z.enum(['static', 'dynamic']).default('static'),
    payload: z.string().min(1).max(2048),
    foregroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#17364A'),
    backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#FFFFFF'),
    errorCorrection: z.enum(['L', 'M', 'Q', 'H']).default('M'),
    size: z.number().int().min(160).max(1024).default(320),
    margin: z.number().int().min(0).max(8).default(2),
    frameLabel: z.string().max(40).default(''),
    logoDataUrl: z.string().max(60000).default(''),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid QR configuration' });
    return;
  }

  let linkedId: number | null = null;
  let effectiveQrPayload = parsed.data.payload;

  // Validate URL destinations to block unsafe schemes/SSRF targets
  if (parsed.data.qrType === 'url' || parsed.data.qrType === 'shortlink' || parsed.data.qrType === 'social') {
    const check = validateDestinationUrl(parsed.data.payload);
    if (!check.valid || !check.normalizedUrl || !check.hostname) {
      res.status(400).json({ error: check.error ?? 'Invalid QR destination URL' });
      return;
    }
    if (await isHostnameBlocked(check.hostname)) {
      res.status(403).json({ error: 'Destination domain is blocked' });
      return;
    }
    effectiveQrPayload = check.normalizedUrl;
  }

  if (parsed.data.mode === 'dynamic') {
    const planCtx = await getWorkspacePlanLimits(wsId);
    const [existingDynamic] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(qrCodes)
      .where(and(eq(qrCodes.workspaceId, wsId), eq(qrCodes.mode, 'dynamic')));

    if ((existingDynamic?.count ?? 0) >= planCtx.plan.maxDynamicQr) {
      res.status(403).json({ error: `Dynamic QR limit (${planCtx.plan.maxDynamicQr}) reached for your plan.` });
      return;
    }

    // Create backing dynamic short link for editable destination + scan tracking
    const shortCode = `qr${generateShortCode(6)}`;
    const destForLink =
      parsed.data.qrType === 'whatsapp'
        ? `https://wa.me/${parsed.data.payload.replace(/[^\d]/g, '')}`
        : effectiveQrPayload;

    const urlCheck = validateDestinationUrl(destForLink);
    if (urlCheck.valid && urlCheck.normalizedUrl) {
      const [createdLink] = await db
        .insert(links)
        .values({
          workspaceId: wsId,
          userId: req.authUser!.id,
          shortCode,
          destinationUrl: urlCheck.normalizedUrl,
          title: `QR · ${parsed.data.title}`,
          redirectType: 302,
        })
        .returning();
      linkedId = createdLink!.id;
      const origin = `${req.protocol}://${req.get('host')}`;
      effectiveQrPayload = `${origin}/r/${shortCode}?qr=1`;
    }
  }

  const [createdQr] = await db
    .insert(qrCodes)
    .values({
      workspaceId: wsId,
      userId: req.authUser!.id,
      linkId: linkedId,
      title: parsed.data.title,
      qrType: parsed.data.qrType,
      mode: linkedId ? 'dynamic' : 'static',
      payload: effectiveQrPayload,
      foregroundColor: parsed.data.foregroundColor,
      backgroundColor: parsed.data.backgroundColor,
      errorCorrection: parsed.data.errorCorrection,
      size: parsed.data.size,
      margin: parsed.data.margin,
      frameLabel: parsed.data.frameLabel,
      logoDataUrl: parsed.data.logoDataUrl,
    })
    .returning();

  const svg = await QRCode.toString(createdQr!.payload, {
    type: 'svg',
    errorCorrectionLevel: parsed.data.errorCorrection,
    margin: parsed.data.margin,
    width: parsed.data.size,
    color: {
      dark: parsed.data.foregroundColor,
      light: parsed.data.backgroundColor,
    },
  });

  res.status(201).json({ qrCode: createdQr, svg });
});

coreRouter.patch('/qr/:id', requireWorkspacePermission('qr:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const qrId = Number(req.params['id']);
  if (!Number.isFinite(qrId)) {
    res.status(400).json({ error: 'Invalid QR ID' });
    return;
  }

  const [existing] = await db
    .select()
    .from(qrCodes)
    .where(and(eq(qrCodes.id, qrId), eq(qrCodes.workspaceId, wsId)))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: 'QR code not found' });
    return;
  }

  // Only dynamic QR codes can update their target destination
  if (typeof req.body?.destinationUrl === 'string') {
    if (existing.mode !== 'dynamic' || !existing.linkId) {
      res.status(400).json({ error: 'Static QR codes cannot change destination after creation.' });
      return;
    }
    const check = validateDestinationUrl(req.body.destinationUrl);
    if (!check.valid || !check.normalizedUrl || !check.hostname) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (await isHostnameBlocked(check.hostname)) {
      res.status(403).json({ error: 'Destination domain is blocked.' });
      return;
    }
    await db
      .update(links)
      .set({ destinationUrl: check.normalizedUrl, updatedAt: new Date() })
      .where(eq(links.id, existing.linkId));
  }

  const [updated] = await db
    .update(qrCodes)
    .set({
      title: typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title,
      frameLabel: typeof req.body?.frameLabel === 'string' ? req.body.frameLabel.trim() : existing.frameLabel,
      updatedAt: new Date(),
    })
    .where(eq(qrCodes.id, qrId))
    .returning();

  res.json({ qrCode: updated });
});

coreRouter.post('/qr/:id/download', requireWorkspacePermission('qr:read'), async (req: AuthRequest, res) => {
  const qrId = Number(req.params['id']);
  if (!Number.isFinite(qrId)) {
    res.status(400).json({ error: 'Invalid QR ID' });
    return;
  }
  await db
    .update(qrCodes)
    .set({ downloadCount: sql`${qrCodes.downloadCount} + 1` })
    .where(and(eq(qrCodes.id, qrId), eq(qrCodes.workspaceId, req.workspaceContext!.workspaceId)));
  res.json({ ok: true });
});

coreRouter.delete('/qr/:id', requireWorkspacePermission('qr:write'), async (req: AuthRequest, res) => {
  const qrId = Number(req.params['id']);
  if (!Number.isFinite(qrId)) {
    res.status(400).json({ error: 'Invalid QR ID' });
    return;
  }
  await db
    .delete(qrCodes)
    .where(and(eq(qrCodes.id, qrId), eq(qrCodes.workspaceId, req.workspaceContext!.workspaceId)));
  res.json({ ok: true });
});

// Analytics Engine
coreRouter.get('/analytics', requireWorkspacePermission('analytics:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const days = Math.min(365, Math.max(1, Number(req.query['days']) || 30));
  const linkIdFilter = req.query['linkId'] ? Number(req.query['linkId']) : null;
  const excludeBots = req.query['excludeBots'] !== 'false';

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const prevSince = new Date(Date.now() - days * 2 * 24 * 60 * 60 * 1000);

  const baseConds = [eq(linkClicks.workspaceId, wsId), gte(linkClicks.clickedAt, since)];
  if (linkIdFilter && Number.isFinite(linkIdFilter)) baseConds.push(eq(linkClicks.linkId, linkIdFilter));
  if (excludeBots) baseConds.push(eq(linkClicks.isBot, false));

  const [totals] = await db
    .select({
      totalClicks: sql<number>`count(*)::int`,
      uniqueVisitors: sql<number>`count(distinct ${linkClicks.visitorHash})::int`,
    })
    .from(linkClicks)
    .where(and(...baseConds));

  const [prevTotals] = await db
    .select({
      totalClicks: sql<number>`count(*)::int`,
    })
    .from(linkClicks)
    .where(
      and(
        eq(linkClicks.workspaceId, wsId),
        gte(linkClicks.clickedAt, prevSince),
        sql`${linkClicks.clickedAt} < ${since}`,
        ...(excludeBots ? [eq(linkClicks.isBot, false)] : []),
      ),
    );

  const byDay = await db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${linkClicks.clickedAt}), 'YYYY-MM-DD')`,
      clicks: sql<number>`count(*)::int`,
      uniqueVisitors: sql<number>`count(distinct ${linkClicks.visitorHash})::int`,
    })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(sql`date_trunc('day', ${linkClicks.clickedAt})`)
    .orderBy(sql`date_trunc('day', ${linkClicks.clickedAt})`);

  const byReferrer = await db
    .select({ label: linkClicks.referrer, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(linkClicks.referrer)
    .orderBy(desc(sql`count(*)`))
    .limit(10);

  const byDevice = await db
    .select({ label: linkClicks.deviceCategory, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(linkClicks.deviceCategory)
    .orderBy(desc(sql`count(*)`));

  const byOs = await db
    .select({ label: linkClicks.os, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(linkClicks.os)
    .orderBy(desc(sql`count(*)`));

  const byBrowser = await db
    .select({ label: linkClicks.browser, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(linkClicks.browser)
    .orderBy(desc(sql`count(*)`));

  const byCountry = await db
    .select({ label: linkClicks.country, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds))
    .groupBy(linkClicks.country)
    .orderBy(desc(sql`count(*)`))
    .limit(10);

  const byCampaign = await db
    .select({ label: linkClicks.utmCampaign, count: sql<number>`count(*)::int` })
    .from(linkClicks)
    .where(and(...baseConds, sql`${linkClicks.utmCampaign} <> ''`))
    .groupBy(linkClicks.utmCampaign)
    .orderBy(desc(sql`count(*)`))
    .limit(10);

  res.json({
    summary: {
      totalClicks: totals?.totalClicks ?? 0,
      uniqueVisitors: totals?.uniqueVisitors ?? 0,
      previousPeriodClicks: prevTotals?.totalClicks ?? 0,
    },
    byDay,
    byReferrer,
    byDevice,
    byOs,
    byBrowser,
    byCountry,
    byCampaign,
  });
});

coreRouter.get('/analytics/export.csv', requireWorkspacePermission('analytics:export'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const rows = await db
    .select({
      clickedAt: linkClicks.clickedAt,
      shortCode: links.shortCode,
      title: links.title,
      referrer: linkClicks.referrer,
      device: linkClicks.deviceCategory,
      os: linkClicks.os,
      browser: linkClicks.browser,
      country: linkClicks.country,
      campaign: linkClicks.utmCampaign,
      isBot: linkClicks.isBot,
    })
    .from(linkClicks)
    .innerJoin(links, eq(linkClicks.linkId, links.id))
    .where(eq(linkClicks.workspaceId, wsId))
    .orderBy(desc(linkClicks.clickedAt))
    .limit(2000);

  const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Timestamp', 'ShortCode', 'Title', 'Referrer', 'Device', 'OS', 'Browser', 'Region', 'Campaign', 'IsBot'].join(',');
  const lines = rows.map((r) =>
    [r.clickedAt.toISOString(), r.shortCode, r.title, r.referrer, r.device, r.os, r.browser, r.country, r.campaign, r.isBot]
      .map(escapeCsv)
      .join(','),
  );

  // Add UTF-8 BOM for clean Arabic Excel compatibility
  const csvContent = `\uFEFF${header}\n${lines.join('\n')}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="wasla-analytics.csv"');
  res.send(csvContent);
});

// Bio Pages Builder
coreRouter.get('/bio-pages', requireWorkspacePermission('bio:read'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const pages = await db
    .select()
    .from(bioPages)
    .where(eq(bioPages.workspaceId, wsId))
    .orderBy(desc(bioPages.createdAt));

  const enriched = await Promise.all(
    pages.map(async (page) => {
      const items = await db
        .select()
        .from(bioPageItems)
        .where(eq(bioPageItems.bioPageId, page.id))
        .orderBy(bioPageItems.sortOrder, bioPageItems.id);
      return { ...page, items };
    }),
  );

  res.json({ bioPages: enriched });
});

coreRouter.post('/bio-pages', requireWorkspacePermission('bio:write'), async (req: AuthRequest, res) => {
  const wsId = req.workspaceContext!.workspaceId;
  const schema = z.object({
    slug: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/),
    displayName: z.string().min(1).max(120),
    displayNameAr: z.string().max(120).optional(),
    bio: z.string().max(400).optional(),
    bioAr: z.string().max(400).optional(),
    theme: z.enum(['navy-clean', 'sky-light', 'midnight', 'sand']).default('navy-clean'),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2878C8'),
    buttonStyle: z.enum(['rounded', 'square', 'soft']).default('rounded'),
    defaultLanguage: z.enum(['ar', 'en']).default('ar'),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bio page fields' });
    return;
  }

  const planCtx = await getWorkspacePlanLimits(wsId);
  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(bioPages)
    .where(eq(bioPages.workspaceId, wsId));

  if ((countRow?.count ?? 0) >= planCtx.plan.maxBioPages) {
    res.status(403).json({ error: `Bio page limit (${planCtx.plan.maxBioPages}) reached on your plan.` });
    return;
  }

  const slug = parsed.data.slug.toLowerCase();
  const [existing] = await db.select({ id: bioPages.id }).from(bioPages).where(eq(bioPages.slug, slug)).limit(1);
  if (existing) {
    res.status(409).json({ error: 'This Bio URL slug is already taken.' });
    return;
  }

  const [created] = await db
    .insert(bioPages)
    .values({
      workspaceId: wsId,
      userId: req.authUser!.id,
      slug,
      displayName: parsed.data.displayName,
      displayNameAr: parsed.data.displayNameAr ?? parsed.data.displayName,
      bio: parsed.data.bio ?? '',
      bioAr: parsed.data.bioAr ?? '',
      theme: parsed.data.theme,
      accentColor: parsed.data.accentColor,
      buttonStyle: parsed.data.buttonStyle,
      defaultLanguage: parsed.data.defaultLanguage,
      seoTitle: `${parsed.data.displayName} | WASLA`,
      seoDescription: parsed.data.bio ?? '',
      showBranding: !planCtx.plan.customBranding,
    })
    .returning();

  res.status(201).json({ bioPage: { ...created, items: [] } });
});

coreRouter.patch('/bio-pages/:id', requireWorkspacePermission('bio:write'), async (req: AuthRequest, res) => {
  const pageId = Number(req.params['id']);
  const wsId = req.workspaceContext!.workspaceId;
  if (!Number.isFinite(pageId)) {
    res.status(400).json({ error: 'Invalid Bio Page ID' });
    return;
  }

  const allowed: Partial<typeof bioPages.$inferInsert> = { updatedAt: new Date() };
  if (typeof req.body?.displayName === 'string') allowed.displayName = req.body.displayName.slice(0, 120);
  if (typeof req.body?.displayNameAr === 'string') allowed.displayNameAr = req.body.displayNameAr.slice(0, 120);
  if (typeof req.body?.bio === 'string') allowed.bio = req.body.bio.slice(0, 400);
  if (typeof req.body?.bioAr === 'string') allowed.bioAr = req.body.bioAr.slice(0, 400);
  if (typeof req.body?.theme === 'string') allowed.theme = req.body.theme;
  if (typeof req.body?.accentColor === 'string') allowed.accentColor = req.body.accentColor;
  if (typeof req.body?.buttonStyle === 'string') allowed.buttonStyle = req.body.buttonStyle;
  if (typeof req.body?.isPublished === 'boolean') allowed.isPublished = req.body.isPublished;
  if (typeof req.body?.seoTitle === 'string') allowed.seoTitle = req.body.seoTitle.slice(0, 160);
  if (typeof req.body?.seoDescription === 'string') allowed.seoDescription = req.body.seoDescription.slice(0, 300);

  const [updated] = await db
    .update(bioPages)
    .set(allowed)
    .where(and(eq(bioPages.id, pageId), eq(bioPages.workspaceId, wsId)))
    .returning();

  if (!updated) {
    res.status(404).json({ error: 'Bio page not found' });
    return;
  }

  res.json({ bioPage: updated });
});

coreRouter.post('/bio-pages/:id/items', requireWorkspacePermission('bio:write'), async (req: AuthRequest, res) => {
  const pageId = Number(req.params['id']);
  const wsId = req.workspaceContext!.workspaceId;
  if (!Number.isFinite(pageId)) {
    res.status(400).json({ error: 'Invalid page ID' });
    return;
  }

  const [page] = await db
    .select()
    .from(bioPages)
    .where(and(eq(bioPages.id, pageId), eq(bioPages.workspaceId, wsId)))
    .limit(1);

  if (!page) {
    res.status(404).json({ error: 'Bio page not found' });
    return;
  }

  const schema = z.object({
    itemType: z.enum(['link', 'whatsapp', 'phone', 'social', 'product']).default('link'),
    labelEn: z.string().min(1).max(120),
    labelAr: z.string().max(120).optional(),
    url: z.string().min(1).max(2048),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid item input' });
    return;
  }

  const urlCheck = validateBioActionUrl(parsed.data.url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    res.status(400).json({ error: urlCheck.error ?? 'Invalid URL' });
    return;
  }

  const [item] = await db
    .insert(bioPageItems)
    .values({
      bioPageId: page.id,
      itemType: parsed.data.itemType,
      labelEn: parsed.data.labelEn,
      labelAr: parsed.data.labelAr ?? parsed.data.labelEn,
      url: urlCheck.normalizedUrl,
    })
    .returning();

  res.status(201).json({ item });
});

coreRouter.patch('/bio-pages/:id/items/:itemId', requireWorkspacePermission('bio:write'), async (req: AuthRequest, res) => {
  const pageId = Number(req.params['id']);
  const itemId = Number(req.params['itemId']);
  const wsId = req.workspaceContext!.workspaceId;

  const [page] = await db
    .select()
    .from(bioPages)
    .where(and(eq(bioPages.id, pageId), eq(bioPages.workspaceId, wsId)))
    .limit(1);
  if (!page) {
    res.status(404).json({ error: 'Bio page not found' });
    return;
  }

  const [updated] = await db
    .update(bioPageItems)
    .set({
      isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
      labelEn: typeof req.body?.labelEn === 'string' ? req.body.labelEn : undefined,
      labelAr: typeof req.body?.labelAr === 'string' ? req.body.labelAr : undefined,
    })
    .where(and(eq(bioPageItems.id, itemId), eq(bioPageItems.bioPageId, pageId)))
    .returning();

  res.json({ item: updated });
});

coreRouter.delete('/bio-pages/:id/items/:itemId', requireWorkspacePermission('bio:write'), async (req: AuthRequest, res) => {
  const pageId = Number(req.params['id']);
  const itemId = Number(req.params['itemId']);
  const wsId = req.workspaceContext!.workspaceId;

  const [page] = await db
    .select()
    .from(bioPages)
    .where(and(eq(bioPages.id, pageId), eq(bioPages.workspaceId, wsId)))
    .limit(1);
  if (!page) {
    res.status(404).json({ error: 'Bio page not found' });
    return;
  }

  await db.delete(bioPageItems).where(and(eq(bioPageItems.id, itemId), eq(bioPageItems.bioPageId, pageId)));
  res.json({ ok: true });
});
