import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  blockedDomains,
  permissions,
  platformSettings,
  rolePermissions,
  roles,
  subscriptionPlans,
  users,
} from './schema.ts';

let seededOnce = false;

export async function ensureSeeded(): Promise<void> {
  if (seededOnce) return;

  try {
    // 1. Seed Roles
    const defaultRoles = [
      { slug: 'owner', nameEn: 'Workspace Owner', nameAr: 'مالك مساحة العمل', description: 'Full billing, team, domain, and asset control' },
      { slug: 'admin', nameEn: 'Administrator', nameAr: 'مدير', description: 'Manage links, QR codes, bio pages, domains, and members' },
      { slug: 'editor', nameEn: 'Editor', nameAr: 'محرر', description: 'Create and edit links, QR codes, and bio pages' },
      { slug: 'analyst', nameEn: 'Analyst', nameAr: 'محلل بيانات', description: 'View and export analytics reports' },
      { slug: 'viewer', nameEn: 'Viewer', nameAr: 'مشاهد', description: 'Read-only access to workspace resources' },
    ];

    for (const r of defaultRoles) {
      await db
        .insert(roles)
        .values(r)
        .onConflictDoUpdate({
          target: roles.slug,
          set: { nameEn: r.nameEn, nameAr: r.nameAr, description: r.description },
        });
    }

    // 2. Seed Permissions
    const permCodes = [
      'links:read',
      'links:write',
      'qr:read',
      'qr:write',
      'bio:read',
      'bio:write',
      'analytics:read',
      'analytics:export',
      'domains:manage',
      'team:manage',
      'api:manage',
      'billing:manage',
    ];

    for (const code of permCodes) {
      await db
        .insert(permissions)
        .values({ code, description: code })
        .onConflictDoNothing();
    }

    const allRoles = await db.select().from(roles);
    const allPerms = await db.select().from(permissions);
    const roleMap = new Map(allRoles.map((r) => [r.slug, r.id]));
    const permMap = new Map(allPerms.map((p) => [p.code, p.id]));

    const matrix: Record<string, string[]> = {
      owner: permCodes,
      admin: permCodes.filter((c) => c !== 'billing:manage'),
      editor: ['links:read', 'links:write', 'qr:read', 'qr:write', 'bio:read', 'bio:write', 'analytics:read'],
      analyst: ['links:read', 'qr:read', 'bio:read', 'analytics:read', 'analytics:export'],
      viewer: ['links:read', 'qr:read', 'bio:read', 'analytics:read'],
    };

    for (const [rSlug, codes] of Object.entries(matrix)) {
      const rId = roleMap.get(rSlug);
      if (!rId) continue;
      for (const c of codes) {
        const pId = permMap.get(c);
        if (!pId) continue;
        await db
          .insert(rolePermissions)
          .values({ roleId: rId, permissionId: pId })
          .onConflictDoNothing();
      }
    }

    // 3. Seed Configurable Subscription Plans (Sudanese SDG + International USD)
    const existingPlans = await db.select({ count: sql<number>`count(*)::int` }).from(subscriptionPlans);
    if ((existingPlans[0]?.count ?? 0) === 0) {
      await db.insert(subscriptionPlans).values([
        {
          slug: 'free',
          nameEn: 'Free',
          nameAr: 'المجانية',
          descriptionEn: 'For individuals and creators getting started with smart links.',
          descriptionAr: 'للأفراد وصنّاع المحتوى للبدء في إدارة الروابط الذكية.',
          priceMonthlySdg: 0,
          priceAnnualSdg: 0,
          priceMonthlyUsd: 0,
          priceAnnualUsd: 0,
          maxMonthlyLinks: 25,
          maxDynamicQr: 3,
          maxBioPages: 1,
          maxCustomDomains: 0,
          maxTeamMembers: 1,
          apiAccess: false,
          advancedAnalytics: false,
          customBranding: false,
          trialDays: 0,
          isActive: true,
          sortOrder: 1,
        },
        {
          slug: 'pro',
          nameEn: 'Pro',
          nameAr: 'الاحترافية',
          descriptionEn: 'For growing stores and creators needing dynamic QR, exports, and branded domains.',
          descriptionAr: 'للمتاجر والمشاريع النامية التي تحتاج رمز استجابة ديناميكي ونطاقات مخصصة.',
          priceMonthlySdg: 25000,
          priceAnnualSdg: 250000,
          priceMonthlyUsd: 12,
          priceAnnualUsd: 120,
          maxMonthlyLinks: 500,
          maxDynamicQr: 50,
          maxBioPages: 5,
          maxCustomDomains: 2,
          maxTeamMembers: 3,
          apiAccess: false,
          advancedAnalytics: true,
          customBranding: true,
          trialDays: 14,
          isActive: true,
          sortOrder: 2,
        },
        {
          slug: 'business',
          nameEn: 'Business',
          nameAr: 'الأعمال',
          descriptionEn: 'For agencies and enterprises requiring multi-member teams, workspaces, and API access.',
          descriptionAr: 'للشركات والوكالات مع فرق عمل متعددة ومساحات عمل وواجهة برمجة تطبيقات.',
          priceMonthlySdg: 75000,
          priceAnnualSdg: 750000,
          priceMonthlyUsd: 39,
          priceAnnualUsd: 390,
          maxMonthlyLinks: 5000,
          maxDynamicQr: 500,
          maxBioPages: 25,
          maxCustomDomains: 10,
          maxTeamMembers: 25,
          apiAccess: true,
          advancedAnalytics: true,
          customBranding: true,
          trialDays: 14,
          isActive: true,
          sortOrder: 3,
        },
      ]);
    }

    // 4. Seed Default Platform Settings
    const defaultSettings = [
      {
        key: 'branding',
        value: {
          platformNameEn: 'WASLA',
          platformNameAr: 'وصلة',
          taglineEn: 'Your Links. Your Brand. Your Insights.',
          taglineAr: 'روابطك. علامتك. تحليلاتك.',
          supportEmail: 'support@wasla.sd',
        },
      },
      {
        key: 'localization',
        value: {
          defaultLanguage: 'ar',
          defaultTimezone: 'Africa/Khartoum',
          defaultCurrency: 'SDG',
          supportedCurrencies: ['SDG', 'USD', 'AED', 'SAR', 'EGP'],
        },
      },
      {
        key: 'limits',
        value: {
          publicShortenPerHour: 15,
          publicLinkMaxDays: 90,
          analyticsRetentionDays: 365,
          maintenanceMode: false,
          requireEmailVerificationForLinks: false,
        },
      },
      {
        key: 'payment_methods',
        value: {
          manualBankTransferEnabled: true,
          manualInstructionsAr: 'قم بالتحويل عبر بنكك أو فوري ثم أدخل رقم المرجع للمراجعة والتحقق اليدوي من الإدارة.',
          manualInstructionsEn: 'Transfer via Bankak or Fawry, then submit your transaction reference for admin verification.',
          automatedSudanGatewayStatus: 'pending_merchant_credentials',
        },
      },
    ];

    for (const s of defaultSettings) {
      await db
        .insert(platformSettings)
        .values({ key: s.key, value: s.value })
        .onConflictDoNothing();
    }

    // 5. Seed baseline phishing/malicious test domains blocklist
    await db
      .insert(blockedDomains)
      .values({ domain: 'malware.testing.google.test', reason: 'Known test phishing domain' })
      .onConflictDoNothing();

    // Ensure configured ADMIN_EMAIL gets super_admin role if user exists
    const adminEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
    if (adminEmail) {
      await db
        .update(users)
        .set({ role: 'super_admin' })
        .where(eq(users.email, adminEmail));
    }

    seededOnce = true;
  } catch (error) {
    console.error('Seed failed:', error);
    throw new Error('Failed to initialize platform defaults.', { cause: error });
  }
}
