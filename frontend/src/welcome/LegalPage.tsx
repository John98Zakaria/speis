import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../ui/Icon";
import { PublicLayout } from "./PublicLayout";

export function LegalPage({
  metaTitle,
  title,
  children,
}: {
  metaTitle: string;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = metaTitle;
  }, [metaTitle]);

  return (
    <PublicLayout>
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
    </PublicLayout>
  );
}
