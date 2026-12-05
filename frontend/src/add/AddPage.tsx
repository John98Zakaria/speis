import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";

/** A full screen step of the add screen, such as Quick add. The camera keeps running behind it. */
export function AddPage({
  title,
  subtitle,
  backLabel,
  onBack,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  backLabel: string;
  onBack: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="fixed inset-0 z-50 mx-auto flex max-w-md flex-col bg-canvas text-ink motion-safe:animate-[fade-in_150ms_ease-out]"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-[max(16px,env(safe-area-inset-top))] pb-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label={backLabel}
            onClick={onBack}
            className="pressable flex size-11 shrink-0 items-center justify-center rounded-full bg-track text-ink-3"
          >
            <Icon name="back" size={22} />
          </button>
          <div className="min-w-0">
            <h1 className="m-0 text-[22px] font-extrabold leading-tight">{title}</h1>
            {subtitle && <div className="text-[13px] font-semibold text-ink-2">{subtitle}</div>}
          </div>
        </div>
        {children}
      </div>
      {footer}
    </section>
  );
}

export function SectionLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  const className = "mx-1 block text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={className}>
      {children}
    </label>
  ) : (
    <div className={className}>{children}</div>
  );
}

/** "~ 4 days, check it" with a line on what the date means and a badge. */
export function EstimateBox({
  title,
  body,
  badge,
  urgent = false,
}: {
  title: string;
  body: string;
  badge: string | null;
  urgent?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-card px-3.5 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-xl font-extrabold leading-tight">{title}</span>
        <span className="mt-0.5 block text-[13px] font-semibold text-ink-2">{body}</span>
      </span>
      {badge && (
        <span
          className={`shrink-0 self-start whitespace-nowrap rounded-full border-[1.5px] px-[9px] py-[3px] text-xs font-extrabold ${urgent ? "border-transparent bg-amber-fill text-amber-fill-ink" : "border-brand text-brand"}`}
        >
          {badge}
        </span>
      )}
    </div>
  );
}

export function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`pressable inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-sm font-bold ${on ? "border-brand-ink bg-brand-ink text-canvas" : "border-line bg-card text-ink"}`}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({
  onClick,
  disabled = false,
  icon,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon?: "plus" | "check";
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="pressable flex min-h-14 w-full items-center justify-center gap-2.5 rounded-[18px] bg-brand px-5 text-[17px] font-extrabold text-white disabled:opacity-50"
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}
