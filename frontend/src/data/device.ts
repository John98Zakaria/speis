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

export function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

/** A phone that can put Speis on its Home Screen: an iPhone, or an Android phone. */
export function canAddToHomeScreen(): boolean {
  return isIos() || /Android/.test(navigator.userAgent);
}

/** Opened from the Home Screen rather than in a browser tab. */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type WelcomeStep = "household" | "home" | "notify";

/**
 * Where a signed in person has to start the welcome steps, or null when there is nothing to show.
 * An iPhone gets the device steps again: Safari and the Home Screen app keep separate storage, and
 * reminders only work from the Home Screen.
 */
export function welcomeStep(me: { onboarded: boolean }): WelcomeStep | null {
  if (!me.onboarded) return "household";
  if (isIos() && !deviceWelcomed()) return isStandalone() ? "notify" : "home";
  return null;
}
