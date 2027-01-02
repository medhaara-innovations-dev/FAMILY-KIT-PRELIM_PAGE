/*
 * Auto Enhance: makes a photographed page look like a clean scan, on the phone.
 *
 * Paper: the light falling on the page is measured from the paper itself, block by block, and divided out. Shadows and
 * yellow lamp light disappear, paper turns white and writing gets darker, while stamps, signatures and photos keep their
 * colours. Cards, photos and dark pictures have no white paper to measure, so they only get better light and sharpness.
 */
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const ramp = (value, from, to) => { const t = clamp((value - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };
const luma = (r, g, b) => r * 0.299 + g * 0.587 + b * 0.114;
// Blocks along the longer side. A block holds several letters, so it always has some bare paper in it.
const BLOCKS = 72;

function measure({ data, width, height }) {
  const size = Math.max(4, Math.max(width, height) / BLOCKS);
  const columns = Math.max(2, Math.round(width / size));
  const rows = Math.max(2, Math.round(height / size));
  const light = new Float32Array(columns * rows * 3);
  const bright = new Float32Array(columns * rows);
  const rough = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const left = Math.floor(column * width / columns), right = Math.max(left + 1, Math.floor((column + 1) * width / columns));
    const top = Math.floor(row * height / rows), bottom = Math.max(top + 1, Math.floor((row + 1) * height / rows));
    const step = Math.max(1, Math.floor(Math.min(right - left, bottom - top) / 9));
    const levels = [];
    for (let y = top; y < bottom; y += step) for (let x = left; x < right; x += step) {
      const p = (y * width + x) * 4;
      levels.push([luma(data[p], data[p + 1], data[p + 2]), p]);
    }
    levels.sort((a, b) => b[0] - a[0]);
    // The bare paper in a block is its brightest part, leaving out specks of glare.
    const from = Math.floor(levels.length * 0.05), to = Math.max(from + 1, Math.ceil(levels.length * 0.4));
    let r = 0, g = 0, b = 0;
    for (let i = from; i < to; i++) { const p = levels[i][1]; r += data[p]; g += data[p + 1]; b += data[p + 2]; }
    const n = to - from, i = row * columns + column;
    light[i * 3] = r / n; light[i * 3 + 1] = g / n; light[i * 3 + 2] = b / n;
    bright[i] = luma(r, g, b) / n;
    rough[i] = (levels[from][0] - levels[to - 1][0]) / Math.max(20, bright[i]);
  }
  return { columns, rows, light, bright, rough };
}

const middle = (values, share = 0.5) => {
  const sorted = Float32Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0;
};

// Which blocks are bare paper: smooth, light and in the page's usual colour. Photos and coloured bands are not.
function findPaper({ columns, rows, light, bright, rough }) {
  const white = middle(bright, 0.9);
  // Dark pictures are grainy everywhere, which must not pass for the texture of a photo.
  const grain = clamp(middle(rough) * 2.2, 0.18, 0.36);
  const usual = [0, 1, 2].map((c) => middle(bright.map((value, i) => light[i * 3 + c] / Math.max(1, value))));
  const paper = new Uint8Array(columns * rows);
  for (let i = 0; i < paper.length; i++) {
    const shift = Math.max(...usual.map((value, c) => Math.abs(light[i * 3 + c] / Math.max(1, bright[i]) - value)));
    paper[i] = bright[i] > white * 0.33 && bright[i] > 24 && rough[i] < grain && shift < 0.1 ? 1 : 0;
  }
  const around = (i) => {
    const row = Math.floor(i / columns), column = i % columns;
    let yes = 0, all = 0;
    for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
      if (y === row && x === column) continue;
      yes += paper[y * columns + x]; all++;
    }
    return yes / all;
  };
  // Single odd blocks follow their neighbours: a bold letter is not a photo, and a pale cheek is not paper.
  for (let round = 0; round < 2; round++) {
    const shares = Array.from(paper, (_, i) => around(i));
    shares.forEach((share, i) => { if (share >= 0.75) paper[i] = 1; else if (share <= 0.3) paper[i] = 0; });
  }
  // The paper's own colour: the usual one, without the differences between shade and light.
  const shade = [0, 1, 2].map((c) => middle(bright.map((value, i) => light[i * 3 + c] / Math.max(1, value)).filter((_, i) => paper[i])));
  const strongest = Math.max(...shade, 0.01);
  const tint = shade.map((value) => value / strongest);
  const depth = 1 - Math.min(...tint);
  // Lamps are yellow to orange (red over green over blue) and daylight shade is faintly blue; that colour is removed.
  // Anything stronger, or pink and green, is coloured paper and stays.
  const lamp = tint[0] >= tint[1] && tint[1] >= tint[2];
  const keep = lamp ? ramp(depth, 0.46, 0.6) : ramp(depth, 0.17, 0.25);
  return { paper, white, target: tint.map((value) => 255 * (1 - keep + value * keep)) };
}

// Light under photos and bands is worked out from the paper around them.
function spread({ columns, rows, light }, paper) {
  const known = Float32Array.from(paper), field = new Float32Array(light.length);
  for (let i = 0; i < paper.length; i++) if (paper[i]) for (let c = 0; c < 3; c++) field[i * 3 + c] = light[i * 3 + c];
  for (let round = 0; round < columns + rows; round++) {
    let open = 0;
    const next = [];
    for (let i = 0; i < known.length; i++) {
      if (known[i]) continue;
      const row = Math.floor(i / columns), column = i % columns;
      const sum = [0, 0, 0]; let n = 0;
      for (const [y, x] of [[row - 1, column], [row + 1, column], [row, column - 1], [row, column + 1]]) {
        if (y < 0 || x < 0 || y >= rows || x >= columns || !known[y * columns + x]) continue;
        for (let c = 0; c < 3; c++) sum[c] += field[(y * columns + x) * 3 + c];
        n++;
      }
      if (n) next.push([i, sum, n]); else open++;
    }
    for (const [i, sum, n] of next) { known[i] = 1; for (let c = 0; c < 3; c++) field[i * 3 + c] = sum[c] / n; }
    if (!open) break;
  }
  for (let round = 0; round < 14; round++) for (let i = 0; i < paper.length; i++) {
    if (paper[i]) continue;
    const row = Math.floor(i / columns), column = i % columns;
    const near = [[row - 1, column], [row + 1, column], [row, column - 1], [row, column + 1]].filter(([y, x]) => y >= 0 && x >= 0 && y < rows && x < columns);
    for (let c = 0; c < 3; c++) field[i * 3 + c] = near.reduce((sum, [y, x]) => sum + field[(y * columns + x) * 3 + c], 0) / near.length;
  }
  return field;
}

function sharpen(data, width, height, amount, limit) {
  const row = width;
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * row + x;
    const edge = light[i] - (light[i - 1] + light[i + 1] + light[i - row] + light[i + row]) / 4;
    // Small differences are camera grain, not detail.
    if (Math.abs(edge) < 2.5) continue;
    const more = clamp(edge * amount, -limit, limit);
    for (let c = 0; c < 3; c++) data[i * 4 + c] += more;
  }
}

// Slivers of the table left along the edge of the paper are painted over. A wide dark band belongs to the document.
function cleanEdges(data, width, height, white) {
  const depth = Math.max(2, Math.round(Math.min(width, height) * 0.026));
  const limit = 0.72 * luma(...white);
  const side = (count, startAt, step) => {
    const dark = new Uint16Array(count);
    for (let n = 0; n < count; n++) {
      while (dark[n] <= depth) {
        const p = (startAt(n) + step * dark[n]) * 4;
        if (luma(data[p], data[p + 1], data[p + 2]) > limit) break;
        dark[n]++;
      }
    }
    for (let n = 0; n < count; n++) {
      if (!dark[n] || Math.max(...dark.subarray(Math.max(0, n - 6), n + 7)) > depth) continue;
      for (let k = 0; k < dark[n] + 2; k++) for (let c = 0; c < 3; c++) data[(startAt(n) + step * k) * 4 + c] = white[c];
    }
  };
  side(width, (n) => n, width);
  side(width, (n) => (height - 1) * width + n, -width);
  side(height, (n) => n * width, 1);
  side(height, (n) => n * width + width - 1, -1);
}

// On paper, nearly white becomes white and ink a little darker. By 1000ths of the paper's brightness.
const INK = Float32Array.from({ length: 1001 }, (_, i) => i >= 870 ? 1 : Math.pow(i / 870, 1.45));

// Takes the grain out of a dark picture before it is made brighter.
function soften(data, width, height) {
  const row = width * 4;
  const before = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const p = (y * width + x) * 4;
    for (let q = p; q < p + 3; q++) {
      data[q] = (before[q] * 4 + (before[q - 4] + before[q + 4] + before[q - row] + before[q + row]) * 2
        + before[q - row - 4] + before[q - row + 4] + before[q + row - 4] + before[q + row + 4]) / 16;
    }
  }
}

function cleanPaper(image, blocks, { paper, target }) {
  const { data, width, height } = image;
  const { columns, rows } = blocks;
  const field = spread(blocks, paper);
  const cell = new Float32Array(4);
  for (let y = 0; y < height; y++) {
    const v = clamp((y + 0.5) * rows / height - 0.5, 0, rows - 1), row = Math.min(rows - 2, Math.floor(v)), fy = v - row;
    for (let x = 0; x < width; x++) {
      const u = clamp((x + 0.5) * columns / width - 0.5, 0, columns - 1), column = Math.min(columns - 2, Math.floor(u)), fx = u - column;
      const a = row * columns + column, c0 = a + columns;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      for (let c = 0; c < 3; c++) cell[c] = field[a * 3 + c] * w00 + field[a * 3 + 3 + c] * w10 + field[c0 * 3 + c] * w01 + field[c0 * 3 + 3 + c] * w11;
      const bare = paper[a] * w00 + paper[a + 1] * w10 + paper[c0] * w01 + paper[c0 + 1] * w11;
      const p = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const ratio = Math.min(1, data[p + c] / Math.max(14, cell[c]));
        // In photos only the light is evened out.
        data[p + c] = target[c] * (bare === 0 ? ratio * 0.97 : INK[(ratio * 1000) | 0] * bare + ratio * 0.97 * (1 - bare));
      }
    }
  }
  sharpen(data, width, height, 0.5, 26);
  cleanEdges(data, width, height, target);
}

// Cards, photos and screenshots: dull or dark ones get a fuller range, good ones hardly change.
function betterLight({ data, width, height }) {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let p = 0; p < data.length; p += 4 * 3) { counts[Math.round(luma(data[p], data[p + 1], data[p + 2]))]++; total++; }
  const level = (share) => { let seen = 0; for (let v = 0; v < 256; v++) { seen += counts[v]; if (seen >= total * share) return v; } return 255; };
  const low = Math.min(40, level(0.01)), high = Math.max(low + 60, level(0.985));
  if (high - low > 150 && high > 185) {
    sharpen(data, width, height, 0.3, 14);
    return;
  }
  if (high < 125) soften(data, width, height);
  const gain = clamp(240 / (high - low), 1, 2.1);
  const centre = clamp((level(0.5) - low) * gain / 255, 0.02, 1);
  const lift = centre < 0.42 ? clamp(Math.log(0.42) / Math.log(centre), 0.68, 1) : 1;
  const curve = Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * Math.pow(clamp((v - low * (gain > 1 ? 1 : 0.5)) * gain / 255, 0, 1), lift));
  for (let p = 0; p < data.length; p += 4) for (let c = 0; c < 3; c++) data[p + c] = curve[data[p + c]];
  sharpen(data, width, height, 0.45, 18);
}

/** Changes the picture in place. Returns "paper" or "colour": what it was taken for. */
export function enhancePage(image, kind = "document") {
  if (image.width < 16 || image.height < 16) return "colour";
  if (kind !== "card") {
    const blocks = measure(image);
    const found = findPaper(blocks);
    const share = found.paper.reduce((sum, value) => sum + value, 0) / found.paper.length;
    if (share > 0.62 && found.white > 45) {
      if (found.white < 125) soften(image.data, image.width, image.height);
      cleanPaper(image, blocks, found);
      return "paper";
    }
  }
  betterLight(image);
  return "colour";
}
