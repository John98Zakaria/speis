import { useSyncExternalStore } from "react";

/** Chrome's install prompt. It fires once per page load, often before any screen mounts. */
export type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallState = { canPrompt: boolean; installed: boolean };

export type InstallStore = {
  subscribe(listener: () => void): () => void;
  state(): InstallState;
  /** Shows Chrome's prompt. The event works once, so it is gone afterwards either way. */
  install(): Promise<"accepted" | "dismissed" | "unavailable">;
};

/** Keeps the prompt from showing on its own and holds on to it until someone taps Install. */
export function createInstallStore(target: EventTarget): InstallStore {
  let deferred: InstallPromptEvent | null = null;
  let state: InstallState = { canPrompt: false, installed: false };
  const listeners = new Set<() => void>();
  const set = (next: InstallState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  target.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    set({ ...state, canPrompt: true });
  });
  target.addEventListener("appinstalled", () => {
    deferred = null;
    set({ canPrompt: false, installed: true });
  });
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state: () => state,
    async install() {
      const event = deferred;
      if (!event) return "unavailable";
      deferred = null;
      await event.prompt();
      const { outcome } = await event.userChoice;
      set({ canPrompt: false, installed: state.installed || outcome === "accepted" });
      return outcome;
    },
  };
}

let store: InstallStore | null = null;

/** Called once at app start, before the first render. */
export function listenForInstall() {
  store ??= createInstallStore(window);
}

const idle: InstallState = { canPrompt: false, installed: false };

export function useInstall(): InstallState & { install: InstallStore["install"] } {
  const state = useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => store?.state() ?? idle,
  );
  return { ...state, install: () => store?.install() ?? Promise.resolve("unavailable") };
}

export type Device = { userAgent: string; maxTouchPoints: number; standalone: boolean };

/**
 * How the Home Screen step looks on this device: Safari's Share steps on an iPhone, Chrome's own
 * prompt where it offered one, the browser menu on Android without a prompt, or nothing when the
 * app already runs on its own or a desktop browser has nothing to offer.
 */
export type HomeScreenMode = "ios" | "prompt" | "menu" | "skip";

export function isIosDevice({ userAgent, maxTouchPoints }: Device): boolean {
  return (
    /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1)
  );
}

export function homeScreenMode(device: Device, canPrompt: boolean): HomeScreenMode {
  if (device.standalone) return "skip";
  if (isIosDevice(device)) return "ios";
  if (canPrompt) return "prompt";
  if (/Android/.test(device.userAgent)) return "menu";
  return "skip";
}

export function currentDevice(): Device {
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone:
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  };
}
