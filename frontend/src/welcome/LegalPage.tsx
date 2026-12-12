import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../ui/Icon";

export function LegalPage({
  metaTitle,
  title,
  children,
}: {
  metaTitle: string;
  title: string;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language.startsWith("de") ? "de" : "en";
  const nextLang = currentLang === "de" ? "en" : "de";

  useEffect(() => {
    document.title = metaTitle;
  }, [metaTitle]);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line/80 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-brand-ink"
          >
            <img src="/logo.svg" alt="" className="size-8" />
            <span>Speis</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              id="legal-lang-toggle"
              aria-label={t("landing.nav.language")}
              onClick={() => void i18n.changeLanguage(nextLang)}
              className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-extrabold uppercase tracking-wider text-ink-2 hover:text-ink"
            >
              <Icon name="globe" size={15} />
              <span>{nextLang.toUpperCase()}</span>
            </button>
            <Link
              to="/login"
              className="pressable inline-flex min-h-10 items-center rounded-xl bg-brand px-4 text-sm font-extrabold text-white"
            >
              {t("landing.nav.signIn")}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-extrabold text-brand-ink hover:underline"
        >
          <Icon name="back" size={16} />
          <span>{t("legal.backHome")}</span>
        </Link>

        <h1 className="mt-4 mb-2 text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em] sm:text-[36px]">
          {title}
        </h1>
        <p className="m-0 text-sm font-semibold text-ink-2">{t("legal.lastUpdated")}</p>

        <div className="mt-8 flex flex-col gap-6 rounded-[24px] border border-line bg-card p-6 sm:p-8">
          {children}
        </div>
      </main>

      <footer className="border-t border-line/80 py-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-5 text-sm text-ink-2 sm:px-8">
          <Link to="/" className="font-bold hover:text-ink">
            {t("landing.footer.tagline")}
          </Link>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-5 font-extrabold">
            <Link to="/impressum" className="text-brand-ink hover:underline">
              {t("landing.footer.impressum")}
            </Link>
            <Link to="/datenschutz" className="text-brand-ink hover:underline">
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
