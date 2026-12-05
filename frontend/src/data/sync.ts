import type { QueryClient } from "@tanstack/react-query";
import { del, get, set } from "idb-keyval";
import { ApiError } from "./api";
import { undoCommand } from "./commands";
import type { Snapshot } from "./optimistic";
import type { Command, SpeisData } from "./speis";

export type OutboxEntry = { householdId: string; command: Command };

const STORAGE_KEY = "speis.outbox";
const MAX_BATCH = 500;
const RETRY_MS = 30_000;

export const keys = {
  me: ["me"] as const,
  household: (h: string) => ["household", h] as const,
  stock: (h: string) => ["stock", h] as const,
  foods: (h: string) => ["foods", h] as const,
  barcodes: (h: string) => ["barcodes", h] as const,
  recipes: (h: string) => ["recipes", h] as const,
  history: (h: string, foodId: string) => ["history", h, foodId] as const,
  waste: (h: string, month: string) => ["waste", h, month] as const,
};

/** A batch the server will never take: drop it instead of retrying forever. */
function isPermanent(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 401 &&
    error.status !== 403 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

/**
 * Commands wait in an IndexedDB outbox until the server has them. After each batch the server's
 * stock replaces the cached stock in the same step that removes the batch from the outbox, so the
 * optimistic state never shows a command twice or not at all.
 */
export function createSync(data: SpeisData, queryClient: QueryClient) {
  let entries: readonly OutboxEntry[] = [];
  const inFlight = new Set<string>();
  const snapshots = new Map<string, Snapshot>();
  const listeners = new Set<() => void>();
  let flushing: Promise<void> | null = null;
  let again = false;

  const change = (next: readonly OutboxEntry[]) => {
    entries = next;
    void set(STORAGE_KEY, entries).catch(() => undefined);
    for (const listener of listeners) listener();
  };

  async function send(householdId: string, batch: readonly OutboxEntry[]): Promise<boolean> {
    for (const entry of batch) inFlight.add(entry.command.id);
    try {
      const results = await data.send(
        householdId,
        batch.map((entry) => entry.command),
      );
      for (const result of results) {
        if (result.status === "rejected") {
          console.warn(`Speis: command ${result.id} rejected: ${result.reason}`);
        }
      }
      const fresh = await data.stock(householdId).catch(() => undefined);
      const done = new Set(batch.map((entry) => entry.command.id));
      if (fresh) queryClient.setQueryData(keys.stock(householdId), fresh);
      change(entries.filter((entry) => !done.has(entry.command.id)));
      for (const key of [
        keys.household(householdId),
        keys.foods(householdId),
        keys.barcodes(householdId),
        ["history", householdId],
      ]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      if (batch.some((entry) => entry.command.type.endsWith("_recipe"))) {
        void queryClient.invalidateQueries({ queryKey: keys.recipes(householdId) });
      }
      if (!fresh) void queryClient.invalidateQueries({ queryKey: keys.stock(householdId) });
      return true;
    } catch (error) {
      if (!isPermanent(error)) return false;
      console.error("Speis: dropping commands the server refused", error);
      const dropped = new Set(batch.map((entry) => entry.command.id));
      change(entries.filter((entry) => !dropped.has(entry.command.id)));
      void queryClient.invalidateQueries({ queryKey: keys.stock(householdId) });
      return true;
    } finally {
      for (const entry of batch) inFlight.delete(entry.command.id);
    }
  }

  async function run() {
    do {
      again = false;
      const waiting = entries.filter((entry) => !inFlight.has(entry.command.id));
      const households = [...new Set(waiting.map((entry) => entry.householdId))];
      for (const householdId of households) {
        const batch = waiting
          .filter((entry) => entry.householdId === householdId)
          .slice(0, MAX_BATCH);
        if (!(await send(householdId, batch))) return;
        if (batch.length === MAX_BATCH) again = true;
      }
    } while (again);
  }

  function flush(): Promise<void> {
    if (flushing) {
      again = true;
      return flushing;
    }
    flushing = run().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  return {
    async load() {
      const saved = await get<OutboxEntry[]>(STORAGE_KEY).catch(() => undefined);
      if (saved?.length) change([...saved, ...entries]);
    },

    /** Starts flushing on reconnect, when the app comes back to the front, and every 30 s. */
    start(): () => void {
      const kick = () => {
        if (entries.length > 0) void flush();
      };
      const visible = () => document.visibilityState === "visible" && kick();
      window.addEventListener("online", kick);
      document.addEventListener("visibilitychange", visible);
      const timer = setInterval(kick, RETRY_MS);
      kick();
      return () => {
        window.removeEventListener("online", kick);
        document.removeEventListener("visibilitychange", visible);
        clearInterval(timer);
      };
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    entries: () => entries,
    snapshots: snapshots as ReadonlyMap<string, Snapshot>,

    enqueue(householdId: string, items: readonly { command: Command; before?: Snapshot }[]) {
      for (const { command, before } of items) if (before) snapshots.set(command.id, before);
      change([...entries, ...items.map(({ command }) => ({ householdId, command }))]);
      void flush();
    },

    /** A command the server has not seen yet is simply dropped. Otherwise the server undoes it. */
    undo(householdId: string, commandId: string) {
      const waiting = entries.some((e) => e.command.id === commandId) && !inFlight.has(commandId);
      if (waiting) {
        change(entries.filter((entry) => entry.command.id !== commandId));
        return;
      }
      this.enqueue(householdId, [{ command: undoCommand(commandId) }]);
    },

    flush,

    /** Resolves once no batch is on its way, so a stock fetch cannot race a batch. */
    async settled(): Promise<void> {
      while (flushing) await flushing;
    },

    async clear() {
      change([]);
      snapshots.clear();
      await del(STORAGE_KEY).catch(() => undefined);
    },
  };
}

export type Sync = ReturnType<typeof createSync>;
