import React, { useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  Globe,
  Key,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  QrCode,
  Receipt,
  Settings,
  Shield,
  Smartphone,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import { Select, WaslaLogo } from '../components/DesignSystem.tsx';
import { LinksSection, OverviewSection } from './DashboardOverviewLinks.tsx';
import { AnalyticsSection, BioPagesSection, QrStudioSection } from './DashboardMarketing.tsx';
import {
  BillingSection,
  DeveloperApiSection,
  DomainsSection,
  NotificationsSettingsSection,
  WorkspacesTeamSection,
} from './DashboardBusiness.tsx';
import { AdminDashboard } from './AdminDashboard.tsx';

export function DashboardShell({ initialTab = 'overview' }: { initialTab?: string }) {
  const {
    lang,
    setLang,
    t,
    theme,
    toggleTheme,
    user,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    signOutAll,
    navigate,
  } = useApp();
  const isAr = lang === 'ar';
  const [tab, setTab] = useState(initialTab);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const navGroups: { id: string; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { id: 'overview', label: t.navOverview, icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'links', label: t.navLinks, icon: <Link2 className="w-4 h-4" /> },
    { id: 'qr', label: t.navQr, icon: <QrCode className="w-4 h-4" /> },
    { id: 'analytics', label: t.navAnalytics, icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'bio', label: t.navBio, icon: <Smartphone className="w-4 h-4" /> },
    { id: 'domains', label: t.navDomains, icon: <Globe className="w-4 h-4" /> },
    { id: 'workspaces', label: t.navWorkspaces, icon: <Building2 className="w-4 h-4" /> },
    { id: 'team', label: t.navTeam, icon: <Users className="w-4 h-4" /> },
    { id: 'api', label: t.navApi, icon: <Key className="w-4 h-4" /> },
    { id: 'subscription', label: t.navSubscription, icon: <CreditCard className="w-4 h-4" /> },
    { id: 'billing', label: t.navBilling, icon: <Receipt className="w-4 h-4" /> },
    { id: 'notifications', label: t.navNotifications, icon: <Bell className="w-4 h-4" /> },
    { id: 'settings', label: t.navSettings, icon: <Settings className="w-4 h-4" /> },
  ];

  if (user?.role === 'super_admin') {
    navGroups.push({ id: 'admin', label: t.navAdmin, icon: <Shield className="w-4 h-4" />, adminOnly: true });
  }

  const activeNav = navGroups.find((n) => n.id === tab) ?? navGroups[0]!;

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4 space-y-6">
      <div className="space-y-5">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
          className="block px-1"
        >
          <WaslaLogo />
        </a>

        {workspaces.length > 0 && (
          <Select
            aria-label="Workspace selector"
            value={activeWorkspaceId ?? ''}
            onChange={(e) => setActiveWorkspaceId(Number(e.target.value))}
          >
            {workspaces.map((ws) => (
              <option key={ws.workspaceId} value={ws.workspaceId}>
                {ws.name} ({ws.roleSlug})
              </option>
            ))}
          </Select>
        )}

        <nav className="space-y-1">
          {navGroups.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-[#2878C8] text-white font-medium'
                  : 'text-[#172B3A] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
        <div className="px-2 truncate text-[#718096]" dir="ltr">{user?.email}</div>
        <button
          onClick={() => void signOutAll()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#D94B55] hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{t.signOut}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FB] dark:bg-[#0B1622] text-[#172B3A] dark:text-[#E6EEF6]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 bg-white dark:bg-[#112233] border-e border-slate-200 dark:border-slate-800 sticky top-0 h-screen overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] bg-white dark:bg-[#112233] h-full overflow-y-auto shadow-xl">
            <div className="flex justify-end p-2">
              <button onClick={() => setMobileNavOpen(false)} className="p-2 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            {sidebarContent}
          </div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white dark:bg-[#112233] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open Navigation"
              className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-[#718096] dark:text-slate-400 truncate">
              WASLA / <span className="text-[#17364A] dark:text-white font-medium">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 text-xs">
            <button
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              {isAr ? 'EN' : 'AR'}
            </button>
            <button
              onClick={toggleTheme}
              aria-label="Toggle Theme"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {tab === 'overview' && <OverviewSection onNavigateTab={setTab} />}
          {tab === 'links' && <LinksSection />}
          {tab === 'qr' && <QrStudioSection />}
          {tab === 'analytics' && <AnalyticsSection />}
          {tab === 'bio' && <BioPagesSection />}
          {tab === 'domains' && <DomainsSection />}
          {tab === 'workspaces' && <WorkspacesTeamSection mode="workspaces" />}
          {tab === 'team' && <WorkspacesTeamSection mode="team" />}
          {tab === 'api' && <DeveloperApiSection />}
          {tab === 'subscription' && <BillingSection mode="subscription" />}
          {tab === 'billing' && <BillingSection mode="history" />}
          {tab === 'notifications' && <NotificationsSettingsSection mode="notifications" />}
          {tab === 'settings' && <NotificationsSettingsSection mode="settings" />}
          {tab === 'admin' && user?.role === 'super_admin' && <AdminDashboard />}
        </main>
      </div>
    </div>
  );
}
