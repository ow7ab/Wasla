import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext.tsx';

export function WaslaLogo({ compact = false }: { compact?: boolean }) {
  const { lang } = useApp();
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="#17364A" />
        <path
          d="M11.5 20.5L20.5 11.5M14 10H20.5C21.3284 10 22 10.6716 22 11.5V18M18 22H11.5C10.6716 22 10 21.3284 10 20.5V14"
          stroke="#4A9DE0"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="text-lg font-bold tracking-tight text-[#17364A] dark:text-white whitespace-nowrap shrink-0">
        {compact ? (lang === 'ar' ? 'وصلة' : 'WASLA') : 'WASLA | وصلة'}
      </span>
    </span>
  );
}

export function Surface({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-white dark:bg-[#112233] border border-slate-200 dark:border-slate-800 rounded-xl ${className}`}
    >
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2878C8] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer';
  const sizes = {
    sm: 'text-xs px-3 py-1.5 min-h-[34px]',
    md: 'text-sm px-4 py-2 min-h-[40px]',
    lg: 'text-base px-6 py-3 min-h-[46px]',
  };
  const variants = {
    primary: 'bg-[#2878C8] hover:bg-[#1E64AC] text-white',
    secondary: 'bg-[#17364A] hover:bg-[#1E445D] text-white dark:bg-[#4A9DE0] dark:text-[#0B1622] dark:hover:bg-[#64ADE7]',
    outline:
      'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#112233] text-[#172B3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800',
    danger: 'bg-[#D94B55] hover:bg-[#C03943] text-white',
    ghost: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
  };

  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Input({
  label,
  error,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
}) {
  return (
    <label className="block space-y-1.5">
      {label && (
        <span className="block text-xs font-medium text-[#172B3A] dark:text-slate-200">
          {label}
        </span>
      )}
      <input
        className={`w-full min-h-[42px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1622] text-[#172B3A] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#2878C8] focus:ring-2 focus:ring-[#2878C8]/20 ${className}`}
        {...props}
      />
      {error && <span className="block text-xs text-[#D94B55]">{error}</span>}
    </label>
  );
}

export function Select({
  label,
  children,
  className = '',
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block space-y-1.5">
      {label && (
        <span className="block text-xs font-medium text-[#172B3A] dark:text-slate-200">
          {label}
        </span>
      )}
      <select
        className={`w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1622] text-[#172B3A] dark:text-slate-100 focus:outline-none focus:border-[#2878C8] ${className}`}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-[#112233] border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl p-6 shadow-xl my-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-[#17364A] dark:text-white">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="pt-4">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-3">
      <h4 className="text-base font-semibold text-[#17364A] dark:text-white">{title}</h4>
      <p className="text-sm text-[#718096] dark:text-slate-400 max-w-md mx-auto">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 rounded-lg bg-slate-200/70 dark:bg-slate-800/70"
        />
      ))}
    </div>
  );
}

export function ToastContainer() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 end-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0">
      {toasts.map((item) => (
        <div
          key={item.id}
          className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#112233] shadow-lg text-sm"
        >
          {item.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#168A62] shrink-0 mt-0.5" />}
          {item.type === 'error' && <AlertCircle className="w-4 h-4 text-[#D94B55] shrink-0 mt-0.5" />}
          {item.type === 'info' && <Info className="w-4 h-4 text-[#2878C8] shrink-0 mt-0.5" />}
          <span className="flex-1 text-[#172B3A] dark:text-slate-100">{item.message}</span>
          <button
            onClick={() => dismissToast(item.id)}
            aria-label="Dismiss"
            className="text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function BarSeriesChart({
  data,
  emptyLabel,
}: {
  data: { label: string; value: number; secondary?: number }[];
  emptyLabel: string;
}) {
  if (data.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-sm text-[#718096] dark:text-slate-400">
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="space-y-2">
      <div className="h-44 flex items-end gap-1.5 pt-4 border-b border-slate-200 dark:border-slate-800">
        {data.map((item) => {
          const pct = Math.max(6, Math.round((item.value / maxVal) * 100));
          return (
            <div key={item.label} className="flex-1 flex flex-col items-center justify-end h-full group min-w-[14px]">
              <div className="w-full max-w-[34px] relative flex items-end justify-center h-full">
                <div
                  title={`${item.label}: ${item.value}`}
                  style={{ height: `${pct}%` }}
                  className="w-full rounded-t bg-[#2878C8] group-hover:bg-[#4A9DE0] transition-colors"
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[11px] text-[#718096] dark:text-slate-400 font-mono tabular-nums">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}
