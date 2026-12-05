import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { localDate } from "../../../../data/map";
import {
  useCreateInvite,
  useHousehold,
  useMe,
  useSetLanguage,
  useSignOut,
} from "../../../../data/queries";
import { Icon } from "../../../../ui/Icon";
import { formatDayMonth, type Language } from "../../../../ui/model";
import { Avatar, PageTitle, SectionTitle, Segmented, useLanguage } from "../../../../ui/parts";
import { useToast } from "../../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/_tabs/settings")({
  component: HouseholdSettings,
});

function HouseholdSettings() {
  const { t, i18n } = useTranslation();
  const { householdId } = Route.useParams();
  const me = useMe().data;
  const household = useHousehold(householdId).data;
  const language = useLanguage();
  const setLanguage = useSetLanguage();
  const signOutAndForget = useSignOut();
  const navigate = useNavigate();

  const changeLanguage = (next: Language) => {
    void i18n.changeLanguage(next);
    setLanguage.mutate(next);
  };

  const signOut = async () => {
    await signOutAndForget();
    await navigate({ to: "/login" });
  };

  const stats = household?.thisMonth;
  const total = stats ? stats.eaten + stats.frozen + stats.discarded : 0;

  return (
    <div className="flex flex-col gap-3.5 px-4 pt-[max(24px,env(safe-area-inset-top))]">
      <div className="mx-1">
        <PageTitle>{household?.name ?? t("household.title")}</PageTitle>
      </div>

      {stats && total > 0 && (
        <section className="flex flex-col gap-2.5 rounded-[20px] bg-[#1f4d36] p-4 text-white">
          <span className="text-[13px] font-extrabold uppercase tracking-[0.04em] text-[#cfe3d5]">
            {t("household.thisMonth")}
          </span>
          <span className="text-[22px] font-extrabold leading-[1.2]">
            {t("household.stats", {
              eaten: stats.eaten,
              frozen: stats.frozen,
              discarded: stats.discarded,
            })}
          </span>
          <div aria-hidden="true" className="flex h-2.5 gap-[3px]">
            <span className="rounded-[5px] bg-[#9fd3b4]" style={{ flex: stats.eaten }} />
            <span className="rounded-[5px] bg-[#a9c9e6]" style={{ flex: stats.frozen }} />
            <span className="rounded-[5px] bg-[#e8a99f]" style={{ flex: stats.discarded }} />
          </div>
          {household.lastMonthDiscarded > stats.discarded && (
            <span className="text-sm font-semibold text-[#e2ece3]">
              {t("household.fewerThrown", {
                count: household.lastMonthDiscarded - stats.discarded,
              })}
            </span>
          )}
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <SectionTitle>{t("household.members")}</SectionTitle>
        <div className="overflow-hidden rounded-2xl bg-card">
          {household?.members.map((member) => (
            <div
              key={member.id}
              className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5 first:border-t-0"
            >
              <Avatar member={member} size={36} />
              <span className="flex-1">
                <span className="block font-extrabold">
                  {member.name}
                  {member.isYou && (
                    <span className="font-semibold text-ink-2"> ({t("household.you")})</span>
                  )}
                </span>
                <span className="block text-[13px] font-semibold text-ink-2">
                  {t(`household.role.${member.role}`)}
                </span>
              </span>
            </div>
          ))}
          {household?.role === "owner" && <InviteRow householdId={householdId} />}
        </div>
      </section>

      {me && me.households.length > 1 && (
        <section className="flex flex-col gap-1.5">
          <SectionTitle>{t("household.switch")}</SectionTitle>
          <div className="overflow-hidden rounded-2xl bg-card">
            {me.households.map((h) => {
              const current = h.id === householdId;
              return (
                <Link
                  key={h.id}
                  to="/h/$householdId/settings"
                  params={{ householdId: h.id }}
                  aria-current={current ? "page" : undefined}
                  className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5 font-extrabold text-ink no-underline first:border-t-0"
                >
                  <Icon name="home" className={current ? "text-brand-ink" : "text-ink-2"} />
                  <span className="flex-1">
                    {h.name}
                    {h.isMain && (
                      <span className="block text-[13px] font-semibold text-ink-2">
                        {t("household.main")}
                      </span>
                    )}
                  </span>
                  {current && <Icon name="check" className="text-brand-ink" />}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <JoinWithCode />

      <section className="flex flex-col gap-1.5">
        <SectionTitle>{t("household.language")}</SectionTitle>
        <Segmented
          label={t("household.language")}
          value={language}
          onChange={changeLanguage}
          options={[
            { value: "de", label: "Deutsch" },
            { value: "en", label: "English" },
          ]}
        />
      </section>

      <button
        type="button"
        onClick={() => void signOut()}
        className="pressable mt-1 flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border-[1.5px] border-line bg-card text-base font-extrabold text-ink"
      >
        <Icon name="logout" />
        {t("household.signOut")}
      </button>
    </div>
  );
}

function JoinWithCode() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (trimmed) void navigate({ to: "/invite/$code", params: { code: trimmed } });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <SectionTitle>{t("invite.enterCode")}</SectionTitle>
      <div className="flex gap-2">
        <label className="flex h-[50px] min-w-0 flex-1 items-center rounded-[14px] border border-line bg-card px-3.5 focus-within:border-brand">
          <span className="sr-only">{t("invite.enterCode")}</span>
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t("invite.codePlaceholder")}
            autoCapitalize="characters"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base font-semibold uppercase tracking-[0.06em] text-ink outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-ink-2"
          />
        </label>
        <button
          type="submit"
          className="pressable min-h-[50px] shrink-0 rounded-[14px] bg-brand-soft px-4 font-extrabold text-brand-ink"
        >
          {t("invite.go")}
        </button>
      </div>
    </form>
  );
}

function InviteRow({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const create = useCreateInvite(householdId);
  const invite = create.data;
  const toast = useToast();

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: t("household.copied") });
    } catch {
      toast({ message: t("household.copyFailed") });
    }
  };
  const share = async () => {
    if (!invite) return;
    const payload = { title: "Speis", text: t("household.shareText"), url: invite.url };
    if (navigator.share && navigator.canShare?.(payload) !== false) {
      await navigator.share(payload).catch(() => undefined);
    } else {
      await copy(invite.url);
    }
  };
  const button =
    "pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-soft px-3.5 text-sm font-extrabold text-brand-ink";

  if (!invite) {
    return (
      <div className="flex flex-col gap-1.5 border-divider border-t px-3.5 py-3">
        <button
          type="button"
          disabled={create.isPending}
          onClick={() => create.mutate()}
          className={`${button} self-start`}
        >
          <Icon name="plus" size={16} />
          {t("household.invite")}
        </button>
        {create.isError && (
          <span className="text-[13px] font-semibold text-danger-ink">
            {t("household.inviteFailed")}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2.5 border-divider border-t px-3.5 py-3">
      <span className="min-w-[140px] flex-1">
        <span className="block text-[13px] font-bold text-ink-2">{t("household.inviteCode")}</span>
        <span className="block text-xl font-extrabold tracking-[0.08em]">{invite.code}</span>
        <span className="block text-xs font-semibold text-ink-2">
          {t("household.inviteValid", {
            date: formatDayMonth(localDate(invite.expires_at), language),
          })}
        </span>
      </span>
      <button type="button" onClick={() => void copy(invite.url)} className={button}>
        <Icon name="copy" size={16} />
        {t("household.copy")}
      </button>
      <button type="button" onClick={() => void share()} className={button}>
        <Icon name="share" size={16} />
        {t("household.share")}
      </button>
    </div>
  );
}
