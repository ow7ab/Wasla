import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import {
  BarSeriesChart,
  Button,
  EmptyState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Surface,
} from '../components/DesignSystem.tsx';
import { formatKhartoumDate } from '../lib/i18n.ts';

interface LinkRow {
  id: number;
  shortCode: string;
  destinationUrl: string;
  title: string;
  description: string;
  redirectType: number;
  isActive: boolean;
  isArchived: boolean;
  hasPassword: boolean;
  clickCount: number;
  uniqueClickCount: number;
  expiresAt: string | null;
  maxClicks: number | null;
  utmSource: string;
  utmCampaign: string;
  tags: string[];
  customDomain: string | null;
  createdAt: string;
}

interface FolderRow {
  id: number;
  name: string;
  color: string;
}

export function OverviewSection({ onNavigateTab }: { onNavigateTab: (tab: string) => void }) {
  const { lang, t, wsFetch, activeWorkspaceId } = useApp();
  const isAr = lang === 'ar';
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    stats: {
      totalLinks: number;
      activeLinks: number;
      totalClicks: number;
      uniqueVisitors: number;
      totalQr: number;
      totalQrScans: number;
    };
    topLinks: LinkRow[];
    recentQr: { id: number; title: string; mode: string; qrType: string; scanCount: number; createdAt: string }[];
    dailySeries: { day: string; clicks: number; uniqueCount: number }[];
    planInfo: { plan: { nameEn: string; nameAr: string; maxMonthlyLinks: number }; usage: { monthlyLinks: number } };
  } | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    wsFetch('/api/v1/dashboard/overview')
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [wsFetch, activeWorkspaceId]);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (!data) {
    return (
      <EmptyState
        title={isAr ? 'تعذر تحميل النظرة العامة' : 'Unable to load overview'}
        description={isAr ? 'تحقق من اتصالك وحاول مجدداً.' : 'Check your connection and try again.'}
      />
    );
  }

  const stats = [
    { label: t.totalLinks, value: data.stats.totalLinks },
    { label: t.activeLinks, value: data.stats.activeLinks },
    { label: t.totalClicks, value: data.stats.totalClicks },
    { label: t.uniqueVisitors, value: data.stats.uniqueVisitors },
    { label: t.qrScans, value: data.stats.totalQrScans },
  ];

  const quotaPct = Math.min(
    100,
    Math.round((data.planInfo.usage.monthlyLinks / Math.max(1, data.planInfo.plan.maxMonthlyLinks)) * 100),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navOverview}</h1>
          <p className="text-xs text-[#718096] dark:text-slate-400 mt-1">
            {isAr ? `الباقة الحالية: ${data.planInfo.plan.nameAr}` : `Active Plan: ${data.planInfo.plan.nameEn}`} ·{' '}
            <span className="font-mono tabular-nums">
              {data.planInfo.usage.monthlyLinks} / {data.planInfo.plan.maxMonthlyLinks}
            </span>{' '}
            {isAr ? 'رابط شهرياً' : 'monthly links'}
          </p>
        </div>
        <Button onClick={() => onNavigateTab('links')}>
          <Plus className="w-4 h-4" />
          {isAr ? 'رابط جديد' : 'New Link'}
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {stats.map((s) => (
          <Surface key={s.label} className="p-4 space-y-1">
            <div className="text-xs text-[#718096] dark:text-slate-400">{s.label}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#17364A] dark:text-white">
              {s.value}
            </div>
          </Surface>
        ))}
      </div>

      {/* Usage Bar + 14-day Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Surface className="lg:col-span-2 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#17364A] dark:text-white">
              {isAr ? 'الأداء خلال آخر 14 يوماً' : 'Last 14 Days Performance'}
            </h2>
            <span className="text-xs text-[#718096] dark:text-slate-400">
              {isAr ? 'النقرات الفعلية المسجلة' : 'Recorded clicks'}
            </span>
          </div>
          <BarSeriesChart
            data={(data.dailySeries ?? []).map((d) => ({ label: d.day, value: d.clicks }))}
            emptyLabel={isAr ? 'ستظهر الرسوم البيانية بمجرد بدء الزيارات' : 'Click data will appear as links receive traffic'}
          />
        </Surface>

        <Surface className="p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[#17364A] dark:text-white">
              {isAr ? 'استهلاك الباقة الشهري' : 'Monthly Plan Quota'}
            </h2>
            <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div style={{ width: `${quotaPct}%` }} className="h-full bg-[#2878C8]" />
            </div>
            <p className="text-xs text-[#718096] dark:text-slate-400 font-mono tabular-nums">
              {data.planInfo.usage.monthlyLinks} / {data.planInfo.plan.maxMonthlyLinks} ({quotaPct}%)
            </p>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs font-medium text-[#17364A] dark:text-slate-200">
              {isAr ? 'أحدث رموز QR' : 'Recent QR Codes'}
            </div>
            {data.recentQr.length === 0 ? (
              <p className="text-xs text-[#718096]">{t.noData}</p>
            ) : (
              data.recentQr.map((q) => (
                <div key={q.id} className="flex items-center justify-between text-xs py-1">
                  <span className="truncate max-w-[160px]">{q.title}</span>
                  <span className="font-mono tabular-nums text-[#718096]">
                    {q.mode} · {q.scanCount}
                  </span>
                </div>
              ))
            )}
          </div>
        </Surface>
      </div>

      {/* Top Performing Links */}
      <Surface className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#17364A] dark:text-white">
            {isAr ? 'الروابط الأعلى أداءً' : 'Top Performing Links'}
          </h2>
          <button
            onClick={() => onNavigateTab('links')}
            className="text-xs text-[#2878C8] hover:underline cursor-pointer"
          >
            {isAr ? 'عرض الكل' : 'View all'}
          </button>
        </div>

        {data.topLinks.length === 0 ? (
          <EmptyState
            title={isAr ? 'لا توجد روابط بعد' : 'No links created yet'}
            description={isAr ? 'ابدأ بإنشاء أول رابط ذكي لتتبع النقرات.' : 'Create your first smart link to start collecting analytics.'}
            action={<Button size="sm" onClick={() => onNavigateTab('links')}>{isAr ? 'إنشاء رابط' : 'Create Link'}</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-[#718096] dark:text-slate-400">
                  <th className="text-start py-2.5 font-medium">{isAr ? 'الرابط' : 'Short Link'}</th>
                  <th className="text-start py-2.5 font-medium">{isAr ? 'الوجهة' : 'Destination'}</th>
                  <th className="text-end py-2.5 font-medium">{isAr ? 'النقرات' : 'Clicks'}</th>
                  <th className="text-end py-2.5 font-medium">{isAr ? 'الفريدون' : 'Unique'}</th>
                </tr>
              </thead>
              <tbody>
                {data.topLinks.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2.5 font-mono text-xs text-[#2878C8]">/r/{l.shortCode}</td>
                    <td className="py-2.5 text-xs text-[#718096] truncate max-w-[260px]" dir="ltr">
                      {l.destinationUrl}
                    </td>
                    <td className="py-2.5 text-end font-mono tabular-nums">{l.clickCount}</td>
                    <td className="py-2.5 text-end font-mono tabular-nums">{l.uniqueClickCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
}

export function LinksSection() {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';

  const [linksList, setLinksList] = useState<LinkRow[]>([]);
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [editingLink, setEditingLink] = useState<LinkRow | null>(null);
  const [form, setForm] = useState({
    destinationUrl: '',
    customAlias: '',
    title: '',
    description: '',
    redirectType: 302 as 301 | 302,
    folderId: '',
    expiresAt: '',
    maxClicks: '',
    password: '',
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
    tags: '',
  });

  const loadLinks = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    try {
      const [linksRes, foldersRes] = await Promise.all([
        wsFetch(`/api/v1/links?archived=${showArchived}&q=${encodeURIComponent(search)}`),
        wsFetch('/api/v1/folders'),
      ]);
      const linksData = await linksRes.json();
      const foldersData = await foldersRes.json();
      setLinksList(linksData.links ?? []);
      setFolders(foldersData.folders ?? []);
    } finally {
      setLoading(false);
    }
  }, [wsFetch, activeWorkspaceId, showArchived, search]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/links', {
      method: 'POST',
      body: JSON.stringify({
        destinationUrl: form.destinationUrl,
        customAlias: form.customAlias || undefined,
        title: form.title || undefined,
        description: form.description || undefined,
        redirectType: form.redirectType,
        folderId: form.folderId ? Number(form.folderId) : null,
        expiresAt: form.expiresAt || null,
        maxClicks: form.maxClicks ? Number(form.maxClicks) : null,
        password: form.password || undefined,
        utmSource: form.utmSource || undefined,
        utmMedium: form.utmMedium || undefined,
        utmCampaign: form.utmCampaign || undefined,
        tags: form.tags
          ? form.tags.split(',').map((s) => s.trim()).filter(Boolean)
          : [],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to create link', 'error');
      return;
    }
    setCreateOpen(false);
    setForm({
      destinationUrl: '',
      customAlias: '',
      title: '',
      description: '',
      redirectType: 302,
      folderId: '',
      expiresAt: '',
      maxClicks: '',
      password: '',
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
      tags: '',
    });
    notify(isAr ? 'تم إنشاء الرابط بنجاح' : 'Short link created', 'success');
    void loadLinks();
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLink) return;
    const res = await wsFetch(`/api/v1/links/${editingLink.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: editingLink.title,
        destinationUrl: editingLink.destinationUrl,
        redirectType: editingLink.redirectType,
        isActive: editingLink.isActive,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Update failed', 'error');
      return;
    }
    setEditingLink(null);
    notify(isAr ? 'تم تحديث الرابط' : 'Link updated', 'success');
    void loadLinks();
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/folders', {
      method: 'POST',
      body: JSON.stringify({ name: newFolderName }),
    });
    if (res.ok) {
      setNewFolderName('');
      setFolderOpen(false);
      void loadLinks();
    }
  };

  const toggleArchive = async (row: LinkRow) => {
    await wsFetch(`/api/v1/links/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: !row.isArchived }),
    });
    void loadLinks();
  };

  const toggleActive = async (row: LinkRow) => {
    await wsFetch(`/api/v1/links/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !row.isActive }),
    });
    void loadLinks();
  };

  const handleDelete = async (id: number) => {
    await wsFetch(`/api/v1/links/${id}`, { method: 'DELETE' });
    notify(isAr ? 'تم حذف الرابط' : 'Link deleted', 'info');
    void loadLinks();
  };

  const exportLinksCsv = () => {
    const header = 'ShortCode,Title,DestinationURL,Clicks,UniqueClicks,Status,CreatedAt\n';
    const body = linksList
      .map((l) =>
        [l.shortCode, l.title, l.destinationUrl, l.clickCount, l.uniqueClickCount, l.isActive ? 'active' : 'paused', l.createdAt]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\n');
    const blob = new Blob([`\uFEFF${header}${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wasla-links.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navLinks}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setFolderOpen(true)}>
            <FolderPlus className="w-4 h-4" />
            {isAr ? 'مجلد جديد' : 'New Folder'}
          </Button>
          <Button variant="outline" size="sm" onClick={exportLinksCsv}>
            <Download className="w-4 h-4" />
            {t.exportCsv}
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            {isAr ? 'رابط جديد' : 'Create Link'}
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.search}
            className="w-full min-h-[40px] ps-9 pe-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#112233]"
          />
        </div>

        <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          <button
            onClick={() => setShowArchived(false)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              !showArchived ? 'bg-white dark:bg-[#112233] shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'الروابط النشطة' : 'Active'}
          </button>
          <button
            onClick={() => setShowArchived(true)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              showArchived ? 'bg-white dark:bg-[#112233] shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'الأرشيف' : 'Archived'}
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : linksList.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد روابط مطابقة' : 'No links found'}
          description={isAr ? 'أنشئ رابطك القصير الأول مع إعدادات UTM وكلمة المرور.' : 'Create your first smart link with optional UTM tags, expiry, or password protection.'}
          action={<Button onClick={() => setCreateOpen(true)}>{isAr ? 'إنشاء رابط' : 'Create Link'}</Button>}
        />
      ) : (
        <div className="space-y-3">
          {linksList.map((link) => {
            const fullShort = `${window.location.origin}/r/${link.shortCode}`;
            return (
              <Surface key={link.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#17364A] dark:text-white truncate">
                      {link.title || link.shortCode}
                    </span>
                    <span className="text-xs text-[#718096] dark:text-slate-400">
                      · {link.redirectType} · {link.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'متوقف' : 'Paused')}
                      {link.hasPassword ? (isAr ? ' · محمي بكلمة مرور' : ' · Password protected') : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <a
                      href={fullShort}
                      target="_blank"
                      rel="noreferrer"
                      dir="ltr"
                      className="font-mono font-medium text-[#2878C8] dark:text-[#4A9DE0] hover:underline inline-flex items-center gap-1"
                    >
                      {fullShort}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <span className="text-[#718096]">·</span>
                    <span className="text-[#718096] dark:text-slate-400 truncate max-w-sm" dir="ltr">
                      {link.destinationUrl}
                    </span>
                  </div>
                  <div className="text-xs text-[#718096] dark:text-slate-400 font-mono tabular-nums">
                    {formatKhartoumDate(link.createdAt, lang)} · {link.clickCount} {isAr ? 'نقرة' : 'clicks'} · {link.uniqueClickCount} {isAr ? 'فريد' : 'unique'}
                    {link.tags.length > 0 ? ` · ${link.tags.join(', ')}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(fullShort);
                      setCopiedId(link.id);
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                  >
                    {copiedId === link.id ? <Check className="w-3.5 h-3.5 text-[#168A62]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === link.id ? t.copied : t.copyLink}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditingLink(link)}>
                    {t.edit}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleActive(link)}>
                    {link.isActive ? (isAr ? 'إيقاف' : 'Pause') : (isAr ? 'تفعيل' : 'Activate')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleArchive(link)} title="Archive">
                    <Archive className="w-4 h-4" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => handleDelete(link.id)} title={t.delete}>
                    <Trash2 className="w-4 h-4 text-[#D94B55]" />
                  </Button>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Create Link Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'إنشاء رابط ذكي جديد' : 'Create Smart Link'}>
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label={isAr ? 'الرابط الأصلي (Destination URL)' : 'Destination URL'}
            type="url"
            required
            dir="ltr"
            value={form.destinationUrl}
            onChange={(e) => setForm({ ...form, destinationUrl: e.target.value })}
            placeholder="https://store.example.sd/product"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={isAr ? 'اسم مستعار مخصص (اختياري)' : 'Custom Alias (Optional)'}
              dir="ltr"
              value={form.customAlias}
              onChange={(e) => setForm({ ...form, customAlias: e.target.value })}
              placeholder="ramadan-offer"
            />
            <Input
              label={isAr ? 'عنوان الرابط' : 'Link Title'}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label={isAr ? 'نوع التوجيه' : 'Redirect'}
              value={form.redirectType}
              onChange={(e) => setForm({ ...form, redirectType: Number(e.target.value) as 301 | 302 })}
            >
              <option value={302}>302 (Temporary)</option>
              <option value={301}>301 (Permanent)</option>
            </Select>
            <Select
              label={isAr ? 'المجلد' : 'Folder'}
              value={form.folderId}
              onChange={(e) => setForm({ ...form, folderId: e.target.value })}
            >
              <option value="">{isAr ? 'بدون مجلد' : 'None'}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </Select>
            <Input
              label={isAr ? 'الحد الأقصى للنقرات' : 'Max Clicks'}
              type="number"
              min={1}
              value={form.maxClicks}
              onChange={(e) => setForm({ ...form, maxClicks: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={isAr ? 'تاريخ الانتهاء' : 'Expires At'}
              type="datetime-local"
              value={form.expiresAt}
              onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
            />
            <Input
              label={isAr ? 'حماية بكلمة مرور (اختياري)' : 'Password Protect (Optional)'}
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="UTM Source"
              dir="ltr"
              value={form.utmSource}
              onChange={(e) => setForm({ ...form, utmSource: e.target.value })}
              placeholder="facebook"
            />
            <Input
              label="UTM Medium"
              dir="ltr"
              value={form.utmMedium}
              onChange={(e) => setForm({ ...form, utmMedium: e.target.value })}
              placeholder="social"
            />
            <Input
              label="UTM Campaign"
              dir="ltr"
              value={form.utmCampaign}
              onChange={(e) => setForm({ ...form, utmCampaign: e.target.value })}
              placeholder="khartoum_launch"
            />
          </div>
          <Input
            label={isAr ? 'وسوم مفصولة بفاصلة' : 'Tags (comma-separated)'}
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
            placeholder="promo, whatsapp"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{t.cancel}</Button>
            <Button type="submit">{t.create}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Link Modal */}
      <Modal open={Boolean(editingLink)} onClose={() => setEditingLink(null)} title={isAr ? 'تعديل الرابط' : 'Edit Link'}>
        {editingLink && (
          <form onSubmit={handleEditSave} className="space-y-4">
            <Input
              label={isAr ? 'العنوان' : 'Title'}
              value={editingLink.title}
              onChange={(e) => setEditingLink({ ...editingLink, title: e.target.value })}
            />
            <Input
              label={isAr ? 'الرابط الوجهة' : 'Destination URL'}
              type="url"
              required
              dir="ltr"
              value={editingLink.destinationUrl}
              onChange={(e) => setEditingLink({ ...editingLink, destinationUrl: e.target.value })}
            />
            <Select
              label={isAr ? 'نوع التوجيه' : 'Redirect Code'}
              value={editingLink.redirectType}
              onChange={(e) => setEditingLink({ ...editingLink, redirectType: Number(e.target.value) })}
            >
              <option value={302}>302</option>
              <option value={301}>301</option>
            </Select>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditingLink(null)}>{t.cancel}</Button>
              <Button type="submit">{t.save}</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Folder Modal */}
      <Modal open={folderOpen} onClose={() => setFolderOpen(false)} title={isAr ? 'مجلد جديد' : 'New Folder'}>
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <Input
            label={isAr ? 'اسم المجلد' : 'Folder Name'}
            required
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFolderOpen(false)}>{t.cancel}</Button>
            <Button type="submit">{t.create}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
