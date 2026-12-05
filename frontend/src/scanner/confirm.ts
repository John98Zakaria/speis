export type ReadStep = {
  previous: string | null;
  accepted: string | null;
};

/** One frame can misread a barcode, so a code counts only when two frames in a row agree. */
export function confirmRead(previous: string | null, current: string | null): ReadStep {
  return {
    previous: current,
    accepted: current !== null && current === previous ? current : null,
  };
}
