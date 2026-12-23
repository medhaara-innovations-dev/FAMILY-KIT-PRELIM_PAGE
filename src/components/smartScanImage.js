export const STABILITY_MS = 850;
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

export function analyzeFrame({ data, width, height }) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  }
  const edges = new Uint8Array(gray.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (Math.hypot(gray[i + 1] - gray[i - 1], gray[i + width] - gray[i - width]) >= 32) edges[i] = 1;
    }
  }
  const queue = new Int32Array(gray.length);
  let best = null;
  let bestScore = 0;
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
    const corners = hull(points);
    let removedArea = 0;
    while (corners.length > 4) {
      const losses = corners.map((p, i) => cross(corners[(i + corners.length - 1) % corners.length], p, corners[(i + 1) % corners.length]));
      const loss = Math.min(...losses);
      removedArea += loss / 2;
      corners.splice(losses.indexOf(loss), 1);
    }
    if (corners.length !== 4 || !validCorners(corners)) continue;
    const area = (cross(corners[0], corners[1], corners[2]) + cross(corners[0], corners[2], corners[3])) / 2;
    if (area < 0.14 || removedArea > area * 0.045) continue;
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
    if (Math.min(...support) < 0.7 || area <= bestScore) continue;
    bestScore = area;
    const first = corners.reduce((min, p, i) => p[0] + p[1] < corners[min][0] + corners[min][1] ? i : min, 0);
    best = [...corners.slice(first), ...corners.slice(0, first)];
  }
  if (!best) return { corners: null, quality: false };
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
  return { corners: best, quality: light / count > 45 && clipped / count < 0.45 && sharpness / count > 32 };
}

export function stableCorners(previous, current) {
  return previous && current.every((point, index) => distance(point, previous[index]) < 0.018);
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
      const sx = Math.min(source.width - 1, Math.max(0, Math.round((a[0] + ((1 + g) * b[0] - a[0]) * u + ((1 + h) * d[0] - a[0]) * v) / w)));
      const sy = Math.min(source.height - 1, Math.max(0, Math.round((a[1] + ((1 + g) * b[1] - a[1]) * u + ((1 + h) * d[1] - a[1]) * v) / w)));
      const from = (sy * source.width + sx) * 4;
      const to = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) result.data[to + channel] = pixels[from + channel];
      result.data[to + 3] = 255;
    }
  }
  context.putImageData(result, 0, 0);
  return output;
}
