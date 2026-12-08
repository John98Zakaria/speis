import { describe, expect, it } from "vitest";
import { fitted } from "./photo";

describe("fitted", () => {
  it("shrinks a phone photo to a 2000 px long edge and keeps its shape", () => {
    expect(fitted(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitted(3024, 4032)).toEqual({ width: 1500, height: 2000 });
  });

  it("never enlarges a small photo", () => {
    expect(fitted(1504, 1260)).toEqual({ width: 1504, height: 1260 });
  });
});
