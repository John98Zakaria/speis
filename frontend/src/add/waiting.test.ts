import { describe, expect, it } from "vitest";
import type { WaitingReceipt } from "../ui/model";
import { hideReceipt, shownReceipts } from "./waiting";

const receipt = (id: string, receivedAt: string): WaitingReceipt => ({
  id,
  store: "rewe",
  receivedAt,
  lines: 3,
});

const MONDAY = receipt("monday", "2026-12-07T09:00:00Z");
const TUESDAY = receipt("tuesday", "2026-12-08T09:00:00Z");
const WEDNESDAY = receipt("wednesday", "2026-12-09T09:00:00Z");

describe("waiting receipt cards", () => {
  it("shows every receipt, newest first", () => {
    expect(shownReceipts([MONDAY, TUESDAY], null)).toEqual([TUESDAY, MONDAY]);
  });

  it("hides a card on Not now", () => {
    const notNow = hideReceipt([MONDAY, TUESDAY], "tuesday", null);

    expect(shownReceipts([MONDAY, TUESDAY], notNow)).toEqual([MONDAY]);
  });

  it("keeps hidden cards hidden when another one is hidden", () => {
    const first = hideReceipt([MONDAY, TUESDAY], "tuesday", null);
    const both = hideReceipt([MONDAY, TUESDAY], "monday", first);

    expect(shownReceipts([MONDAY, TUESDAY], both)).toEqual([]);
  });

  it("brings the cards back when a newer receipt arrives", () => {
    const notNow = hideReceipt([MONDAY, TUESDAY], "tuesday", null);

    expect(shownReceipts([MONDAY, TUESDAY, WEDNESDAY], notNow)).toEqual([
      WEDNESDAY,
      TUESDAY,
      MONDAY,
    ]);
  });

  it("orders by time, not by how the time is written", () => {
    const later = receipt("later", "2026-12-07T09:00:00.5Z");
    const earlier = receipt("earlier", "2026-12-07T10:00:00+02:00");

    expect(shownReceipts([earlier, later], null)).toEqual([later, earlier]);
  });

  it("does not bring a card back when an older one goes away", () => {
    const notNow = hideReceipt([MONDAY, TUESDAY], "tuesday", null);

    expect(shownReceipts([TUESDAY], notNow)).toEqual([]);
  });
});
