export const STABILITY_MS = 750;
export const fullFrame = [[0, 0], [1, 0], [1, 1], [0, 1]];
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function validCorners(points) {
  return points.every((point, i) => cross(point, points[(i + 1) % 4], points[(i + 2) % 4]) > 0.006);
}

function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function side(ordered) {
    const result = [];
    for (const point of ordered) {
      while (result.length > 1 && cross(result.at(-2), result.at(-1), point) <= 0) result.pop();
      result.push(point);
    }
    return result.slice(0, -1);
  }
  return [...side(points), ...side(points.reverse())];
}

/**
 * The four-sided outline around a rounded or slightly ragged shape: the shortest edges are dropped one at a time and
 * their neighbours extended until they meet, so the real corners are kept (ID cards have rounded ones).
 * added is how much larger the outline is than the shape.
 */
function fourSides(shape) {
  const corners = [...shape];
  let added = 0;
  while (corners.length > 4) {
    const n = corners.length;
    let best = null;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [corners[(i + n - 1) % n], corners[i], corners[(i + 1) % n], corners[(i + 2) % n]];
      const turn = (b[0] - a[0]) * (c[1] - d[1]) - (b[1] - a[1]) * (c[0] - d[0]);
      if (Math.abs(turn) < 1e-9) continue;
      const reach = ((c[0] - b[0]) * (c[1] - d[1]) - (c[1] - b[1]) * (c[0] - d[0])) / turn;
      if (reach < 0) continue;
      const point = [b[0] + (b[0] - a[0]) * reach, b[1] + (b[1] - a[1]) * reach];
      // The neighbours must meet beyond both ends of the dropped edge.
      if ((point[0] - c[0]) * (c[0] - d[0]) + (point[1] - c[1]) * (c[1] - d[1]) < 0) continue;
      const area = Math.abs(cross(b, point, c)) / 2;
      if (!best || area < best.area) best = { i, point, area };
    }
    if (!best) return { corners, added };
    added += best.area;
    corners[best.i] = best.point;
    corners.splice((best.i + 1) % n, 1);
  }
  return { corners: corners.map((point) => point.map((value) => Math.max(0, Math.min(1, value)))), added };
}

export const sampleFrame = (canvas) => canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);

// How far the paper's brightness is from what lies just outside each of its edges.
function standsOut(gray, width, height, corners) {
  const centre = corners.reduce(([x, y], point) => [x + point[0] / 4, y + point[1] / 4], [0, 0]);
  const at = (x, y) => gray[Math.max(0, Math.min(height - 1, Math.round(y * height))) * width + Math.max(0, Math.min(width - 1, Math.round(x * width)))];
  let clear = 0;
  corners.forEach((point, index) => {
    const next = corners[(index + 1) % 4];
    let inside = 0, outside = 0;
    for (let step = 1; step <= 9; step++) {
      const x = point[0] + (next[0] - point[0]) * step / 10;
      const y = point[1] + (next[1] - point[1]) * step / 10;
      const span = Math.hypot(x - centre[0], y - centre[1]) || 1;
      const [dx, dy] = [(x - centre[0]) / span * 0.025, (y - centre[1]) / span * 0.025];
      inside += at(x - dx, y - dy);
      outside += at(x + dx, y + dy);
    }
    if (Math.abs(inside - outside) / 9 > 24) clear++;
  });
  return clear >= 3;
}

// How sudden a change in brightness counts as an edge. The faintest is for paper on a light table or sheet.
const EDGE_STRENGTHS = [32, 18, 11];

// The change around each pixel in its strongest colour: shaded paper can be as bright as the table but not its colour.
function edgeLevels(data, width, height) {
  const levels = new Float32Array(width * height);
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = (y * width + x) * 4;
      let strongest = 0;
      for (let c = p; c < p + 3; c++) {
        const across = data[c + 4] - data[c - 4];
        const down = data[c + row] - data[c - row];
        strongest = Math.max(strongest, across * across + down * down);
      }
      levels[y * width + x] = Math.sqrt(strongest);
    }
  }
  return levels;
}

function findOutline(levels, gray, width, height, strength, accept, paper) {
  const edges = new Uint8Array(gray.length);
  for (let i = 0; i < edges.length; i++) if (levels[i] >= strength) edges[i] = 1;
  const queue = new Int32Array(gray.length);
  let best = null;
  for (let start = 0; start < edges.length; start++) {
    if (edges[start] !== 1) continue;
    queue[0] = start;
    edges[start] = 2;
    let count = 1;
    for (let cursor = 0; cursor < count; cursor++) {
      const i = queue[cursor];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * width + dx;
          if (edges[j] === 1) {
            edges[j] = 2;
            queue[count++] = j;
          }
        }
      }
    }
    if (count < (width + height) * 0.38) continue;
    const points = Array.from(queue.subarray(0, count), (i) => [(i % width) / width, Math.floor(i / width) / height]);
    if (points.some(([x, y]) => Math.min(x, y, 1 - x, 1 - y) < 0.025)) continue;
    const { corners, added } = fourSides(hull(points));
    if (corners.length !== 4 || !validCorners(corners)) continue;
    const area = (cross(corners[0], corners[1], corners[2]) + cross(corners[0], corners[2], corners[3])) / 2;
    const sides = corners.map((p, i) => Math.hypot((corners[(i + 1) % 4][0] - p[0]) * width, (corners[(i + 1) % 4][1] - p[1]) * height));
    const [across, down] = [sides[0] + sides[2], sides[1] + sides[3]];
    const ratio = Math.max(across, down) / Math.min(across, down);
    if (!accept(area, ratio) || added > area * 0.045) continue;
    const support = corners.map((p, i) => {
      const q = corners[(i + 1) % 4];
      let hits = 0;
      for (let step = 1; step <= 20; step++) {
        const x = Math.round((p[0] + (q[0] - p[0]) * step / 21) * width);
        const y = Math.round((p[1] + (q[1] - p[1]) * step / 21) * height);
        if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => edges[(y + dy) * width + x + dx]))) hits++;
      }
      return hits / 20;
    });
    if (Math.min(...support) < 0.7 || area <= (best?.area || 0) || (paper && !standsOut(gray, width, height, corners))) continue;
    const first = corners.reduce((min, p, i) => p[0] + p[1] < corners[min][0] + corners[min][1] ? i : min, 0);
    best = { area, ratio, corners: [...corners.slice(first), ...corners.slice(0, first)] };
  }
  return best;
}

/**
 * accept(area, ratio) decides which outlines count: area is the share of the picture, ratio the long side over the
 * short one. With paper, the outline must also lie on a different background, so a border or table printed on a
 * full-page picture is not taken for the page's edge.
 */
export function analyzeFrame({ data, width, height }, { accept = (area) => area >= 0.14, paper = false } = {}) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  }
  let total = 0;
  for (const value of gray) total += value;
  // Brightness of the whole picture, 0 to 255 (the camera's automatic flash).
  const brightness = total / gray.length;
  // The largest outline wins: paper on a pale table has faint edges, while a box printed on it has strong ones.
  let outline = null;
  const levels = edgeLevels(data, width, height);
  for (const strength of EDGE_STRENGTHS) {
    // A page this large is not a box printed on something: the slower, fainter searches are not needed.
    if (outline?.area > 0.4) break;
    const found = findOutline(levels, gray, width, height, strength, accept, paper);
    if (found && found.area > (outline?.area || 0) * 1.1) outline = found;
  }
  if (!outline) return { corners: null, quality: false, ratio: 0, brightness };
  // The edge pixels lie just outside the paper: one pixel in leaves no strip of the table around the page.
  const best = outline.corners.map((p, i) => {
    const toward = (q) => {
      const [x, y] = [(q[0] - p[0]) * width, (q[1] - p[1]) * height];
      const span = Math.hypot(x, y);
      return [x / span, y / span];
    };
    const [a, b] = [toward(outline.corners[(i + 1) % 4]), toward(outline.corners[(i + 3) % 4])];
    return [p[0] + (a[0] + b[0] + 0.5) / width, p[1] + (a[1] + b[1] + 0.5) / height];
  });
  let count = 0, light = 0, sharpness = 0, clipped = 0;
  for (let y = 2; y < height - 2; y += 2) {
    for (let x = 2; x < width - 2; x += 2) {
      const point = [x / width, y / height];
      if (!best.every((p, i) => cross(p, best[(i + 1) % 4], point) > 0.008)) continue;
      const i = y * width + x;
      const value = gray[i];
      light += value;
      clipped += value < 10 || value > 250 ? 1 : 0;
      sharpness += (4 * value - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]) ** 2;
      count++;
    }
  }
  return { corners: best, ratio: outline.ratio, brightness, quality: light / count > 45 && clipped / count < 0.45 && sharpness / count > 32 };
}

/**
 * Whether the document has been held still long enough. A phone in the hand always moves a little and the outline is
 * sometimes missed for a moment, so slow drift and gaps under 350 ms do not start the wait again.
 */
export function steadyWatch() {
  let place = null, since = 0, seen = 0;
  return {
    reset() { place = null; },
    see(corners, now) {
      if (!corners) {
        if (now - seen > 350) place = null;
        return false;
      }
      if (!place || now - seen > 350 || corners.some((point, i) => distance(point, place[i]) > 0.03)) {
        place = corners;
        since = now;
      } else place = place.map(([x, y], i) => [x + (corners[i][0] - x) * 0.25, y + (corners[i][1] - y) * 0.25]);
      seen = now;
      return now - since >= STABILITY_MS;
    },
  };
}

export function flatten(source, corners) {
  const [a, b, c, d] = corners.map(([x, y]) => [x * (source.width - 1), y * (source.height - 1)]);
  const width = Math.max(2, Math.round(Math.max(distance(a, b), distance(c, d))));
  const height = Math.max(2, Math.round(Math.max(distance(a, d), distance(b, c))));
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  const pixels = source.getContext("2d").getImageData(0, 0, source.width, source.height).data;
  const result = context.createImageData(width, height);
  const dx = [b[0] - c[0], d[0] - c[0], a[0] - b[0] + c[0] - d[0]];
  const dy = [b[1] - c[1], d[1] - c[1], a[1] - b[1] + c[1] - d[1]];
  const det = dx[0] * dy[1] - dx[1] * dy[0];
  const g = (dx[2] * dy[1] - dx[1] * dy[2]) / det;
  const h = (dx[0] * dy[2] - dx[2] * dy[0]) / det;
  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const w = 1 + g * u + h * v;
      const sx = Math.min(source.width - 1, Math.max(0, (a[0] + ((1 + g) * b[0] - a[0]) * u + ((1 + h) * d[0] - a[0]) * v) / w));
      const sy = Math.min(source.height - 1, Math.max(0, (a[1] + ((1 + g) * b[1] - a[1]) * u + ((1 + h) * d[1] - a[1]) * v) / w));
      // Blended from the four nearest pixels, so the letters of a tilted page stay smooth.
      const left = sx | 0, top = sy | 0, fx = sx - left, fy = sy - top;
      const from = (top * source.width + left) * 4;
      const right = left + 1 < source.width ? 4 : 0, below = top + 1 < source.height ? source.width * 4 : 0;
      const to = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const p = from + channel;
        const upper = pixels[p] + (pixels[p + right] - pixels[p]) * fx;
        const lower = pixels[p + below] + (pixels[p + below + right] - pixels[p + below]) * fx;
        result.data[to + channel] = upper + (lower - upper) * fy;
      }
      result.data[to + 3] = 255;
    }
  }
  context.putImageData(result, 0, 0);
  return output;
}
