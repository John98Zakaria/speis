import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../ui/Icon";

export function PublicLayout({
  landing = false,
  children,
}: {
  landing?: boolean;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const nextLang = i18n.language.startsWith("de") ? "en" : "de";
  const width = landing ? "max-w-5xl" : "max-w-3xl";
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line/80 bg-canvas/90 backdrop-blur-md">
        <div
          className={`mx-auto flex ${width} items-center justify-between gap-4 px-5 py-3.5 sm:px-8`}
        >
          <Link
            to="/"
            hash={landing ? "top" : undefined}
            id="landing-brand"
            className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-brand-ink"
          >
            <img src="/logo.svg" alt="" className="size-8" />
            <span>Speis</span>
          </Link>
          {landing && (
            <nav
              aria-label="Primary"
              className="hidden items-center gap-7 text-sm font-bold text-ink-2 md:flex"
            >
              <a href="#problem" className="transition-colors hover:text-ink">
                {t("landing.nav.features")}
              </a>
              <a href="#ereceipts" className="transition-colors hover:text-ink">
                {t("landing.nav.receipts")}
              </a>
              <a href="#shopping" className="transition-colors hover:text-ink">
                {t("landing.nav.shopping")}
              </a>
            </nav>
          )}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              id={landing ? "landing-lang-toggle" : "legal-lang-toggle"}
              aria-label={t("landing.nav.language")}
              onClick={() => void i18n.changeLanguage(nextLang)}
              className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-extrabold uppercase tracking-wider text-ink-2 hover:text-ink"
            >
              <Icon name="globe" size={15} />
              <span>{nextLang.toUpperCase()}</span>
            </button>
            <Link
              to="/login"
              id="landing-nav-signin"
              className="pressable inline-flex min-h-10 items-center rounded-xl bg-brand px-4 text-sm font-extrabold text-white"
            >
              {t("landing.nav.signIn")}
            </Link>
          </div>
        </div>
      </header>
      {children}
      <footer className="border-t border-line/80 py-8">
        <div
          className={`mx-auto flex ${width} flex-col items-center justify-between gap-4 px-5 text-sm text-ink-2 sm:flex-row sm:px-8`}
        >
          <Link to="/" className="flex items-center gap-2.5 font-bold">
            <img src="/logo.svg" alt="" className="size-6" />
            <span>{t("landing.footer.tagline")}</span>
          </Link>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-5 font-extrabold">
            <Link
              to="/impressum"
              id="landing-footer-impressum"
              className="text-brand-ink hover:underline"
            >
              {t("landing.footer.impressum")}
            </Link>
            <Link
              to="/datenschutz"
              id="landing-footer-privacy"
              className="text-brand-ink hover:underline"
            >
              {t("landing.footer.privacy")}
            </Link>
            <Link to="/login" className="text-brand-ink hover:underline">
              {t("landing.footer.signIn")}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
