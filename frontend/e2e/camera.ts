import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

const invert = (bits: string) => [...bits].map((b) => (b === "1" ? "0" : "1")).join("");

/** The 95 modules of an EAN-13 code, 1 for a bar. */
export function ean13Modules(code: string): string {
  const digits = [...code].map(Number);
  if (digits.length !== 13 || digits.some(Number.isNaN)) throw new Error(`not an EAN-13: ${code}`);
  const parity = PARITY[digits[0] as number] as string;
  const left = digits
    .slice(1, 7)
    .map((d, i) => {
      const l = L[d] as string;
      return parity[i] === "L" ? l : [...invert(l)].reverse().join("");
    })
    .join("");
  const right = digits
    .slice(7)
    .map((d) => invert(L[d] as string))
    .join("");
  return `101${left}01010${right}101`;
}

const WIDTH = 320;
const HEIGHT = 240;
const FPS = 10;

/**
 * A Y4M video for Chromium's fake camera: the barcode in view for `showSeconds`, then an empty
 * white frame for `gapSeconds`. Chromium loops the file, so the same package comes back.
 */
export function barcodeVideo(code: string, showSeconds = 1.5, gapSeconds = 3): string {
  const modules = ean13Modules(code);
  const scale = 2;
  const barsWidth = modules.length * scale;
  const left = Math.floor((WIDTH - barsWidth) / 2);
  const top = 60;
  const bottom = 180;
  const luma = Buffer.alloc(WIDTH * HEIGHT, 235);
  const blank = Buffer.alloc(WIDTH * HEIGHT, 235);
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < barsWidth; x++) {
      if (modules[Math.floor(x / scale)] === "1") luma[y * WIDTH + left + x] = 16;
    }
  }
  const chroma = Buffer.alloc((WIDTH * HEIGHT) / 2, 128);
  const header = Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  const frame = (y: Buffer) => [Buffer.from("FRAME\n"), y, chroma];
  const frames = [
    ...Array.from({ length: Math.round(showSeconds * FPS) }, () => frame(luma)),
    ...Array.from({ length: Math.round(gapSeconds * FPS) }, () => frame(blank)),
  ].flat();
  const path = join(tmpdir(), `speis-barcode-${code}.y4m`);
  writeFileSync(path, Buffer.concat([header, ...frames]));
  return path;
}

export function fakeCamera(code: string) {
  return {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${barcodeVideo(code)}`,
    ],
  };
}
