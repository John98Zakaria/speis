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

export type WelcomeStep = "household" | "scan" | "pdf" | "mail" | "photo" | "home" | "notify";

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
