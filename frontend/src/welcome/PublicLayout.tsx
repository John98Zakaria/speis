import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../ui/Icon";
import { localizedPath, type PublicPath } from "./publicPaths";

const themeKey = "speis.publicTheme";

export function PublicLayout({ path, children }: { path: PublicPath; children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const [dark, setDark] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      setDark(localStorage.getItem(themeKey) === "dark");
    } catch {
      // Storage may be disabled.
    }
    setReady(true);
  }, []);

  function toggleTheme() {
    setDark(!dark);
    try {
      localStorage.setItem(themeKey, dark ? "light" : "dark");
    } catch {
      // The switch still works on this page.
    }
  }

  const themeLabel = t(dark ? "landing.nav.lightMode" : "landing.nav.darkMode");
  const lang = i18n.language.startsWith("de") ? "de" : "en";
  const next = lang === "de" ? "en" : "de";
  const home = localizedPath("/", lang);
  const landing = path === "/";
  const links = [
    ["problem", "features"],
    ["ereceipts", "receipts"],
    ["shopping", "shopping"],
  ] as const;

  return (
    <div className="speis-public" id="top" data-theme={dark ? "dark" : "light"}>
      <meta name="theme-color" content={dark ? "#102219" : "#ffffff"} />
      <header className="site-bar">
        <div className="site-width flex items-center justify-between gap-3">
          <a className="site-mark" id="landing-brand" href={landing ? "#top" : home}>
            <img src="/logo.svg" width="36" height="36" alt="" />
            Speis
          </a>
          <nav className="site-nav hidden md:flex" aria-label={t("landing.nav.menu")}>
            {links.map(([id, key]) => (
              <a key={id} href={`${landing ? "" : home}#${id}`}>
                {t(`landing.nav.${key}`)}
              </a>
            ))}
          </nav>
          <div className="site-tools">
            <button
              type="button"
              className="site-theme pressable"
              aria-label={themeLabel}
              title={themeLabel}
              onClick={toggleTheme}
              disabled={!ready}
            >
              <Icon name={dark ? "sun" : "moon"} size={20} />
            </button>
            <a
              className="site-language"
              id={landing ? "landing-lang-toggle" : "legal-lang-toggle"}
              href={localizedPath(path, next)}
              hrefLang={next}
              aria-label={next === "en" ? "English" : "Deutsch"}
            >
              <Icon name="globe" size={18} />
              {next.toUpperCase()}
            </a>
            <a href="/login" id="landing-nav-signin" className="site-login pressable">
              {t("landing.nav.signIn")}
            </a>
          </div>
        </div>
      </header>
      {children}
      <footer className="site-foot">
        <div className="site-width flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <a href={home} className="flex items-center gap-3">
            <img src="/logo.svg" alt="" width="28" height="28" />
            {t("landing.footer.tagline")}
          </a>
          <nav
            className="flex flex-wrap gap-x-6 font-extrabold"
            aria-label={t("landing.footer.legal")}
          >
            <a
              id="landing-footer-impressum"
              href={localizedPath("/impressum", lang)}
              aria-current={path === "/impressum" ? "page" : undefined}
            >
              {t("landing.footer.impressum")}
            </a>
            <a
              id="landing-footer-privacy"
              href={localizedPath("/datenschutz", lang)}
              aria-current={path === "/datenschutz" ? "page" : undefined}
            >
              {t("landing.footer.privacy")}
            </a>
            <a href="/login">{t("landing.nav.signIn")}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
