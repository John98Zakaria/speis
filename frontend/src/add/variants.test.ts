import { describe, expect, it } from "vitest";
import { normalizeVariant } from "../data/apply";
import { variantChips } from "./variants";

describe("variantChips", () => {
  it("shows the varieties in use first, then the suggestions not among them, each once", () => {
    expect(
      variantChips(["550", null, "Dinkel", " 550 ", undefined], ["405", "550", "630", "Dinkel"]),
    ).toEqual(["550", "Dinkel", "405", "630"]);
  });

  it("shows the suggestions alone for a food the household never gave a variety", () => {
    expect(variantChips([null], ["405", "550"])).toEqual(["405", "550"]);
    expect(variantChips([], [])).toEqual([]);
  });
});

describe("normalizeVariant", () => {
  it.each([
    ["Schoko", "Schoko"],
    ["  Schoko  ", "Schoko"],
    ["Dark \t Schoko", "Dark Schoko"],
    ["", null],
    ["   ", null],
    [null, null],
  ])("tidies %j to %j", (text, variant) => {
    expect(normalizeVariant(text)).toBe(variant);
  });
});
