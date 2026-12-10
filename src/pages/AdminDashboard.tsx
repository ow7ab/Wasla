import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import { Button, Input, LoadingSkeleton, Surface } from '../components/DesignSystem.tsx';
import { formatCurrency, formatKhartoumDate } from '../lib/i18n.ts';

export function AdminDashboard() {
  const { lang, wsFetch, notify } = useApp();
  const isAr = lang === 'ar';

  const [tab, setTab] = useState<'overview' | 'users' | 'plans' | 'payments' | 'abuse' | 'settings' | 'audit'>('overview');
  const [loading, setLoading] = useState(true);

  const [overview, setOverview] = useState<{
    users: { totalUsers: number; activeUsers: number };
    links: { totalLinks: number; totalClicks: number };
    qr: { totalQr: number };
    subscriptions: { activePaidSubscriptions: number; pendingPayments: number; openAbuseReports: number };
    revenue: { totalSdg: number; totalUsd: number };
  } | null>(null);

  const [usersList, setUsersList] = useState<{ id: number; email: string; role: string; status: string; createdAt: string }[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [plans, setPlans] = useState<
    { id: number; slug: string; nameEn: string; nameAr: string; priceMonthlySdg: number; priceMonthlyUsd: number; maxMonthlyLinks: number; maxDynamicQr: number; apiAccess: boolean; isActive: boolean }[]
  >([]);
  const [paymentsList, setPaymentsList] = useState<
    { payment: { id: number; amount: number; currency: string; referenceCode: string; proofNote: string; status: string; createdAt: string }; workspaceName: string }[]
  >([]);
  const [abuseData, setAbuseData] = useState<{
    reports: { id: number; shortCode: string; targetUrl: string; reason: string; status: string; createdAt: string }[];
    blockedDomains: { id: number; domain: string; reason: string }[];
  }>({ reports: [], blockedDomains: [] });
  const [newBlockedDomain, setNewBlockedDomain] = useState('');
  const [settingsRows, setSettingsRows] = useState<{ id: number; key: string; value: Record<string, unknown> }[]>([]);
  const [auditRows, setAuditRows] = useState<{ id: number; actorEmail: string; action: string; targetType: string; targetId: string; integrityHash: string; createdAt: string }[]>([]);

  const loadSection = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'overview') {
        const res = await wsFetch('/api/v1/admin/overview');
        if (res.ok) setOverview(await res.json());
      } else if (tab === 'users') {
        const res = await wsFetch(`/api/v1/admin/users?q=${encodeURIComponent(userSearch)}`);
        if (res.ok) setUsersList((await res.json()).users ?? []);
      } else if (tab === 'plans') {
        const res = await wsFetch('/api/v1/admin/plans');
        if (res.ok) setPlans((await res.json()).plans ?? []);
      } else if (tab === 'payments') {
        const res = await wsFetch('/api/v1/admin/payments');
        if (res.ok) setPaymentsList((await res.json()).payments ?? []);
      } else if (tab === 'abuse') {
        const res = await wsFetch('/api/v1/admin/abuse');
        if (res.ok) setAbuseData(await res.json());
      } else if (tab === 'settings') {
        const res = await wsFetch('/api/v1/admin/settings');
        if (res.ok) setSettingsRows((await res.json()).settings ?? []);
      } else if (tab === 'audit') {
        const res = await wsFetch('/api/v1/admin/audit-logs');
        if (res.ok) setAuditRows((await res.json()).auditLogs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [tab, userSearch, wsFetch]);

  useEffect(() => {
    void loadSection();
  }, [loadSection]);

  const tabs: { id: typeof tab; labelEn: string; labelAr: string }[] = [
    { id: 'overview', labelEn: 'Overview', labelAr: 'النظرة العامة' },
    { id: 'users', labelEn: 'Users', labelAr: 'المستخدمون' },
    { id: 'plans', labelEn: 'Plans', labelAr: 'الباقات' },
    { id: 'payments', labelEn: 'Manual Payments', labelAr: 'مراجعة الدفعات' },
    { id: 'abuse', labelEn: 'Abuse & Blocks', labelAr: 'الحظر والإبلاغات' },
    { id: 'settings', labelEn: 'Settings', labelAr: 'الإعدادات' },
    { id: 'audit', labelEn: 'Audit Logs', labelAr: 'سجلات التدقيق' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">
          {isAr ? 'لوحة الإدارة العليا (Super Admin)' : 'Super Admin Console'}
        </h1>
      </div>

      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === item.id
                ? 'bg-white dark:bg-[#112233] text-[#17364A] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? item.labelAr : item.labelEn}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <>
          {tab === 'overview' && overview && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'إجمالي المستخدمين' : 'Total Users'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.users.totalUsers}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'إجمالي الروابط' : 'Total Links'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.links.totalLinks}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'إجمالي النقرات' : 'Total Clicks'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.links.totalClicks}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'إجمالي QR' : 'Total QR Codes'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.qr.totalQr}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'اشتراكات مدفوعة' : 'Paid Subscriptions'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.subscriptions.activePaidSubscriptions}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'دفعات بانتظار المراجعة' : 'Pending Payments'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.subscriptions.pendingPayments}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'بلاغات مفتوحة' : 'Open Abuse Reports'}</div>
                <div className="text-2xl font-bold font-mono tabular-nums mt-1">{overview.subscriptions.openAbuseReports}</div>
              </Surface>
              <Surface className="p-4">
                <div className="text-xs text-[#718096]">{isAr ? 'الإيرادات المعتمدة' : 'Approved Revenue'}</div>
                <div className="text-base font-bold font-mono tabular-nums mt-1">
                  {formatCurrency(overview.revenue.totalSdg, 'SDG', lang)} · ${overview.revenue.totalUsd}
                </div>
              </Surface>
            </div>
          )}

          {tab === 'users' && (
            <Surface className="p-5 space-y-4">
              <Input
                placeholder={isAr ? 'بحث بالبريد الإلكتروني...' : 'Search by email...'}
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
              <div className="space-y-2">
                {usersList.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-slate-800/60 text-sm">
                    <div>
                      <div className="font-medium" dir="ltr">{u.email}</div>
                      <div className="text-xs text-[#718096] font-mono">
                        {u.role} · {u.status} · {formatKhartoumDate(u.createdAt, lang)}
                      </div>
                    </div>
                    {u.role !== 'super_admin' && (
                      <Button
                        size="sm"
                        variant={u.status === 'active' ? 'danger' : 'secondary'}
                        onClick={async () => {
                          const next = u.status === 'active' ? 'suspended' : 'active';
                          await wsFetch(`/api/v1/admin/users/${u.id}/status`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: next }),
                          });
                          notify(`User ${next}`, 'info');
                          void loadSection();
                        }}
                      >
                        {u.status === 'active' ? (isAr ? 'تعليق الحساب' : 'Suspend') : (isAr ? 'استعادة' : 'Restore')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </Surface>
          )}

          {tab === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {plans.map((p) => (
                <Surface key={p.id} className="p-5 space-y-3">
                  <div className="font-bold text-lg">{isAr ? p.nameAr : p.nameEn} ({p.slug})</div>
                  <Input
                    label="Monthly SDG"
                    type="number"
                    defaultValue={p.priceMonthlySdg}
                    onBlur={async (e) => {
                      await wsFetch(`/api/v1/admin/plans/${p.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ priceMonthlySdg: Number(e.target.value) }),
                      });
                      notify('Plan updated', 'success');
                    }}
                  />
                  <Input
                    label="Max Monthly Links"
                    type="number"
                    defaultValue={p.maxMonthlyLinks}
                    onBlur={async (e) => {
                      await wsFetch(`/api/v1/admin/plans/${p.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ maxMonthlyLinks: Number(e.target.value) }),
                      });
                      notify('Limit updated', 'success');
                    }}
                  />
                  <Input
                    label="Max Dynamic QR"
                    type="number"
                    defaultValue={p.maxDynamicQr}
                    onBlur={async (e) => {
                      await wsFetch(`/api/v1/admin/plans/${p.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ maxDynamicQr: Number(e.target.value) }),
                      });
                      notify('Limit updated', 'success');
                    }}
                  />
                </Surface>
              ))}
            </div>
          )}

          {tab === 'payments' && (
            <Surface className="p-5 space-y-3">
              {paymentsList.length === 0 ? (
                <p className="text-xs text-[#718096]">{isAr ? 'لا توجد دفعات مسجلة' : 'No payments submitted'}</p>
              ) : (
                paymentsList.map(({ payment, workspaceName }) => (
                  <div key={payment.id} className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-100 dark:border-slate-800/60 text-sm">
                    <div>
                      <div className="font-semibold">{workspaceName} · Ref: {payment.referenceCode}</div>
                      <div className="text-xs text-[#718096] font-mono">
                        {formatCurrency(payment.amount, payment.currency as 'SDG' | 'USD', lang)} · {payment.status}
                        {payment.proofNote ? ` · ${payment.proofNote}` : ''}
                      </div>
                    </div>
                    {payment.status === 'pending_review' && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={async () => {
                            await wsFetch(`/api/v1/admin/payments/${payment.id}/review`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'approved' }),
                            });
                            notify('Payment approved & plan activated', 'success');
                            void loadSection();
                          }}
                        >
                          {isAr ? 'اعتماد' : 'Approve'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await wsFetch(`/api/v1/admin/payments/${payment.id}/review`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'rejected' }),
                            });
                            notify('Payment rejected', 'info');
                            void loadSection();
                          }}
                        >
                          {isAr ? 'رفض' : 'Reject'}
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </Surface>
          )}

          {tab === 'abuse' && (
            <div className="space-y-6">
              <Surface className="p-5 space-y-4">
                <h2 className="text-base font-semibold">{isAr ? 'حظر نطاق ضار' : 'Block Malicious Domain'}</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await wsFetch('/api/v1/admin/blocked-domains', {
                      method: 'POST',
                      body: JSON.stringify({ domain: newBlockedDomain }),
                    });
                    setNewBlockedDomain('');
                    void loadSection();
                  }}
                  className="flex gap-3"
                >
                  <Input
                    className="flex-1"
                    dir="ltr"
                    required
                    value={newBlockedDomain}
                    onChange={(e) => setNewBlockedDomain(e.target.value)}
                    placeholder="phishing-domain.example"
                  />
                  <Button type="submit" variant="danger">
                    <ShieldAlert className="w-4 h-4" />
                    {isAr ? 'حظر النطاق' : 'Block Domain'}
                  </Button>
                </form>
                <div className="space-y-2">
                  {abuseData.blockedDomains.map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/60 font-mono">
                      <span>{b.domain} · {b.reason}</span>
                      <button
                        onClick={async () => {
                          await wsFetch(`/api/v1/admin/blocked-domains/${b.id}`, { method: 'DELETE' });
                          void loadSection();
                        }}
                        className="text-[#D94B55] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </Surface>

              <Surface className="p-5 space-y-3">
                <h2 className="text-base font-semibold">{isAr ? 'بلاغات المستخدمين' : 'Abuse Reports'}</h2>
                {abuseData.reports.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-slate-800/60 text-xs">
                    <div>
                      <div className="font-mono">{r.targetUrl}</div>
                      <div className="text-[#718096]">{r.reason} · {r.status}</div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          await wsFetch(`/api/v1/admin/abuse/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'resolved_blocked' }),
                          });
                          void loadSection();
                        }}
                      >
                        {isAr ? 'تعطيل الرابط' : 'Block Link'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await wsFetch(`/api/v1/admin/abuse/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'dismissed' }),
                          });
                          void loadSection();
                        }}
                      >
                        {isAr ? 'تجاهل' : 'Dismiss'}
                      </Button>
                    </div>
                  </div>
                ))}
              </Surface>
            </div>
          )}

          {tab === 'settings' && (
            <div className="space-y-4">
              {settingsRows.map((s) => (
                <Surface key={s.id} className="p-4 space-y-2">
                  <div className="font-mono text-sm font-semibold">{s.key}</div>
                  <pre className="text-xs font-mono bg-[#F6F8FB] dark:bg-[#0B1622] p-3 rounded-lg overflow-x-auto" dir="ltr">
                    {JSON.stringify(s.value, null, 2)}
                  </pre>
                </Surface>
              ))}
            </div>
          )}

          {tab === 'audit' && (
            <Surface className="p-5 space-y-2">
              {auditRows.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100 dark:border-slate-800/60 text-xs font-mono">
                  <span>{a.actorEmail} · {a.action} · {a.targetType}:{a.targetId}</span>
                  <span className="text-[#718096]">{a.integrityHash.slice(0, 12)} · {formatKhartoumDate(a.createdAt, lang)}</span>
                </div>
              ))}
            </Surface>
          )}
        </>
      )}
    </div>
  );
}
