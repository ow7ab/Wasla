import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { Copy, Download, ExternalLink, Plus, Trash2 } from 'lucide-react';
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

interface QrRow {
  id: number;
  linkId: number | null;
  title: string;
  qrType: string;
  mode: 'static' | 'dynamic';
  payload: string;
  foregroundColor: string;
  backgroundColor: string;
  errorCorrection: 'L' | 'M' | 'Q' | 'H';
  size: number;
  margin: number;
  frameLabel: string;
  scanCount: number;
  downloadCount: number;
  createdAt: string;
}

export function QrStudioSection() {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';

  const [qrList, setQrList] = useState<QrRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewPng, setPreviewPng] = useState('');
  const [creating, setCreating] = useState(false);

  const [editDynamicQr, setEditDynamicQr] = useState<QrRow | null>(null);
  const [newDestUrl, setNewDestUrl] = useState('');

  const [form, setForm] = useState({
    title: '',
    qrType: 'url' as 'url' | 'whatsapp' | 'phone' | 'email' | 'text' | 'vcard' | 'social' | 'location' | 'shortlink',
    mode: 'static' as 'static' | 'dynamic',
    rawInput: 'https://wasla.sd',
    foregroundColor: '#17364A',
    backgroundColor: '#FFFFFF',
    errorCorrection: 'M' as 'L' | 'M' | 'Q' | 'H',
    size: 320,
    margin: 2,
    frameLabel: '',
  });

  const buildPayload = useCallback(() => {
    const val = form.rawInput.trim();
    switch (form.qrType) {
      case 'whatsapp':
        return `https://wa.me/${val.replace(/[^\d]/g, '')}`;
      case 'phone':
        return `tel:${val}`;
      case 'email':
        return `mailto:${val}`;
      case 'location':
        return val.startsWith('http') ? val : `https://maps.google.com/?q=${encodeURIComponent(val)}`;
      case 'vcard':
        return `BEGIN:VCARD\nVERSION:3.0\nFN:${form.title || 'Contact'}\nTEL:${val}\nEND:VCARD`;
      default:
        return val || 'https://wasla.sd';
    }
  }, [form.qrType, form.rawInput, form.title]);

  useEffect(() => {
    const payload = buildPayload();
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: form.errorCorrection,
      margin: form.margin,
      width: 280,
      color: { dark: form.foregroundColor, light: form.backgroundColor },
    })
      .then(setPreviewPng)
      .catch(() => {});
  }, [buildPayload, form.errorCorrection, form.margin, form.foregroundColor, form.backgroundColor]);

  const loadQrs = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    try {
      const res = await wsFetch('/api/v1/qr');
      const data = await res.json();
      setQrList(data.qrCodes ?? []);
    } finally {
      setLoading(false);
    }
  }, [wsFetch, activeWorkspaceId]);

  useEffect(() => {
    void loadQrs();
  }, [loadQrs]);

  const handleSaveQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const payload = buildPayload();
      const res = await wsFetch('/api/v1/qr', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title || `QR ${form.qrType.toUpperCase()}`,
          qrType: form.qrType,
          mode: form.mode,
          payload,
          foregroundColor: form.foregroundColor,
          backgroundColor: form.backgroundColor,
          errorCorrection: form.errorCorrection,
          size: form.size,
          margin: form.margin,
          frameLabel: form.frameLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Failed to generate QR', 'error');
        return;
      }
      setForm({ ...form, title: '' });
      notify(isAr ? 'تم حفظ رمز QR بنجاح' : 'QR code created', 'success');
      void loadQrs();
    } finally {
      setCreating(false);
    }
  };

  const downloadQr = async (row: QrRow, format: 'png' | 'svg' | 'pdf') => {
    await wsFetch(`/api/v1/qr/${row.id}/download`, { method: 'POST' }).catch(() => {});
    if (format === 'svg') {
      const svg = await QRCode.toString(row.payload, {
        type: 'svg',
        errorCorrectionLevel: row.errorCorrection,
        margin: row.margin,
        width: row.size,
        color: { dark: row.foregroundColor, light: row.backgroundColor },
      });
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${row.title.replace(/\s+/g, '_')}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    } else if (format === 'png') {
      const pngUrl = await QRCode.toDataURL(row.payload, {
        errorCorrectionLevel: row.errorCorrection,
        margin: row.margin,
        width: row.size,
        color: { dark: row.foregroundColor, light: row.backgroundColor },
      });
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `${row.title.replace(/\s+/g, '_')}.png`;
      a.click();
    } else {
      const pngUrl = await QRCode.toDataURL(row.payload, {
        errorCorrectionLevel: row.errorCorrection,
        margin: row.margin,
        width: 480,
        color: { dark: row.foregroundColor, light: row.backgroundColor },
      });
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      pdf.setFontSize(16);
      pdf.text(row.title, 105, 30, { align: 'center' });
      pdf.addImage(pngUrl, 'PNG', 55, 45, 100, 100);
      if (row.frameLabel) {
        pdf.setFontSize(12);
        pdf.text(row.frameLabel, 105, 155, { align: 'center' });
      }
      pdf.save(`${row.title.replace(/\s+/g, '_')}.pdf`);
    }
    void loadQrs();
  };

  const handleUpdateDynamic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDynamicQr) return;
    const res = await wsFetch(`/api/v1/qr/${editDynamicQr.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ destinationUrl: newDestUrl }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to update dynamic QR destination', 'error');
      return;
    }
    setEditDynamicQr(null);
    setNewDestUrl('');
    notify(isAr ? 'تم تحديث وجهة رمز QR الديناميكي' : 'Dynamic QR destination updated', 'success');
    void loadQrs();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navQr}</h1>

      {/* Studio Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Surface className="lg:col-span-8 p-6">
          <form onSubmit={handleSaveQr} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label={isAr ? 'عنوان الرمز' : 'QR Title'}
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={isAr ? 'قائمة المقهى' : 'Cafe Menu QR'}
              />
              <Select
                label={isAr ? 'النوع' : 'QR Type'}
                value={form.qrType}
                onChange={(e) => setForm({ ...form, qrType: e.target.value as typeof form.qrType })}
              >
                <option value="url">Website URL</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="phone">Phone</option>
                <option value="email">Email</option>
                <option value="vcard">vCard Contact</option>
                <option value="social">Social Profile</option>
                <option value="location">Location</option>
                <option value="text">Plain Text</option>
              </Select>
              <Select
                label={isAr ? 'الوضع' : 'Mode'}
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value as 'static' | 'dynamic' })}
              >
                <option value="static">{isAr ? 'ثابت (Static)' : 'Static'}</option>
                <option value="dynamic">{isAr ? 'ديناميكي قابل للتعديل (Dynamic)' : 'Dynamic (Editable + Tracked)'}</option>
              </Select>
            </div>

            <Input
              label={isAr ? 'المحتوى / الرابط / الرقم' : 'Target Value'}
              required
              dir="ltr"
              value={form.rawInput}
              onChange={(e) => setForm({ ...form, rawInput: e.target.value })}
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium">{isAr ? 'لون الرمز' : 'Foreground'}</span>
                <input
                  type="color"
                  value={form.foregroundColor}
                  onChange={(e) => setForm({ ...form, foregroundColor: e.target.value })}
                  className="w-full h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 p-1 bg-white dark:bg-[#0B1622]"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium">{isAr ? 'لون الخلفية' : 'Background'}</span>
                <input
                  type="color"
                  value={form.backgroundColor}
                  onChange={(e) => setForm({ ...form, backgroundColor: e.target.value })}
                  className="w-full h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 p-1 bg-white dark:bg-[#0B1622]"
                />
              </label>
              <Select
                label={isAr ? 'تصحيح الخطأ' : 'Error Correction'}
                value={form.errorCorrection}
                onChange={(e) => setForm({ ...form, errorCorrection: e.target.value as 'L' | 'M' | 'Q' | 'H' })}
              >
                <option value="L">L (7%)</option>
                <option value="M">M (15%)</option>
                <option value="Q">Q (25%)</option>
                <option value="H">H (30%)</option>
              </Select>
              <Input
                label={isAr ? 'نص الإطار' : 'Frame Label'}
                value={form.frameLabel}
                onChange={(e) => setForm({ ...form, frameLabel: e.target.value })}
                placeholder="SCAN ME"
              />
            </div>

            <Button type="submit" disabled={creating}>
              <Plus className="w-4 h-4" />
              {creating ? t.loading : (isAr ? 'توليد وحفظ رمز QR' : 'Generate & Save QR')}
            </Button>
          </form>
        </Surface>

        <Surface className="lg:col-span-4 p-6 flex flex-col items-center justify-center text-center space-y-3">
          {previewPng && (
            <img
              src={previewPng}
              alt="Live QR code preview"
              className="w-48 h-48 rounded-lg border border-slate-200 dark:border-slate-800"
            />
          )}
          {form.frameLabel && (
            <div className="text-sm font-semibold text-[#17364A] dark:text-white">{form.frameLabel}</div>
          )}
          <div className="text-xs text-[#718096] dark:text-slate-400">
            {form.mode === 'dynamic'
              ? isAr ? 'ديناميكي: يرتبط برابط وصلة قصير قابل للتعديل' : 'Dynamic: Backs onto an editable WASLA short link'
              : isAr ? 'ثابت: يشفّر المحتوى مباشرة داخل الرمز' : 'Static: Encodes content directly'}
          </div>
        </Surface>
      </div>

      {/* Saved QR Library */}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : qrList.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد رموز QR محفوظة' : 'No QR codes yet'}
          description={isAr ? 'استخدم الاستوديو أعلاه لإنشاء رموز PNG و SVG و PDF.' : 'Generate your first static or dynamic QR code above.'}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {qrList.map((qr) => (
            <Surface key={qr.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="font-semibold text-[#17364A] dark:text-white truncate">{qr.title}</div>
                <div className="text-xs text-[#718096] dark:text-slate-400 font-mono tabular-nums">
                  {qr.mode.toUpperCase()} · {qr.qrType} · {qr.scanCount} {isAr ? 'مسحة' : 'scans'} · {qr.downloadCount} {isAr ? 'تنزيل' : 'downloads'}
                </div>
                <div className="text-xs text-[#718096] truncate max-w-xs" dir="ltr">{qr.payload}</div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button size="sm" variant="outline" onClick={() => downloadQr(qr, 'png')}>
                  <Download className="w-3.5 h-3.5" /> PNG
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadQr(qr, 'svg')}>SVG</Button>
                <Button size="sm" variant="outline" onClick={() => downloadQr(qr, 'pdf')}>PDF</Button>
                {qr.mode === 'dynamic' && (
                  <Button size="sm" variant="ghost" onClick={() => setEditDynamicQr(qr)}>
                    {t.edit}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await wsFetch(`/api/v1/qr/${qr.id}`, { method: 'DELETE' });
                    void loadQrs();
                  }}
                >
                  <Trash2 className="w-4 h-4 text-[#D94B55]" />
                </Button>
              </div>
            </Surface>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(editDynamicQr)}
        onClose={() => setEditDynamicQr(null)}
        title={isAr ? 'تحديث وجهة QR الديناميكي' : 'Update Dynamic QR Destination'}
      >
        <form onSubmit={handleUpdateDynamic} className="space-y-4">
          <Input
            label={isAr ? 'الرابط الجديد' : 'New Destination URL'}
            type="url"
            required
            dir="ltr"
            value={newDestUrl}
            onChange={(e) => setNewDestUrl(e.target.value)}
            placeholder="https://new-menu.sd"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditDynamicQr(null)}>{t.cancel}</Button>
            <Button type="submit">{t.save}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AnalyticsSection() {
  const { lang, t, wsFetch, activeWorkspaceId } = useApp();
  const isAr = lang === 'ar';
  const [days, setDays] = useState(30);
  const [excludeBots, setExcludeBots] = useState(true);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<{
    summary: { totalClicks: number; uniqueVisitors: number; previousPeriodClicks: number };
    byDay: { day: string; clicks: number; uniqueVisitors: number }[];
    byReferrer: { label: string; count: number }[];
    byDevice: { label: string; count: number }[];
    byOs: { label: string; count: number }[];
    byBrowser: { label: string; count: number }[];
    byCountry: { label: string; count: number }[];
    byCampaign: { label: string; count: number }[];
  } | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    wsFetch(`/api/v1/analytics?days=${days}&excludeBots=${excludeBots}`)
      .then((r) => r.json())
      .then(setAnalytics)
      .finally(() => setLoading(false));
  }, [wsFetch, activeWorkspaceId, days, excludeBots]);

  const downloadCsv = async () => {
    const res = await wsFetch('/api/v1/analytics/export.csv');
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wasla-analytics.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navAnalytics}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>{isAr ? 'آخر 7 أيام' : 'Last 7 days'}</option>
            <option value={30}>{isAr ? 'آخر 30 يوماً' : 'Last 30 days'}</option>
            <option value={90}>{isAr ? 'آخر 90 يوماً' : 'Last 90 days'}</option>
          </Select>
          <Button
            size="sm"
            variant={excludeBots ? 'secondary' : 'outline'}
            onClick={() => setExcludeBots((v) => !v)}
          >
            {excludeBots ? (isAr ? 'تصفية البوتات: مفعّلة' : 'Bot Filter: On') : (isAr ? 'تصفية البوتات: معطّلة' : 'Bot Filter: Off')}
          </Button>
          <Button size="sm" variant="outline" onClick={downloadCsv}>
            <Download className="w-4 h-4" />
            {t.exportCsv}
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : !analytics ? (
        <EmptyState title={t.noData} description="" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Surface className="p-4">
              <div className="text-xs text-[#718096]">{t.totalClicks}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{analytics.summary.totalClicks}</div>
            </Surface>
            <Surface className="p-4">
              <div className="text-xs text-[#718096]">{t.uniqueVisitors}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{analytics.summary.uniqueVisitors}</div>
            </Surface>
            <Surface className="p-4">
              <div className="text-xs text-[#718096]">{isAr ? 'الفترة السابقة' : 'Previous Period'}</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{analytics.summary.previousPeriodClicks}</div>
            </Surface>
          </div>

          <Surface className="p-5 space-y-3">
            <h2 className="text-base font-semibold">{isAr ? 'النقرات اليومية' : 'Daily Clicks'}</h2>
            <BarSeriesChart
              data={analytics.byDay.map((d) => ({ label: d.day, value: d.clicks }))}
              emptyLabel={t.noData}
            />
          </Surface>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <BreakdownCard title={isAr ? 'مصادر الإحالة' : 'Referrers'} rows={analytics.byReferrer} emptyText={t.noData} />
            <BreakdownCard title={isAr ? 'الأجهزة' : 'Devices'} rows={analytics.byDevice} emptyText={t.noData} />
            <BreakdownCard title={isAr ? 'أنظمة التشغيل' : 'Operating Systems'} rows={analytics.byOs} emptyText={t.noData} />
            <BreakdownCard title={isAr ? 'المتصفحات' : 'Browsers'} rows={analytics.byBrowser} emptyText={t.noData} />
            <BreakdownCard title={isAr ? 'المناطق المتاحة' : 'Regions (Header)'} rows={analytics.byCountry} emptyText={t.noData} />
            <BreakdownCard title={isAr ? 'الحملات (UTM)' : 'Campaigns'} rows={analytics.byCampaign} emptyText={t.noData} />
          </div>
        </>
      )}
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
  emptyText,
}: {
  title: string;
  rows: { label: string; count: number }[];
  emptyText: string;
}) {
  const total = Math.max(1, rows.reduce((acc, r) => acc + r.count, 0));
  return (
    <Surface className="p-4 space-y-3">
      <h3 className="text-sm font-semibold text-[#17364A] dark:text-white">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-[#718096]">{emptyText}</p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <div key={r.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate max-w-[180px]">{r.label || 'Direct'}</span>
                <span className="font-mono tabular-nums text-[#718096]">{r.count}</span>
              </div>
              <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.round((r.count / total) * 100)}%` }}
                  className="h-full bg-[#2878C8]"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Surface>
  );
}

export function BioPagesSection() {
  const { lang, t, wsFetch, activeWorkspaceId, notify } = useApp();
  const isAr = lang === 'ar';

  const [pages, setPages] = useState<
    {
      id: number;
      slug: string;
      displayName: string;
      displayNameAr: string;
      bio: string;
      bioAr: string;
      theme: string;
      accentColor: string;
      buttonStyle: string;
      viewCount: number;
      items: { id: number; itemType: string; labelEn: string; labelAr: string; url: string; isEnabled: boolean; clickCount: number }[];
    }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [newPage, setNewPage] = useState({
    slug: '',
    displayName: '',
    displayNameAr: '',
    bio: '',
    bioAr: '',
    theme: 'navy-clean',
    accentColor: '#2878C8',
  });

  const [newItem, setNewItem] = useState({
    itemType: 'link',
    labelEn: '',
    labelAr: '',
    url: '',
  });

  const loadPages = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    try {
      const res = await wsFetch('/api/v1/bio-pages');
      const data = await res.json();
      setPages(data.bioPages ?? []);
      setSelectedId((prev) => prev ?? data.bioPages?.[0]?.id ?? null);
    } finally {
      setLoading(false);
    }
  }, [wsFetch, activeWorkspaceId]);

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await wsFetch('/api/v1/bio-pages', {
      method: 'POST',
      body: JSON.stringify(newPage),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to create Bio Page', 'error');
      return;
    }
    setCreateOpen(false);
    setNewPage({ slug: '', displayName: '', displayNameAr: '', bio: '', bioAr: '', theme: 'navy-clean', accentColor: '#2878C8' });
    setSelectedId(data.bioPage.id);
    notify(isAr ? 'تم إنشاء صفحة البايو' : 'Bio page created', 'success');
    void loadPages();
  };

  const activePage = pages.find((p) => p.id === selectedId) ?? pages[0] ?? null;

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePage) return;
    const res = await wsFetch(`/api/v1/bio-pages/${activePage.id}/items`, {
      method: 'POST',
      body: JSON.stringify(newItem),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to add link item', 'error');
      return;
    }
    setNewItem({ itemType: 'link', labelEn: '', labelAr: '', url: '' });
    void loadPages();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">{t.navBio}</h1>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" />
          {isAr ? 'صفحة بايو جديدة' : 'New Bio Page'}
        </Button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : pages.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد صفحات بايو بعد' : 'No Bio Pages yet'}
          description={isAr ? 'اجمع روابط متجرك وواتساب ومنتجاتك في صفحة عامة أنيقة.' : 'Build a bilingual link-in-bio page with WhatsApp, phone, and store links.'}
          action={<Button onClick={() => setCreateOpen(true)}>{isAr ? 'إنشاء صفحة بايو' : 'Create Bio Page'}</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap gap-2">
              {pages.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`px-3 py-1.5 text-xs rounded-lg border cursor-pointer ${
                    activePage?.id === p.id
                      ? 'bg-[#2878C8] text-white border-[#2878C8]'
                      : 'bg-white dark:bg-[#112233] border-slate-200 dark:border-slate-800'
                  }`}
                >
                  /u/{p.slug}
                </button>
              ))}
            </div>

            {activePage && (
              <Surface className="p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="font-semibold">{isAr ? activePage.displayNameAr || activePage.displayName : activePage.displayName}</div>
                    <div className="text-xs text-[#718096] font-mono tabular-nums">
                      /u/{activePage.slug} · {activePage.viewCount} {isAr ? 'مشاهدة' : 'views'}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigator.clipboard.writeText(`${window.location.origin}/u/${activePage.slug}`)}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {t.copyLink}
                    </Button>
                    <a
                      href={`/u/${activePage.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#2878C8] px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {isAr ? 'معاينة' : 'Open'}
                    </a>
                  </div>
                </div>

                {/* Add Link Item */}
                <form onSubmit={handleAddItem} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label={isAr ? 'نوع الزر' : 'Button Type'}
                    value={newItem.itemType}
                    onChange={(e) => setNewItem({ ...newItem, itemType: e.target.value })}
                  >
                    <option value="link">Website Link</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="phone">Phone Call (tel:)</option>
                    <option value="product">Product Link</option>
                    <option value="social">Social Profile</option>
                  </Select>
                  <Input
                    label={isAr ? 'النص بالإنجليزية' : 'Label (EN)'}
                    required
                    value={newItem.labelEn}
                    onChange={(e) => setNewItem({ ...newItem, labelEn: e.target.value })}
                  />
                  <Input
                    label={isAr ? 'النص بالعربية' : 'Label (AR)'}
                    value={newItem.labelAr}
                    onChange={(e) => setNewItem({ ...newItem, labelAr: e.target.value })}
                  />
                  <Input
                    label={isAr ? 'الرابط أو tel:' : 'URL or tel:'}
                    required
                    dir="ltr"
                    value={newItem.url}
                    onChange={(e) => setNewItem({ ...newItem, url: e.target.value })}
                    placeholder="https://wa.me/249..."
                  />
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm">
                      <Plus className="w-4 h-4" />
                      {isAr ? 'إضافة عنصر' : 'Add Item'}
                    </Button>
                  </div>
                </form>

                {/* Existing Items */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {activePage.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/60 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {isAr ? item.labelAr || item.labelEn : item.labelEn}
                        </div>
                        <div className="text-xs text-[#718096] font-mono truncate" dir="ltr">
                          {item.itemType} · {item.url} · {item.clickCount} clicks
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await wsFetch(`/api/v1/bio-pages/${activePage.id}/items/${item.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isEnabled: !item.isEnabled }),
                            });
                            void loadPages();
                          }}
                        >
                          {item.isEnabled ? (isAr ? 'مفعّل' : 'Enabled') : (isAr ? 'مخفي' : 'Hidden')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await wsFetch(`/api/v1/bio-pages/${activePage.id}/items/${item.id}`, {
                              method: 'DELETE',
                            });
                            void loadPages();
                          }}
                        >
                          <Trash2 className="w-4 h-4 text-[#D94B55]" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Surface>
            )}
          </div>

          {/* Mobile Frame Preview */}
          {activePage && (
            <div className="lg:col-span-5">
              <Surface className="p-6 max-w-sm mx-auto space-y-5 text-center">
                <div className="text-xs text-[#718096]">{isAr ? 'معاينة الجوال' : 'Mobile Preview'}</div>
                <div
                  style={{ backgroundColor: activePage.accentColor }}
                  className="w-16 h-16 rounded-full mx-auto flex items-center justify-center text-white font-bold text-lg"
                >
                  {(activePage.displayName || 'W').slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="font-bold text-lg">{isAr ? activePage.displayNameAr || activePage.displayName : activePage.displayName}</div>
                  <p className="text-xs text-[#718096] mt-1">{isAr ? activePage.bioAr || activePage.bio : activePage.bio}</p>
                </div>
                <div className="space-y-2.5">
                  {activePage.items
                    .filter((i) => i.isEnabled)
                    .map((item) => (
                      <div
                        key={item.id}
                        style={{ borderColor: activePage.accentColor }}
                        className="px-4 py-2.5 rounded-xl border text-sm font-medium"
                      >
                        {isAr ? item.labelAr || item.labelEn : item.labelEn}
                      </div>
                    ))}
                </div>
              </Surface>
            </div>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={isAr ? 'إنشاء صفحة بايو' : 'Create Bio Page'}>
        <form onSubmit={handleCreatePage} className="space-y-4">
          <Input
            label={isAr ? 'المعرف (Slug)' : 'Public URL Slug'}
            required
            dir="ltr"
            value={newPage.slug}
            onChange={(e) => setNewPage({ ...newPage, slug: e.target.value })}
            placeholder="khartoum-cafe"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={isAr ? 'الاسم (إنجليزي)' : 'Display Name (EN)'}
              required
              value={newPage.displayName}
              onChange={(e) => setNewPage({ ...newPage, displayName: e.target.value })}
            />
            <Input
              label={isAr ? 'الاسم (عربي)' : 'Display Name (AR)'}
              value={newPage.displayNameAr}
              onChange={(e) => setNewPage({ ...newPage, displayNameAr: e.target.value })}
            />
          </div>
          <Input
            label={isAr ? 'نبذة قصيرة' : 'Bio Description'}
            value={newPage.bio}
            onChange={(e) => setNewPage({ ...newPage, bio: e.target.value })}
          />
          <Select
            label={isAr ? 'المظهر' : 'Theme'}
            value={newPage.theme}
            onChange={(e) => setNewPage({ ...newPage, theme: e.target.value })}
          >
            <option value="navy-clean">Navy Clean</option>
            <option value="sky-light">Sky Light</option>
            <option value="midnight">Midnight</option>
            <option value="sand">Warm Sand</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{t.cancel}</Button>
            <Button type="submit">{t.create}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
