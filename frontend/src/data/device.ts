import { currentDevice, isIosDevice } from "../pwa/install";

const KEY = "speis.lastHousehold";

export function lastHousehold(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberHousehold(householdId: string) {
  try {
    localStorage.setItem(KEY, householdId);
  } catch {
    return;
  }
}

const WELCOMED = "speis.welcomed";

/** Whether this device went through the Home Screen and reminder steps. */
export function deviceWelcomed(): boolean {
  try {
    return localStorage.getItem(WELCOMED) !== null;
  } catch {
    return true;
  }
}

export function rememberDeviceWelcomed() {
  try {
    localStorage.setItem(WELCOMED, new Date().toISOString());
  } catch {
    return;
  }
}

/** The tour's pages, one for each way food gets into Speis. */
export const TOUR_STEPS = ["scan", "pdf", "mail", "photo"] as const;
export type TourStep = (typeof TOUR_STEPS)[number];

export const WELCOME_STEPS = ["household", ...TOUR_STEPS, "home", "notify"] as const;
export type WelcomeStep = (typeof WELCOME_STEPS)[number];

export function isTour(step: WelcomeStep): step is TourStep {
  return (TOUR_STEPS as readonly WelcomeStep[]).includes(step);
}

/**
 * Where a signed in person has to start the welcome steps, or null when there is nothing to show.
 * An iPhone gets the device steps again: Safari and the Home Screen app keep separate storage, and
 * reminders only work from the Home Screen.
 */
export function welcomeStep(me: { onboarded: boolean }): WelcomeStep | null {
  if (!me.onboarded) return "household";
  const device = currentDevice();
  if (isIosDevice(device) && !deviceWelcomed()) return device.standalone ? "notify" : "home";
  return null;
}
