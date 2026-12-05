import { createFileRoute, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FoodGrid, FoodGridSkeleton, FoodSearch, Sheet } from "../../../add/FoodSearch";
import { primeAudio, scanFeedback } from "../../../add/feedback";
import { Homemade, type HomemadeAdd } from "../../../add/Homemade";
import { NewProduct, type NewProductAdd } from "../../../add/NewProduct";
import { QuickAdd, type QuickPick } from "../../../add/QuickAdd";
import {
  addedCount,
  type Draft,
  initialUnpack,
  isRepeat,
  receiptLeft,
  type SessionEntry,
  type Source,
  sheetItem,
  type UnpackEvent,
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
import { Icon } from "../../../ui/Icon";
import {
  type DateKind,
  daysBetween,
  durationLabel,
  type FoodChoice,
  formatDate,
  type IsoDate,
  type ShoppingItem,
} from "../../../ui/model";
import { Segmented, Tile, useLanguage, useName, useToday } from "../../../ui/parts";
import { SetDateSheet } from "../../../ui/SetDateSheet";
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

type DateTarget = { kind: "draft" } | { kind: "entry"; id: string };

type Page =
  | { kind: "new"; source: Source | null; name: string; units: number }
  | { kind: "quick" | "cooked" };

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
  const [dating, setDating] = useState<DateTarget | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [importing, setImporting] = useState(false);
  const latestImport = useRef(0);
  const [flash, setFlash] = useState(0);
  const [bump, setBump] = useState(0);
  const listedFoodIds = useMemo(
    () => new Set((shopping ?? []).flatMap((item) => (item.foodId ? [item.foodId] : []))),
    [shopping],
  );
  const video = useRef<HTMLVideoElement>(null);
  const modalOpen =
    search !== null ||
    sessionOpen ||
    dating !== null ||
    page !== null ||
    state.sheet.kind === "unknown";
  const newProduct =
    state.sheet.kind === "unknown"
      ? {
          source: state.sheet.source,
          name:
            state.sheet.productName ??
            (state.sheet.source.kind === "receipt" ? state.sheet.source.text : ""),
          units: state.sheet.units,
        }
      : page?.kind === "new"
        ? page
        : null;
  const newBarcode = newProduct?.source?.kind === "barcode" ? newProduct.source.code : null;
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
        listedFoodIds,
      });
      stateRef.current = result.state;
      setState(result.state);
      if (sheetItem(result.state) !== before) setSearch(null);
      if (result.send.length > 0) send(...result.send);
      if (result.bumped) setBump((n) => n + 1);
    },
    [household, today, send, listedFoodIds],
  );

  const onRead = useCallback(
    (barcode: string) => {
      if (modalRef.current || !household) return;
      scanFeedback();
      setFlash((n) => n + 1);
      const repeat = isRepeat(stateRef.current, barcode);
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

  const undoCommands = (entry: SessionEntry) => {
    for (const id of [...entry.commands].reverse()) undoCommand(id);
  };

  const undoEntry = (entry: SessionEntry) => {
    undoCommands(entry);
    step({ type: "undo", entryId: entry.id });
  };

  const close = () => {
    const open = stateRef.current.sheet;
    if (open.kind === "draft" && open.draft.source?.kind !== "receipt") {
      step({ type: "commit" });
      const added = stateRef.current.session.at(-1);
      if (added) {
        toast({
          message: t("add.addedOnClose", { name: name(open.draft.food.names) }),
          undo: () => undoCommands(added),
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
      undo: added ? () => undoEntry(added) : undefined,
    });
  };

  const toastAdded = (message: string, since: number) => {
    const added = stateRef.current.session.slice(since);
    if (added.length === 0) return;
    toast({
      message,
      undo: () => {
        for (const entry of [...added].reverse()) undoEntry(entry);
      },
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

  const addNewProduct = ({ food, create, location, expiry }: NewProductAdd) => {
    const source = newProduct?.source;
    const open = stateRef.current.sheet;
    if (open.kind === "draft" && !open.draft.source) step({ type: "discard" });
    step({
      type: "add_now",
      food,
      units: newProduct?.units ?? 1,
      location,
      ...(source ? { source } : {}),
      ...(expiry ? { expiry: { ...expiry, estimated: false } } : {}),
      before: [create],
    });
    setPage(null);
  };

  const pickExisting = (food: FoodChoice) => {
    const source = page?.kind === "new" ? page.source : null;
    if (source && stateRef.current.sheet.kind !== "unknown") {
      step({ type: "add_now", food, units: page?.kind === "new" ? page.units : 1, source });
    } else {
      step({ type: "pick", food });
    }
    setPage(null);
  };

  const addQuick = (picks: QuickPick[]) => {
    const since = stateRef.current.session.length;
    for (const { food, units } of picks) step({ type: "add_now", food, units });
    setPage(null);
    toastAdded(
      t("flows.quick.added", { count: picks.reduce((sum, p) => sum + p.units, 0) }),
      since,
    );
  };

  const addCooked = ({ food, create, units, location, expiresOn }: HomemadeAdd) => {
    const since = stateRef.current.session.length;
    step({
      type: "add_now",
      food,
      units,
      location,
      expiry: { expiresOn, dateKind: "use_by", estimated: true },
      before: create ? [create] : [],
    });
    setPage(null);
    toastAdded(t("flows.homemade.added", { name: name(food.names) }), since);
  };

  const saveDate = (target: DateTarget, expiresOn: IsoDate, dateKind: DateKind) => {
    if (target.kind === "draft") step({ type: "set_expiry", expiresOn, dateKind });
    else step({ type: "set_date", entryId: target.id, expiresOn, dateKind });
    setDating(null);
  };

  const live = state.session.filter((e) => !e.undone);
  const count = addedCount(state.session);
  const fromYourList = live.filter((e) => e.fromList).length;
  const stillOnList = (shopping ?? []).filter(
    (item) => !live.some((e) => item.foodId !== null && e.food.id === item.foodId),
  );
  const pill =
    fromYourList > 0
      ? t("flows.add.fromList", {
          count: fromYourList,
          total: fromYourList + stillOnList.length,
        })
      : t("add.added", { count });
  const draft = state.sheet.kind === "draft" ? state.sheet.draft : null;
  const dated =
    dating?.kind === "entry"
      ? state.session.find((e) => e.id === dating.id)
      : draft && { ...draft, estimated: !draft.expiryTouched };
  const onList = (food: FoodChoice) =>
    (draft?.shoppingItem !== null && draft?.food.id === food.id) ||
    (shopping ?? []).some((item) => item.foodId === food.id);

  return (
    <div className="fixed inset-0 mx-auto flex max-w-md flex-col overflow-hidden bg-cam text-white">
      <div
        className={`relative shrink-0 pt-[env(safe-area-inset-top)] transition-[height] duration-200 ${draft ? "h-[min(350px,44dvh)]" : "h-[min(290px,38dvh)]"}`}
      >
        <CameraView
          videoRef={video}
          status={camera.status}
          flash={flash}
          compact={!draft}
          onWake={camera.wake}
        />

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
            <span key={pill} className="motion-safe:animate-[fade-in_180ms_ease-out]">
              {pill}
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

        <p className="absolute inset-x-4 bottom-[76px] m-0 text-center text-sm font-semibold text-[#e8ece8]">
          {camera.struggling ? (
            <button
              type="button"
              onClick={() => setSearch({ query: "", title: "type" })}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-black/45 px-3 font-bold"
            >
              {t("add.struggling")}
              <Icon name="chevronRight" size={16} />
            </button>
          ) : camera.status === "live" && live.length > 0 && !draft ? (
            t("flows.add.keepScanning")
          ) : (
            statusLine(camera.status, t)
          )}
        </p>

        <fieldset
          aria-label={t("flows.add.modeLabel")}
          className="absolute inset-x-4 bottom-[18px] m-0 flex min-w-0 gap-1 rounded-2xl border-0 bg-black/40 p-1"
        >
          {(
            [
              { icon: "scan", label: t("flows.add.scan"), page: null },
              { icon: "leaf", label: t("flows.add.noBarcode"), page: { kind: "quick" } },
              { icon: "pot", label: t("flows.add.cooked"), page: { kind: "cooked" } },
            ] as const
          ).map((mode) => (
            <button
              key={mode.icon}
              type="button"
              aria-pressed={mode.page === null}
              onClick={mode.page ? () => setPage(mode.page) : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-extrabold ${mode.page ? "pressable" : "bg-white text-[#1f4d36]"}`}
            >
              <Icon name={mode.icon} size={18} />
              {mode.label}
            </button>
          ))}
        </fieldset>
      </div>

      <section
        aria-label={draft ? t("add.sheetLabel") : t("flows.add.scanned")}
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
          {draft ? (
            <DraftForm
              draft={draft}
              bump={bump}
              onList={onList(draft.food)}
              total={count + draft.units}
              onChange={step}
              onNotThis={() => setSearch({ query: "", title: "notThis" })}
              onSetDate={() => setDating({ kind: "draft" })}
              onDone={close}
            />
          ) : state.sheet.kind === "resolving" ? (
            <Resolving />
          ) : live.length > 0 ? (
            <UnpackList
              entries={state.session}
              stillOnList={stillOnList}
              onSetDate={(entry) => setDating({ kind: "entry", id: entry.id })}
              onFromList={fromList}
              onQuickAdd={() => setPage({ kind: "quick" })}
              onDone={close}
            />
          ) : (
            <>
              <p className="m-0 text-[15px] font-semibold text-ink-2">{t("add.emptyHint")}</p>
              <button
                type="button"
                onClick={() => setSearch({ query: "", title: "type" })}
                className="flex h-12 shrink-0 items-center gap-2.5 rounded-[14px] border border-line bg-card px-3.5 text-left text-base font-semibold text-ink-2"
              >
                <Icon name="search" />
                {t("add.searchPlaceholder")}
              </button>
              {stillOnList.length > 0 && (
                <ListChips title={t("flows.add.yourList")} items={stillOnList} onPick={fromList} />
              )}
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
          onCreate={(text) => {
            setSearch(null);
            setPage({
              kind: "new",
              source: draft?.source ?? null,
              name: text,
              units: draft?.units ?? 1,
            });
          }}
          onClose={() => setSearch(null)}
        />
      )}
      {household && newProduct && (
        <NewProduct
          key={newBarcode ?? newProduct.name}
          householdId={householdId}
          barcode={newBarcode}
          initialName={newProduct.name}
          locations={household.locations}
          onBack={() => {
            if (stateRef.current.sheet.kind === "unknown") step({ type: "discard" });
            setPage(null);
          }}
          onPickExisting={pickExisting}
          onAdd={addNewProduct}
        />
      )}
      {household && page?.kind === "quick" && (
        <QuickAdd
          householdId={householdId}
          locations={household.locations}
          onBack={() => setPage(null)}
          onAdd={addQuick}
        />
      )}
      {household && page?.kind === "cooked" && (
        <Homemade
          householdId={householdId}
          locations={household.locations}
          onBack={() => setPage(null)}
          onAdd={addCooked}
        />
      )}
      {sessionOpen && (
        <SessionList
          entries={state.session}
          onUndo={undoEntry}
          onClose={() => setSessionOpen(false)}
        />
      )}
      {dating && dated && (
        <SetDateSheet
          name={name(dated.food.names)}
          current={{ expiresOn: dated.expiresOn, dateKind: dated.dateKind }}
          estimated={dated.estimated}
          onSave={(choice) => saveDate(dating, choice.expiresOn, choice.dateKind)}
          onClose={() => setDating(null)}
        />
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
  compact,
  onWake,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  flash: number;
  compact: boolean;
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
          className={`absolute top-[calc(env(safe-area-inset-top)+76px)] left-1/2 -translate-x-1/2 rounded-2xl transition-[height,width,box-shadow] duration-150 ${compact ? "h-[84px] w-[210px]" : "h-[118px] w-[240px]"} ${green ? "shadow-[0_0_0_9999px_rgba(46,106,76,.18),0_0_28px_rgba(127,224,166,.55)]" : ""}`}
        >
          <span className={`${corner} top-0 left-0 rounded-tl-[14px] border-r-0 border-b-0`} />
          <span className={`${corner} top-0 right-0 rounded-tr-[14px] border-b-0 border-l-0`} />
          <span className={`${corner} bottom-0 left-0 rounded-bl-[14px] border-t-0 border-r-0`} />
          <span className={`${corner} right-0 bottom-0 rounded-br-[14px] border-t-0 border-l-0`} />
          <span
            className={`absolute inset-x-[18px] top-1/2 h-0.5 -translate-y-1/2 rounded-sm transition-colors duration-150 ${green ? "bg-[#7fe0a6]" : live ? "bg-[#9fd3b4]" : "bg-white/30"}`}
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

/** "~ 7 days · use by · Fridge" for an estimate, "Fri 11 Dec · Fridge" for a typed date. */
function useEntryLine() {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  return (entry: { expiresOn: IsoDate | null; dateKind: DateKind; estimated: boolean }) => {
    const parts: string[] = [];
    if (entry.expiresOn) {
      parts.push(
        entry.estimated
          ? `~ ${durationLabel(Math.max(0, daysBetween(today, entry.expiresOn)), t)}`
          : formatDate(entry.expiresOn, language, "short"),
      );
      if (entry.dateKind === "use_by") parts.push(t("expiry.useBy").toLowerCase());
    }
    return parts;
  };
}

function EstimateCard({ draft, onSetDate }: { draft: Draft; onSetDate: () => void }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const kind = t(draft.dateKind === "use_by" ? "expiry.useBy" : "expiry.bestBefore");
  const estimated = !draft.expiryTouched;
  const days = draft.expiresOn ? Math.max(0, daysBetween(today, draft.expiresOn)) : null;

  return (
    <div className="overflow-hidden rounded-2xl bg-card">
      <div className="flex items-center gap-3 p-3.5">
        <span className="min-w-0 flex-1">
          <span className="block text-[22px] font-extrabold leading-tight">
            {days === null
              ? t("flows.add.noEstimate")
              : `${estimated ? "~ " : ""}${durationLabel(days, t)}`}
          </span>
          <span className="mt-0.5 block text-[13px] font-semibold text-ink-2">
            {days === null
              ? t("flows.add.noEstimateLine")
              : estimated
                ? t("flows.add.estimateLine", {
                    category: t(`category.${draft.food.category}`),
                    kind: kind.toLowerCase(),
                  })
                : t("flows.add.exactLine", { kind: kind.toLowerCase() })}
          </span>
        </span>
        {draft.expiresOn && (
          <span
            className={`shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-[9px] py-[3px] text-xs font-extrabold ${draft.dateKind === "use_by" ? "border-danger-ink text-danger-ink" : "border-brand text-brand"}`}
          >
            {estimated ? "~ " : ""}
            {formatDate(draft.expiresOn, language, "short")}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={onSetDate}
        className="pressable flex min-h-11 w-full items-center gap-2 border-divider border-t px-3.5 text-left text-sm font-extrabold text-brand-ink"
      >
        <Icon name="calendar" size={18} />
        <span className="flex-1">{t("flows.setDate.setRealDate")}</span>
        <span className="font-semibold text-ink-2">{t("flows.setDate.optional")}</span>
        <Icon name="chevronRight" size={16} className="text-ink-2" />
      </button>
    </div>
  );
}

function DraftForm({
  draft,
  bump,
  onList,
  total,
  onChange,
  onNotThis,
  onSetDate,
  onDone,
}: {
  draft: Draft;
  bump: number;
  onList: boolean;
  total: number;
  onChange: (event: UnpackEvent) => void;
  onNotThis: () => void;
  onSetDate: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const { householdId } = Route.useParams();
  const household = useHousehold(householdId).data;
  const foodName = name(draft.food.names);
  const meta = [
    draft.productName ??
      (draft.source?.kind === "receipt" ? draft.source.text : t(`category.${draft.food.category}`)),
  ];
  if (onList) meta.push(t("flows.add.onYourList"));

  return (
    <>
      <div className="flex items-center gap-3.5">
        <span className="relative">
          <Tile name={foodName} tile={draft.food.tile} size="xl" homemade={draft.food.homemade} />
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
            {meta.join(" · ")}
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
          className="m-0 flex min-w-0 items-center rounded-full border-0 bg-track p-0.5"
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

      <EstimateCard draft={draft} onSetDate={onSetDate} />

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

      <div className="sticky bottom-0 -mx-4 mt-auto flex flex-col gap-2 bg-canvas px-4 pt-1">
        <div className="flex gap-2">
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
        <button
          type="button"
          onClick={onDone}
          className="pressable flex min-h-12 items-center justify-center rounded-[14px] border-[1.5px] border-line bg-card text-[15px] font-extrabold text-brand-ink"
        >
          {t("flows.add.doneCount", { count: total })}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {draft.expiresOn ? formatDate(draft.expiresOn, language, "short") : ""}
      </span>
    </>
  );
}

function ListChips({
  title,
  items,
  onPick,
}: {
  title: string;
  items: readonly ShoppingItem[];
  onPick: (item: ShoppingItem) => void;
}) {
  return (
    <fieldset aria-label={title} className="m-0 min-w-0 border-0 p-0">
      <div className="mx-1 mb-2 flex justify-between text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
        <span>{title}</span>
        <span>{items.length}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onPick(item)}
            className="pressable inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-line border-dashed bg-card px-3.5 text-sm font-bold text-ink-3"
          >
            {item.name}
            {item.units > 1 && ` ×${item.units}`}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function UnpackList({
  entries,
  stillOnList,
  onSetDate,
  onFromList,
  onQuickAdd,
  onDone,
}: {
  entries: readonly SessionEntry[];
  stillOnList: readonly ShoppingItem[];
  onSetDate: (entry: SessionEntry) => void;
  onFromList: (item: ShoppingItem) => void;
  onQuickAdd: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const line = useEntryLine();
  const live = [...entries].filter((e) => !e.undone).reverse();
  const latest = live[0]?.id;

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <h2 className="mx-1 mt-0 mb-0.5 flex justify-between text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
          <span>{t("flows.add.scanned")}</span>
          <span>{live.length}</span>
        </h2>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {live.map((entry) => {
            const foodName = name(entry.food.names);
            const meta = [...line(entry), entry.location.name].join(" · ");
            const isLatest = entry.id === latest;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onSetDate(entry)}
                  className={`pressable flex min-h-14 w-full items-center gap-3 rounded-[14px] border-[1.5px] bg-card px-3 text-left ${isLatest ? "border-brand" : "border-transparent"}`}
                >
                  <Tile
                    name={foodName}
                    tile={entry.food.tile}
                    size="md"
                    homemade={entry.food.homemade}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">
                      {foodName}
                      {entry.units > 1 && (
                        <span className="font-semibold text-ink-2"> ×{entry.units}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-xs font-semibold text-ink-2">
                      {meta}
                    </span>
                  </span>
                  {isLatest ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-extrabold text-brand-ink">
                      <Icon name="check" size={14} />
                      {t("flows.add.justNow")}
                    </span>
                  ) : entry.estimated ? (
                    <span className="inline-flex min-h-11 shrink-0 items-center text-[13px] font-extrabold text-brand-ink">
                      {t("flows.setDate.setDate")}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {stillOnList.length > 0 && (
        <ListChips title={t("flows.add.stillOnList")} items={stillOnList} onPick={onFromList} />
      )}
      <p className="mx-1 my-0 text-[13px] font-semibold text-ink-2">
        {t("flows.add.noBarcodeHint")}{" "}
        <button
          type="button"
          onClick={onQuickAdd}
          className="font-extrabold text-brand-ink underline underline-offset-2"
        >
          {t("flows.add.quickAdd")}
        </button>
        . {t("flows.add.staysOnList")}
      </p>
      <button
        type="button"
        onClick={onDone}
        className="pressable sticky bottom-0 mt-auto flex min-h-14 shrink-0 items-center justify-center gap-2.5 rounded-[18px] bg-brand text-[17px] font-extrabold text-white"
      >
        <Icon name="check" size={20} />
        {t("flows.add.doneUnpacking")}
      </button>
    </>
  );
}

function SessionList({
  entries,
  onUndo,
  onClose,
}: {
  entries: readonly SessionEntry[];
  onUndo: (entry: SessionEntry) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const line = useEntryLine();
  return (
    <Sheet label={t("flows.add.scanned")} onClose={onClose}>
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-xl font-extrabold">{t("flows.add.scanned")}</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 rounded-xl px-2 font-extrabold text-brand-ink"
        >
          {t("common.done")}
        </button>
      </div>
      <ul className="m-0 flex list-none flex-col overflow-y-auto rounded-2xl bg-card p-0">
        {[...entries].reverse().map((entry) => (
          <li
            key={entry.id}
            className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5 first:border-t-0"
          >
            <Tile
              name={name(entry.food.names)}
              tile={entry.food.tile}
              size="md"
              homemade={entry.food.homemade}
            />
            <span className={`min-w-0 flex-1 ${entry.undone ? "text-ink-2 line-through" : ""}`}>
              <span className="block line-clamp-2 break-words hyphens-auto font-bold leading-snug">
                {name(entry.food.names)}
                {entry.units > 1 && ` ×${entry.units}`}
              </span>
              <span className="block truncate text-xs font-semibold text-ink-2">
                {[...line(entry), entry.location.name].join(" · ")}
              </span>
            </span>
            {entry.undone ? (
              <span className="text-xs font-bold text-ink-2">{t("add.undone")}</span>
            ) : (
              <button
                type="button"
                onClick={() => onUndo(entry)}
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
