import { describe, expect, it } from "vitest";
import { confirmRead } from "./confirm";

function firstAccepted(frames: (string | null)[]): { code: string; frame: number } | null {
  let previous: string | null = null;
  for (const [frame, current] of frames.entries()) {
    const step = confirmRead(previous, current);
    if (step.accepted !== null) return { code: step.accepted, frame };
    previous = step.previous;
  }
  return null;
}

describe("confirmRead", () => {
  it("accepts a code on the second consecutive frame that reads it", () => {
    expect(firstAccepted([null, "4006381333931", "4006381333931"])).toEqual({
      code: "4006381333931",
      frame: 2,
    });
  });

  it("never accepts a single frame", () => {
    expect(firstAccepted(["4006381333931"])).toBeNull();
  });

  it("rejects two different codes in a row", () => {
    expect(firstAccepted(["4006381333931", "4006381333932", null])).toBeNull();
  });

  it("starts over when a frame in between reads nothing", () => {
    expect(firstAccepted(["4006381333931", null, "4006381333931"])).toBeNull();
  });

  it("accepts the code that repeats after a misread", () => {
    expect(firstAccepted(["4006381333932", "4006381333931", "4006381333931"])).toEqual({
      code: "4006381333931",
      frame: 2,
    });
  });
});
