import { createFileRoute, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { meQuery } from "../api/client";

type LoginSearch = { error?: "sign_in_failed" };

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch =>
    search.error === "sign_in_failed" ? { error: "sign_in_failed" } : {},
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (me) throw redirect({ to: "/" });
  },
  component: Login,
});

function Login() {
  const { t } = useTranslation();
  const { error } = Route.useSearch();
  return (
    <section className="my-auto flex flex-col gap-6 text-center">
      <img src="/logo.svg" alt="" className="mx-auto size-24" />
      <div>
        <h1 className="text-3xl font-bold">Speis</h1>
        <p className="text-stone-600">{t("login.tagline")}</p>
      </div>
      {error && <p className="rounded-lg bg-red-100 p-3 text-red-800">{t("login.signInFailed")}</p>}
      <a
        href="/api/auth/google/start?next=%2F"
        className="rounded-lg bg-green-800 px-4 py-3 font-medium text-white"
      >
        {t("login.signIn")}
      </a>
    </section>
  );
}
