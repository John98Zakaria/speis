import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { api, meQuery } from "../api/client";

export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: "/login" });
  },
  component: Home,
});

function Home() {
  const { t, i18n } = useTranslation();
  const { data: me } = useSuspenseQuery(meQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => api.POST("/api/auth/logout"),
    onSuccess: async () => {
      queryClient.setQueryData(meQuery.queryKey, null);
      await navigate({ to: "/login" });
    },
  });

  useEffect(() => {
    if (me) void i18n.changeLanguage(me.locale);
  }, [me, i18n]);

  if (!me) return null;
  return (
    <>
      <header className="flex items-center gap-3">
        {me.avatar_url && (
          <img
            src={me.avatar_url}
            alt=""
            className="size-10 rounded-full"
            referrerPolicy="no-referrer"
          />
        )}
        <div>
          <h1 className="text-xl font-semibold">{t("home.greeting", { name: me.display_name })}</h1>
          <p className="text-sm text-stone-600">{me.email}</p>
        </div>
      </header>
      <Link
        to="/scanner-test"
        className="rounded-lg bg-green-800 px-4 py-3 text-center font-medium text-white"
      >
        {t("home.scannerTest")}
      </Link>
      <button
        type="button"
        onClick={() => signOut.mutate()}
        disabled={signOut.isPending}
        className="rounded-lg border border-stone-300 px-4 py-3 font-medium"
      >
        {t("home.signOut")}
      </button>
    </>
  );
}
