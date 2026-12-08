import { describe, expect, it } from "vitest";
import { normalizeVariant, variantFrom } from "../data/apply";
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

describe("variantFrom", () => {
  it("keeps a printed description as it is, one space between words", () => {
    expect(variantFrom("TOMATENMARK  3-FACH")).toBe("TOMATENMARK 3-FACH");
    expect(variantFrom(null)).toBe("");
  });

  it("cuts a description too long for a variety at the last whole word", () => {
    expect(variantFrom("Mutti Doppio Concentrato di Pomodoro Tomatenmark 200 g")).toBe(
      "Mutti Doppio Concentrato di Pomodoro",
    );
    expect(variantFrom("x".repeat(50))).toBe("x".repeat(40));
  });
});
