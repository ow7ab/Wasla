import React from 'react';
import { AppProvider, useApp } from './contexts/AppContext.tsx';
import { ToastContainer } from './components/DesignSystem.tsx';
import { PublicSite } from './pages/PublicSite.tsx';
import { AuthPages } from './pages/AuthPages.tsx';
import { PublicBioPage } from './pages/PublicBioPage.tsx';
import { DashboardShell } from './pages/DashboardShell.tsx';

function RouterView() {
  const { path, user, authReady, navigate } = useApp();

  if (path.startsWith('/u/')) {
    const slug = path.slice('/u/'.length).split('/')[0] || '';
    return <PublicBioPage slug={slug} />;
  }

  if (path === '/login') {
    if (authReady && user) {
      navigate('/dashboard');
      return null;
    }
    return <AuthPages mode="login" />;
  }

  if (path === '/register') {
    if (authReady && user) {
      navigate('/dashboard');
      return null;
    }
    return <AuthPages mode="register" />;
  }

  if (path === '/forgot-password') {
    return <AuthPages mode="forgot" />;
  }

  if (path.startsWith('/dashboard') || path.startsWith('/admin')) {
    if (!authReady) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB] dark:bg-[#0B1622] text-sm text-[#718096]">
          Loading WASLA...
        </div>
      );
    }
    if (!user) {
      return <AuthPages mode="login" />;
    }
    const initialTab = path.startsWith('/admin') && user.role === 'super_admin' ? 'admin' : 'overview';
    return <DashboardShell initialTab={initialTab} />;
  }

  return <PublicSite />;
}

export default function App() {
  return (
    <AppProvider>
      <RouterView />
      <ToastContainer />
    </AppProvider>
  );
}
