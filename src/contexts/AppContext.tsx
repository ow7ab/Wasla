import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  authFetch,
  getMemorySessionToken,
  logOutFirebase,
  setMemorySessionToken,
} from '../lib/firebase.ts';
import { translations, type CurrencyCode, type Language } from '../lib/i18n.ts';

export interface WorkspaceSummary {
  workspaceId: number;
  name: string;
  slug: string;
  planSlug: string;
  defaultCurrency: string;
  isPersonal: boolean;
  roleSlug: string;
}

export interface AuthUserSummary {
  id: number;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
}

export interface UserProfileSummary {
  displayName: string;
  phone: string;
  company: string;
  country: string;
  timezone: string;
  currency: string;
  language: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (typeof translations)['ar'] | (typeof translations)['en'];
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  path: string;
  navigate: (to: string) => void;
  user: AuthUserSummary | null;
  profile: UserProfileSummary | null;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: number | null;
  setActiveWorkspaceId: (id: number) => void;
  activeWorkspace: WorkspaceSummary | null;
  authReady: boolean;
  refreshAuth: () => Promise<void>;
  signOutAll: () => Promise<void>;
  wsFetch: (input: string, init?: RequestInit) => Promise<Response>;
  toasts: ToastItem[];
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('wasla_lang');
    return saved === 'en' ? 'en' : 'ar';
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('wasla_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [currency, setCurrency] = useState<CurrencyCode>('SDG');
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');

  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [profile, setProfile] = useState<UserProfileSummary | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    localStorage.setItem('wasla_lang', next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('wasla_theme', theme);
  }, [theme]);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
      setPath(to);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshAuth = useCallback(async () => {
    await auth.authStateReady();
    if (!auth.currentUser && !getMemorySessionToken()) {
      setUser(null);
      setProfile(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setAuthReady(true);
      return;
    }

    try {
      const res = await authFetch('/api/v1/auth/me');
      if (!res.ok) {
        setUser(null);
        setProfile(null);
        setWorkspaces([]);
        setAuthReady(true);
        return;
      }
      const data = await res.json();
      setUser(data.user);
      setProfile(data.profile);
      setWorkspaces(data.workspaces ?? []);
      setActiveWorkspaceId((prev) => {
        if (prev && data.workspaces?.some((w: WorkspaceSummary) => w.workspaceId === prev)) {
          return prev;
        }
        return data.workspaces?.[0]?.workspaceId ?? null;
      });
    } catch {
      setUser(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, () => {
      void refreshAuth();
    });
    return () => unsub();
  }, [refreshAuth]);

  const signOutAll = useCallback(async () => {
    try {
      if (auth.currentUser || getMemorySessionToken()) {
        await authFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
      }
    } finally {
      setMemorySessionToken(null);
      await logOutFirebase().catch(() => {});
      setUser(null);
      setProfile(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      navigate('/');
    }
  }, [navigate]);

  const wsFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (activeWorkspaceId) {
        headers.set('x-workspace-id', String(activeWorkspaceId));
      }
      return authFetch(input, { ...init, headers });
    },
    [activeWorkspaceId],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const activeWorkspace = workspaces.find((w) => w.workspaceId === activeWorkspaceId) ?? workspaces[0] ?? null;

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        t: translations[lang],
        theme,
        toggleTheme,
        currency,
        setCurrency,
        path,
        navigate,
        user,
        profile,
        workspaces,
        activeWorkspaceId,
        setActiveWorkspaceId,
        activeWorkspace,
        authReady,
        refreshAuth,
        signOutAll,
        wsFetch,
        toasts,
        notify,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
