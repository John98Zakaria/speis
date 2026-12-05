import "barcode-detector/polyfill";
import { type RefObject, useEffect, useState } from "react";
import { confirmRead } from "./confirm";

const FORMATS: BarcodeFormat[] = ["ean_13", "ean_8", "upc_a", "upc_e"];

/** Streams the rear camera into `video` and reports a barcode once two frames in a row agree. */
export function useBarcodeScanner(
  video: RefObject<HTMLVideoElement | null>,
  active: boolean,
  onRead: (code: string) => void,
): { cameraFailed: boolean } {
  const [cameraFailed, setCameraFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!active || !element) return;
    const detector = new BarcodeDetector({ formats: FORMATS });
    let stream: MediaStream | undefined;
    let frame = 0;
    let stopped = false;
    let previous: string | null = null;

    const scan = async () => {
      if (stopped) return;
      const codes = await detector.detect(element).catch(() => []);
      if (stopped) return;
      const step = confirmRead(previous, codes[0]?.rawValue ?? null);
      previous = step.previous;
      if (step.accepted !== null) {
        navigator.vibrate?.(80);
        onRead(step.accepted);
        return;
      }
      frame = requestAnimationFrame(scan);
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
      } catch {
        setCameraFailed(true);
        return;
      }
      if (stopped) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      element.srcObject = stream;
      await element.play().catch(() => undefined);
      frame = requestAnimationFrame(scan);
    };

    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
      element.srcObject = null;
    };
  }, [video, active, onRead]);

  return { cameraFailed };
}
