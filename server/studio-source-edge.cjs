// The guide locates the silhouette and its outward normal. All colours come
// from the original photograph in linear light.
const clamp01 = value => Math.min(1, Math.max(0, value));

function sourceEdges(rgb, keep, guide, width, height, radius, linear) {
  const maxSteps = Math.ceil(radius * 3) + 5;

  // Sample a single continuous strip so an adjacent bracelet link cannot
  // contribute a reference colour from across a gap.
  function reference(x, y, nx, ny, wantPaper) {
    const result = [0, 0, 0];
    const minimumRun = wantPaper ? Math.ceil(radius) + 1 : 2;
    let count = 0;
    let run = 0;
    for (let step = 1; step <= maxSteps; step++) {
      const sx = Math.round(x + step * nx), sy = Math.round(y + step * ny);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) break;
      const i = sy * width + sx;
      const eligible = wantPaper ? keep[i] === 0 : keep[i] >= 250;
      if (!eligible) {
        if (run) break;
        continue;
      }
      if (++run < minimumRun) continue;
      for (let c = 0; c < 3; c++) result[c] += linear[rgb[3 * i + c]];
      if (++count === 3) break;
    }
    return count ? result.map(value => value / count) : null;
  }

  return function edgeAt(x, y) {
    const i = y * width + x;
    if (keep[i] === 255 || guide[i] === 0) return null;
    const dx = guide[y * width + Math.max(0, x - 1)] - guide[y * width + Math.min(width - 1, x + 1)];
    const dy = guide[Math.max(0, y - 1) * width + x] - guide[Math.min(height - 1, y + 1) * width + x];
    const length = Math.hypot(dx, dy);
    if (!length) return null;
    const nx = dx / length, ny = dy / length;
    const bg = reference(x, y, nx, ny, true);
    const fg = reference(x, y, -nx, -ny, false);
    if (!bg || !fg) return null;

    const color = [linear[rgb[3 * i]], linear[rgb[3 * i + 1]], linear[rgb[3 * i + 2]]];
    let dot = 0, spread = 0;
    for (let c = 0; c < 3; c++) {
      const diff = fg[c] - bg[c];
      dot += (color[c] - bg[c]) * diff;
      spread += diff * diff;
    }

    const prior = keep[i] / 255;
    let alpha = prior;
    if (spread > 1e-6) {
      const inferred = clamp01(dot / spread);
      let residual = 0;
      for (let c = 0; c < 3; c++) {
        residual += (color[c] - (bg[c] + inferred * (fg[c] - bg[c]))) ** 2;
      }
      // Trust the reviewed matte when both materials are similar or a
      // changing reflection makes the two-colour estimate unreliable.
      const confidence = spread / (spread + .003) * spread / (spread + 12 * residual);
      alpha = prior + confidence * (inferred - prior);
    }
    return { alpha, bg, weight: prior ? 1 : clamp01(guide[i] / 22) };
  };
}

module.exports = { sourceEdges };
