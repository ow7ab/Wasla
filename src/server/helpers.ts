import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  blockedDomains,
  links,
  notifications,
  platformSettings,
  subscriptionPlans,
  subscriptions,
} from '../db/schema.ts';
import { computeAuditIntegrityHash, extractPrivacyIpPrefix } from '../lib/security.ts';

export async function recordAuditLog(params: {
  actorUserId?: number | null;
  actorEmail: string;
  workspaceId?: number | null;
  action: string;
  targetType: string;
  targetId?: string | number;
  details?: Record<string, unknown>;
  ip?: string;
}): Promise<void> {
  try {
    const now = new Date();
    const targetIdStr = params.targetId !== undefined ? String(params.targetId) : '';
    const integrityHash = computeAuditIntegrityHash({
      actorEmail: params.actorEmail,
      action: params.action,
      targetType: params.targetType,
      targetId: targetIdStr,
      timestampIso: now.toISOString(),
    });

    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail,
      workspaceId: params.workspaceId ?? null,
      action: params.action,
      targetType: params.targetType,
      targetId: targetIdStr,
      details: params.details ?? {},
      ipPrefix: extractPrivacyIpPrefix(params.ip ?? ''),
      integrityHash,
      createdAt: now,
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}

export async function createNotification(params: {
  userId: number;
  workspaceId?: number | null;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  category?: string;
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      workspaceId: params.workspaceId ?? null,
      titleEn: params.titleEn,
      titleAr: params.titleAr,
      bodyEn: params.bodyEn,
      bodyAr: params.bodyAr,
      category: params.category ?? 'system',
    });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}

export async function isHostnameBlocked(hostname: string): Promise<boolean> {
  const clean = hostname.toLowerCase();
  const rows = await db.select().from(blockedDomains);
  return rows.some((row) => clean === row.domain.toLowerCase() || clean.endsWith(`.${row.domain.toLowerCase()}`));
}

export async function getWorkspacePlanLimits(workspaceId: number) {
  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, workspaceId))
    .orderBy(desc(subscriptions.id))
    .limit(1);

  const planSlug = sub && (sub.status === 'active' || sub.status === 'trialing') ? sub.planSlug : 'free';
  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.slug, planSlug))
    .limit(1);

  const [freePlan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.slug, 'free'))
    .limit(1);

  const activePlan = plan ?? freePlan ?? {
    slug: 'free',
    nameEn: 'Free',
    nameAr: 'المجانية',
    maxMonthlyLinks: 25,
    maxDynamicQr: 3,
    maxBioPages: 1,
    maxCustomDomains: 0,
    maxTeamMembers: 1,
    apiAccess: false,
    advancedAnalytics: false,
    customBranding: false,
  };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [monthlyLinksCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(links)
    .where(
      and(
        eq(links.workspaceId, workspaceId),
        isNull(links.deletedAt),
        gte(links.createdAt, monthStart),
      ),
    );

  return {
    plan: activePlan,
    subscription: sub ?? null,
    usage: {
      monthlyLinks: monthlyLinksCount?.count ?? 0,
    },
  };
}

export async function getPlatformSetting<T = Record<string, unknown>>(key: string): Promise<T | null> {
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, key))
    .limit(1);
  return (row?.value as T) ?? null;
}

// Payment Provider Adapter Architecture
export interface PaymentInitRequest {
  workspaceId: number;
  invoiceId: number;
  amount: number;
  currency: string;
  referenceCode?: string;
  proofNote?: string;
}

export interface PaymentInitResponse {
  status: 'pending_review' | 'requires_merchant_configuration';
  provider: string;
  message: string;
}

export interface PaymentGatewayAdapter {
  readonly id: string;
  readonly displayNameEn: string;
  readonly displayNameAr: string;
  readonly isLiveConfigured: boolean;
  initiatePayment(req: PaymentInitRequest): Promise<PaymentInitResponse>;
}

export class ManualBankTransferAdapter implements PaymentGatewayAdapter {
  readonly id = 'manual_bank_transfer';
  readonly displayNameEn = 'Manual Bank Transfer / Bankak Reference Review';
  readonly displayNameAr = 'تحويل بنكي يدوي / مراجعة مرجع بنكك أو فوري';
  readonly isLiveConfigured = true;

  async initiatePayment(_req: PaymentInitRequest): Promise<PaymentInitResponse> {
    return {
      status: 'pending_review',
      provider: this.id,
      message: 'Submitted for administrator verification.',
    };
  }
}

export class SudanGatewayAdapterPending implements PaymentGatewayAdapter {
  readonly id = 'sudan_epay_gateway';
  readonly displayNameEn = 'Automated Sudanese E-Payment Gateway (Pending Merchant Credentials)';
  readonly displayNameAr = 'بوابة الدفع الإلكتروني السودانية الآلية (بانتظار اعتماد التاجر)';
  readonly isLiveConfigured = Boolean(process.env['SUDAN_EPAY_MERCHANT_ID'] && process.env['SUDAN_EPAY_API_SECRET']);

  async initiatePayment(_req: PaymentInitRequest): Promise<PaymentInitResponse> {
    return {
      status: 'requires_merchant_configuration',
      provider: this.id,
      message:
        'Live gateway requires verified SUDAN_EPAY_MERCHANT_ID and SUDAN_EPAY_API_SECRET environment variables. Use manual transfer verification in the meantime.',
    };
  }
}

export const PAYMENT_ADAPTERS: PaymentGatewayAdapter[] = [
  new ManualBankTransferAdapter(),
  new SudanGatewayAdapterPending(),
];

export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'WASLA (وصلة) Developer API',
      version: '1.0.0',
      description: 'Versioned REST API for managing smart links, dynamic QR codes, and real-time analytics.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key',
          description: 'Workspace API key generated inside WASLA Developer API settings.',
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/dev/links': {
        get: {
          summary: 'List workspace links',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Paginated links list' } },
        },
        post: {
          summary: 'Create a short link',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['destinationUrl'],
                  properties: {
                    destinationUrl: { type: 'string', format: 'uri' },
                    customAlias: { type: 'string' },
                    title: { type: 'string' },
                    redirectType: { type: 'integer', enum: [301, 302] },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Created short link' } },
        },
      },
      '/dev/links/{id}': {
        patch: {
          summary: 'Update a short link',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Updated link' } },
        },
        delete: {
          summary: 'Soft-delete a short link',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Deleted link' } },
        },
      },
      '/dev/analytics': {
        get: {
          summary: 'Retrieve workspace click & QR analytics summary',
          parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }],
          responses: { '200': { description: 'Analytics breakdown' } },
        },
      },
      '/dev/qr': {
        post: {
          summary: 'Generate and store a QR code',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title', 'payload'],
                  properties: {
                    title: { type: 'string' },
                    payload: { type: 'string' },
                    qrType: { type: 'string', default: 'url' },
                    foregroundColor: { type: 'string', default: '#17364A' },
                    backgroundColor: { type: 'string', default: '#FFFFFF' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'QR code created with SVG output' } },
        },
      },
    },
  };
}
