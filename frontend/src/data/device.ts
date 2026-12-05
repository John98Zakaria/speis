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
