import { describe, expect, it } from "vitest";
import cases from "../../../shared/stock-cases.json";
import { apply, type Lot, type LotCommand, lotId } from "./apply";

type Case = {
  name: string;
  stock: Partial<Lot>[];
  command: LotCommand;
  actor?: keyof typeof cases.actors;
  needs_review?: boolean;
  expected: Partial<Lot>[];
  units: number;
};

const full = (lot: Partial<Lot>): Lot => ({ ...(cases.lot_defaults as Lot), ...lot });
const sorted = (lots: Lot[]) => [...lots].sort((a, b) => lotId(a).localeCompare(lotId(b)));

describe("apply matches shared/stock-cases.json", () => {
  it.each((cases.cases as unknown as Case[]).map((c) => [c.name, c] as const))("%s", (_, c) => {
    const outcome = apply(
      c.stock.map(full),
      c.command,
      cases.actors[c.actor ?? "anna"],
      c.needs_review ?? false,
    );
    expect(sorted(outcome.stock)).toEqual(sorted(c.expected.map(full)));
    expect(outcome.units).toBe(c.units);
  });
});
