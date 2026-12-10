import React, { useState } from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';
import { Button, Input, Surface, WaslaLogo } from '../components/DesignSystem.tsx';
import { setMemorySessionToken, signInWithGoogle } from '../lib/firebase.ts';

export function AuthPages({ mode }: { mode: 'login' | 'register' | 'forgot' }) {
  const { lang, setLang, theme, toggleTheme, navigate, refreshAuth, notify } = useApp();
  const isAr = lang === 'ar';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);

  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [previewNotice, setPreviewNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    try {
      await signInWithGoogle();
      await refreshAuth();
      notify(isAr ? 'تم تسجيل الدخول بنجاح' : 'Signed in with Google', 'success');
      navigate('/dashboard');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google sign-in failed';
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, totpCode: totpCode || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresTwoFactor) setNeeds2fa(true);
        notify(data.error || 'Login failed', 'error');
        return;
      }
      setMemorySessionToken(data.token);
      await refreshAuth();
      notify(isAr ? 'مرحباً بعودتك إلى وصلة' : 'Welcome back to WASLA', 'success');
      navigate('/dashboard');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName, language: lang }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Registration failed', 'error');
        return;
      }
      setMemorySessionToken(data.token);
      await refreshAuth();
      notify(isAr ? 'تم إنشاء الحساب بنجاح' : 'Account created', 'success');
      navigate('/dashboard');
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (resetStep === 'request') {
        const res = await fetch('/api/v1/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (data.resetTokenPreview) {
          setResetToken(data.resetTokenPreview);
          setPreviewNotice(
            isAr
              ? `رمز استعادة كلمة المرور (بيئة التطوير): ${data.resetTokenPreview}`
              : `Development reset token: ${data.resetTokenPreview}`,
          );
        }
        setResetStep('confirm');
        notify(data.message || 'Recovery token issued', 'info');
      } else {
        const res = await fetch('/api/v1/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          notify(data.error || 'Reset failed', 'error');
          return;
        }
        notify(isAr ? 'تم تحديث كلمة المرور بنجاح' : 'Password reset successful', 'success');
        navigate('/login');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] dark:bg-[#0B1622] flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto flex items-center justify-between pt-2">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          <WaslaLogo />
        </a>
        <div className="flex items-center gap-3 text-xs text-[#718096] dark:text-slate-400">
          <button onClick={() => setLang(isAr ? 'en' : 'ar')} className="inline-flex items-center gap-1 cursor-pointer hover:text-[#2878C8]">
            <Globe className="w-3.5 h-3.5" />
            {isAr ? 'EN' : 'AR'}
          </button>
          <button onClick={toggleTheme} className="inline-flex items-center gap-1 cursor-pointer hover:text-[#2878C8]">
            {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <Surface className="max-w-md w-full mx-auto p-6 sm:p-8 my-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-[#17364A] dark:text-white">
            {mode === 'login'
              ? isAr ? 'تسجيل الدخول إلى وصلة' : 'Sign in to WASLA'
              : mode === 'register'
                ? isAr ? 'إنشاء حساب جديد' : 'Create your WASLA account'
                : isAr ? 'استعادة كلمة المرور' : 'Reset your password'}
          </h1>
          <p className="text-sm text-[#718096] dark:text-slate-400">
            {isAr ? 'روابطك. علامتك. تحليلاتك.' : 'Your Links. Your Brand. Your Insights.'}
          </p>
        </div>

        {mode !== 'forgot' && (
          <>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={handleGoogleSignIn}
            >
              {isAr ? 'المتابعة باستخدام حساب Google' : 'Continue with Google'}
            </Button>
            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
              <span className="bg-white dark:bg-[#112233] px-3 text-xs text-[#718096] dark:text-slate-400">
                {isAr ? 'أو بالبريد الإلكتروني' : 'or with email'}
              </span>
              <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
            </div>
          </>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <Input
              label={isAr ? 'البريد الإلكتروني' : 'Email'}
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label={isAr ? 'كلمة المرور' : 'Password'}
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {needs2fa && (
              <Input
                label={isAr ? 'رمز التحقق الثنائي (6 أرقام)' : '2FA Security PIN (6 digits)'}
                required
                dir="ltr"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            )}
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => navigate('/forgot-password')}
                className="text-[#2878C8] hover:underline cursor-pointer"
              >
                {isAr ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
              </button>
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {isAr ? 'دخول' : 'Sign In'}
            </Button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <Input
              label={isAr ? 'الاسم الكامل' : 'Full Name'}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <Input
              label={isAr ? 'البريد الإلكتروني' : 'Email'}
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label={isAr ? 'كلمة المرور (8 أحرف على الأقل)' : 'Password (min 8 chars)'}
              type="password"
              minLength={8}
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button type="submit" className="w-full" disabled={busy}>
              {isAr ? 'إنشاء الحساب' : 'Create Account'}
            </Button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="space-y-4">
            {resetStep === 'request' ? (
              <Input
                label={isAr ? 'البريد الإلكتروني المسجل' : 'Registered Email'}
                type="email"
                required
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            ) : (
              <>
                {previewNotice && (
                  <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono break-all">
                    {previewNotice}
                  </div>
                )}
                <Input
                  label={isAr ? 'رمز الاستعادة' : 'Reset Token'}
                  required
                  dir="ltr"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />
                <Input
                  label={isAr ? 'كلمة المرور الجديدة' : 'New Password'}
                  type="password"
                  minLength={8}
                  required
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {resetStep === 'request'
                ? isAr ? 'إرسال طلب الاستعادة' : 'Request Reset Token'
                : isAr ? 'تعيين كلمة المرور الجديدة' : 'Update Password'}
            </Button>
          </form>
        )}

        <div className="pt-2 text-center text-xs text-[#718096] dark:text-slate-400">
          {mode === 'login' ? (
            <>
              {isAr ? 'ليس لديك حساب؟ ' : "Don't have an account? "}
              <button onClick={() => navigate('/register')} className="text-[#2878C8] font-semibold hover:underline cursor-pointer">
                {isAr ? 'سجّل الآن' : 'Register'}
              </button>
            </>
          ) : (
            <>
              {isAr ? 'لديك حساب بالفعل؟ ' : 'Already have an account? '}
              <button onClick={() => navigate('/login')} className="text-[#2878C8] font-semibold hover:underline cursor-pointer">
                {isAr ? 'تسجيل الدخول' : 'Sign In'}
              </button>
            </>
          )}
        </div>
      </Surface>

      <div className="text-center text-xs text-[#718096] dark:text-slate-400">
        WASLA | وصلة
      </div>
    </div>
  );
}
