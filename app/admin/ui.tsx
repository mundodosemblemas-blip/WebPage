"use client";

// The admin's building blocks, so every screen looks and behaves the same:
// page header, cards, buttons, fields, badges, stat tiles, empty states, a
// side sheet for editing, and money formatting. Sized for a phone first.

import { useEffect } from "react";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("pt-PT") + " CVE";
}

export function percent(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return (n * 100).toLocaleString("pt-PT", { maximumFractionDigits: 1 }) + "%";
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
      <div className="min-w-0">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold leading-tight text-on-surface">{title}</h1>
        {description && <p className="text-[14px] text-on-surface-variant mt-1 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 flex-none">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
  className,
  padded = true,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={cx("bg-white rounded-2xl border border-outline-variant/50 shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="text-[16px] font-bold text-on-surface">{title}</h2>}
            {description && <p className="text-[13px] text-on-surface-variant mt-0.5">{description}</p>}
          </div>
          {actions && <div className="flex gap-2 flex-none">{actions}</div>}
        </div>
      )}
      <div className={cx(padded && "p-4 sm:p-5", !padded && Boolean(title || actions) && "pt-3")}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "accent";

const BUTTON: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-[#00245c] shadow-sm",
  accent: "bg-secondary-container text-on-secondary-container hover:brightness-95 shadow-sm",
  secondary: "bg-white text-on-surface border border-outline-variant hover:bg-surface-container-low",
  ghost: "text-primary hover:bg-primary-container/40",
  danger: "text-error hover:bg-error-container/50",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: string;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98]",
        size === "sm" ? "text-[13px] px-2.5 py-1.5 min-h-[34px]" : "text-[14px] px-4 py-2.5 min-h-[42px]",
        BUTTON[variant],
        className
      )}
    >
      {icon && <span className={cx("material-symbols-outlined", size === "sm" ? "text-[18px]" : "text-[20px]")}>{icon}</span>}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  tone = "neutral",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; tone?: "neutral" | "primary" | "danger" }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...rest}
      className={cx(
        "w-10 h-10 grid place-items-center rounded-xl transition disabled:opacity-30 disabled:pointer-events-none flex-none",
        tone === "danger" && "text-error hover:bg-error-container/50",
        tone === "primary" && "text-primary hover:bg-primary-container/40",
        tone === "neutral" && "text-on-surface-variant hover:bg-surface-container-low",
        className
      )}
    >
      <span className="material-symbols-outlined text-[20px]">{icon}</span>
    </button>
  );
}

// One look for every input, select and textarea in the admin. 16px text so
// phones do not zoom in when a field is focused.
export const inputCls =
  "w-full min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface placeholder:text-outline focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:bg-surface-container-low";

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("flex flex-col gap-1.5 min-w-0", className)}>
      <span className="text-[13px] font-semibold text-on-surface">{label}</span>
      {children}
      {hint && !error && <span className="text-[12px] text-on-surface-variant">{hint}</span>}
      {error && <span className="text-[12px] text-error">{error}</span>}
    </label>
  );
}

// A row of mutually exclusive choices (period, filter).
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap transition flex items-center gap-1.5",
            value === o.value
              ? "bg-primary text-white"
              : "bg-white border border-outline-variant text-on-surface-variant hover:text-on-surface"
          )}
        >
          {o.label}
          {o.count !== undefined && o.count > 0 && (
            <span className={cx("text-[11px] rounded-full px-1.5", value === o.value ? "bg-white/20" : "bg-surface-container-high")}>
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

type BadgeTone = "neutral" | "info" | "good" | "warn" | "bad" | "accent";

const BADGE: Record<BadgeTone, string> = {
  neutral: "bg-surface-container-high text-on-surface-variant",
  info: "bg-primary-container text-on-primary-container",
  good: "bg-[#dcf5e3] text-[#14532d]",
  warn: "bg-secondary-fixed text-on-secondary-fixed-variant",
  bad: "bg-error-container text-on-error-container",
  accent: "bg-primary text-white",
};

export function Badge({ tone = "neutral", children, icon }: { tone?: BadgeTone; children: React.ReactNode; icon?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap", BADGE[tone])}>
      {icon && <span className="material-symbols-outlined text-[14px]">{icon}</span>}
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "good" | "bad" | "warn";
  icon?: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-outline-variant/50 shadow-sm p-4 min-w-0">
      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-on-surface-variant uppercase tracking-wide">
        {icon && <span className="material-symbols-outlined text-[16px]">{icon}</span>}
        {label}
      </div>
      <div
        className={cx(
          "text-[22px] font-extrabold mt-1 leading-tight truncate",
          tone === "good" && "text-[#15803d]",
          tone === "bad" && "text-error",
          tone === "warn" && "text-[#a16207]",
          !tone && "text-on-surface"
        )}
      >
        {value}
      </div>
      {hint && <div className="text-[12px] text-on-surface-variant mt-1">{hint}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="text-center py-12 px-4 flex flex-col items-center gap-2">
      <span className="w-14 h-14 rounded-2xl bg-surface-container-low grid place-items-center">
        <span className="material-symbols-outlined text-[28px] text-outline">{icon}</span>
      </span>
      <div className="text-[15px] font-bold text-on-surface">{title}</div>
      {children && <div className="text-[14px] text-on-surface-variant max-w-sm">{children}</div>}
    </div>
  );
}

export function Loading({ label = "A carregar…" }: { label?: string }) {
  return (
    <div className="py-16 flex items-center justify-center gap-2 text-on-surface-variant text-[14px]">
      <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
      {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="bg-error-container/40 border border-error/20 rounded-2xl p-4 flex items-center gap-3">
      <span className="material-symbols-outlined text-error">error</span>
      <span className="flex-1 text-[14px] text-on-surface">{message}</span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sheet: editing without losing the list behind it. Full screen on a phone,
// a panel from the right on a computer. Escape closes.
// ---------------------------------------------------------------------------

export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Fechar" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div
        className={cx(
          "absolute inset-y-0 right-0 w-full bg-surface flex flex-col shadow-2xl",
          wide ? "sm:max-w-3xl" : "sm:max-w-xl"
        )}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-outline-variant/50 bg-white">
          <IconButton icon="close" label="Fechar" onClick={onClose} />
          <h2 className="flex-1 text-[17px] font-bold text-on-surface truncate">{title}</h2>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>
        {footer && (
          <div className="border-t border-outline-variant/50 bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// Fixed save bar at the bottom of long settings pages, clear of the sidebar.
export function SaveBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed bottom-0 right-0 left-0 lg:left-64 z-40 bg-white/95 backdrop-blur border-t border-outline-variant/50">
      <div className="max-w-6xl mx-auto px-4 lg:px-8 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex items-center justify-end gap-3">
        {children}
      </div>
    </div>
  );
}
