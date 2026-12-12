import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LegalPage } from "../welcome/LegalPage";

export const Route = createFileRoute("/impressum")({
  component: Impressum,
});

function Impressum() {
  const { t } = useTranslation();

  return (
    <LegalPage metaTitle={t("legal.impressum.metaTitle")} title={t("legal.impressum.title")}>
      <section>
        <h2 className="m-0 text-lg font-extrabold">{t("legal.impressum.ddgHeading")}</h2>
        <p className="mt-2 mb-0 whitespace-pre-line text-sm leading-relaxed text-ink-2">
          {t("legal.impressum.providerPlaceholder")}
        </p>
      </section>

      <section className="border-t border-divider pt-5">
        <h2 className="m-0 text-lg font-extrabold">{t("legal.impressum.contactHeading")}</h2>
        <p className="mt-2 mb-0 whitespace-pre-line text-sm leading-relaxed text-ink-2">
          {t("legal.impressum.contactPlaceholder")}
        </p>
      </section>

      <section className="border-t border-divider pt-5">
        <h2 className="m-0 text-lg font-extrabold">{t("legal.impressum.editorialHeading")}</h2>
        <p className="mt-2 mb-0 whitespace-pre-line text-sm leading-relaxed text-ink-2">
          {t("legal.impressum.editorialPlaceholder")}
        </p>
      </section>

      <section className="border-t border-divider pt-5">
        <h2 className="m-0 text-lg font-extrabold">{t("legal.impressum.disputeHeading")}</h2>
        <p className="mt-2 mb-0 text-sm leading-relaxed text-ink-2">
          {t("legal.impressum.disputeBody")}
        </p>
      </section>
    </LegalPage>
  );
}
