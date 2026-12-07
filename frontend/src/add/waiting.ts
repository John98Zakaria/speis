/** A receipt that arrived by email and waits for someone to review it. */
export type WaitingReceipt = { id: string; store: string; receivedAt: string; lines: number };

/** The receipts that **Not now** hid on this phone, and when the newest receipt then arrived. */
export type NotNow = { ids: readonly string[]; newest: number };

const arrival = (receipt: WaitingReceipt) => Date.parse(receipt.receivedAt);

/** The cards to show, newest first. A receipt newer than the hidden ones brings them all back. */
export function shownReceipts(
  receipts: readonly WaitingReceipt[],
  notNow: NotNow | null,
): WaitingReceipt[] {
  const newestFirst = [...receipts].sort((a, b) => arrival(b) - arrival(a));
  if (!notNow || newestFirst.some((r) => arrival(r) > notNow.newest)) return newestFirst;
  return newestFirst.filter((r) => !notNow.ids.includes(r.id));
}

/** Hides one card on this phone until a newer receipt arrives. */
export function hideReceipt(
  receipts: readonly WaitingReceipt[],
  id: string,
  notNow: NotNow | null,
): NotNow {
  const shown = new Set(shownReceipts(receipts, notNow).map((r) => r.id));
  return {
    ids: receipts.filter((r) => r.id === id || !shown.has(r.id)).map((r) => r.id),
    newest: Math.max(0, ...receipts.map(arrival)),
  };
}
