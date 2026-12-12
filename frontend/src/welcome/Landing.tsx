import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { EMAIL_STORES, PHOTO_STORES, RECEIPT_STORES, ReceiptStores } from "../add/ReceiptStores";
import { Icon } from "../ui/Icon";

export function Landing() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language.startsWith("de") ? "de" : "en";
  const nextLang = currentLang === "de" ? "en" : "de";

  useEffect(() => {
    document.title = t("landing.metaTitle");
    const meta = document.querySelector('meta[name="description"]');
    if (meta) {
      meta.setAttribute("content", t("landing.metaDescription"));
    }
  }, [t]);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line/80 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <a
            href="#top"
            id="landing-brand"
            className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-brand-ink"
          >
            <img src="/logo.svg" alt="" className="size-8" />
            <span>Speis</span>
          </a>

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

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              id="landing-lang-toggle"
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

      <main id="top">
        {/* Hero */}
        <section className="mx-auto max-w-5xl px-5 pt-12 pb-14 sm:px-8 sm:pt-18 sm:pb-20">
          <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
            <div className="flex flex-col items-start gap-5">
              <h1 className="m-0 text-[36px] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[48px]">
                {t("landing.hero.title")}
              </h1>
              <p className="m-0 max-w-xl text-[17px] leading-relaxed text-ink-2 sm:text-lg">
                {t("landing.hero.subtitle")}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  to="/login"
                  id="landing-hero-cta"
                  className="pressable inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-brand px-6 text-base font-extrabold text-white shadow-sm"
                >
                  <span>{t("landing.hero.ctaPrimary")}</span>
                  <Icon name="chevronRight" size={18} />
                </Link>
                <a
                  href="#problem"
                  id="landing-hero-secondary"
                  className="pressable inline-flex min-h-[52px] items-center rounded-2xl border border-line bg-card px-5 text-base font-extrabold text-ink hover:border-brand/40"
                >
                  {t("landing.hero.ctaSecondary")}
                </a>
              </div>
            </div>

            {/* Eat-soon preview card */}
            <div
              aria-hidden="true"
              className="rounded-[24px] border border-line bg-card p-5 shadow-sm sm:p-6"
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                    <Icon name="leaf" size={18} />
                  </span>
                  <span className="text-base font-extrabold">{t("landing.hero.previewTitle")}</span>
                </div>
                <span className="rounded-full bg-amber-fill/35 px-3 py-1 text-xs font-extrabold text-amber-ink">
                  {t("landing.hero.previewBadge")}
                </span>
              </div>

              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <div>
                    <p className="m-0 text-[15px] font-extrabold">
                      {t("landing.hero.previewItem1")}
                    </p>
                    <p className="m-0 text-xs font-semibold text-ink-2">
                      {t("landing.hero.previewItem1Meta")}
                    </p>
                  </div>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger" />
                </li>
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <div>
                    <p className="m-0 text-[15px] font-extrabold">
                      {t("landing.hero.previewItem2")}
                    </p>
                    <p className="m-0 text-xs font-semibold text-ink-2">
                      {t("landing.hero.previewItem2Meta")}
                    </p>
                  </div>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-fill" />
                </li>
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <div>
                    <p className="m-0 text-[15px] font-extrabold">
                      {t("landing.hero.previewItem3")}
                    </p>
                    <p className="m-0 text-xs font-semibold text-ink-2">
                      {t("landing.hero.previewItem3Meta")}
                    </p>
                  </div>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand" />
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Problem & Manual Tracking Friction */}
        <section id="problem" className="border-t border-line/70 bg-card/60 py-14 sm:py-20">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="m-0 text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                {t("landing.problem.eyebrow")}
              </p>
              <h2 className="mt-2 mb-0 text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] sm:text-[34px]">
                {t("landing.problem.title")}
              </h2>
              <p className="mt-3 mb-0 text-base leading-relaxed text-ink-2">
                {t("landing.problem.body")}
              </p>
            </div>

            <div className="mt-8 grid gap-5 md:grid-cols-3">
              <article className="rounded-[20px] border border-line bg-card p-5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-chip text-chip-ink">
                  <Icon name="bin" size={20} />
                </span>
                <h3 className="mt-4 mb-0 text-lg font-extrabold">
                  {t("landing.problem.card1Title")}
                </h3>
                <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                  {t("landing.problem.card1Body")}
                </p>
              </article>

              <article className="rounded-[20px] border border-line bg-card p-5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-chip text-chip-ink">
                  <Icon name="basket" size={20} />
                </span>
                <h3 className="mt-4 mb-0 text-lg font-extrabold">
                  {t("landing.problem.card2Title")}
                </h3>
                <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                  {t("landing.problem.card2Body")}
                </p>
              </article>

              <article className="rounded-[20px] border border-line bg-brand-soft/65 p-5">
                <p className="m-0 text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                  {t("landing.problem.frictionEyebrow")}
                </p>
                <h3 className="mt-2 mb-0 text-lg font-extrabold text-ink">
                  {t("landing.problem.frictionTitle")}
                </h3>
                <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                  {t("landing.problem.frictionBody")}
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Receipt OCR & Barcode Scan */}
        <section id="ocr" className="py-14 sm:py-20">
          <div className="mx-auto grid max-w-5xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-2 lg:gap-12">
            <div>
              <p className="m-0 text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                {t("landing.ocr.eyebrow")}
              </p>
              <h2 className="mt-2 mb-0 text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] sm:text-[34px]">
                {t("landing.ocr.title")}
              </h2>
              <p className="mt-3 mb-0 text-base leading-relaxed text-ink-2">
                {t("landing.ocr.body")}
              </p>

              <ul className="mt-6 mb-0 flex list-none flex-col gap-3 p-0">
                {(["point1", "point2", "point3"] as const).map((key) => (
                  <li key={key} className="flex items-start gap-3 text-sm font-semibold text-ink">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                      <Icon name="check" size={14} strokeWidth={2.5} />
                    </span>
                    <span className="leading-relaxed">{t(`landing.ocr.${key}`)}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-6">
                <ReceiptStores stores={PHOTO_STORES} />
              </div>
            </div>

            {/* OCR Mockup */}
            <div
              aria-hidden="true"
              className="rounded-[24px] border border-line bg-card p-5 shadow-sm sm:p-6"
            >
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-divider pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                    <Icon name="camera" size={18} />
                  </span>
                  <span className="text-sm font-extrabold">{t("landing.ocr.mockHeader")}</span>
                </div>
                <Icon name="receipt" size={18} className="text-ink-2" />
              </div>

              <div className="flex flex-col gap-2.5">
                {(
                  [
                    ["mockLine1", "mockFood1"],
                    ["mockLine2", "mockFood2"],
                    ["mockLine3", "mockFood3"],
                  ] as const
                ).map(([rawKey, foodKey]) => (
                  <div
                    key={rawKey}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-canvas/80 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="m-0 truncate font-mono text-[11px] font-bold tracking-wide text-ink-2">
                        {t(`landing.ocr.${rawKey}`)}
                      </p>
                      <p className="m-0 mt-0.5 text-sm font-extrabold text-ink">
                        {t(`landing.ocr.${foodKey}`)}
                      </p>
                    </div>
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                      <Icon name="check" size={14} strokeWidth={2.5} />
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-brand py-3 text-sm font-extrabold text-white">
                <Icon name="plus" size={16} />
                <span>{t("landing.ocr.mockAction")}</span>
              </div>
            </div>
          </div>
        </section>

        {/* eReceipts: PDF Import & Email Forwarder */}
        <section id="ereceipts" className="border-t border-line/70 bg-card/60 py-14 sm:py-20">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="m-0 text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                {t("landing.ereceipts.eyebrow")}
              </p>
              <h2 className="mt-2 mb-0 text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] sm:text-[34px]">
                {t("landing.ereceipts.title")}
              </h2>
              <p className="mt-3 mb-0 text-base leading-relaxed text-ink-2">
                {t("landing.ereceipts.body")}
              </p>
            </div>

            <div className="mt-8 grid gap-5 md:grid-cols-2">
              <article className="flex flex-col justify-between gap-5 rounded-[22px] border border-line bg-card p-6">
                <div>
                  <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                    <Icon name="receipt" size={22} />
                  </span>
                  <h3 className="mt-4 mb-0 text-xl font-extrabold">
                    {t("landing.ereceipts.pdfTitle")}
                  </h3>
                  <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                    {t("landing.ereceipts.pdfBody")}
                  </p>
                </div>
                <div className="border-t border-divider pt-4">
                  <ReceiptStores
                    stores={RECEIPT_STORES}
                    label={t("landing.ereceipts.storesLabel")}
                  />
                </div>
              </article>

              <article className="flex flex-col justify-between gap-5 rounded-[22px] border border-line bg-card p-6">
                <div>
                  <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                    <Icon name="mail" size={22} />
                  </span>
                  <h3 className="mt-4 mb-0 text-xl font-extrabold">
                    {t("landing.ereceipts.mailTitle")}
                  </h3>
                  <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                    {t("landing.ereceipts.mailBody")}
                  </p>
                </div>
                <div className="flex flex-col gap-3 border-t border-divider pt-4">
                  <div className="inline-flex items-center gap-2 self-start rounded-xl bg-canvas px-3 py-1.5 font-mono text-xs font-bold text-ink">
                    <Icon name="mail" size={14} className="text-brand-ink" />
                    <span>{t("landing.ereceipts.mailChip")}</span>
                  </div>
                  <ReceiptStores stores={EMAIL_STORES} label={t("landing.ereceipts.storesLabel")} />
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Shopping List & "I'm shopping" */}
        <section id="shopping" className="py-14 sm:py-20">
          <div className="mx-auto grid max-w-5xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-2 lg:gap-12">
            {/* Live shopping trip mockup */}
            <div
              aria-hidden="true"
              className="order-2 rounded-[24px] border border-line bg-card p-5 shadow-sm sm:p-6 lg:order-1"
            >
              <div className="rounded-2xl bg-basket px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-extrabold text-brand-ink">
                  <Icon name="basket" size={18} />
                  <span>{t("landing.shopping.mockStatus")}</span>
                </div>
                <p className="m-0 mt-0.5 text-xs font-semibold text-ink-2">
                  {t("landing.shopping.mockHint")}
                </p>
              </div>

              <ul className="m-0 mt-4 flex list-none flex-col gap-2.5 p-0">
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <span className="text-[15px] font-extrabold">
                    {t("landing.shopping.mockItem1")}
                  </span>
                  <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-extrabold text-brand-ink">
                    {t("landing.shopping.mockClaim1")}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <span className="text-[15px] font-extrabold">
                    {t("landing.shopping.mockItem2")}
                  </span>
                  <span className="rounded-full border border-line bg-card px-3 py-1 text-xs font-extrabold text-ink">
                    {t("landing.shopping.mockClaim2")}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3 rounded-2xl border border-line/80 bg-canvas/70 px-4 py-3">
                  <span className="text-[15px] font-extrabold">
                    {t("landing.shopping.mockItem3")}
                  </span>
                  <span className="rounded-full bg-amber-fill/35 px-3 py-1 text-xs font-extrabold text-amber-ink">
                    {t("landing.shopping.mockBadge3")}
                  </span>
                </li>
              </ul>
            </div>

            <div className="order-1 lg:order-2">
              <p className="m-0 text-xs font-extrabold uppercase tracking-[0.08em] text-brand-ink">
                {t("landing.shopping.eyebrow")}
              </p>
              <h2 className="mt-2 mb-0 text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] sm:text-[34px]">
                {t("landing.shopping.title")}
              </h2>
              <p className="mt-3 mb-0 text-base leading-relaxed text-ink-2">
                {t("landing.shopping.body")}
              </p>
              <div className="mt-6 rounded-[20px] border border-line bg-card p-5">
                <h3 className="m-0 text-lg font-extrabold text-brand-ink">
                  {t("landing.shopping.liveTitle")}
                </h3>
                <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
                  {t("landing.shopping.liveBody")}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="mx-auto max-w-5xl px-5 pb-16 sm:px-8 sm:pb-24">
          <div className="flex flex-col items-start justify-between gap-6 rounded-[28px] bg-brand px-6 py-10 text-white sm:flex-row sm:items-center sm:px-10 sm:py-12">
            <div className="max-w-xl">
              <h2 className="m-0 text-[26px] font-extrabold leading-[1.15] sm:text-[32px]">
                {t("landing.cta.title")}
              </h2>
              <p className="mt-2.5 mb-0 text-base leading-relaxed text-white/85">
                {t("landing.cta.body")}
              </p>
            </div>
            <Link
              to="/login"
              id="landing-bottom-cta"
              className="pressable inline-flex min-h-[52px] shrink-0 items-center gap-2 rounded-2xl bg-white px-6 text-base font-extrabold text-brand"
            >
              <span>{t("landing.cta.button")}</span>
              <Icon name="chevronRight" size={18} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line/80 py-8">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-5 text-sm text-ink-2 sm:flex-row sm:px-8">
          <div className="flex items-center gap-2.5 font-bold">
            <img src="/logo.svg" alt="" className="size-6" />
            <span>{t("landing.footer.tagline")}</span>
          </div>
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
