import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Menu,
  Moon,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import { Button, Input, Modal, Surface, WaslaLogo } from '../components/DesignSystem.tsx';
import { formatCurrency } from '../lib/i18n.ts';

interface PlanRow {
  id: number;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  priceMonthlySdg: number;
  priceAnnualSdg: number;
  priceMonthlyUsd: number;
  priceAnnualUsd: number;
  maxMonthlyLinks: number;
  maxDynamicQr: number;
  maxBioPages: number;
  maxCustomDomains: number;
  maxTeamMembers: number;
  apiAccess: boolean;
  advancedAnalytics: boolean;
  customBranding: boolean;
}

export function PublicSite() {
  const { lang, setLang, theme, toggleTheme, currency, setCurrency, path, navigate, user, t, notify } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  // Public URL shortener state
  const [longUrl, setLongUrl] = useState('');
  const [shortening, setShortening] = useState(false);
  const [shortResult, setShortResult] = useState<{ shortUrl: string; destinationUrl: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Contact form state
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    organization: '',
    subject: '',
    message: '',
  });
  const [contactSending, setContactSending] = useState(false);

  // Abuse modal state
  const [abuseOpen, setAbuseOpen] = useState(false);
  const [abuseForm, setAbuseForm] = useState({ shortCode: '', targetUrl: '', reporterEmail: '', reason: '' });

  // Image error fallbacks
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [qrImgFailed, setQrImgFailed] = useState(false);

  useEffect(() => {
    fetch('/api/v1/public/plans')
      .then((r) => (r.ok ? r.json() : { plans: [] }))
      .then((d) => setPlans(d.plans ?? []))
      .catch(() => {});
  }, []);

  const handlePublicShorten = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!longUrl.trim()) return;
    setShortening(true);
    try {
      const res = await fetch('/api/v1/public/shorten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destinationUrl: longUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Failed to shorten URL', 'error');
        return;
      }
      setShortResult({ shortUrl: data.shortUrl, destinationUrl: data.destinationUrl });
      setLongUrl('');
      notify(lang === 'ar' ? 'تم إنشاء الرابط المختصر بنجاح' : 'Short link created', 'success');
    } catch {
      notify(lang === 'ar' ? 'تعذر الاتصال بالخادم' : 'Network error', 'error');
    } finally {
      setShortening(false);
    }
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactSending(true);
    try {
      const res = await fetch('/api/v1/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactForm),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Validation failed', 'error');
        return;
      }
      setContactForm({ name: '', email: '', organization: '', subject: '', message: '' });
      notify(lang === 'ar' ? 'تم استلام رسالتك وسنتواصل معك قريباً' : 'Message received. Our team will respond shortly.', 'success');
    } finally {
      setContactSending(false);
    }
  };

  const handleAbuseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/public/abuse-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(abuseForm),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || 'Failed to submit report', 'error');
      return;
    }
    setAbuseOpen(false);
    setAbuseForm({ shortCode: '', targetUrl: '', reporterEmail: '', reason: '' });
    notify(lang === 'ar' ? 'تم تسجيل البلاغ للمراجعة الأمنية' : 'Abuse report recorded for review.', 'success');
  };

  const isAr = lang === 'ar';

  const navItems = [
    { label: t.navFeatures, href: '/features' },
    { label: t.navPricing, href: '/pricing' },
    { label: t.navAbout, href: '/about' },
    { label: t.navFaq, href: '/faq' },
    { label: t.navContact, href: '/contact' },
  ];

  const capabilities = [
    {
      num: '01.',
      titleAr: 'إدارة الروابط الذكية',
      titleEn: 'Smart Link Management',
      descAr: 'أسماء مستعارة مخصصة، مجلدات، وسوم، تواريخ انتهاء، حماية بكلمة مرور، حد أقصى للنقرات، وباني وسوم UTM.',
      descEn: 'Custom aliases, folders, tags, expiration dates, password protection, click caps, and campaign UTM parameters.',
    },
    {
      num: '02.',
      titleAr: 'استوديو QR المتقدم',
      titleEn: 'Dynamic QR Code Studio',
      descAr: 'رموز ثابتة وديناميكية للروابط وواتساب وبطاقات vCard مع الألوان والشعار والتصدير بصيغ PNG و SVG و PDF.',
      descEn: 'Static and editable dynamic QR codes for URLs, WhatsApp, and vCards with PNG, SVG, and PDF vector exports.',
    },
    {
      num: '03.',
      titleAr: 'التحليلات الدقيقة',
      titleEn: 'Privacy-First Analytics',
      descAr: 'تحليل النقرات اليومية والزوار الفريدين والأجهزة والمصادر مع تصفية البوتات وتصدير ملفات CSV متوافقة مع إكسل.',
      descEn: 'Daily clicks, estimated unique visitors, devices, browsers, and referrers with bot filtering and CSV exports.',
    },
    {
      num: '04.',
      titleAr: 'صفحات البايو التفاعلية',
      titleEn: 'Responsive Bio Pages',
      descAr: 'صفحة عامة واحدة تجمع روابط متجرك وواتساب وأرقام التواصل ومنتجاتك بالعربية والإنجليزية.',
      descEn: 'Bilingual link-in-bio pages uniting your store, WhatsApp, phone contact, and product links under one URL.',
    },
    {
      num: '05.',
      titleAr: 'مساحات العمل والنطاقات',
      titleEn: 'Business Workspaces & Domains',
      descAr: 'عزل تام لبيانات الشركات، أدوار فريق دقيقة، والتحقق الحقيقي من سجلات DNS للنطاقات المخصصة.',
      descEn: 'Strict multi-tenant workspace isolation, granular team roles, and live DNS verification for custom domains.',
    },
    {
      num: '06.',
      titleAr: 'واجهة المطورين OpenAPI',
      titleEn: 'Developer REST API',
      descAr: 'نقاط نهاية مؤمّنة بالإصدار v1 لإنشاء الروابط ورموز QR واستخراج التحليلات آلياً بمفاتيح مقيّدة الصلاحيات.',
      descEn: 'Versioned /api/v1 endpoints with scoped keys, per-key rate limits, and OpenAPI documentation.',
    },
  ];

  const faqs = [
    {
      qAr: 'هل تعمل منصة وصلة بشكل ممتاز مع الإنترنت البطيء في السودان؟',
      aAr: 'نعم، تم تصميم محرك إعادة التوجيه ليكون فائق الخفة وبأقل عدد من الاستعلامات، كما أن الواجهات خالية من المؤثرات الثقيلة لتعمل بسرعة على الهواتف المتوسطة.',
      qEn: 'Is WASLA optimized for slow mobile connections in Sudan?',
      aEn: 'Yes. Both the redirect engine and web interface are lightweight, avoiding heavy assets so links open fast even on constrained mobile networks.',
    },
    {
      qAr: 'ما الفرق بين رمز QR الثابت والديناميكي؟',
      aAr: 'الرمز الثابت يحفظ الوجهة مباشرة داخل الصورة ولا يتغير، أما الرمز الديناميكي فيرتبط برابط وصلة قصير يتيح لك تعديل الوجهة لاحقاً وتتبع المسحات.',
      qEn: 'What is the difference between Static and Dynamic QR codes?',
      aEn: 'Static QR codes encode the target directly and cannot be changed. Dynamic QR codes point to a WASLA link so you can edit the destination anytime and track scans.',
    },
    {
      qAr: 'كيف يتم الدفع للاشتراكات في السودان؟',
      aAr: 'نوفر الدفع عبر التحويل البنكي (بنكك / فوري) مع رفع رقم المرجع للمراجعة والتفعيل الإداري، كما تدعم البنية بوابات الدفع الإلكتروني عند اعتماد التاجر.',
      qEn: 'How do subscription payments work in Sudan?',
      aEn: 'Users can subscribe in SDG via verified manual bank transfer (Bankak / Fawry reference review), alongside modular payment gateway adapters.',
    },
    {
      qAr: 'هل تحفظ المنصة عناوين IP الكاملة للزوار؟',
      aAr: 'لا. تلتزم وصلة بتقليل البيانات الشخصية وتحتفظ ببادئة الشبكة فقط أو تجزئة يومية مجهولة لقياس الزوار الفريدين دون تعقّب الأفراد.',
      qEn: 'Do you store raw visitor IP addresses?',
      aEn: 'No. WASLA minimizes personal data by storing only anonymized daily visitor hashes and network prefixes for abuse prevention.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] dark:bg-[#0B1622] text-[#172B3A] dark:text-[#E6EEF6]">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B1622]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            className="whitespace-nowrap shrink-0"
          >
            <WaslaLogo />
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(item.href);
                }}
                className={`whitespace-nowrap shrink-0 hover:text-[#2878C8] dark:hover:text-[#4A9DE0] transition-colors ${
                  path === item.href ? 'text-[#2878C8] dark:text-[#4A9DE0] font-semibold' : ''
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Button
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => navigate(user ? '/dashboard' : '/register')}
            >
              {user ? t.dashboard : t.getStarted}
            </Button>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1622] px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2">
              {navItems.map((item) => (
                <button
                  key={item.href}
                  onClick={() => {
                    navigate(item.href);
                    setMobileMenuOpen(false);
                  }}
                  className="text-start py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => { navigate(user ? '/dashboard' : '/login'); setMobileMenuOpen(false); }}>
                {user ? t.dashboard : t.signIn}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setLang(isAr ? 'en' : 'ar')}>
                {isAr ? 'English' : 'العربية'}
              </Button>
              <Button size="sm" variant="outline" onClick={toggleTheme}>
                {theme === 'light' ? (isAr ? 'الوضع الداكن' : 'Dark') : (isAr ? 'الوضع الفاتح' : 'Light')}
              </Button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* HOME PAGE */}
        {path === '/' && (
          <>
            {/* Hero Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-16">
              {/* Utility Bar below Header (keeps header strictly 3-zone) */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-8 text-xs text-[#718096] dark:text-slate-400 border-b border-slate-200/70 dark:border-slate-800/70 mb-10">
                <span>{t.heroKicker}</span>
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => setLang(isAr ? 'en' : 'ar')}
                    className="inline-flex items-center gap-1.5 hover:text-[#2878C8] font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {isAr ? 'English (LTR)' : 'العربية (RTL)'}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    onClick={toggleTheme}
                    className="inline-flex items-center gap-1.5 hover:text-[#2878C8] font-medium cursor-pointer whitespace-nowrap"
                  >
                    {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                    {theme === 'light' ? (isAr ? 'داكن' : 'Dark') : (isAr ? 'فاتح' : 'Light')}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    onClick={() => navigate(user ? '/dashboard' : '/login')}
                    className="text-[#2878C8] dark:text-[#4A9DE0] font-semibold hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {user ? user.email : t.signIn}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
                  <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#17364A] dark:text-white leading-tight">
                    {t.heroTitle}
                  </h1>
                  <p className="text-base sm:text-lg text-[#718096] dark:text-slate-300 max-w-2xl leading-relaxed">
                    {t.heroSubtitle}
                  </p>

                  {/* Live Public URL Shortener */}
                  <Surface className="p-4 sm:p-5">
                    <form onSubmit={handlePublicShorten} className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="url"
                        required
                        dir="ltr"
                        value={longUrl}
                        onChange={(e) => setLongUrl(e.target.value)}
                        placeholder={t.shortenPlaceholder}
                        className="flex-1 min-h-[44px] px-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F6F8FB] dark:bg-[#0B1622] text-[#172B3A] dark:text-white focus:outline-none focus:border-[#2878C8]"
                      />
                      <Button type="submit" size="lg" disabled={shortening}>
                        {shortening ? t.shortening : t.shortenButton}
                      </Button>
                    </form>
                    <p className="mt-2.5 text-xs text-[#718096] dark:text-slate-400">
                      {t.publicShortenNote}
                    </p>

                    {shortResult && (
                      <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <a
                            href={shortResult.shortUrl}
                            target="_blank"
                            rel="noreferrer"
                            dir="ltr"
                            className="font-mono text-sm font-semibold text-[#2878C8] dark:text-[#4A9DE0] hover:underline break-all"
                          >
                            {shortResult.shortUrl}
                          </a>
                          <div className="text-xs text-[#718096] dark:text-slate-400 truncate mt-0.5" dir="ltr">
                            {shortResult.destinationUrl}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCopy(shortResult.shortUrl)}
                        >
                          {copied ? <Check className="w-3.5 h-3.5 text-[#168A62]" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? t.copied : t.copyLink}
                        </Button>
                      </div>
                    )}
                  </Surface>

                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <Button size="lg" variant="secondary" onClick={() => navigate(user ? '/dashboard' : '/register')}>
                      {user ? t.dashboard : (isAr ? 'إنشاء حساب مجاني' : 'Create Free Account')}
                    </Button>
                    <Button size="lg" variant="outline" onClick={() => navigate('/pricing')}>
                      {t.navPricing}
                    </Button>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#17364A]">
                    {!heroImgFailed ? (
                      <img
                        src="/src/assets/images/wasla_hero_workspace_1796932317970.jpg"
                        alt="WASLA digital marketing analytics and QR studio workspace"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-8 text-white text-center">
                        <div>
                          <div className="text-2xl font-bold mb-2">WASLA | وصلة</div>
                          <div className="text-sm text-slate-300">{t.tagline}</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Capabilities Section */}
            <section className="bg-white dark:bg-[#112233] border-y border-slate-200 dark:border-slate-800 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6">
                <div className="max-w-2xl mb-12">
                  <h2 className="text-2xl sm:text-3xl font-bold text-[#17364A] dark:text-white">
                    {t.featuresTitle}
                  </h2>
                  <p className="mt-2 text-[#718096] dark:text-slate-300">{t.featuresSubtitle}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
                  {capabilities.map((cap) => (
                    <div key={cap.num} className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-5">
                      <div className="text-xs font-mono text-[#2878C8] dark:text-[#4A9DE0]">{cap.num}</div>
                      <h3 className="text-lg font-semibold text-[#17364A] dark:text-white">
                        {isAr ? cap.titleAr : cap.titleEn}
                      </h3>
                      <p className="text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                        {isAr ? cap.descAr : cap.descEn}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* QR Studio & Sudan Market Split Showcase */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-5">
                  <div className="h-full min-h-[260px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                    {!qrImgFailed ? (
                      <img
                        src="/src/assets/images/wasla_qr_retail_1796932317710.jpg"
                        alt="WASLA QR code table stand for retail and hospitality"
                        referrerPolicy="no-referrer"
                        onError={() => setQrImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="p-8 text-center text-sm text-[#718096]">QR Studio</div>
                    )}
                  </div>
                </div>
                <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-[#17364A] dark:text-white">
                      {t.qrShowcaseTitle}
                    </h2>
                    <p className="mt-3 text-[#718096] dark:text-slate-300 leading-relaxed">
                      {t.qrShowcaseDesc}
                    </p>
                  </div>
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-6">
                    <h3 className="text-lg font-semibold text-[#17364A] dark:text-white">
                      {t.sudanReadyTitle}
                    </h3>
                    <p className="mt-2 text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                      {t.sudanReadyDesc}
                    </p>
                  </div>
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-6">
                    <h3 className="text-lg font-semibold text-[#17364A] dark:text-white">
                      {t.analyticsShowcaseTitle}
                    </h3>
                    <p className="mt-2 text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                      {t.analyticsShowcaseDesc}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Pricing Preview */}
            <PricingSection
              plans={plans}
              billingCycle={billingCycle}
              setBillingCycle={setBillingCycle}
              currency={currency}
              setCurrency={setCurrency}
              lang={lang}
              t={t}
              onSelect={() => navigate(user ? '/dashboard' : '/register')}
            />

            {/* FAQ Preview */}
            <section className="max-w-5xl mx-auto px-4 sm:px-6 py-16">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#17364A] dark:text-white mb-8">
                {t.faqTitle}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {faqs.map((item, idx) => (
                  <Surface key={idx} className="p-6 space-y-2">
                    <h3 className="font-semibold text-[#17364A] dark:text-white">
                      {isAr ? item.qAr : item.qEn}
                    </h3>
                    <p className="text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                      {isAr ? item.aAr : item.aEn}
                    </p>
                  </Surface>
                ))}
              </div>
            </section>
          </>
        )}

        {/* DEDICATED FEATURES PAGE */}
        {path === '/features' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-12">
            <div className="max-w-3xl space-y-3">
              <h1 className="text-3xl sm:text-4xl font-bold text-[#17364A] dark:text-white">{t.featuresTitle}</h1>
              <p className="text-[#718096] dark:text-slate-300">{t.featuresSubtitle}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {capabilities.map((cap) => (
                <Surface key={cap.num} className="p-6 space-y-3">
                  <div className="text-xs font-mono text-[#2878C8] dark:text-[#4A9DE0]">{cap.num}</div>
                  <h2 className="text-lg font-semibold text-[#17364A] dark:text-white">
                    {isAr ? cap.titleAr : cap.titleEn}
                  </h2>
                  <p className="text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                    {isAr ? cap.descAr : cap.descEn}
                  </p>
                </Surface>
              ))}
            </div>
          </section>
        )}

        {/* DEDICATED PRICING PAGE */}
        {path === '/pricing' && (
          <PricingSection
            plans={plans}
            billingCycle={billingCycle}
            setBillingCycle={setBillingCycle}
            currency={currency}
            setCurrency={setCurrency}
            lang={lang}
            t={t}
            onSelect={() => navigate(user ? '/dashboard' : '/register')}
          />
        )}

        {/* ABOUT PAGE */}
        {path === '/about' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold text-[#17364A] dark:text-white">{t.aboutTitle}</h1>
            <Surface className="p-8 space-y-4 leading-relaxed text-sm sm:text-base text-[#172B3A] dark:text-slate-200">
              <p>
                {isAr
                  ? 'وصلة (WASLA) هي منصة برمجية متكاملة لإدارة الروابط المختصرة، واستوديو رموز الاستجابة السريعة (QR)، وصفحات البايو، والتحليلات التسويقية، تم بناؤها خصيصاً لتمكين الأفراد والمتاجر الإلكترونية والوكالات والشركات في السودان والمنطقة.'
                  : 'WASLA (وصلة) is a production-grade link management, QR Studio, link-in-bio, and marketing analytics SaaS platform engineered for individuals, online stores, agencies, and enterprises across Sudan and MENA.'}
              </p>
              <p>
                {isAr
                  ? 'نركز على الأداء السريع في الشبكات المحدودة، وتوطين التجربة العربية (RTL)، وحماية البيانات والروابط من التصيد والاحتيال، وتوفير بنية دفع مرنة تدعم الجنيه السوداني والتحويلات الموثقة.'
                  : 'We focus on fast mobile performance over constrained connections, complete Arabic RTL and English LTR parity, strict link abuse protection, and flexible billing tailored for Sudan.'}
              </p>
            </Surface>
          </section>
        )}

        {/* CONTACT PAGE */}
        {path === '/contact' && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold text-[#17364A] dark:text-white">{t.contactTitle}</h1>
            <Surface className="p-6 sm:p-8">
              <form onSubmit={handleContactSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={isAr ? 'الاسم الكامل' : 'Full Name'}
                    required
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  />
                  <Input
                    label={isAr ? 'البريد الإلكتروني' : 'Email Address'}
                    type="email"
                    required
                    value={contactForm.email}
                    onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={isAr ? 'الشركة / المتجر (اختياري)' : 'Organization (Optional)'}
                    value={contactForm.organization}
                    onChange={(e) => setContactForm({ ...contactForm, organization: e.target.value })}
                  />
                  <Input
                    label={isAr ? 'الموضوع' : 'Subject'}
                    required
                    value={contactForm.subject}
                    onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                  />
                </div>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-medium text-[#172B3A] dark:text-slate-200">
                    {isAr ? 'الرسالة' : 'Message'}
                  </span>
                  <textarea
                    required
                    rows={5}
                    value={contactForm.message}
                    onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                    className="w-full p-3.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1622] text-[#172B3A] dark:text-slate-100 focus:outline-none focus:border-[#2878C8]"
                  />
                </label>
                <Button type="submit" disabled={contactSending}>
                  {contactSending ? t.loading : (isAr ? 'إرسال الرسالة' : 'Send Message')}
                </Button>
              </form>
            </Surface>
          </section>
        )}

        {/* FAQ PAGE */}
        {path === '/faq' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold text-[#17364A] dark:text-white">{t.faqTitle}</h1>
            <div className="space-y-4">
              {faqs.map((item, i) => (
                <Surface key={i} className="p-6 space-y-2">
                  <h2 className="text-lg font-semibold text-[#17364A] dark:text-white">
                    {isAr ? item.qAr : item.qEn}
                  </h2>
                  <p className="text-sm text-[#718096] dark:text-slate-300 leading-relaxed">
                    {isAr ? item.aAr : item.aEn}
                  </p>
                </Surface>
              ))}
            </div>
          </section>
        )}

        {/* PRIVACY POLICY */}
        {path === '/privacy' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold text-[#17364A] dark:text-white">{t.privacyTitle}</h1>
            <Surface className="p-8 space-y-4 text-sm sm:text-base leading-relaxed">
              <p>
                {isAr
                  ? 'تلتزم منصة وصلة بجمع الحد الأدنى فقط من البيانات اللازمة لتشغيل خدمة اختصار الروابط وتحليلات التسويق ومنع إساءة الاستخدام.'
                  : 'WASLA collects only the minimum analytics telemetry required to operate link redirection, marketing insights, and abuse prevention.'}
              </p>
              <ul className="list-disc ps-5 space-y-2 text-[#718096] dark:text-slate-300">
                <li>
                  {isAr
                    ? 'لا يتم تخزين عناوين IP الكاملة في سجلات النقرات الدائمة؛ يتم احتساب تجزئة يومية مجهولة لحساب الزوار الفريدين المقدرين.'
                    : 'Raw IP addresses are not retained in click analytics tables; only an anonymized daily visitor hash is stored to estimate unique visitors.'}
                </li>
                <li>
                  {isAr
                    ? 'يتم تحديد البيانات التقنية مثل نوع الجهاز، نظام التشغيل، المتصفح، ومصدر الإحالة (Referrer) لأغراض الإحصاء وتصفية البوتات.'
                    : 'Technical headers (device category, OS, browser, referrer, and edge country code when provided) are recorded for reporting and bot filtering.'}
                </li>
                <li>
                  {isAr
                    ? 'يمكن للمستخدمين طلب حذف حساباتهم أو إغلاق مساحات العمل من إعدادات الحساب.'
                    : 'Users can request account deletion and manage active sessions at any time from Account Settings.'}
                </li>
              </ul>
            </Surface>
          </section>
        )}

        {/* TERMS OF SERVICE */}
        {path === '/terms' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold text-[#17364A] dark:text-white">{t.termsTitle}</h1>
            <Surface className="p-8 space-y-4 text-sm sm:text-base leading-relaxed text-[#718096] dark:text-slate-300">
              <p>
                {isAr
                  ? 'باستخدامك لمنصة وصلة، فإنك توافق على عدم إنشاء روابط أو رموز QR توجّه إلى مواقع التصيد أو البرمجيات الخبيثة أو المحتوى المخالف أو الشبكات الداخلية.'
                  : 'By using WASLA, you agree not to shorten links or generate QR codes pointing to phishing pages, malware, spam, or internal network addresses.'}
              </p>
              <p>
                {isAr
                  ? 'تحتفظ إدارة المنصة بحق تعطيل أي رابط مسيء أو حظر النطاقات المخالفة حفاظاً على أمان المستخدمين.'
                  : 'WASLA reserves the right to disable reported malicious links and block abusive domains to protect visitors.'}
              </p>
            </Surface>
          </section>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1622] py-10 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <WaslaLogo />
            <p className="text-xs text-[#718096] dark:text-slate-400">
              {t.tagline} · Africa/Khartoum (UTC+2) · support@wasla.sd
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#718096] dark:text-slate-400">
            <button onClick={() => navigate('/features')} className="hover:text-[#2878C8] cursor-pointer">{t.navFeatures}</button>
            <button onClick={() => navigate('/pricing')} className="hover:text-[#2878C8] cursor-pointer">{t.navPricing}</button>
            <button onClick={() => navigate('/privacy')} className="hover:text-[#2878C8] cursor-pointer">{t.privacyTitle}</button>
            <button onClick={() => navigate('/terms')} className="hover:text-[#2878C8] cursor-pointer">{t.termsTitle}</button>
            <button onClick={() => navigate('/contact')} className="hover:text-[#2878C8] cursor-pointer">{t.navContact}</button>
            <button
              onClick={() => setAbuseOpen(true)}
              className="inline-flex items-center gap-1 text-[#D94B55] hover:underline cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {t.reportAbuse}
            </button>
          </div>
        </div>
      </footer>

      <Modal open={abuseOpen} onClose={() => setAbuseOpen(false)} title={t.reportAbuse}>
        <form onSubmit={handleAbuseSubmit} className="space-y-4">
          <Input
            label={isAr ? 'الرمز القصير (اختياري)' : 'Short Code (Optional)'}
            value={abuseForm.shortCode}
            onChange={(e) => setAbuseForm({ ...abuseForm, shortCode: e.target.value })}
            placeholder="e.g. abc123"
          />
          <Input
            label={isAr ? 'الرابط المشتبه به' : 'Target or Short URL'}
            required
            value={abuseForm.targetUrl}
            onChange={(e) => setAbuseForm({ ...abuseForm, targetUrl: e.target.value })}
          />
          <Input
            label={isAr ? 'بريدك للتواصل (اختياري)' : 'Your Email (Optional)'}
            type="email"
            value={abuseForm.reporterEmail}
            onChange={(e) => setAbuseForm({ ...abuseForm, reporterEmail: e.target.value })}
          />
          <Input
            label={isAr ? 'سبب البلاغ' : 'Reason'}
            required
            value={abuseForm.reason}
            onChange={(e) => setAbuseForm({ ...abuseForm, reason: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAbuseOpen(false)}>{t.cancel}</Button>
            <Button type="submit" variant="danger">{isAr ? 'إرسال البلاغ' : 'Submit Report'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function PricingSection({
  plans,
  billingCycle,
  setBillingCycle,
  currency,
  setCurrency,
  lang,
  t,
  onSelect,
}: {
  plans: PlanRow[];
  billingCycle: 'monthly' | 'annual';
  setBillingCycle: (c: 'monthly' | 'annual') => void;
  currency: 'SDG' | 'USD' | 'AED' | 'SAR' | 'EGP';
  setCurrency: (c: 'SDG' | 'USD') => void;
  lang: 'ar' | 'en';
  t: { pricingTitle: string; monthly: string; annual: string; perMonth: string; perYear: string; choosePlan: string };
  onSelect: () => void;
}) {
  const isAr = lang === 'ar';
  const activeCurrency = currency === 'USD' ? 'USD' : 'SDG';

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-[#17364A] dark:text-white">{t.pricingTitle}</h2>
          <p className="mt-2 text-sm text-[#718096] dark:text-slate-400">
            {isAr ? 'الحدود والأسعار قابلة للتخصيص وتُقرأ مباشرة من قاعدة البيانات.' : 'All limits and rates are dynamically configured from the platform database.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-white dark:bg-[#112233] text-[#17364A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.monthly}
            </button>
            <button
              onClick={() => setBillingCycle('annual')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                billingCycle === 'annual'
                  ? 'bg-white dark:bg-[#112233] text-[#17364A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.annual}
            </button>
          </div>

          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              onClick={() => setCurrency('SDG')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                activeCurrency === 'SDG'
                  ? 'bg-white dark:bg-[#112233] text-[#17364A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              SDG
            </button>
            <button
              onClick={() => setCurrency('USD')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                activeCurrency === 'USD'
                  ? 'bg-white dark:bg-[#112233] text-[#17364A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              USD
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {plans.map((plan) => {
          const price =
            activeCurrency === 'SDG'
              ? billingCycle === 'annual'
                ? plan.priceAnnualSdg
                : plan.priceMonthlySdg
              : billingCycle === 'annual'
                ? plan.priceAnnualUsd
                : plan.priceMonthlyUsd;

          return (
            <Surface key={plan.id} className="p-6 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div>
                  <h3 className="text-xl font-bold text-[#17364A] dark:text-white">
                    {isAr ? plan.nameAr : plan.nameEn}
                  </h3>
                  <p className="text-xs text-[#718096] dark:text-slate-400 mt-1">
                    {isAr ? plan.descriptionAr : plan.descriptionEn}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#17364A] dark:text-white">
                    {formatCurrency(price, activeCurrency, lang)}
                  </span>
                  <span className="text-xs text-[#718096] dark:text-slate-400 ms-1.5">
                    {billingCycle === 'annual' ? t.perYear : t.perMonth}
                  </span>
                </div>

                <ul className="space-y-2 text-sm text-[#172B3A] dark:text-slate-200 font-mono tabular-nums">
                  <li>{isAr ? `الروابط الشهرية: ${plan.maxMonthlyLinks}` : `Monthly links: ${plan.maxMonthlyLinks}`}</li>
                  <li>{isAr ? `رموز QR الديناميكية: ${plan.maxDynamicQr}` : `Dynamic QR codes: ${plan.maxDynamicQr}`}</li>
                  <li>{isAr ? `صفحات البايو: ${plan.maxBioPages}` : `Bio pages: ${plan.maxBioPages}`}</li>
                  <li>{isAr ? `النطاقات المخصصة: ${plan.maxCustomDomains}` : `Custom domains: ${plan.maxCustomDomains}`}</li>
                  <li>{isAr ? `أعضاء الفريق: ${plan.maxTeamMembers}` : `Team seats: ${plan.maxTeamMembers}`}</li>
                  <li>{isAr ? `الوصول إلى API: ${plan.apiAccess ? 'متاح' : 'غير متاح'}` : `Developer API: ${plan.apiAccess ? 'Included' : 'Not included'}`}</li>
                </ul>
              </div>

              <Button
                variant={plan.slug === 'pro' ? 'primary' : 'outline'}
                className="w-full"
                onClick={onSelect}
              >
                {t.choosePlan}
              </Button>
            </Surface>
          );
        })}
      </div>
    </section>
  );
}
