import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../data/api";
import { rememberDeviceWelcomed } from "../data/device";
import { keys, useData, useUpdateMe } from "../data/queries";
import { Icon } from "../ui/Icon";
import type { Me } from "../ui/model";
import { useSettleNewcomer } from "./join";

type Progress = { step: number; of: number };

const REMINDER_TIMES = ["07:00", "08:00", "12:00", "17:00"] as const;

function Page({
  children,
  footer,
  progress,
}: {
  children: ReactNode;
  footer?: ReactNode;
  progress: Progress;
}) {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-canvas px-5 pt-[max(36px,env(safe-area-inset-top))] pb-[max(34px,env(safe-area-inset-bottom))] text-ink">
      {children}
      <div className="mt-auto flex flex-col gap-2.5 pt-2">
        {footer}
        {progress.of > 1 && (
          <div
            role="img"
            aria-label={t("flows.welcome.progress", { step: progress.step, of: progress.of })}
            className="flex justify-center gap-1.5 pt-1"
          >
            {Array.from({ length: progress.of }, (_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the dots are positions
                key={i}
                className={`h-2 rounded-full ${i + 1 === progress.step ? "w-[22px] rounded-[4px] bg-brand" : "w-2 bg-line"}`}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

function Heading({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <h1 className="m-0 text-[28px] font-extrabold leading-[1.15]">{title}</h1>
      <p className="mt-2 mb-0 text-[15px] text-ink-2">{body}</p>
    </div>
  );
}

function Primary({
  children,
  onClick,
  disabled = false,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="pressable flex min-h-14 w-full items-center justify-center gap-2.5 rounded-[18px] bg-brand px-5 text-[17px] font-extrabold text-white disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Quiet({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center self-center px-2 text-sm font-extrabold text-brand-ink"
    >
      {children}
    </button>
  );
}

const fieldClass =
  "h-[52px] w-full min-w-0 rounded-[14px] border-[1.5px] border-line bg-card px-3.5 text-[17px] font-bold text-ink outline-none placeholder:font-semibold placeholder:text-ink-2 focus:border-brand";

/** Step 1: name the household that came with the account, or join someone else's with a code. */
export function CreateOrJoin({
  me,
  progress,
  onDone,
}: {
  me: Me;
  progress: Progress;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const data = useData();
  const queryClient = useQueryClient();
  const updateMe = useUpdateMe();
  const settleNewcomer = useSettleNewcomer();
  const [name, setName] = useState(() => t("flows.welcome.defaultName"));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"badCode" | "failed" | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 404 ? "badCode" : "failed");
    } finally {
      setBusy(false);
    }
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    void run(async () => {
      await data.renameHousehold(me.mainHouseholdId, trimmed);
      await queryClient.invalidateQueries({ queryKey: keys.household(me.mainHouseholdId) });
      await updateMe({ onboarded: true });
    });
  };

  const join = (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    void run(async () => settleNewcomer((await data.acceptInvite(code.trim())).id));
  };

  return (
    <Page progress={progress}>
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-14 items-center justify-center rounded-[18px] bg-brand text-white"
        >
          <Icon name="leaf" size={30} />
        </span>
        <span className="text-[26px] font-extrabold text-brand-ink">Speis</span>
      </div>
      <div>
        <h1 className="m-0 text-[30px] font-extrabold leading-[1.12]">
          {t("flows.welcome.tagline")}
        </h1>
        <p className="mt-2 mb-0 text-base text-ink-2">{t("flows.welcome.sub")}</p>
      </div>
      <form onSubmit={create} className="flex flex-col gap-2.5 rounded-[20px] bg-card p-4">
        <label
          htmlFor="welcome-household"
          className="text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3"
        >
          {t("flows.welcome.start")}
        </label>
        <input
          id="welcome-household"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          className={fieldClass}
        />
        <Primary type="submit" disabled={busy || !name.trim()}>
          {t("flows.welcome.create")}
        </Primary>
      </form>
      <div
        aria-hidden="true"
        className="flex items-center gap-3 text-[13px] font-extrabold text-ink-2"
      >
        <span className="h-px flex-1 bg-line" />
        {t("flows.welcome.or")}
        <span className="h-px flex-1 bg-line" />
      </div>
      <form onSubmit={join} className="flex flex-col gap-2.5 rounded-[20px] bg-card p-4">
        <label
          htmlFor="welcome-code"
          className="text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3"
        >
          {t("flows.welcome.joinLabel")}
        </label>
        <div className="flex gap-2">
          <input
            id="welcome-code"
            value={code}
            placeholder="4KQ7-M2XD"
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(event) => setCode(event.target.value)}
            className={`${fieldClass} flex-1 uppercase tracking-[0.08em]`}
          />
          <button
            type="submit"
            disabled={busy || !code.trim()}
            className="pressable min-h-[52px] shrink-0 rounded-2xl border-[1.5px] border-line bg-card px-5 text-base font-extrabold text-brand-ink disabled:opacity-50"
          >
            {t("flows.welcome.join")}
          </button>
        </div>
        <span className="text-[13px] font-semibold text-ink-2">{t("flows.welcome.joinHint")}</span>
      </form>
      {error && (
        <p role="alert" className="m-0 rounded-xl bg-card p-3 font-semibold text-danger-ink">
          {t(`flows.welcome.${error}`)}
        </p>
      )}
    </Page>
  );
}

function HomeStep({
  n,
  title,
  hint,
  picture,
}: {
  n: number;
  title: string;
  hint: string;
  picture: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 rounded-[18px] bg-card px-3.5 py-3">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-ink text-sm font-extrabold text-canvas"
      >
        {n}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-extrabold leading-tight">{title}</span>
        <span className="mt-0.5 block text-[13px] font-semibold text-ink-2">{hint}</span>
      </span>
      <span
        aria-hidden="true"
        className="flex h-14 w-24 shrink-0 items-center justify-center rounded-xl bg-track text-ink-2"
      >
        {picture}
      </span>
    </li>
  );
}

/** Step 2: on a phone, put Speis on the Home Screen. On iPhone reminders need it. */
export function HomeScreen({ progress, onDone }: { progress: Progress; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <Page
      progress={progress}
      footer={
        <>
          <Primary onClick={onDone}>{t("flows.welcome.home.done")}</Primary>
          <Quiet onClick={onDone}>{t("flows.welcome.home.later")}</Quiet>
        </>
      }
    >
      <Heading title={t("flows.welcome.home.title")} body={t("flows.welcome.home.body")} />
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        <HomeStep
          n={1}
          title={t("flows.welcome.home.share")}
          hint={t("flows.welcome.home.shareHint")}
          picture={
            <span className="flex w-full items-center justify-around px-1.5">
              <Icon name="back" size={16} />
              <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-card text-[#1b6fe0] shadow-[0_0_0_2px_#1b6fe0]">
                <Icon name="share" size={20} />
              </span>
              <Icon name="copy" size={16} />
            </span>
          }
        />
        <HomeStep
          n={2}
          title={t("flows.welcome.home.add")}
          hint={t("flows.welcome.home.addHint")}
          picture={
            <span className="flex w-full flex-col gap-1 px-1.5">
              <span className="h-2 rounded bg-line" />
              <span className="flex h-6 items-center justify-between rounded-[7px] bg-card px-1.5 text-ink shadow-[0_0_0_2px_#1b6fe0]">
                <span className="h-1.5 w-11 rounded-sm bg-ink-2" />
                <Icon name="plus" size={14} />
              </span>
              <span className="h-2 rounded bg-line" />
            </span>
          }
        />
        <HomeStep
          n={3}
          title={t("flows.welcome.home.open")}
          hint={t("flows.welcome.home.openHint")}
          picture={
            <span className="flex flex-col items-center gap-[3px]">
              <span className="flex size-10 items-center justify-center rounded-xl bg-brand text-white shadow-[0_3px_8px_rgba(31,77,54,.3)]">
                <Icon name="leaf" size={22} />
              </span>
              <span className="text-[10px] font-bold text-ink-3">Speis</span>
            </span>
          }
        />
      </ol>
      <p className="m-0 flex items-start gap-2.5 rounded-[14px] bg-track px-3 py-2.5 text-[13px] font-semibold text-ink-3">
        <Icon name="question" size={18} className="shrink-0" />
        <span>{t("flows.welcome.home.tip")}</span>
      </p>
    </Page>
  );
}

/** Step 3: when the daily reminder arrives, then the phone's own permission prompt. */
export function Reminder({
  me,
  progress,
  onDone,
}: {
  me: Me;
  progress: Progress;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const updateMe = useUpdateMe();
  const [time, setTime] = useState(me.digestTime);
  const [other, setOther] = useState(
    () => !(REMINDER_TIMES as readonly string[]).includes(me.digestTime),
  );
  const [busy, setBusy] = useState(false);

  const finish = () => {
    rememberDeviceWelcomed();
    onDone();
  };
  const allow = async () => {
    setBusy(true);
    try {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      await updateMe({ digest_time: time });
    } catch {
      setBusy(false);
      return;
    }
    finish();
  };

  return (
    <Page
      progress={progress}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void allow()}
            className="pressable flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-[18px] bg-brand px-5 text-lg font-extrabold text-white disabled:opacity-50"
          >
            <Icon name="bell" size={22} />
            {t("flows.welcome.notify.allow")}
          </button>
          <Quiet onClick={finish}>{t("flows.welcome.notify.notNow")}</Quiet>
          <p className="m-0 -mt-1.5 text-center text-xs font-semibold text-ink-2">
            {t("flows.welcome.notify.confirm")}
          </p>
        </>
      }
    >
      <span
        aria-hidden="true"
        className="flex size-[88px] items-center justify-center rounded-full bg-brand-soft text-brand"
      >
        <Icon name="bell" size={42} />
      </span>
      <Heading title={t("flows.welcome.notify.title")} body={t("flows.welcome.notify.body")} />
      <div
        role="img"
        aria-label={t("flows.welcome.notify.example")}
        className="flex items-start gap-3 rounded-[18px] bg-card px-3.5 py-3 shadow-[0_4px_14px_rgba(30,38,33,.08)]"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand text-white">
          <Icon name="leaf" size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex justify-between text-xs font-bold text-ink-2">
            <span>SPEIS</span>
            <span>{time}</span>
          </span>
          <span className="block text-[15px] font-extrabold">
            {t("flows.welcome.notify.exampleTitle")}
          </span>
          <span className="block text-sm text-ink-3">{t("flows.welcome.notify.exampleBody")}</span>
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <div className="mx-1 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
          {t("flows.welcome.notify.when")}
        </div>
        <fieldset
          aria-label={t("flows.welcome.notify.time")}
          className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
        >
          {REMINDER_TIMES.map((option) => (
            <TimeChip
              key={option}
              on={!other && time === option}
              onClick={() => {
                setOther(false);
                setTime(option);
              }}
            >
              {option}
            </TimeChip>
          ))}
          <TimeChip on={other} onClick={() => setOther(true)}>
            {t("flows.welcome.notify.other")}
          </TimeChip>
        </fieldset>
        {other && (
          <input
            type="time"
            aria-label={t("flows.welcome.notify.time")}
            value={time}
            onChange={(event) => event.target.value && setTime(event.target.value)}
            className={`${fieldClass} w-40`}
          />
        )}
        <span className="mx-1 text-[13px] font-semibold text-ink-2">
          {t("flows.welcome.notify.hint")}
        </span>
      </div>
    </Page>
  );
}

function TimeChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`pressable inline-flex min-h-11 items-center rounded-full border-[1.5px] px-[11px] text-sm font-bold ${on ? "border-brand-ink bg-brand-ink text-canvas" : "border-line bg-card text-ink"}`}
    >
      {children}
    </button>
  );
}
