import { createFileRoute, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FoodGrid, FoodGridSkeleton, FoodSearch, Sheet } from "../../../add/FoodSearch";
import { primeAudio, scanFeedback } from "../../../add/feedback";
import {
  addedCount,
  type Draft,
  initialUnpack,
  receiptLeft,
  type SessionEntry,
  sheetBarcode,
  sheetItem,
  type UnpackEvent,
  type Sheet as UnpackSheet,
  unpack,
} from "../../../add/unpack";
import { type CameraStatus, useCamera } from "../../../add/useCamera";
import { ApiError } from "../../../data/api";
import { newId, nowIso } from "../../../data/commands";
import {
  useCommands,
  useFoods,
  useHousehold,
  useReadReceipt,
  useResolveBarcode,
  useShopping,
} from "../../../data/queries";
import { ExpiryEditor } from "../../../ui/ExpiryEditor";
import { Icon } from "../../../ui/Icon";
import {
  durationLabel,
  type FoodChoice,
  formatDate,
  predictedShelfLife,
  type ShoppingItem,
} from "../../../ui/model";
import { Segmented, Tile, useLanguage, useName, useToday } from "../../../ui/parts";
import { useToast } from "../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/add")({
  component: Unpack,
});

const RECEIPT_ERRORS = ["not_a_rewe_receipt", "not_a_pdf"] as const;

function receiptError(error: unknown) {
  if (!(error instanceof ApiError)) return "offline";
  if (error.status === 413) return "receipt_too_large";
  return RECEIPT_ERRORS.find((known) => known === error.detail) ?? "failed";
}

type Search = {
  query: string;
  shoppingItem?: ShoppingItem;
  title: "type" | "notThis" | "unknown";
};

function Unpack() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const toast = useToast();
  const name = useName();
  const today = useToday();
  const household = useHousehold(householdId).data;
  const foods = useFoods(householdId).data;
  const shopping = useShopping(householdId).data;
  const { send, undo: undoCommand } = useCommands(householdId);
  const resolve = useResolveBarcode(householdId);
  const readReceipt = useReadReceipt(householdId);

  const [state, setState] = useState(initialUnpack);
  const stateRef = useRef(initialUnpack);
  const [search, setSearch] = useState<Search | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const latestImport = useRef(0);
  const [flash, setFlash] = useState(0);
  const [bump, setBump] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const modalOpen = search !== null || sessionOpen;
  const modalRef = useRef(modalOpen);
  modalRef.current = modalOpen;

  const step = useCallback(
    (event: UnpackEvent) => {
      if (!household) return;
      const before = sheetItem(stateRef.current);
      const result = unpack(stateRef.current, event, {
        locations: household.locations,
        today,
        newId,
        now: nowIso,
      });
      stateRef.current = result.state;
      setState(result.state);
      if (sheetItem(result.state) !== before) setSearch(null);
      if (result.send.length > 0) send(...result.send);
      if (result.bumped) setBump((n) => n + 1);
    },
    [household, today, send],
  );

  const onRead = useCallback(
    (barcode: string) => {
      if (modalRef.current || !household) return;
      scanFeedback();
      setFlash((n) => n + 1);
      const repeat = sheetBarcode(stateRef.current.sheet) === barcode;
      step({ type: "read", barcode });
      if (repeat) return;
      void resolve(barcode).then((result) => step({ type: "resolved", result }));
    },
    [household, step, resolve],
  );

  const camera = useCamera(video, {
    onRead,
    armed: !modalOpen && state.sheet.kind === "empty",
  });

  useEffect(() => {
    primeAudio();
    window.addEventListener("pointerdown", primeAudio, { once: true });
    document.documentElement.style.setProperty("--toast-offset", "92px");
    return () => {
      window.removeEventListener("pointerdown", primeAudio);
      document.documentElement.style.removeProperty("--toast-offset");
    };
  }, []);

  const close = () => {
    const open = stateRef.current.sheet;
    if (open.kind === "draft" && open.draft.source?.kind !== "receipt") {
      step({ type: "commit" });
      const added = stateRef.current.session.at(-1);
      if (added) {
        toast({
          message: t("add.addedOnClose", { name: name(open.draft.food.names) }),
          undo: () => {
            for (const id of [added.command.id, ...added.alsoUndo]) undoCommand(id);
          },
        });
      }
    }
    if (canGoBack) router.history.back();
    else void router.navigate({ to: "/h/$householdId", params: { householdId } });
  };

  const pick = (food: FoodChoice) => {
    step({ type: "pick", food, shoppingItem: search?.shoppingItem });
    setSearch(null);
  };

  const fromList = (item: ShoppingItem) => {
    const food = item.foodId ? foods?.find((f) => f.id === item.foodId) : undefined;
    if (!food) {
      setSearch({ query: item.name, shoppingItem: item, title: "type" });
      return;
    }
    step({ type: "quick_add", food, shoppingItem: item });
    const added = stateRef.current.session.at(-1);
    toast({
      message: t("add.addedFromList", { name: name(food.names) }),
      undo: added ? () => undo(added.command.id) : undefined,
    });
  };

  const importReceipt = async (pdf: File) => {
    const ticket = ++latestImport.current;
    setImporting(true);
    try {
      const items = await readReceipt(pdf);
      if (ticket !== latestImport.current) return;
      if (items.length === 0) toast({ message: t("add.receipt.empty") });
      else step({ type: "receipt", items });
    } catch (error) {
      if (ticket !== latestImport.current) return;
      toast({ message: t(`add.receipt.errors.${receiptError(error)}`) });
    } finally {
      if (ticket === latestImport.current) setImporting(false);
    }
  };

  const undo = (commandId: string) => {
    const entry = stateRef.current.session.find((e) => e.command.id === commandId);
    for (const id of [commandId, ...(entry?.alsoUndo ?? [])]) undoCommand(id);
    step({ type: "undo", commandId });
  };

  const count = addedCount(state.session);
  const listItems = [...(shopping ?? [])].sort((a, b) => Number(b.checked) - Number(a.checked));

  return (
    <div className="fixed inset-0 mx-auto flex max-w-md flex-col overflow-hidden bg-cam text-white">
      <div className="relative h-[min(300px,40dvh)] shrink-0 pt-[env(safe-area-inset-top)]">
        <CameraView videoRef={video} status={camera.status} flash={flash} onWake={camera.wake} />

        <div className="absolute inset-x-4 top-[max(16px,env(safe-area-inset-top))] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={close}
            aria-label={t("add.close")}
            className="pressable flex size-11 items-center justify-center rounded-full bg-black/40"
          >
            <Icon name="close" size={22} />
          </button>
          <button
            type="button"
            onClick={() => setSessionOpen(true)}
            disabled={state.session.length === 0}
            aria-live="polite"
            className={`pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-[#e2ece3] px-3.5 text-sm font-extrabold text-[#1f4d36] transition-opacity duration-150 ${state.session.length === 0 ? "invisible opacity-0" : "opacity-100"}`}
          >
            <Icon name="check" size={16} />
            <span key={count} className="motion-safe:animate-[fade-in_180ms_ease-out]">
              {t("add.added", { count })}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSearch({ query: "", title: "type" })}
            className={`pressable inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition-colors duration-150 ${camera.struggling ? "bg-white text-[#1f4d36]" : "bg-black/40"}`}
          >
            <Icon name="keyboard" size={18} />
            {t("add.typeIt")}
          </button>
        </div>

        <p className="absolute inset-x-4 top-[calc(min(300px,40dvh)-82px)] m-0 text-center text-sm font-semibold text-[#e8ece8]">
          {camera.struggling ? (
            <button
              type="button"
              onClick={() => setSearch({ query: "", title: "type" })}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-black/45 px-3 font-bold"
            >
              {t("add.struggling")}
              <Icon name="chevronRight" size={16} />
            </button>
          ) : (
            statusLine(camera.status, t)
          )}
        </p>

        <fieldset
          aria-label={t("add.fromList")}
          className="no-scrollbar absolute inset-x-0 bottom-3 m-0 flex min-w-0 items-center gap-1.5 overflow-x-auto border-0 px-4 py-0"
        >
          <span className="shrink-0 text-xs font-extrabold uppercase tracking-[0.04em] text-[#c9d1ca]">
            {t("add.fromList")}
          </span>
          {listItems.length === 0 && (
            <span className="shrink-0 text-xs font-semibold text-[#c9d1ca]">
              {t("add.listEmpty")}
            </span>
          )}
          {listItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => fromList(item)}
              className={`pressable inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] font-bold ${item.checked ? "bg-[rgba(159,211,180,.28)]" : "bg-white/15"}`}
            >
              {item.checked && <Icon name="check" size={14} />}
              {item.name}
              {item.units > 1 && ` ×${item.units}`}
            </button>
          ))}
        </fieldset>
      </div>

      <section
        aria-label={t("add.sheetLabel")}
        className="relative -mt-2 flex min-h-0 flex-1 flex-col rounded-t-[28px] bg-canvas text-ink"
      >
        <span
          aria-hidden="true"
          className="mt-2.5 h-[5px] w-10 shrink-0 self-center rounded-[3px] bg-bar-off"
        />
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
          <div className="-my-2 flex items-center justify-between gap-2">
            <p className="m-0 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
              {receiptLeft(state) > 0 && t("add.receipt.left", { count: receiptLeft(state) })}
            </p>
            <label className="pressable inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-sm font-extrabold text-brand-ink has-[:disabled]:cursor-default has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2">
              <Icon name="receipt" size={18} />
              {t("add.receipt.import")}
              <input
                type="file"
                accept="application/pdf"
                disabled={importing}
                className="sr-only"
                onChange={(event) => {
                  const pdf = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (pdf) void importReceipt(pdf);
                }}
              />
            </label>
          </div>
          {state.sheet.kind === "draft" ? (
            <DraftForm
              draft={state.sheet.draft}
              bump={bump}
              onChange={step}
              onNotThis={() => setSearch({ query: "", title: "notThis" })}
            />
          ) : state.sheet.kind === "resolving" ? (
            <Resolving />
          ) : (
            <>
              {state.sheet.kind === "unknown" ? (
                <Unknown sheet={state.sheet} onDiscard={() => step({ type: "discard" })} />
              ) : (
                <p className="m-0 text-[15px] font-semibold text-ink-2">{t("add.emptyHint")}</p>
              )}
              <button
                type="button"
                onClick={() =>
                  setSearch({
                    query: "",
                    title: state.sheet.kind === "unknown" ? "unknown" : "type",
                  })
                }
                className="flex h-12 items-center gap-2.5 rounded-[14px] border border-line bg-card px-3.5 text-left text-base font-semibold text-ink-2"
              >
                <Icon name="search" />
                {t("add.searchPlaceholder")}
              </button>
              <fieldset aria-label={t("add.frequent")} className="m-0 min-w-0 border-0 p-0">
                <h2 className="mx-1 mt-0 mb-2 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
                  {t("add.frequent")}
                </h2>
                {foods ? (
                  <FoodGrid
                    foods={foods}
                    limit={12}
                    onPick={(food) => step({ type: "pick", food })}
                  />
                ) : (
                  <FoodGridSkeleton />
                )}
              </fieldset>
            </>
          )}
        </div>
      </section>

      {search && (
        <FoodSearch
          householdId={householdId}
          initialQuery={search.query}
          title={t(`add.searchTitle.${search.title}`)}
          onPick={pick}
          onClose={() => setSearch(null)}
        />
      )}
      {sessionOpen && (
        <SessionList entries={state.session} onUndo={undo} onClose={() => setSessionOpen(false)} />
      )}
    </div>
  );
}

function statusLine(status: CameraStatus, t: ReturnType<typeof useTranslation>["t"]): string {
  if (status === "live") return t("add.camera.live");
  if (status === "starting") return t("add.camera.starting");
  return "";
}

function CameraView({
  videoRef,
  status,
  flash,
  onWake,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  flash: number;
  onWake: () => void;
}) {
  const { t } = useTranslation();
  const [green, setGreen] = useState(false);
  useEffect(() => {
    if (flash === 0) return;
    setGreen(true);
    const timer = setTimeout(() => setGreen(false), 650);
    return () => clearTimeout(timer);
  }, [flash]);
  const live = status === "live";
  const blocked = status === "denied" || status === "unavailable" || status === "failed";
  const corner = `absolute size-7 border-4 transition-colors duration-150 ${green ? "border-[#7fe0a6]" : "border-white"}`;

  return (
    <div className="absolute inset-0 overflow-hidden bg-cam-2">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,#3a403a_0%,#2a302b_70%)]"
      />
      <video
        ref={videoRef}
        muted
        playsInline
        className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${live ? "opacity-100" : "opacity-0"}`}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,.45),transparent_30%,transparent_55%,rgba(0,0,0,.6))]"
      />
      {blocked ? (
        <CameraBlocked status={status} onRetry={onWake} />
      ) : status === "asleep" ? (
        <div className="absolute inset-x-6 top-[72px] flex flex-col items-center gap-3 text-center">
          <Icon name="pause" size={28} />
          <p className="m-0 text-sm font-semibold">{t("add.camera.asleep")}</p>
          <button
            type="button"
            onClick={onWake}
            className="pressable min-h-11 rounded-full bg-white px-4 font-extrabold text-[#1f4d36]"
          >
            {t("add.camera.wake")}
          </button>
        </div>
      ) : (
        <div
          aria-hidden="true"
          className={`absolute top-[calc(env(safe-area-inset-top)+76px)] left-1/2 h-[118px] w-[240px] -translate-x-1/2 rounded-2xl transition-shadow duration-150 ${green ? "shadow-[0_0_0_9999px_rgba(46,106,76,.18),0_0_28px_rgba(127,224,166,.55)]" : ""}`}
        >
          <span className={`${corner} top-0 left-0 rounded-tl-[14px] border-r-0 border-b-0`} />
          <span className={`${corner} top-0 right-0 rounded-tr-[14px] border-b-0 border-l-0`} />
          <span className={`${corner} bottom-0 left-0 rounded-bl-[14px] border-t-0 border-r-0`} />
          <span className={`${corner} right-0 bottom-0 rounded-br-[14px] border-t-0 border-l-0`} />
          <span
            className={`absolute inset-x-[18px] top-[58px] h-0.5 rounded-sm transition-colors duration-150 ${green ? "bg-[#7fe0a6]" : live ? "bg-[#9fd3b4]" : "bg-white/30"}`}
          />
        </div>
      )}
    </div>
  );
}

function CameraBlocked({ status, onRetry }: { status: CameraStatus; onRetry: () => void }) {
  const { t } = useTranslation();
  const key = status === "denied" ? "denied" : status === "unavailable" ? "unavailable" : "failed";
  return (
    <div className="absolute inset-x-5 top-[calc(env(safe-area-inset-top)+68px)] flex gap-3 rounded-2xl bg-black/35 p-3.5">
      <Icon name="cameraOff" size={26} className="mt-0.5 text-[#f0c27a]" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="m-0 text-[15px] font-extrabold">{t(`add.camera.${key}.title`)}</p>
        <p className="m-0 text-[13px] font-semibold leading-snug text-[#dfe5df]">
          {t(`add.camera.${key}.body`)}
        </p>
        {status !== "unavailable" && (
          <button
            type="button"
            onClick={onRetry}
            className="pressable mt-0.5 min-h-9 self-start rounded-full bg-white/90 px-3.5 text-sm font-extrabold text-[#1f4d36]"
          >
            {t("add.camera.retry")}
          </button>
        )}
      </div>
    </div>
  );
}

function Resolving() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex animate-skeleton items-center gap-3.5">
        <span className="size-14 rounded-[14px] bg-chip" />
        <span className="flex flex-1 flex-col gap-2">
          <span className="h-5 w-1/2 rounded bg-chip" />
          <span className="h-3.5 w-2/3 rounded bg-chip" />
        </span>
      </div>
      <p className="m-0 text-sm font-semibold text-ink-2">{t("add.resolving")}</p>
    </div>
  );
}

function Unknown({
  sheet,
  onDiscard,
}: {
  sheet: Extract<UnpackSheet, { kind: "unknown" }>;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const { source, productName } = sheet;
  const name = productName ?? (source.kind === "receipt" ? source.text : null);
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="m-0 text-xl font-extrabold">
          {source.kind === "barcode" ? t("add.unknownTitle") : t("add.receipt.unknownTitle")}
        </h2>
        <p className="m-0 break-words text-sm font-semibold text-ink-2">
          {name
            ? t("add.unknownWithName", { name })
            : t("add.unknownHint", { code: source.kind === "barcode" ? source.code : "" })}
        </p>
      </div>
      <button
        type="button"
        onClick={onDiscard}
        className="pressable min-h-11 shrink-0 rounded-xl px-2.5 text-sm font-extrabold text-brand-ink"
      >
        {t("add.discard")}
      </button>
    </div>
  );
}

function DraftForm({
  draft,
  bump,
  onChange,
  onNotThis,
}: {
  draft: Draft;
  bump: number;
  onChange: (event: UnpackEvent) => void;
  onNotThis: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const { householdId } = Route.useParams();
  const household = useHousehold(householdId).data;
  const predictedDays = predictedShelfLife(draft.food, draft.location);
  const foodName = name(draft.food.names);

  return (
    <>
      <div className="flex items-center gap-3.5">
        <span className="relative">
          <Tile name={foodName} tile={draft.food.tile} size="xl" />
          {draft.units > 1 && (
            <span
              key={bump}
              className="absolute -top-1.5 -right-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-extrabold text-white motion-safe:animate-[toast-in_160ms_ease-out]"
            >
              ×{draft.units}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 break-words hyphens-auto text-xl font-extrabold leading-tight">
            {foodName}
          </span>
          <span className="block truncate text-[13px] font-semibold text-ink-2">
            {draft.productName ??
              (draft.source?.kind === "receipt"
                ? draft.source.text
                : t(`category.${draft.food.category}`))}
          </span>
          <button
            type="button"
            onClick={onNotThis}
            className="-ml-1 min-h-8 rounded-lg px-1 text-sm font-extrabold text-brand-ink"
          >
            {t("add.notThis")}
          </button>
        </span>
        <fieldset
          aria-label={t("add.units")}
          className="m-0 min-w-0 border-0 flex items-center rounded-full bg-track p-0.5"
        >
          <button
            type="button"
            aria-label={t("add.fewer")}
            disabled={draft.units <= 1}
            onClick={() => onChange({ type: "set_units", units: draft.units - 1 })}
            className="flex size-11 items-center justify-center rounded-full text-ink-3 disabled:opacity-40"
          >
            <Icon name="minus" size={18} />
          </button>
          <output className="w-5 text-center text-base font-extrabold" aria-live="polite">
            {draft.units}
          </output>
          <button
            type="button"
            aria-label={t("add.more")}
            onClick={() => onChange({ type: "set_units", units: draft.units + 1 })}
            className="flex size-11 items-center justify-center rounded-full text-ink-3"
          >
            <Icon name="plus" size={18} />
          </button>
        </fieldset>
      </div>

      <div>
        <div className="mb-1.5 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
          {t("add.where")}
        </div>
        <Segmented
          label={t("add.where")}
          size="lg"
          value={draft.location.id}
          onChange={(id) => {
            const location = household?.locations.find((l) => l.id === id);
            if (location) onChange({ type: "set_location", location });
          }}
          options={(household?.locations ?? []).map((l) => ({ value: l.id, label: l.name }))}
        />
      </div>

      <ExpiryEditor
        idPrefix="add-expiry"
        value={{ expiresOn: draft.expiresOn, dateKind: draft.dateKind }}
        predictedDays={predictedDays}
        hint={
          predictedDays === null
            ? undefined
            : t("add.usual", { name: foodName, when: durationLabel(predictedDays, t) })
        }
        onChange={(next) => onChange({ type: "set_expiry", ...next })}
      />

      <div className="sticky bottom-0 -mx-4 mt-auto flex gap-2 bg-canvas px-4 pt-1">
        <button
          type="button"
          aria-label={t("add.discard")}
          onClick={() => onChange({ type: "discard" })}
          className="pressable flex size-[58px] shrink-0 items-center justify-center rounded-[18px] border-[1.5px] border-line bg-card text-ink-3"
        >
          <Icon name="close" size={22} />
        </button>
        <button
          type="button"
          onClick={() => onChange({ type: "commit" })}
          className="pressable flex min-h-[58px] flex-1 items-center justify-center gap-2.5 rounded-[18px] bg-brand text-lg font-extrabold text-white shadow-[0_6px_16px_rgba(31,77,54,.25)]"
        >
          <Icon name="plus" size={22} />
          {t("add.addNext")}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {draft.expiresOn ? formatDate(draft.expiresOn, language, "short") : ""}
      </span>
    </>
  );
}

function SessionList({
  entries,
  onUndo,
  onClose,
}: {
  entries: readonly SessionEntry[];
  onUndo: (commandId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  return (
    <Sheet label={t("add.sessionTitle")} onClose={onClose}>
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-xl font-extrabold">{t("add.sessionTitle")}</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 rounded-xl px-2 font-extrabold text-brand-ink"
        >
          {t("common.done")}
        </button>
      </div>
      <ul className="m-0 flex list-none flex-col overflow-y-auto rounded-2xl bg-card p-0">
        {[...entries].reverse().map(({ command, food, location, undone }) => (
          <li
            key={command.id}
            className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5 first:border-t-0"
          >
            <Tile name={name(food.names)} tile={food.tile} size="md" />
            <span className={`min-w-0 flex-1 ${undone ? "text-ink-2 line-through" : ""}`}>
              <span className="block line-clamp-2 break-words hyphens-auto font-bold leading-snug">
                {name(food.names)}
                {(command.units ?? 1) > 1 && ` ×${command.units}`}
              </span>
              <span className="block truncate text-xs font-semibold text-ink-2">
                {location.name}
                {command.expires_on && ` · ${formatDate(command.expires_on, language, "short")}`}
              </span>
            </span>
            {undone ? (
              <span className="text-xs font-bold text-ink-2">{t("add.undone")}</span>
            ) : (
              <button
                type="button"
                onClick={() => onUndo(command.id)}
                className="pressable inline-flex min-h-11 items-center gap-1 rounded-xl px-2.5 text-sm font-extrabold text-brand-ink"
              >
                <Icon name="undo" size={16} />
                {t("common.undo")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
