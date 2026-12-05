import {
  type BarcodeFormat,
  prepareZXingModule,
  BarcodeDetector as ZXingDetector,
} from "barcode-detector/ponyfill";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith(".wasm") ? wasmUrl : prefix + path,
  },
});

const FORMATS: BarcodeFormat[] = ["ean_13", "ean_8", "upc_a", "upc_e"];

export type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };

/** The browser's own detector where it exists (Android Chrome), ZXing from our own origin elsewhere. */
export function createDetector(): Detector {
  const Native = (globalThis as { BarcodeDetector?: typeof ZXingDetector }).BarcodeDetector;
  return new (Native ?? ZXingDetector)({ formats: FORMATS });
}
