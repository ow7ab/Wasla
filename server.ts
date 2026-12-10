import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import { linkClicks, links, qrCodes, qrScans } from './src/db/schema.ts';
import {
  computeVisitorHash,
  parseUserAgent,
  validateDestinationUrl,
  verifyPassword,
} from './src/lib/security.ts';
import { isHostnameBlocked } from './src/server/helpers.ts';
import { authRouter } from './src/server/routes-auth.ts';
import { coreRouter, publicRouter } from './src/server/routes-core.ts';
import { businessRouter, devApiRouter } from './src/server/routes-business.ts';
import { adminRouter } from './src/server/routes-admin.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['PORT']) || 3000;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function recordRedirectClick(params: {
  link: typeof links.$inferSelect;
  userAgent: string;
  referer: string;
  ip: string;
  countryHeader: string;
  isQrScan: boolean;
}) {
  try {
    const parsedUa = parseUserAgent(params.userAgent);
    const today = new Date().toISOString().slice(0, 10);
    const visitorHash = computeVisitorHash(params.ip, params.userAgent, today);

    let refHost = 'Direct';
    if (params.referer) {
      try {
        refHost = new URL(params.referer).hostname;
      } catch {
        refHost = 'Direct';
      }
    }

    const dayStart = new Date(`${today}T00:00:00.000Z`);
    const existingVisitor = await db
      .select({ id: linkClicks.id })
      .from(linkClicks)
      .where(
        and(
          eq(linkClicks.linkId, params.link.id),
          eq(linkClicks.visitorHash, visitorHash),
          gte(linkClicks.clickedAt, dayStart),
        ),
      )
      .limit(1);

    const isUniqueToday = existingVisitor.length === 0;

    await db.insert(linkClicks).values({
      linkId: params.link.id,
      workspaceId: params.link.workspaceId,
      referrer: refHost,
      deviceCategory: parsedUa.deviceCategory,
      os: parsedUa.os,
      browser: parsedUa.browser,
      country: params.countryHeader || 'Unknown',
      isBot: parsedUa.isBot,
      visitorHash,
      utmSource: params.link.utmSource,
      utmCampaign: params.link.utmCampaign,
    });

    await db
      .update(links)
      .set({
        clickCount: sql`${links.clickCount} + 1`,
        uniqueClickCount: isUniqueToday
          ? sql`${links.uniqueClickCount} + 1`
          : links.uniqueClickCount,
      })
      .where(eq(links.id, params.link.id));

    if (params.isQrScan) {
      const [qr] = await db
        .select()
        .from(qrCodes)
        .where(eq(qrCodes.linkId, params.link.id))
        .limit(1);

      if (qr) {
        await db.insert(qrScans).values({
          qrCodeId: qr.id,
          workspaceId: qr.workspaceId,
          deviceCategory: parsedUa.deviceCategory,
          os: parsedUa.os,
          browser: parsedUa.browser,
          country: params.countryHeader || 'Unknown',
          isBot: parsedUa.isBot,
        });
        await db
          .update(qrCodes)
          .set({ scanCount: sql`${qrCodes.scanCount} + 1` })
          .where(eq(qrCodes.id, qr.id));
      }
    }
  } catch (err) {
    console.error('Click analytics recording failed:', err);
  }
}

function renderPasswordGateHtml(shortCode: string, hasError: boolean): string {
  const safeCode = escapeHtml(shortCode);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>WASLA | وصلة — Protected Link</title>
<style>
  body { font-family: system-ui, sans-serif; background: #F6F8FB; color: #172B3A; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; max-width: 400px; width: 100%; padding: 28px; box-shadow: 0 8px 24px rgba(23,54,74,0.06); }
  h1 { font-size: 1.2rem; margin: 0 0 8px; color: #17364A; }
  p { font-size: 0.9rem; color: #718096; margin: 0 0 18px; }
  input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 0.95rem; margin-bottom: 12px; }
  button { width: 100%; background: #2878C8; color: #fff; border: 0; border-radius: 8px; padding: 11px; font-weight: 600; cursor: pointer; }
  .err { color: #D94B55; font-size: 0.85rem; margin-bottom: 10px; }
</style>
</head>
<body>
  <div class="card">
    <h1>وصلة | WASLA</h1>
    <p>هذا الرابط محمي بكلمة مرور. أدخل كلمة المرور للمتابعة. / This link is password protected.</p>
    ${hasError ? '<div class="err">كلمة المرور غير صحيحة / Incorrect password</div>' : ''}
    <form method="POST" action="/r/${safeCode}/unlock">
      <input type="password" name="password" placeholder="Password / كلمة المرور" required autofocus />
      <button type="submit">متابعة / Continue</button>
    </form>
  </div>
</body>
</html>`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible for AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'wasla', timestamp: new Date().toISOString() });
  });

  // Versioned API Routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1/dev', devApiRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1', coreRouter);
  app.use('/api/v1', businessRouter);

  // Redirect Engine (/r/:code)
  app.get('/r/:code', async (req, res) => {
    const code = String(req.params['code'] || '').trim();
    if (!code) {
      res.status(404).send('Link not found');
      return;
    }

    try {
      const [link] = await db
        .select()
        .from(links)
        .where(and(eq(links.shortCode, code), isNull(links.deletedAt)))
        .limit(1);

      if (!link || !link.isActive || link.isArchived) {
        res.status(404).send('Link unavailable or deactivated');
        return;
      }

      const now = new Date();
      if (link.activatesAt && link.activatesAt > now) {
        res.status(403).send('This link is scheduled and not active yet.');
        return;
      }
      if (link.expiresAt && link.expiresAt < now) {
        res.status(410).send('This link has expired.');
        return;
      }
      if (link.maxClicks && link.clickCount >= link.maxClicks) {
        res.status(410).send('Maximum click limit reached for this link.');
        return;
      }

      const urlCheck = validateDestinationUrl(link.destinationUrl);
      if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.hostname) {
        res.status(400).send('Blocked invalid destination');
        return;
      }
      if (await isHostnameBlocked(urlCheck.hostname)) {
        res.status(403).send('Destination blocked by platform safety policy');
        return;
      }

      if (link.passwordHash) {
        res.status(200).send(renderPasswordGateHtml(code, false));
        return;
      }

      const countryHeader =
        (req.headers['cf-ipcountry'] as string) ||
        (req.headers['x-appengine-country'] as string) ||
        'Unknown';

      await recordRedirectClick({
        link,
        userAgent: req.headers['user-agent'] || '',
        referer: req.headers.referer || '',
        ip: req.ip || '',
        countryHeader,
        isQrScan: req.query['qr'] === '1',
      });

      const status = link.redirectType === 301 ? 301 : 302;
      res.redirect(status, urlCheck.normalizedUrl);
    } catch (error) {
      console.error('Redirect error:', error);
      res.status(500).send('Redirect processing error');
    }
  });

  app.post('/r/:code/unlock', async (req, res) => {
    const code = String(req.params['code'] || '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const [link] = await db
      .select()
      .from(links)
      .where(and(eq(links.shortCode, code), isNull(links.deletedAt)))
      .limit(1);

    if (!link || !link.isActive || !link.passwordHash) {
      res.status(404).send('Link not found');
      return;
    }

    if (!verifyPassword(password, link.passwordHash)) {
      res.status(401).send(renderPasswordGateHtml(code, true));
      return;
    }

    const urlCheck = validateDestinationUrl(link.destinationUrl);
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      res.status(400).send('Invalid destination');
      return;
    }

    await recordRedirectClick({
      link,
      userAgent: req.headers['user-agent'] || '',
      referer: req.headers.referer || '',
      ip: req.ip || '',
      countryHeader: (req.headers['cf-ipcountry'] as string) || 'Unknown',
      isQrScan: false,
    });

    res.redirect(link.redirectType === 301 ? 301 : 302, urlCheck.normalizedUrl);
  });

  // Frontend Vite / Static Serving
  if (process.env['NODE_ENV'] === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WASLA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WASLA server:', err);
  process.exit(1);
});
