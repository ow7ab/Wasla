import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users & Identity
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    role: text('role').notNull().default('user'), // 'user' | 'super_admin'
    status: text('status').notNull().default('active'), // 'active' | 'suspended' | 'deleted'
    emailVerified: boolean('email_verified').notNull().default(false),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    twoFactorSecretHash: text('two_factor_secret_hash'),
    passwordHash: text('password_hash'),
    deletionRequestedAt: timestamp('deletion_requested_at'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email)],
);

export const userProfiles = pgTable('user_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  displayName: text('display_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  company: text('company').notNull().default(''),
  country: text('country').notNull().default('SD'),
  timezone: text('timezone').notNull().default('Africa/Khartoum'),
  currency: text('currency').notNull().default('SDG'),
  language: text('language').notNull().default('ar'),
  avatarUrl: text('avatar_url').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sessionKey: text('session_key').notNull().unique(),
    userAgent: text('user_agent').notNull().default(''),
    ipPrefix: text('ip_prefix').notNull().default(''),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    isActive: boolean('is_active').notNull().default(true),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

// 2. Workspaces & RBAC
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // owner | admin | editor | analyst | viewer
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  description: text('description').notNull().default(''),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (t) => [uniqueIndex('role_perm_uniq').on(t.roleId, t.permissionId)],
);

export const workspaces = pgTable(
  'workspaces',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    industry: text('industry').notNull().default('general'),
    country: text('country').notNull().default('SD'),
    defaultCurrency: text('default_currency').notNull().default('SDG'),
    planSlug: text('plan_slug').notNull().default('free'),
    isPersonal: boolean('is_personal').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('workspaces_owner_idx').on(t.ownerId)],
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    invitedEmail: text('invited_email').notNull(),
    roleSlug: text('role_slug').notNull().default('viewer'),
    status: text('status').notNull().default('active'), // active | pending | removed
    invitedByUserId: integer('invited_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('wm_workspace_idx').on(t.workspaceId),
    index('wm_user_idx').on(t.userId),
  ],
);

// 3. Custom Domains & Verification
export const customDomains = pgTable(
  'custom_domains',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    domain: text('domain').notNull().unique(),
    verificationToken: text('verification_token').notNull(),
    txtVerified: boolean('txt_verified').notNull().default(false),
    cnameVerified: boolean('cname_verified').notNull().default(false),
    status: text('status').notNull().default('pending'), // pending | verified | failed
    sslStatus: text('ssl_status').notNull().default('pending'), // pending | active | failed
    isDefault: boolean('is_default').notNull().default(false),
    lastCheckedAt: timestamp('last_checked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('domains_ws_idx').on(t.workspaceId)],
);

export const domainVerifications = pgTable('domain_verifications', {
  id: serial('id').primaryKey(),
  domainId: integer('domain_id')
    .references(() => customDomains.id, { onDelete: 'cascade' })
    .notNull(),
  checkType: text('check_type').notNull(), // TXT | CNAME
  expectedValue: text('expected_value').notNull(),
  observedValue: text('observed_value').notNull().default(''),
  passed: boolean('passed').notNull().default(false),
  checkedAt: timestamp('checked_at').defaultNow().notNull(),
});

// 4. Smart Links & Click Analytics
export const linkFolders = pgTable(
  'link_folders',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#2878C8'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('folders_ws_idx').on(t.workspaceId)],
);

export const linkTags = pgTable(
  'link_tags',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('tags_ws_idx').on(t.workspaceId)],
);

export const links = pgTable(
  'links',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    folderId: integer('folder_id').references(() => linkFolders.id, { onDelete: 'set null' }),
    domainId: integer('domain_id').references(() => customDomains.id, { onDelete: 'set null' }),
    shortCode: text('short_code').notNull().unique(),
    destinationUrl: text('destination_url').notNull(),
    title: text('title').notNull().default(''),
    description: text('description').notNull().default(''),
    redirectType: integer('redirect_type').notNull().default(302), // 301 | 302
    isActive: boolean('is_active').notNull().default(true),
    isArchived: boolean('is_archived').notNull().default(false),
    isPublicQuickLink: boolean('is_public_quick_link').notNull().default(false),
    deletedAt: timestamp('deleted_at'),
    expiresAt: timestamp('expires_at'),
    activatesAt: timestamp('activates_at'),
    maxClicks: integer('max_clicks'),
    clickCount: integer('click_count').notNull().default(0),
    uniqueClickCount: integer('unique_click_count').notNull().default(0),
    passwordHash: text('password_hash'),
    utmSource: text('utm_source').notNull().default(''),
    utmMedium: text('utm_medium').notNull().default(''),
    utmCampaign: text('utm_campaign').notNull().default(''),
    utmTerm: text('utm_term').notNull().default(''),
    utmContent: text('utm_content').notNull().default(''),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('links_ws_idx').on(t.workspaceId),
    index('links_user_idx').on(t.userId),
    index('links_created_idx').on(t.createdAt),
  ],
);

export const linkClicks = pgTable(
  'link_clicks',
  {
    id: serial('id').primaryKey(),
    linkId: integer('link_id')
      .references(() => links.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    referrer: text('referrer').notNull().default('Direct'),
    deviceCategory: text('device_category').notNull().default('Desktop'),
    os: text('os').notNull().default('Other'),
    browser: text('browser').notNull().default('Other'),
    country: text('country').notNull().default('Unknown'),
    isBot: boolean('is_bot').notNull().default(false),
    visitorHash: text('visitor_hash').notNull(),
    utmSource: text('utm_source').notNull().default(''),
    utmCampaign: text('utm_campaign').notNull().default(''),
    clickedAt: timestamp('clicked_at').defaultNow().notNull(),
  },
  (t) => [
    index('clicks_link_idx').on(t.linkId),
    index('clicks_ws_time_idx').on(t.workspaceId, t.clickedAt),
  ],
);

// 5. QR Studio
export const qrCodes = pgTable(
  'qr_codes',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    linkId: integer('link_id').references(() => links.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    qrType: text('qr_type').notNull().default('url'), // url|whatsapp|phone|email|text|vcard|social|location|shortlink
    mode: text('mode').notNull().default('static'), // static | dynamic
    payload: text('payload').notNull(),
    foregroundColor: text('foreground_color').notNull().default('#17364A'),
    backgroundColor: text('background_color').notNull().default('#FFFFFF'),
    errorCorrection: text('error_correction').notNull().default('M'), // L|M|Q|H
    size: integer('size').notNull().default(320),
    margin: integer('margin').notNull().default(2),
    frameLabel: text('frame_label').notNull().default(''),
    logoDataUrl: text('logo_data_url').notNull().default(''),
    scanCount: integer('scan_count').notNull().default(0),
    downloadCount: integer('download_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('qr_ws_idx').on(t.workspaceId)],
);

export const qrScans = pgTable(
  'qr_scans',
  {
    id: serial('id').primaryKey(),
    qrCodeId: integer('qr_code_id')
      .references(() => qrCodes.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    deviceCategory: text('device_category').notNull().default('Mobile'),
    os: text('os').notNull().default('Android'),
    browser: text('browser').notNull().default('Chrome'),
    country: text('country').notNull().default('Unknown'),
    isBot: boolean('is_bot').notNull().default(false),
    scannedAt: timestamp('scanned_at').defaultNow().notNull(),
  },
  (t) => [index('qr_scans_qr_idx').on(t.qrCodeId)],
);

// 6. Bio Pages
export const bioPages = pgTable(
  'bio_pages',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    slug: text('slug').notNull().unique(),
    displayName: text('display_name').notNull(),
    displayNameAr: text('display_name_ar').notNull().default(''),
    bio: text('bio').notNull().default(''),
    bioAr: text('bio_ar').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    theme: text('theme').notNull().default('navy-clean'), // navy-clean | sky-light | midnight | sand
    accentColor: text('accent_color').notNull().default('#2878C8'),
    buttonStyle: text('button_style').notNull().default('rounded'), // rounded | square | soft
    defaultLanguage: text('default_language').notNull().default('ar'),
    seoTitle: text('seo_title').notNull().default(''),
    seoDescription: text('seo_description').notNull().default(''),
    showBranding: boolean('show_branding').notNull().default(true),
    isPublished: boolean('is_published').notNull().default(true),
    viewCount: integer('view_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('bio_ws_idx').on(t.workspaceId)],
);

export const bioPageItems = pgTable(
  'bio_page_items',
  {
    id: serial('id').primaryKey(),
    bioPageId: integer('bio_page_id')
      .references(() => bioPages.id, { onDelete: 'cascade' })
      .notNull(),
    itemType: text('item_type').notNull().default('link'), // link | whatsapp | phone | social | product
    labelEn: text('label_en').notNull(),
    labelAr: text('label_ar').notNull().default(''),
    url: text('url').notNull(),
    isEnabled: boolean('is_enabled').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    clickCount: integer('click_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('bio_items_page_idx').on(t.bioPageId)],
);

// 7. Developer API Keys
export const apiKeys = pgTable(
  'api_keys',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default(['links:read', 'links:write', 'qr:write', 'analytics:read']),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    usageCount: integer('usage_count').notNull().default(0),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('apikey_ws_idx').on(t.workspaceId)],
);

// 8. Plans, Subscriptions & Billing
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // free | pro | business
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  descriptionEn: text('description_en').notNull().default(''),
  descriptionAr: text('description_ar').notNull().default(''),
  priceMonthlySdg: integer('price_monthly_sdg').notNull().default(0),
  priceAnnualSdg: integer('price_annual_sdg').notNull().default(0),
  priceMonthlyUsd: integer('price_monthly_usd').notNull().default(0),
  priceAnnualUsd: integer('price_annual_usd').notNull().default(0),
  maxMonthlyLinks: integer('max_monthly_links').notNull().default(25),
  maxDynamicQr: integer('max_dynamic_qr').notNull().default(2),
  maxBioPages: integer('max_bio_pages').notNull().default(1),
  maxCustomDomains: integer('max_custom_domains').notNull().default(0),
  maxTeamMembers: integer('max_team_members').notNull().default(1),
  apiAccess: boolean('api_access').notNull().default(false),
  advancedAnalytics: boolean('advanced_analytics').notNull().default(false),
  customBranding: boolean('custom_branding').notNull().default(false),
  trialDays: integer('trial_days').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    planSlug: text('plan_slug').notNull().default('free'),
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    status: text('status').notNull().default('active'), // active|trialing|past_due|canceled|expired|pending_verification
    currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    gracePeriodEnd: timestamp('grace_period_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('subs_ws_idx').on(t.workspaceId)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
    invoiceNumber: text('invoice_number').notNull().unique(),
    planSlug: text('plan_slug').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('SDG'),
    status: text('status').notNull().default('pending'), // pending|paid|failed|void
    dueDate: timestamp('due_date').notNull(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('invoices_ws_idx').on(t.workspaceId)],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    provider: text('provider').notNull().default('manual_bank_transfer'),
    method: text('method').notNull().default('bankak_manual_review'),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('SDG'),
    referenceCode: text('reference_code').notNull().default(''),
    proofNote: text('proof_note').notNull().default(''),
    status: text('status').notNull().default('pending_review'), // pending_review|approved|rejected|completed|failed
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    reviewNote: text('review_note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('payments_ws_idx').on(t.workspaceId)],
);

export const paymentEvents = pgTable('payment_events', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Notifications, Abuse, Audit & Settings
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    titleEn: text('title_en').notNull(),
    titleAr: text('title_ar').notNull(),
    bodyEn: text('body_en').notNull(),
    bodyAr: text('body_ar').notNull(),
    category: text('category').notNull().default('system'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notif_user_idx').on(t.userId)],
);

export const abuseReports = pgTable('abuse_reports', {
  id: serial('id').primaryKey(),
  linkId: integer('link_id').references(() => links.id, { onDelete: 'set null' }),
  shortCode: text('short_code').notNull().default(''),
  targetUrl: text('target_url').notNull(),
  reporterEmail: text('reporter_email').notNull().default(''),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'), // open|investigating|resolved_blocked|dismissed
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
  resolutionNote: text('resolution_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const blockedDomains = pgTable('blocked_domains', {
  id: serial('id').primaryKey(),
  domain: text('domain').notNull().unique(),
  reason: text('reason').notNull().default('Malicious or phishing activity'),
  addedByUserId: integer('added_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system'),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull().default(''),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    ipPrefix: text('ip_prefix').notNull().default(''),
    integrityHash: text('integrity_hash').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)],
);

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull().default({}),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const contactMessages = pgTable('contact_messages', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  organization: text('organization').notNull().default(''),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
