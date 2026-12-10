import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, Phone, ShoppingBag } from 'lucide-react';
import { WaslaLogo } from '../components/DesignSystem.tsx';

interface BioItem {
  id: number;
  itemType: string;
  labelEn: string;
  labelAr: string;
  url: string;
}

interface BioPageData {
  id: number;
  slug: string;
  displayName: string;
  displayNameAr: string;
  bio: string;
  bioAr: string;
  theme: string;
  accentColor: string;
  buttonStyle: string;
  defaultLanguage: 'ar' | 'en';
  showBranding: boolean;
}

export function PublicBioPage({ slug }: { slug: string }) {
  const [page, setPage] = useState<BioPageData | null>(null);
  const [items, setItems] = useState<BioItem[]>([]);
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    fetch(`/api/v1/public/bio/${encodeURIComponent(slug)}`)
      .then((r) => {
        if (!r.ok) throw new Error('Not found');
        return r.json();
      })
      .then((d) => {
        setPage(d.page);
        setItems(d.items ?? []);
        if (d.page?.defaultLanguage === 'en') setLang('en');
      })
      .catch(() => setNotFound(true));
  }, [slug]);

  if (notFound) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] text-[#172B3A] p-6">
        <div className="text-center space-y-2">
          <h1 className="text-xl font-bold">404 — Bio Page Not Found</h1>
          <p className="text-sm text-[#718096]">This WASLA Bio link does not exist or is unpublished.</p>
        </div>
      </div>
    );
  }

  if (!page) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] text-[#172B3A]">
        <span className="text-sm text-[#718096]">Loading...</span>
      </div>
    );
  }

  const themeClass =
    page.theme === 'midnight'
      ? 'bg-[#0B1622] text-white'
      : page.theme === 'navy-clean'
        ? 'bg-[#17364A] text-white'
        : page.theme === 'sand'
          ? 'bg-[#F5F2EB] text-[#172B3A]'
          : 'bg-[#F6F8FB] text-[#172B3A]';

  const radiusClass =
    page.buttonStyle === 'square'
      ? 'rounded-md'
      : page.buttonStyle === 'soft'
        ? 'rounded-2xl'
        : 'rounded-xl';

  const handleClick = (item: BioItem) => {
    fetch(`/api/v1/public/bio/${encodeURIComponent(slug)}/click/${item.id}`, {
      method: 'POST',
    }).catch(() => {});
  };

  const isAr = lang === 'ar';

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className={`min-h-screen ${themeClass} py-12 px-4 flex flex-col items-center justify-between`}>
      <div className="max-w-md w-full space-y-8">
        <div className="flex justify-end">
          <button
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            className="inline-flex items-center gap-1.5 text-xs opacity-80 hover:opacity-100 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            {isAr ? 'English' : 'العربية'}
          </button>
        </div>

        <div className="text-center space-y-3">
          <div
            style={{ backgroundColor: page.accentColor }}
            className="w-20 h-20 rounded-full mx-auto flex items-center justify-center text-white text-2xl font-bold"
          >
            {(isAr ? page.displayNameAr || page.displayName : page.displayName).slice(0, 2).toUpperCase()}
          </div>
          <h1 className="text-2xl font-bold">
            {isAr ? page.displayNameAr || page.displayName : page.displayName}
          </h1>
          {(page.bio || page.bioAr) && (
            <p className="text-sm opacity-80 leading-relaxed">
              {isAr ? page.bioAr || page.bio : page.bio}
            </p>
          )}
        </div>

        <div className="space-y-3">
          {items.map((item) => (
            <a
              key={item.id}
              href={item.url}
              target={item.url.startsWith('http') ? '_blank' : undefined}
              rel="noreferrer"
              onClick={() => handleClick(item)}
              style={{ borderColor: page.accentColor }}
              className={`flex items-center justify-between gap-3 w-full px-5 py-3.5 border bg-white/10 backdrop-blur-sm hover:bg-white/20 transition-colors ${radiusClass}`}
            >
              <span className="font-medium text-sm">
                {isAr ? item.labelAr || item.labelEn : item.labelEn}
              </span>
              {item.itemType === 'phone' ? (
                <Phone className="w-4 h-4 shrink-0" />
              ) : item.itemType === 'product' ? (
                <ShoppingBag className="w-4 h-4 shrink-0" />
              ) : (
                <ExternalLink className="w-4 h-4 shrink-0" />
              )}
            </a>
          ))}
        </div>
      </div>

      {page.showBranding && (
        <div className="pt-12 opacity-80">
          <WaslaLogo compact />
        </div>
      )}
    </div>
  );
}
