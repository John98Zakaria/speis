import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { gateRead, openGate } from "../scanner/confirm";
import { createDetector } from "../scanner/detector";

export type CameraStatus = "starting" | "live" | "denied" | "unavailable" | "failed" | "asleep";

const IDLE_MS = 2 * 60_000;
const STRUGGLE_MS = 5_000;

function statusFor(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  return "failed";
}

/**
 * Runs the rear camera for one visit of the add screen. The stream stays on between items, stops
 * when the page is hidden, while the screen is covered (`active` false), or after two minutes
 * without a read, and never blocks the rest of the UI.
 */
export function useCamera(
  video: RefObject<HTMLVideoElement | null>,
  options: { onRead: (code: string) => void; armed: boolean; active: boolean },
): { status: CameraStatus; struggling: boolean; wake: () => void } {
  const [status, setStatus] = useState<CameraStatus>("starting");
  const [struggling, setStruggling] = useState(false);
  const [lastRead, setLastRead] = useState(0);
  const [session, setSession] = useState(0);
  const onRead = useRef(options.onRead);
  onRead.current = options.onRead;

  const { active } = options;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session restarts the camera
  useEffect(() => {
    const element = video.current;
    if (!element || !active) return;
    let stream: MediaStream | undefined;
    let stopped = false;
    let frame = 0;
    let gate = openGate;
    let idle = 0;
    const detector = createDetector();

    const sleep = () => {
      stop();
      setStatus("asleep");
    };
    const resetIdle = () => {
      clearTimeout(idle);
      idle = window.setTimeout(sleep, IDLE_MS);
    };
    const scan = async () => {
      if (stopped) return;
      const codes = await detector.detect(element).catch(() => []);
      if (stopped) return;
      const step = gateRead(gate, codes[0]?.rawValue ?? null, performance.now());
      gate = step.gate;
      if (step.accepted !== null) {
        resetIdle();
        setLastRead(Date.now());
        onRead.current(step.accepted);
      }
      frame = requestAnimationFrame(() => void scan());
    };
    const stop = () => {
      stopped = true;
      clearTimeout(idle);
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
      element.srcObject = null;
    };
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        return;
      }
      setStatus("starting");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (error) {
        if (!stopped) setStatus(statusFor(error));
        return;
      }
      if (stopped) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      element.srcObject = stream;
      const firstFrame = () => {
        if (stopped) return;
        setStatus("live");
        setLastRead(Date.now());
        resetIdle();
        frame = requestAnimationFrame(() => void scan());
      };
      if (typeof element.requestVideoFrameCallback === "function") {
        element.requestVideoFrameCallback(firstFrame);
      } else element.addEventListener("loadeddata", firstFrame, { once: true });
      await element.play().catch(() => undefined);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
        setStatus("starting");
      } else {
        setSession((s) => s + 1);
      }
    };

    void start();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stop();
    };
  }, [video, session, active]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each read restarts the struggle timer
  useEffect(() => {
    setStruggling(false);
    if (status !== "live" || !options.armed) return;
    const timer = setTimeout(() => setStruggling(true), STRUGGLE_MS);
    return () => clearTimeout(timer);
  }, [status, options.armed, lastRead]);

  const wake = useCallback(() => setSession((s) => s + 1), []);
  return { status, struggling, wake };
}
