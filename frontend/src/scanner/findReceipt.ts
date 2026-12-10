import { area, convex, ordered, type Point, type Quad } from "./quad";

/** RGBA pixels, like `ImageData`. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

/** Where the receipt is, and how it was found: by the edge of its paper, or by its print when
 * the paper looks too much like what it lies on. */
export type Found = { quad: Quad; by: "paper" | "print" };

// The image is looked at as a grid of cells about this many across its long edge, so the
// same rules hold for a 320 px frame and a full photo.
const CELLS = 96;
// A pixel is ink when it is this much darker than the paper around it, in 0 to 255, and at
// least a fifth darker. The paper around it is what is left with strokes up to a cell wide
// closed over, so the dark table along a sheet's bright edge is no ink.
const INK = 24;
// A cell is print when at least this share of it is ink. Blank paper has none, and a line of
// receipt text a cell tall covers about a fifth.
const PRINT = 0.05;
// Print is dark marks on paper, and paper is light: a print cell's paper is at least this share
// as bright as the brightest paper in view. Stars on a dark mat, a sharpened photo's halo along
// the receipt's edge and the legends of a keyboard have dark marks between light ones, on dark.
const LIGHT = 0.6;
// The paper grows from cell to cell while the next differs from it by less than `STEP`, or by
// less than `EDGE_STEP` across a sharp edge, and from the colour of the paper by less than
// `DRIFT`. Shade changes slowly over a sheet, and its edge is sharp even where the table has
// almost the colour of the paper.
const STEP = 18;
const EDGE_STEP = 6;
const DRIFT = 80;
// The steps above are tried at these scales.
const STRICTNESS = [0.5, 0.75, 1, 1.4];
// A cell holds a sharp edge when neighbouring pixels in it differ by this much.
const SHARP = 28;
// A sheet is convex: what grew must fill most of its outline, and its four sides most of that.
const SOLID = 0.86;
// A sheet ends at an edge: the colour changes across its outline by at least this much. A flood
// that ran over a pale table ends at none.
const CLEAR = 40;
// Marks lie on two grounds when some lie on a colour this far from the one most ink lies on.
const APART = 40;
// A side of the sheet's outline moves at most this many cells to the paper's edge, where the
// colour changes by at least `EDGE`.
const SNAP = 2;
const EDGE = 40;
// It moves so far out that this share of the edge along it lies inside: the edge of crumpled or
// torn paper is not straight, and what bulges out of a line through its middle is paper too.
const INSIDE = 0.75;

type Grid = {
  columns: number;
  rows: number;
  size: number;
  /** The colour of each cell's paper: its pixels that are not ink. */
  color: Float32Array;
  /** The share of each cell that is ink. */
  ink: Float32Array;
  /** The sharpest step between neighbouring pixels in each cell. */
  sharp: Float32Array;
};

/**
 * The receipt in the image, or null when there is no print in it. Paper on a table is a patch of
 * one colour that ends at an edge, whether the paper is white, grey eco paper, or lighter or
 * darker than the table. Print is rows of small dark marks on any paper. The patch of paper
 * around the print is the receipt when it is shaped like a sheet; when it runs into the table,
 * or there is too little contrast to see its edge, the print with a margin is. A table with
 * marks of its own, such as the pores of stone, is told from the paper by which of the two is
 * a sheet.
 */
export function findReceipt(image: Pixels): Found | null {
  const grid = cells(image);
  const toImage = (q: Quad): Quad =>
    q.map((p) => ({
      x: clamp(p.x * grid.size, 0, image.width),
      y: clamp(p.y * grid.size, 0, image.height),
    })) as Quad;
  let fallback: Quad | null = null;
  for (const marks of byGround(grid, marked(grid))) {
    const print = printRegion(grid, marks);
    if (!print) continue;
    const sheet = sheetAround(grid, print);
    if (sheet) return { quad: toImage(sheet), by: "paper" };
    fallback ??= print.quad;
  }
  return fallback && { quad: toImage(fallback), by: "print" };
}

type Print = { cells: number[]; near: number[]; quad: Quad };
type Sheet = { quad: Quad; edge: number };

/** The sheet of paper that the print lies on, or null when no patch around it is one. */
function sheetAround(grid: Grid, print: Print): Quad | null {
  // A strict flood stops at a faint edge, and a loose one crosses into a table of nearly the
  // paper's colour, so its outline no longer runs along the paper's edge and the colour barely
  // changes across it. Of the floods shaped like a sheet with about the clearest outline, the
  // smallest one wins, or a looser one that is barely larger, since a loose flood also reaches
  // the shaded corners of a curled receipt.
  // The paper's colour is the median of the print cells' non-ink pixels.
  const seeds = print.cells.filter((cell) => (grid.ink[cell] as number) < 0.5);
  if (seeds.length === 0) return null;
  const seed = [0, 1, 2].map((c) =>
    median(seeds.map((cell) => grid.color[cell * 3 + c] as number)),
  );
  const sheets: Sheet[] = [];
  for (const strictness of STRICTNESS) {
    const sheet = paperQuad(grid, print.near, seeds, seed, strictness);
    if (sheet) sheets.push(sheet);
  }
  const clearest = Math.max(...sheets.map((sheet) => sheet.edge));
  const clear = sheets.filter((sheet) => sheet.edge >= clearest * 0.85);
  const smallest = Math.min(...clear.map((sheet) => area(sheet.quad)));
  const best = clear
    .filter((sheet) => area(sheet.quad) <= smallest * 1.3)
    .reduce<Sheet | null>(
      (most, sheet) => (!most || area(sheet.quad) > area(most.quad) ? sheet : most),
      null,
    );
  return best && onEdges(grid, best.quad);
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

function cells(image: Pixels): Grid {
  const { width, height, data } = image;
  const size = Math.max(1, Math.round(Math.max(width, height) / CELLS));
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    luma[i] = lumaOf(data, i);
  }
  const paper = closing(luma, width, height, Math.max(2, Math.round(size * 0.75)));
  const sums = new Float32Array(columns * rows * 4);
  const ink = new Float32Array(columns * rows);
  const sharp = new Float32Array(columns * rows);
  const smooth = boxBlur(luma, width, height, 1);
  const counts = new Float32Array(columns * rows);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const cell = Math.floor(y / size) * columns + Math.floor(x / size);
      counts[cell] = (counts[cell] as number) + 1;
      if (x > 0 && y > 0) {
        const step =
          Math.abs((smooth[i] as number) - (smooth[i - 1] as number)) +
          Math.abs((smooth[i] as number) - (smooth[i - width] as number));
        if (step > (sharp[cell] as number)) sharp[cell] = step;
      }
      const dark =
        (paper[i] as number) - (luma[i] as number) > Math.max(INK, (paper[i] as number) * 0.2);
      if (dark) {
        ink[cell] = (ink[cell] as number) + 1;
        continue;
      }
      sums[cell * 4] = (sums[cell * 4] as number) + (data[i * 4] as number);
      sums[cell * 4 + 1] = (sums[cell * 4 + 1] as number) + (data[i * 4 + 1] as number);
      sums[cell * 4 + 2] = (sums[cell * 4 + 2] as number) + (data[i * 4 + 2] as number);
      sums[cell * 4 + 3] = (sums[cell * 4 + 3] as number) + 1;
    }
  }
  const color = new Float32Array(columns * rows * 3);
  for (let cell = 0; cell < columns * rows; cell++) {
    const n = sums[cell * 4 + 3] as number;
    for (let c = 0; c < 3; c++) color[cell * 3 + c] = n ? (sums[cell * 4 + c] as number) / n : 0;
    ink[cell] = (ink[cell] as number) / Math.max(1, counts[cell] as number);
  }
  return { columns, rows, size, color, ink, sharp };
}

/** The image with dark marks up to `radius` * 2 pixels wide filled with what is around them:
 * the darkest of the lightest within `radius`, along rows then columns. */
function closing(values: Float32Array, width: number, height: number, radius: number) {
  const pass = (from: Float32Array, lightest: boolean, step: number, length: number) => {
    const to = new Float32Array(from.length);
    const lines = from.length / length;
    const stride = step === 1 ? length : 1;
    for (let line = 0; line < lines; line++) {
      const base = line * stride;
      for (let i = 0; i < length; i++) {
        let best = from[base + i * step] as number;
        const low = Math.max(0, i - radius);
        const high = Math.min(length - 1, i + radius);
        for (let j = low; j <= high; j++) {
          const v = from[base + j * step] as number;
          if (lightest ? v > best : v < best) best = v;
        }
        to[base + i * step] = best;
      }
    }
    return to;
  };
  const lightest = pass(pass(values, true, 1, width), true, width, height);
  return pass(pass(lightest, false, 1, width), false, width, height);
}

/** A box blur of `radius` by running sums, along rows then columns. */
function boxBlur(values: Float32Array, width: number, height: number, radius: number) {
  const pass = (
    from: Float32Array,
    length: number,
    lines: number,
    stride: number,
    step: number,
  ) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const base = line * stride;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < Math.min(radius, length); i++) {
        sum += from[base + i * step] as number;
        n++;
      }
      for (let i = 0; i < length; i++) {
        const add = i + radius;
        if (add < length) {
          sum += from[base + add * step] as number;
          n++;
        }
        const drop = i - radius - 1;
        if (drop >= 0) {
          sum -= from[base + drop * step] as number;
          n--;
        }
        to[base + i * step] = sum / n;
      }
    }
    return to;
  };
  return pass(pass(values, width, height, width, 1), height, width, 1, width);
}

/** The cells with print on them: some ink, on light ground. */
function marked(grid: Grid): Uint8Array {
  const { columns, rows, ink, color } = grid;
  const lumas = new Float32Array(columns * rows);
  for (let cell = 0; cell < columns * rows; cell++) lumas[cell] = lumaOf(color, cell, 3);
  const light = quantile(lumas, 0.95) * LIGHT;
  const printed = new Uint8Array(columns * rows);
  for (let cell = 0; cell < columns * rows; cell++) {
    printed[cell] =
      (ink[cell] as number) >= PRINT &&
      (ink[cell] as number) < 0.6 &&
      (lumas[cell] as number) >= light
        ? 1
        : 0;
  }
  return printed;
}

/** The largest patch of the `printed` cells, its cells and the rectangle around it with a
 * margin. Print cells a little apart belong together: the gaps between words and lines are
 * blank. */
function printRegion(grid: Grid, printed: Uint8Array): Print | null {
  const { columns, rows } = grid;
  // Join print a cell apart, then keep the patch with the most print.
  const joined = dilate(printed, columns, rows, 1);
  const label = new Int32Array(columns * rows).fill(-1);
  let best: number[] = [];
  for (let start = 0; start < columns * rows; start++) {
    if (!joined[start] || label[start] !== -1) continue;
    const patch = flood(columns, rows, start, label, start, (_from, to) => joined[to] === 1);
    const print = patch.filter((cell) => printed[cell]);
    if (print.length > best.length) best = print;
  }
  if (best.length < minPrint(grid)) return null;
  const rect = minAreaRect(hull(cornersOf(best, columns)));
  // Print further apart belongs to the receipt too when it lies about in line with it, such as
  // the column of prices a few spaces right of the names.
  const [tl, tr, br, bl] = rect;
  const cx = (tl.x + tr.x + br.x + bl.x) / 4;
  const cy = (tl.y + tr.y + br.y + bl.y) / 4;
  const around = rect.map((p) => ({ x: cx + (p.x - cx) * 1.4, y: cy + (p.y - cy) * 1.4 })) as Quad;
  const near: number[] = [];
  printed.forEach((on, cell) => {
    const x = cell % columns;
    if (on && inQuad(around, { x: x + 0.5, y: (cell - x) / columns + 0.5 })) near.push(cell);
  });
  return { cells: best, near, quad: grow(rect, 1.5) };
}

/**
 * The print cells sorted by what they lie on. A stone table has pores and veins and a wooden one
 * has grain: small dark marks on light ground, like print. The marks lie on two grounds when
 * some lie on another colour than the one that half the ink lies on. One of the two is the
 * paper, so the marks are tried twice, each time without those nearer the other ground: first
 * with the ground that holds most of the ink as the paper. Which it is shows in which of them is
 * a sheet.
 */
function byGround(grid: Grid, printed: Uint8Array): Uint8Array[] {
  const { color, ink } = grid;
  const ground = (cells: number[]) =>
    [0, 1, 2].map((c) =>
      middle(
        cells.map((cell) => color[cell * 3 + c] as number),
        cells.map((cell) => ink[cell] as number),
      ),
    );
  const marks: number[] = [];
  printed.forEach((on, cell) => {
    if (on) marks.push(cell);
  });
  const first = ground(marks);
  const off = marks.filter((cell) => toColor(color, cell, first) >= APART);
  if (off.length < minPrint(grid)) return [printed];
  const second = ground(off);
  const on = (paper: number[], other: number[]) =>
    printed.map((mark, cell) =>
      mark && toColor(color, cell, paper) <= toColor(color, cell, other) ? 1 : 0,
    );
  return [on(first, second), on(second, first)];
}

/** A receipt shows a few lines at least: fewer cells of print are texture or noise. */
const minPrint = (grid: Grid) => Math.max(12, grid.columns * grid.rows * 0.004);

/** The value that half the `weights` lie below. */
function middle(values: number[], weights: number[]): number {
  const order = values
    .map((_, i) => i)
    .sort((a, b) => (values[a] as number) - (values[b] as number));
  const half = weights.reduce((sum, w) => sum + w, 0) / 2;
  let below = 0;
  for (const i of order) {
    below += weights[i] as number;
    if (below >= half) return values[i] as number;
  }
  return values[order[order.length - 1] as number] as number;
}

/**
 * The sheet's outline with each side laid on the paper's edge. The outline around a flood holds
 * every cell of it and runs along cell borders, so a bulge in a crumpled sheet's edge or a cell
 * of its shadow turns a whole side outwards. At points along a side, the edge is where the
 * colour changes most within `SNAP` cells of it. In each half of the side, the side goes through
 * the place that a share `INSIDE` of those points have their edge within. A half without a clear
 * edge, as along the frame, leaves the side where it is.
 */
function onEdges(grid: Grid, quad: Quad): Quad {
  const lines = quad.map((a, i): [Point, Point] => {
    const b = quad[(i + 1) % 4] as Point;
    const along = side(a, b);
    const halves: [number[], number[]] = [[], []];
    for (let k = 1; k < 16; k++) {
      if (k === 8) continue;
      const steps: [number, number][] = [];
      for (let move = -4; move <= 4; move++) {
        const out = (move * SNAP) / 4;
        const from = colorAt(grid, along(k / 16, out - 1));
        const to = colorAt(grid, along(k / 16, out + 1));
        if (from && to) steps.push([out, dist(from, to)]);
      }
      const clearest = Math.max(0, ...steps.map(([, step]) => step));
      if (clearest < EDGE) continue;
      // The step is about as large wherever one cell is paper and the other is not: the edge
      // is in the middle of those places.
      const clear = steps.filter(([, step]) => step >= clearest * 0.85).map(([out]) => out);
      halves[k < 8 ? 0 : 1].push(clear.reduce((sum, out) => sum + out, 0) / clear.length);
    }
    if (halves[0].length < 4 || halves[1].length < 4) return [a, b];
    // The middles of the halves lie a quarter and three quarters along the side.
    return [
      along(0.25, quantile(Float32Array.from(halves[0]), INSIDE)),
      along(0.75, quantile(Float32Array.from(halves[1]), INSIDE)),
    ];
  });
  const corners = lines.map((line, i) => {
    const before = lines[(i + 3) % 4] as [Point, Point];
    return meet(before[0], before[1], line[0], line[1]) ?? (quad[i] as Point);
  }) as Quad;
  return convex(corners) ? corners : quad;
}

/** Where the line through `a` and `b` meets the line through `c` and `d`. */
function meet(a: Point, b: Point, c: Point, d: Point): Point | null {
  const denom = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denom;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/** The patch of the `seed` colour grown from the `seeds`, as a quad with how clearly its edges
 * stand out, or null when it is not shaped like a sheet of paper that holds the print `near`. */
function paperQuad(
  grid: Grid,
  near: number[],
  seeds: number[],
  seed: number[],
  strictness: number,
): Sheet | null {
  const { columns, rows, color, sharp } = grid;
  const total = columns * rows;
  const label = new Int32Array(total).fill(-1);
  const sheet: number[] = [];
  for (const start of seeds) {
    if (label[start] !== -1 || toColor(color, start, seed) >= DRIFT * strictness) continue;
    sheet.push(
      ...flood(
        columns,
        rows,
        start,
        label,
        0,
        (from, to) =>
          toCell(color, from, to) <
            (Math.max(sharp[from] as number, sharp[to] as number) > SHARP ? EDGE_STEP : STEP) *
              strictness && toColor(color, to, seed) < DRIFT * strictness,
      ),
    );
  }
  if (sheet.length < total * 0.04 || sheet.length > total * 0.97) return null;
  // Lines of dense print leave holes in the paper. A hole is paper as well.
  const filled = withHoles(sheet, columns, rows);
  const outline = hull(cornersOf(filled, columns));
  const outlineArea = area(outline);
  if (filled.length / outlineArea < SOLID) return null;
  const quad = enclosingQuad(outline);
  if (!quad || !convex(quad) || outlineArea < area(quad) * 0.88) return null;
  // The sheet holds the print. One that leaves print outside cuts the receipt, or is some
  // other patch, such as a white table.
  const held = near.filter((cell) => {
    const x = cell % columns;
    return inQuad(quad, { x: x + 0.5, y: (cell - x) / columns + 0.5 });
  }).length;
  if (held < near.length * 0.85) return null;
  const edge = contrast(grid, quad);
  return edge < CLEAR ? null : { quad, edge };
}

function inQuad(quad: Quad, p: Point): boolean {
  return quad.every((a, i) => {
    const b = quad[(i + 1) % 4] as Point;
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0;
  });
}

/** How much the colour changes across the quad's edges: the median difference between the
 * paper a cell and a half inside each edge and what lies as far outside it. Where an edge runs
 * along the frame there is nothing outside to compare. */
function contrast(grid: Grid, quad: Quad): number {
  const steps: number[] = [];
  quad.forEach((a, i) => {
    const b = quad[(i + 1) % 4] as Point;
    if (a.x === b.x && a.y === b.y) return;
    const along = side(a, b);
    for (let k = 1; k < 16; k++) {
      const inner = colorAt(grid, along(k / 16, -1.5));
      const outer = colorAt(grid, along(k / 16, 1.5));
      if (inner && outer) steps.push(dist(inner, outer));
    }
  });
  return steps.length ? median(steps) : 0;
}

/** The point a share `t` along the side from `a` to `b`, moved `out` cells outwards. */
function side(a: Point, b: Point): (t: number, out: number) => Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // Clockwise on screen, the outside is to the left of the direction of travel.
  const nx = (b.y - a.y) / length;
  const ny = -(b.x - a.x) / length;
  return (t, out) => ({
    x: a.x + (b.x - a.x) * t + nx * out,
    y: a.y + (b.y - a.y) * t + ny * out,
  });
}

/** The colour of the cell that holds `p`, or null outside the image. */
function colorAt({ columns, rows, color }: Grid, p: Point): number[] | null {
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= columns || y >= rows) return null;
  const cell = y * columns + x;
  return [color[cell * 3], color[cell * 3 + 1], color[cell * 3 + 2]] as number[];
}

/** How far the colour of `cell` is from `other`. */
const toColor = (color: Float32Array, cell: number, other: readonly number[]) =>
  Math.hypot(
    (color[cell * 3] as number) - (other[0] as number),
    (color[cell * 3 + 1] as number) - (other[1] as number),
    (color[cell * 3 + 2] as number) - (other[2] as number),
  );

/** How far the colours of two cells are apart. */
const toCell = (color: Float32Array, a: number, b: number) =>
  Math.hypot(
    (color[a * 3] as number) - (color[b * 3] as number),
    (color[a * 3 + 1] as number) - (color[b * 3 + 1] as number),
    (color[a * 3 + 2] as number) - (color[b * 3 + 2] as number),
  );

/** The cells with every cell that they enclose, which a flood from the border cannot reach. */
function withHoles(sheet: number[], columns: number, rows: number): number[] {
  const label = new Int32Array(columns * rows).fill(-1);
  for (const cell of sheet) label[cell] = 1;
  for (let cell = 0; cell < columns * rows; cell++) {
    const x = cell % columns;
    const y = (cell - x) / columns;
    const border = x === 0 || y === 0 || x === columns - 1 || y === rows - 1;
    if (border && label[cell] === -1) flood(columns, rows, cell, label, 0, () => true);
  }
  const all: number[] = [];
  label.forEach((value, cell) => {
    if (value !== 0) all.push(cell);
  });
  return all;
}

/**
 * The four-sided outline around a convex polygon: while it has more than four sides, the side
 * whose removal adds the least area goes, and its neighbours extend to meet. A sheet seen at an
 * angle keeps its four long edges, and one cut off by the frame keeps the frame's edge.
 */
function enclosingQuad(polygon: Point[]): Quad | null {
  let vertices = [...polygon];
  while (vertices.length > 4) {
    let best = -1;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestPoint: Point | null = null;
    const n = vertices.length;
    for (let i = 0; i < n; i++) {
      const before = vertices[(i - 1 + n) % n] as Point;
      const a = vertices[i] as Point;
      const b = vertices[(i + 1) % n] as Point;
      const after = vertices[(i + 2) % n] as Point;
      const meet = intersect(before, a, b, after);
      if (!meet) continue;
      const cost = Math.abs(area([a, meet, b]));
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
        bestPoint = meet;
      }
    }
    if (best < 0 || !bestPoint) return null;
    const next = (best + 1) % n;
    vertices = vertices.flatMap((p, i) =>
      i === best ? [bestPoint as Point] : i === next ? [] : [p],
    );
  }
  return vertices.length === 4 ? ordered(vertices) : null;
}

/** Where the line from `p` through `a`, carried on past `a`, meets the line from `after`
 * through `b`, carried on past `b`; null when they do not meet ahead of both. */
function intersect(p: Point, a: Point, b: Point, after: Point): Point | null {
  const d1x = a.x - p.x;
  const d1y = a.y - p.y;
  const d2x = b.x - after.x;
  const d2y = b.y - after.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((b.x - a.x) * d2y - (b.y - a.y) * d2x) / denom;
  const s = ((b.x - a.x) * d1y - (b.y - a.y) * d1x) / denom;
  if (t < 0 || s < 0) return null;
  return { x: a.x + t * d1x, y: a.y + t * d1y };
}

const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(
    (a[0] as number) - (b[0] as number),
    (a[1] as number) - (b[1] as number),
    (a[2] as number) - (b[2] as number),
  );

const median = (values: number[]) => quantile(Float32Array.from(values), 0.5);

/** The value that a share `q` of `values` lies below. */
function quantile(values: Float32Array, q: number): number {
  const sorted = values.slice().sort();
  return sorted[Math.floor(sorted.length * q)] as number;
}

/** The brightness of the colour at `at` in RGB(A) `values` that hold `stride` numbers a colour. */
const lumaOf = (values: ArrayLike<number>, at: number, stride = 4) =>
  0.299 * (values[at * stride] as number) +
  0.587 * (values[at * stride + 1] as number) +
  0.114 * (values[at * stride + 2] as number);

function dilate(mask: Uint8Array, columns: number, rows: number, by: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      if (!mask[y * columns + x]) continue;
      for (let dy = -by; dy <= by; dy++) {
        for (let dx = -by; dx <= by; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < columns && ny < rows) out[ny * columns + nx] = 1;
        }
      }
    }
  }
  return out;
}

/** The cells reachable from `start` through neighbours that `joins` lets in, marked with `id`. */
function flood(
  columns: number,
  rows: number,
  start: number,
  label: Int32Array,
  id: number,
  joins: (from: number, to: number) => boolean,
): number[] {
  const found = [start];
  label[start] = id;
  for (let i = 0; i < found.length; i++) {
    const cell = found[i] as number;
    const x = cell % columns;
    const y = (cell - x) / columns;
    const next = [
      x > 0 ? cell - 1 : -1,
      x < columns - 1 ? cell + 1 : -1,
      y > 0 ? cell - columns : -1,
      y < rows - 1 ? cell + columns : -1,
    ];
    for (const to of next) {
      if (to < 0 || label[to] !== -1 || !joins(cell, to)) continue;
      label[to] = id;
      found.push(to);
    }
  }
  return found;
}

/** The outer corners of the cells in each row, in cell units: the corners of its first and last
 * cell. The cells between lie inside them, so the hull around these is the hull around all. */
function cornersOf(cellIds: number[], columns: number): Point[] {
  const first = new Map<number, number>();
  const last = new Map<number, number>();
  for (const cell of cellIds) {
    const x = cell % columns;
    const y = (cell - x) / columns;
    first.set(y, Math.min(first.get(y) ?? x, x));
    last.set(y, Math.max(last.get(y) ?? x, x));
  }
  const points: Point[] = [];
  for (const [y, x] of first) {
    const end = (last.get(y) as number) + 1;
    points.push({ x, y }, { x: end, y }, { x: end, y: y + 1 }, { x, y: y + 1 });
  }
  return points;
}

/** The convex hull, clockwise on screen (Andrew's monotone chain). */
function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2] as Point, out[out.length - 1] as Point, p) <= 0
      ) {
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  // Counter-clockwise in y-up terms is clockwise on screen.
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The smallest rectangle around a convex polygon: one of its sides lies on a polygon edge. */
function minAreaRect(polygon: Point[]): Quad {
  let best: Quad | null = null;
  let bestArea = Number.POSITIVE_INFINITY;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] as Point;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length === 0) return;
    const ux = (q.x - p.x) / length;
    const uy = (q.y - p.y) / length;
    let minU = Number.POSITIVE_INFINITY;
    let maxU = Number.NEGATIVE_INFINITY;
    let minV = Number.POSITIVE_INFINITY;
    let maxV = Number.NEGATIVE_INFINITY;
    for (const r of polygon) {
      const u = r.x * ux + r.y * uy;
      const v = -r.x * uy + r.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const size = (maxU - minU) * (maxV - minV);
    if (size >= bestArea) return;
    bestArea = size;
    const at = (u: number, v: number) => ({ x: u * ux - v * uy, y: u * uy + v * ux });
    best = ordered([at(minU, minV), at(maxU, minV), at(maxU, maxV), at(minU, maxV)]);
  });
  return best ?? ordered(polygon.slice(0, 4));
}

/** The quad pushed out from its middle by `by` along each axis of its own. */
function grow(quad: Quad, by: number): Quad {
  const cx = quad.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = quad.reduce((sum, p) => sum + p.y, 0) / 4;
  return quad.map((p) => {
    const length = Math.hypot(p.x - cx, p.y - cy) || 1;
    return {
      x: p.x + ((p.x - cx) / length) * by * Math.SQRT2,
      y: p.y + ((p.y - cy) / length) * by * Math.SQRT2,
    };
  }) as Quad;
}
