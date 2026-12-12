import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LegalPage } from "../welcome/LegalPage";

export const Route = createFileRoute("/datenschutz")({
  component: Datenschutz,
});

const SECTIONS = [
  ["controllerHeading", "controllerBody"],
  ["hostingHeading", "hostingBody"],
  ["authHeading", "authBody"],
  ["pantryHeading", "pantryBody"],
  ["receiptsHeading", "receiptsBody"],
  ["cookiesHeading", "cookiesBody"],
  ["rightsHeading", "rightsBody"],
] as const;

function Datenschutz() {
  const { t } = useTranslation();

  return (
    <LegalPage metaTitle={t("legal.privacy.metaTitle")} title={t("legal.privacy.title")}>
      <p className="m-0 text-sm leading-relaxed text-ink-2">{t("legal.privacy.intro")}</p>

      {SECTIONS.map(([headingKey, bodyKey]) => (
        <section key={headingKey} className="border-t border-divider pt-5">
          <h2 className="m-0 text-lg font-extrabold">{t(`legal.privacy.${headingKey}`)}</h2>
          <p className="mt-2 mb-0 whitespace-pre-line text-sm leading-relaxed text-ink-2">
            {t(`legal.privacy.${bodyKey}`)}
          </p>
        </section>
      ))}
    </LegalPage>
  );
}
