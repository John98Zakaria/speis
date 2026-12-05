import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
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
      {import.meta.env.DEV && <DevLogin />}
    </section>
  );
}

function DevLogin() {
  const { t } = useTranslation();
  const [name, setName] = useState("Dev");
  const [failed, setFailed] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const me = response.ok ? await queryClient.fetchQuery({ ...meQuery, staleTime: 0 }) : null;
    setFailed(!me);
    if (me) await navigate({ to: "/" });
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-wrap gap-2 border-t border-dashed border-stone-300 pt-6"
    >
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-label={t("login.devName")}
        className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2"
      />
      <button type="submit" className="rounded-lg border border-stone-400 px-4 py-2">
        {t("login.devSignIn")}
      </button>
      {failed && <p className="w-full text-red-800">{t("login.signInFailed")}</p>}
    </form>
  );
}
