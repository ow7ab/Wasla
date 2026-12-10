import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Key, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import { Button, EmptyState, Input, LoadingSkeleton, Modal, Select, Surface } from '../components/DesignSystem.tsx';
import { formatCurrency, formatKhartoumDate } from '../lib/i18n.ts';

export function DomainsSection() {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';
  const [domains, setDomains] = useState<
    {
      id: number;
      domain: string;
      verificationToken: string;
      txtVerified: boolean;
      cnameVerified: boolean;
      status: string;
      sslStatus: string;
      isDefault: boolean;
      lastCheckedAt: string | null;
    }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [newDomain, setNewDomain] = useState('');
  const [verifyingId, setVerifyingId] = useState<number | null>(null);

  const loadDomains = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    try {
      const res = await wsFetch('/api/v1/domains');
      const data = await res.json();
      setDomains(data.domains ?? []);
    } finally {
      setLoading(false);
    }
  }, [wsFetch, activeWorkspaceId]);

  useEffect(() => {
    void loadDomains();
  }, [loadDomains]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/domains', {
      method: 'POST',
      body: JSON.stringify({ domain: newDomain }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to add domain', 'error');
      return;
    }
    setNewDomain('');
    notify(isAr ? 'تمت إضافة النطاق. أضف سجلات DNS ثم تحقق.' : 'Domain added. Configure DNS records then verify.', 'success');
    void loadDomains();
  };

  const handleVerify = async (id: number) => {
    setVerifyingId(id);
    try {
      const res = await wsFetch(`/api/v1/domains/${id}/verify`, { method: 'POST' });
      const data = await res.json();
      if (data.domain?.status === 'verified') {
        notify(isAr ? 'تم التحقق من النطاق وتفعيل SSL' : 'Domain verified and active', 'success');
      } else {
        notify(
          isAr
            ? `لم تكتمل سجلات DNS بعد (TXT: ${data.checks?.txtPassed ? 'نجح' : 'لم ينجح'}, CNAME: ${data.checks?.cnamePassed ? 'نجح' : 'لم ينجح'})`
            : `DNS check incomplete (TXT: ${data.checks?.txtPassed}, CNAME: ${data.checks?.cnamePassed})`,
          'info',
        );
      }
      void loadDomains();
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navDomains}</h1>

      <Surface className="p-5">
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-3">
          <Input
            className="flex-1"
            dir="ltr"
            required
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            placeholder="go.yourcompany.sd"
          />
          <Button type="submit">
            <Plus className="w-4 h-4" />
            {isAr ? 'ربط نطاق مخصص' : 'Connect Domain'}
          </Button>
        </form>
      </Surface>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : domains.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد نطاقات مخصصة' : 'No custom domains connected'}
          description={isAr ? 'اربط نطاق علامتك التجارية بعد التحقق الحقيقي من سجلات TXT و CNAME.' : 'Connect a branded domain verified via live DNS TXT & CNAME lookups.'}
        />
      ) : (
        <div className="space-y-4">
          {domains.map((d) => (
            <Surface key={d.id} className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono font-semibold text-base" dir="ltr">{d.domain}</div>
                  <div className="text-xs text-[#718096] mt-0.5">
                    {isAr ? 'الحالة:' : 'Status:'} {d.status} · SSL: {d.sslStatus}
                    {d.isDefault ? (isAr ? ' · افتراضي' : ' · Default') : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={verifyingId === d.id}
                    onClick={() => handleVerify(d.id)}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${verifyingId === d.id ? 'animate-spin' : ''}`} />
                    {isAr ? 'فحص DNS' : 'Verify DNS'}
                  </Button>
                  {d.status === 'verified' && !d.isDefault && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await wsFetch(`/api/v1/domains/${d.id}/default`, { method: 'PATCH' });
                        void loadDomains();
                      }}
                    >
                      {isAr ? 'تعيين كافتراضي' : 'Set Default'}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await wsFetch(`/api/v1/domains/${d.id}`, { method: 'DELETE' });
                      void loadDomains();
                    }}
                  >
                    <Trash2 className="w-4 h-4 text-[#D94B55]" />
                  </Button>
                </div>
              </div>

              <div className="text-xs bg-[#F6F8FB] dark:bg-[#0B1622] p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5 font-mono" dir="ltr">
                <div>TXT Record: _wasla.{d.domain} → {d.verificationToken} ({d.txtVerified ? 'PASS' : 'PENDING'})</div>
                <div>CNAME Record: {d.domain} → {window.location.hostname} ({d.cnameVerified ? 'PASS' : 'PENDING'})</div>
              </div>
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkspacesTeamSection({ mode }: { mode: 'workspaces' | 'team' }) {
  const { lang, t, wsFetch, workspaces, activeWorkspace, setActiveWorkspaceId, refreshAuth, notify } = useApp();
  const isAr = lang === 'ar';

  const [wsForm, setWsForm] = useState({ name: '', description: '', defaultCurrency: 'SDG' });
  const [members, setMembers] = useState<
    { id: number; invitedEmail: string; roleSlug: string; status: string; createdAt: string }[]
  >([]);
  const [activity, setActivity] = useState<
    { id: number; actorEmail: string; action: string; targetType: string; createdAt: string }[]
  >([]);
  const [inviteForm, setInviteForm] = useState({ email: '', roleSlug: 'editor' });

  const loadTeam = useCallback(async () => {
    if (!activeWorkspace) return;
    const res = await wsFetch('/api/v1/team');
    const data = await res.json();
    setMembers(data.members ?? []);
    setActivity(data.activity ?? []);
  }, [wsFetch, activeWorkspace]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleCreateWs = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/workspaces', {
      method: 'POST',
      body: JSON.stringify(wsForm),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to create workspace', 'error');
      return;
    }
    setWsForm({ name: '', description: '', defaultCurrency: 'SDG' });
    await refreshAuth();
    setActiveWorkspaceId(data.workspace.id);
    notify(isAr ? 'تم إنشاء مساحة العمل الجديدة' : 'Workspace created', 'success');
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/team/invite', {
      method: 'POST',
      body: JSON.stringify(inviteForm),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to invite member', 'error');
      return;
    }
    setInviteForm({ email: '', roleSlug: 'editor' });
    notify(isAr ? 'تمت إضافة/دعوة العضو بنجاح' : 'Member invited', 'success');
    void loadTeam();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">
        {mode === 'workspaces' ? t.navWorkspaces : t.navTeam}
      </h1>

      {mode === 'workspaces' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {workspaces.map((ws) => (
              <Surface key={ws.workspaceId} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold">{ws.name}</div>
                  <div className="text-xs text-[#718096] font-mono">
                    {ws.planSlug} · {ws.defaultCurrency} · {ws.roleSlug}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={activeWorkspace?.workspaceId === ws.workspaceId ? 'secondary' : 'outline'}
                  onClick={() => setActiveWorkspaceId(ws.workspaceId)}
                >
                  {activeWorkspace?.workspaceId === ws.workspaceId
                    ? isAr ? 'نشطة حالياً' : 'Active'
                    : isAr ? 'تبديل' : 'Switch'}
                </Button>
              </Surface>
            ))}
          </div>

          <Surface className="lg:col-span-5 p-5">
            <h2 className="text-base font-semibold mb-4">{isAr ? 'إنشاء مساحة عمل جديدة' : 'Create Business Workspace'}</h2>
            <form onSubmit={handleCreateWs} className="space-y-4">
              <Input
                label={isAr ? 'اسم المؤسسة / المساحة' : 'Workspace Name'}
                required
                value={wsForm.name}
                onChange={(e) => setWsForm({ ...wsForm, name: e.target.value })}
              />
              <Input
                label={isAr ? 'الوصف' : 'Description'}
                value={wsForm.description}
                onChange={(e) => setWsForm({ ...wsForm, description: e.target.value })}
              />
              <Select
                label={isAr ? 'العملة الافتراضية' : 'Default Currency'}
                value={wsForm.defaultCurrency}
                onChange={(e) => setWsForm({ ...wsForm, defaultCurrency: e.target.value })}
              >
                <option value="SDG">SDG (Sudanese Pound)</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
                <option value="SAR">SAR</option>
                <option value="EGP">EGP</option>
              </Select>
              <Button type="submit">{t.create}</Button>
            </form>
          </Surface>
        </div>
      ) : (
        <div className="space-y-6">
          <Surface className="p-5">
            <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input
                label={isAr ? 'البريد الإلكتروني للعضو' : 'Member Email'}
                type="email"
                required
                dir="ltr"
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              />
              <Select
                label={isAr ? 'الدور' : 'Role'}
                value={inviteForm.roleSlug}
                onChange={(e) => setInviteForm({ ...inviteForm, roleSlug: e.target.value })}
              >
                <option value="admin">Administrator</option>
                <option value="editor">Editor</option>
                <option value="analyst">Analyst</option>
                <option value="viewer">Viewer</option>
              </Select>
              <Button type="submit">
                <Plus className="w-4 h-4" />
                {isAr ? 'دعوة عضو' : 'Invite Member'}
              </Button>
            </form>
          </Surface>

          <Surface className="p-5 space-y-3">
            <h2 className="text-base font-semibold">{isAr ? 'أعضاء مساحة العمل' : 'Workspace Members'}</h2>
            {members.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-slate-800/60 text-sm">
                <div>
                  <div className="font-medium" dir="ltr">{m.invitedEmail}</div>
                  <div className="text-xs text-[#718096]">{m.roleSlug} · {m.status}</div>
                </div>
                {m.roleSlug !== 'owner' && (
                  <div className="flex items-center gap-2">
                    <Select
                      value={m.roleSlug}
                      onChange={async (e) => {
                        await wsFetch(`/api/v1/team/${m.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ roleSlug: e.target.value }),
                        });
                        void loadTeam();
                      }}
                    >
                      <option value="admin">admin</option>
                      <option value="editor">editor</option>
                      <option value="analyst">analyst</option>
                      <option value="viewer">viewer</option>
                    </Select>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await wsFetch(`/api/v1/team/${m.id}`, { method: 'DELETE' });
                        void loadTeam();
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-[#D94B55]" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </Surface>

          <Surface className="p-5 space-y-3">
            <h2 className="text-base font-semibold">{isAr ? 'سجل نشاط الفريق' : 'Team Activity Logs'}</h2>
            {activity.length === 0 ? (
              <p className="text-xs text-[#718096]">{t.noData}</p>
            ) : (
              activity.map((a) => (
                <div key={a.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/60 font-mono">
                  <span>{a.actorEmail} · {a.action}</span>
                  <span className="text-[#718096]">{formatKhartoumDate(a.createdAt, lang)}</span>
                </div>
              ))
            )}
          </Surface>
        </div>
      )}
    </div>
  );
}

export function DeveloperApiSection() {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';
  const [keys, setKeys] = useState<
    { id: number; name: string; keyPrefix: string; scopes: string[]; usageCount: number; revokedAt: string | null; createdAt: string }[]
  >([]);
  const [name, setName] = useState('');
  const [revealedKey, setRevealedKey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadKeys = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const res = await wsFetch('/api/v1/api-keys');
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || '');
      return;
    }
    setErrorMsg('');
    setKeys(data.apiKeys ?? []);
  }, [wsFetch, activeWorkspaceId]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Cannot create API key', 'error');
      return;
    }
    setName('');
    setRevealedKey(data.rawKey);
    notify(isAr ? 'تم إنشاء مفتاح API. احفظه الآن فلن يظهر مجدداً.' : 'API key created. Copy it now—it will not be shown again.', 'success');
    void loadKeys();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navApi}</h1>
        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="text-xs font-mono text-[#2878C8] hover:underline"
        >
          GET /api/v1/openapi.json
        </a>
      </div>

      {errorMsg && (
        <Surface className="p-4 text-sm text-[#D94B55]">{errorMsg}</Surface>
      )}

      {revealedKey && (
        <Surface className="p-4 space-y-2 border-[#168A62]">
          <div className="text-xs font-semibold text-[#168A62]">
            {isAr ? 'انسخ مفتاح API الآن (يظهر لمرة واحدة فقط):' : 'Copy your new API key now (shown once):'}
          </div>
          <div className="flex items-center justify-between gap-2 bg-[#F6F8FB] dark:bg-[#0B1622] p-2.5 rounded-lg font-mono text-xs" dir="ltr">
            <span className="break-all">{revealedKey}</span>
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(revealedKey)}>
              <Copy className="w-3.5 h-3.5" />
            </Button>
          </div>
        </Surface>
      )}

      <Surface className="p-5">
        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3">
          <Input
            className="flex-1"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isAr ? 'اسم المفتاح (مثلاً: متجر الخرطوم)' : 'Key Name (e.g. Storefront Production)'}
          />
          <Button type="submit">
            <Key className="w-4 h-4" />
            {isAr ? 'إنشاء مفتاح API' : 'Generate API Key'}
          </Button>
        </form>
      </Surface>

      <Surface className="p-5 space-y-3">
        <h2 className="text-base font-semibold">{isAr ? 'المفاتيح الحالية' : 'API Keys'}</h2>
        {keys.length === 0 ? (
          <p className="text-xs text-[#718096]">{t.noData}</p>
        ) : (
          keys.map((k) => (
            <div key={k.id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/60 text-sm">
              <div>
                <div className="font-medium">{k.name}</div>
                <div className="text-xs font-mono text-[#718096]">
                  {k.keyPrefix}... · {k.usageCount} requests · {k.revokedAt ? 'Revoked' : 'Active'}
                </div>
              </div>
              {!k.revokedAt && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    await wsFetch(`/api/v1/api-keys/${k.id}`, { method: 'DELETE' });
                    void loadKeys();
                  }}
                >
                  {isAr ? 'إلغاء' : 'Revoke'}
                </Button>
              )}
            </div>
          ))
        )}
      </Surface>

      <Surface className="p-5 space-y-3">
        <h2 className="text-base font-semibold">{isAr ? 'نقاط النهاية المتاحة (v1)' : 'REST API Endpoints (v1)'}</h2>
        <div className="text-xs font-mono space-y-1.5 text-[#718096] dark:text-slate-300" dir="ltr">
          <div>GET  /api/v1/dev/links — Paginated workspace links</div>
          <div>POST /api/v1/dev/links — Create a short link (x-api-key header)</div>
          <div>PATCH /api/v1/dev/links/:id — Update destination or active status</div>
          <div>DELETE /api/v1/dev/links/:id — Soft-delete link</div>
          <div>GET  /api/v1/dev/analytics — Workspace click & unique visitor summary</div>
          <div>POST /api/v1/dev/qr — Generate & store QR code (returns SVG)</div>
        </div>
      </Surface>
    </div>
  );
}

export function BillingSection({ mode }: { mode: 'subscription' | 'history' }) {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';

  const [billing, setBilling] = useState<{
    currentPlan: { slug: string; nameEn: string; nameAr: string; maxMonthlyLinks: number };
    subscription: { planSlug: string; billingCycle: string; status: string; currentPeriodEnd: string; cancelAtPeriodEnd: boolean } | null;
    plans: { id: number; slug: string; nameEn: string; nameAr: string; priceMonthlySdg: number; priceAnnualSdg: number; priceMonthlyUsd: number; priceAnnualUsd: number; maxMonthlyLinks: number }[];
    invoices: { id: number; invoiceNumber: string; planSlug: string; amount: number; currency: string; status: string; createdAt: string }[];
    payments: { id: number; provider: string; amount: number; currency: string; referenceCode: string; status: string; createdAt: string }[];
    paymentAdapters: { id: string; displayNameEn: string; displayNameAr: string; isLiveConfigured: boolean }[];
  } | null>(null);

  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [cycle, setCycle] = useState<'monthly' | 'annual'>('monthly');
  const [curr, setCurr] = useState<'SDG' | 'USD'>('SDG');
  const [referenceCode, setReferenceCode] = useState('');
  const [proofNote, setProofNote] = useState('');

  const loadBilling = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const res = await wsFetch('/api/v1/billing');
    const data = await res.json();
    setBilling(data);
  }, [wsFetch, activeWorkspaceId]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const submitSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    const res = await wsFetch('/api/v1/billing/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        planSlug: selectedPlan,
        billingCycle: cycle,
        currency: curr,
        provider: 'manual_bank_transfer',
        referenceCode,
        proofNote,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Subscription request failed', 'error');
      return;
    }
    setSelectedPlan(null);
    setReferenceCode('');
    setProofNote('');
    notify(
      data.immediate
        ? isAr ? 'تم تفعيل الباقة' : 'Plan updated'
        : isAr ? 'تم إرسال طلب الدفع للمراجعة الإدارية' : 'Payment reference submitted for admin verification',
      'success',
    );
    void loadBilling();
  };

  if (!billing) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">
        {mode === 'subscription' ? t.navSubscription : t.navBilling}
      </h1>

      {mode === 'subscription' ? (
        <>
          <Surface className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-[#718096]">{isAr ? 'الاشتراك الحالي' : 'Current Subscription'}</div>
              <div className="text-lg font-bold">
                {isAr ? billing.currentPlan.nameAr : billing.currentPlan.nameEn} · {billing.subscription?.status ?? 'active'}
              </div>
              {billing.subscription?.currentPeriodEnd && (
                <div className="text-xs text-[#718096] font-mono">
                  {isAr ? 'نهاية الفترة:' : 'Period ends:'} {formatKhartoumDate(billing.subscription.currentPeriodEnd, lang)}
                </div>
              )}
            </div>
            {billing.currentPlan.slug !== 'free' && !billing.subscription?.cancelAtPeriodEnd && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await wsFetch('/api/v1/billing/cancel', { method: 'POST' });
                  notify(isAr ? 'تم جدولة الإلغاء بنهاية الفترة' : 'Scheduled cancellation at period end', 'info');
                  void loadBilling();
                }}
              >
                {isAr ? 'إلغاء التجديد' : 'Cancel Renewal'}
              </Button>
            )}
          </Surface>

          <div className="flex flex-wrap gap-3">
            <Select value={cycle} onChange={(e) => setCycle(e.target.value as 'monthly' | 'annual')}>
              <option value="monthly">{t.monthly}</option>
              <option value="annual">{t.annual}</option>
            </Select>
            <Select value={curr} onChange={(e) => setCurr(e.target.value as 'SDG' | 'USD')}>
              <option value="SDG">SDG</option>
              <option value="USD">USD</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {billing.plans.map((p) => {
              const price =
                curr === 'SDG'
                  ? cycle === 'annual' ? p.priceAnnualSdg : p.priceMonthlySdg
                  : cycle === 'annual' ? p.priceAnnualUsd : p.priceMonthlyUsd;
              return (
                <Surface key={p.id} className="p-5 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="font-bold text-lg">{isAr ? p.nameAr : p.nameEn}</div>
                    <div className="text-xl font-bold font-mono tabular-nums mt-2">
                      {formatCurrency(price, curr, lang)}
                    </div>
                    <div className="text-xs text-[#718096] mt-1 font-mono">
                      {p.maxMonthlyLinks} {isAr ? 'رابط شهرياً' : 'links / mo'}
                    </div>
                  </div>
                  <Button
                    variant={billing.currentPlan.slug === p.slug ? 'outline' : 'primary'}
                    disabled={billing.currentPlan.slug === p.slug}
                    onClick={() => setSelectedPlan(p.slug)}
                  >
                    {billing.currentPlan.slug === p.slug ? (isAr ? 'باقتك الحالية' : 'Current Plan') : t.choosePlan}
                  </Button>
                </Surface>
              );
            })}
          </div>

          <Surface className="p-5 space-y-2">
            <h2 className="text-sm font-semibold">{isAr ? 'بوابات الدفع المعتمدة' : 'Payment Provider Adapters'}</h2>
            {billing.paymentAdapters.map((a) => (
              <div key={a.id} className="text-xs flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/60">
                <span>{isAr ? a.displayNameAr : a.displayNameEn}</span>
                <span className="font-mono text-[#718096]">
                  {a.isLiveConfigured ? (isAr ? 'متاح' : 'Ready') : (isAr ? 'قيد الانتظار' : 'Pending Merchant Config')}
                </span>
              </div>
            ))}
          </Surface>
        </>
      ) : (
        <div className="space-y-6">
          <Surface className="p-5 space-y-3">
            <h2 className="text-base font-semibold">{isAr ? 'الفواتير' : 'Invoices'}</h2>
            {billing.invoices.length === 0 ? (
              <p className="text-xs text-[#718096]">{t.noData}</p>
            ) : (
              billing.invoices.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between text-sm py-2 border-b border-slate-100 dark:border-slate-800/60 font-mono">
                  <span>{inv.invoiceNumber} · {inv.planSlug}</span>
                  <span>{formatCurrency(inv.amount, inv.currency as 'SDG' | 'USD', lang)} · {inv.status}</span>
                </div>
              ))
            )}
          </Surface>

          <Surface className="p-5 space-y-3">
            <h2 className="text-base font-semibold">{isAr ? 'سجل المدفوعات والمراجعات' : 'Payments & Review History'}</h2>
            {billing.payments.length === 0 ? (
              <p className="text-xs text-[#718096]">{t.noData}</p>
            ) : (
              billing.payments.map((pay) => (
                <div key={pay.id} className="flex items-center justify-between text-sm py-2 border-b border-slate-100 dark:border-slate-800/60 font-mono">
                  <span>Ref: {pay.referenceCode} ({pay.provider})</span>
                  <span>{formatCurrency(pay.amount, pay.currency as 'SDG' | 'USD', lang)} · {pay.status}</span>
                </div>
              ))
            )}
          </Surface>
        </div>
      )}

      <Modal
        open={Boolean(selectedPlan)}
        onClose={() => setSelectedPlan(null)}
        title={isAr ? 'تأكيد الاشتراك والدفع' : 'Confirm Subscription & Transfer Reference'}
      >
        <form onSubmit={submitSubscribe} className="space-y-4">
          <p className="text-xs text-[#718096]">
            {isAr
              ? 'للاشتراكات المدفوعة، أدخل رقم مرجع التحويل البنكي (بنكك / فوري) ليتم التحقق منه وتفعيله من الإدارة.'
              : 'For paid plans, submit your verified bank transfer reference code for administrative approval.'}
          </p>
          {selectedPlan !== 'free' && (
            <>
              <Input
                label={isAr ? 'رقم مرجع التحويل' : 'Transaction Reference Code'}
                required
                dir="ltr"
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                placeholder="BNK-9482019"
              />
              <Input
                label={isAr ? 'ملاحظات إضافية (اختياري)' : 'Notes (Optional)'}
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
              />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSelectedPlan(null)}>{t.cancel}</Button>
            <Button type="submit">{isAr ? 'إرسال الطلب' : 'Submit'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function NotificationsSettingsSection({ mode }: { mode: 'notifications' | 'settings' }) {
  const { lang, setLang, t, user, profile, wsFetch, refreshAuth, notify } = useApp();
  const isAr = lang === 'ar';

  const [notifs, setNotifs] = useState<{ id: number; titleEn: string; titleAr: string; bodyEn: string; bodyAr: string; isRead: boolean; createdAt: string }[]>([]);
  const [sessionsList, setSessionsList] = useState<{ sessionKey: string; deviceLabel: string; ipPrefix: string; isActive: boolean; isCurrent: boolean; lastActiveAt: string }[]>([]);

  const [profForm, setProfForm] = useState({
    displayName: profile?.displayName ?? '',
    phone: profile?.phone ?? '',
    company: profile?.company ?? '',
    timezone: profile?.timezone ?? 'Africa/Khartoum',
    currency: profile?.currency ?? 'SDG',
    language: (profile?.language as 'ar' | 'en') ?? lang,
  });

  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [pin2fa, setPin2fa] = useState('');

  const loadData = useCallback(async () => {
    if (mode === 'notifications') {
      const res = await wsFetch('/api/v1/notifications');
      const data = await res.json();
      setNotifs(data.notifications ?? []);
    } else {
      const res = await wsFetch('/api/v1/auth/sessions');
      const data = await res.json();
      setSessionsList(data.sessions ?? []);
    }
  }, [wsFetch, mode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(profForm),
    });
    if (res.ok) {
      setLang(profForm.language);
      await refreshAuth();
      notify(isAr ? 'تم حفظ الإعدادات' : 'Profile updated', 'success');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">
          {mode === 'notifications' ? t.navNotifications : t.navSettings}
        </h1>
        {mode === 'notifications' && notifs.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await wsFetch('/api/v1/notifications/read-all', { method: 'POST' });
              void loadData();
            }}
          >
            <Check className="w-3.5 h-3.5" />
            {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
          </Button>
        )}
      </div>

      {mode === 'notifications' ? (
        notifs.length === 0 ? (
          <EmptyState title={isAr ? 'لا توجد إشعارات' : 'No notifications'} description="" />
        ) : (
          <div className="space-y-3">
            {notifs.map((n) => (
              <Surface key={n.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between text-sm font-semibold">
                  <span>{isAr ? n.titleAr : n.titleEn}</span>
                  <span className="text-xs font-mono text-[#718096]">{formatKhartoumDate(n.createdAt, lang)}</span>
                </div>
                <p className="text-xs text-[#718096] dark:text-slate-300">{isAr ? n.bodyAr : n.bodyEn}</p>
              </Surface>
            ))}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Surface className="p-5 space-y-4">
            <h2 className="text-base font-semibold">{isAr ? 'الملف الشخصي والتوطين' : 'Profile & Localization'}</h2>
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <Input
                label={isAr ? 'الاسم المعروض' : 'Display Name'}
                value={profForm.displayName}
                onChange={(e) => setProfForm({ ...profForm, displayName: e.target.value })}
              />
              <Input
                label={isAr ? 'رقم الهاتف' : 'Phone'}
                dir="ltr"
                value={profForm.phone}
                onChange={(e) => setProfForm({ ...profForm, phone: e.target.value })}
              />
              <Input
                label={isAr ? 'الشركة' : 'Company'}
                value={profForm.company}
                onChange={(e) => setProfForm({ ...profForm, company: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label={isAr ? 'المنطقة الزمنية' : 'Timezone'}
                  value={profForm.timezone}
                  onChange={(e) => setProfForm({ ...profForm, timezone: e.target.value })}
                >
                  <option value="Africa/Khartoum">Africa/Khartoum</option>
                  <option value="Africa/Cairo">Africa/Cairo</option>
                  <option value="Asia/Riyadh">Asia/Riyadh</option>
                  <option value="Asia/Dubai">Asia/Dubai</option>
                  <option value="UTC">UTC</option>
                </Select>
                <Select
                  label={isAr ? 'اللغة' : 'Language'}
                  value={profForm.language}
                  onChange={(e) => setProfForm({ ...profForm, language: e.target.value as 'ar' | 'en' })}
                >
                  <option value="ar">العربية (RTL)</option>
                  <option value="en">English (LTR)</option>
                </Select>
              </div>
              <Button type="submit">{t.save}</Button>
            </form>
          </Surface>

          <div className="space-y-6">
            <Surface className="p-5 space-y-4">
              <h2 className="text-base font-semibold">{isAr ? 'الأمان وكلمة المرور والمصادقة الثنائية' : 'Security, Password & 2FA'}</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await wsFetch('/api/v1/auth/change-password', {
                    method: 'POST',
                    body: JSON.stringify(pwForm),
                  });
                  const d = await res.json();
                  if (!res.ok) notify(d.error || 'Error', 'error');
                  else {
                    setPwForm({ currentPassword: '', newPassword: '' });
                    notify(isAr ? 'تم تحديث كلمة المرور' : 'Password updated', 'success');
                  }
                }}
                className="space-y-3"
              >
                <Input
                  label={isAr ? 'كلمة المرور الحالية (إن وجدت)' : 'Current Password (if set)'}
                  type="password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                />
                <Input
                  label={isAr ? 'كلمة المرور الجديدة' : 'New Password'}
                  type="password"
                  minLength={8}
                  required
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                />
                <Button type="submit" size="sm">{isAr ? 'تحديث كلمة المرور' : 'Update Password'}</Button>
              </form>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <ShieldCheck className="w-4 h-4 text-[#2878C8]" />
                  <span>{isAr ? 'المصادقة الثنائية (PIN)' : 'Two-Factor PIN'}: {user?.twoFactorEnabled ? 'Enabled' : 'Disabled'}</span>
                </div>
                <div className="flex gap-2">
                  <Input
                    dir="ltr"
                    placeholder="6-digit PIN"
                    value={pin2fa}
                    onChange={(e) => setPin2fa(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const res = await wsFetch('/api/v1/auth/2fa', {
                        method: 'POST',
                        body: JSON.stringify({ enabled: !user?.twoFactorEnabled, pin: pin2fa }),
                      });
                      const d = await res.json();
                      if (!res.ok) notify(d.error || 'Failed', 'error');
                      else {
                        setPin2fa('');
                        await refreshAuth();
                        notify(isAr ? 'تم تحديث إعداد التحقق الثنائي' : '2FA setting updated', 'success');
                      }
                    }}
                  >
                    {user?.twoFactorEnabled ? (isAr ? 'تعطيل' : 'Disable') : (isAr ? 'تفعيل' : 'Enable')}
                  </Button>
                </div>
              </div>
            </Surface>

            <Surface className="p-5 space-y-3">
              <h2 className="text-base font-semibold">{isAr ? 'الجلسات النشطة وسجل الدخول' : 'Active Sessions & Login History'}</h2>
              {sessionsList.map((s) => (
                <div key={s.sessionKey} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/60 font-mono">
                  <span>{s.deviceLabel} · {s.ipPrefix} · {s.isActive ? 'Active' : 'Revoked'}</span>
                  {s.isActive && !s.isCurrent && (
                    <button
                      onClick={async () => {
                        await wsFetch(`/api/v1/auth/sessions/${s.sessionKey}`, { method: 'DELETE' });
                        void loadData();
                      }}
                      className="text-[#D94B55] hover:underline cursor-pointer"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const res = await wsFetch('/api/v1/auth/delete-request', { method: 'POST' });
                    const d = await res.json();
                    notify(d.message || 'Request recorded', 'info');
                  }}
                >
                  {isAr ? 'طلب حذف الحساب' : 'Request Account Deletion'}
                </Button>
              </div>
            </Surface>
          </div>
        </div>
      )}
    </div>
  );
}
