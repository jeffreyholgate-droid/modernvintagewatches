// A source-specific estimate of illumination on a single, matte surface.
// The product mask stays separate. Changing the mask opacity would also
// change partially covered watch pixels and would not model illumination.
const linear = Float64Array.from({ length: 256 }, (_, byte) => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sorted = values => [...values].sort((a, b) => a - b);
const q = (ordered, f) => ordered[Math.round((ordered.length - 1) * f)];

function sampleBackdrop(rgb, keep, width, height) {
  const cells = [], regions = 16, samples = 10;
  const guardX = Math.max(1, Math.round(width / 130));
  const guardY = Math.max(1, Math.round(height / 130));
  let clipped = 0, count = 0;
  for (let row = 0; row < regions; row++) {
    for (let col = 0; col < regions; col++) {
      const values = [];
      let sumX = 0, sumY = 0;
      for (let iy = 0; iy < samples; iy++) {
        const y = Math.floor((row + (iy + 0.5) / samples) * height / regions);
        for (let ix = 0; ix < samples; ix++) {
          const x = Math.floor((col + (ix + 0.5) / samples) * width / regions);
          const j = y * width + x;
          if (keep[j] || keep[y * width + Math.max(0, x - guardX)] ||
              keep[y * width + Math.min(width - 1, x + guardX)] ||
              keep[Math.max(0, y - guardY) * width + x] ||
              keep[Math.min(height - 1, y + guardY) * width + x]) continue;
          const [r, g, b] = [rgb[3 * j], rgb[3 * j + 1], rgb[3 * j + 2]];
          const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
          // Saturated props and deep black wells cannot anchor paper exposure.
          if (hi < 18 || (hi - lo) > hi * 0.32) continue;
          const lum = 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
          values.push(Math.log2(lum));
          if (lo >= 253) clipped++;
          count++;
          sumX += x;
          sumY += y;
        }
      }
      if (values.length < samples * samples * 0.30) continue;
      const cx = 2 * sumX / values.length / (width - 1) - 1;
      const cy = 2 * sumY / values.length / (height - 1) - 1;
      cells.push({
        x: cx, y: cy, basis: [1, cx, cy, cx * cy, cx * cx, cy * cy],
        // The median resists both thin highlights and narrow contact shadows.
        ev: q(sorted(values), 0.5),
      });
    }
  }
  return { cells, coverage: count / (regions * samples) ** 2,
    clippedFraction: count ? clipped / count : 0 };
}

// Weighted least squares for a six-term quadratic. Pivoting and a very small
// penalty on nonconstant terms keep nearly rank-deficient views stable.
function fit(cells, weights) {
  const n = 6;
  const matrix = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let k = 0; k < cells.length; k++) {
    const { basis, ev } = cells[k];
    for (let i = 0; i < n; i++) {
      const wi = weights[k] * basis[i];
      for (let j = 0; j < n; j++) matrix[i][j] += wi * basis[j];
      matrix[i][n] += wi * ev;
    }
  }
  for (let i = 1; i < n; i++) matrix[i][i] += 0.00001;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(matrix[r][i]) > Math.abs(matrix[p][i])) p = r;
    [matrix[i], matrix[p]] = [matrix[p], matrix[i]];
    const pivot = matrix[i][i];
    if (Math.abs(pivot) < 1e-10) return null;
    for (let j = i; j <= n; j++) matrix[i][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = matrix[r][i];
      for (let j = i; j <= n; j++) matrix[r][j] -= factor * matrix[i][j];
    }
  }
  return matrix.map(row => row[n]);
}

function estimateSourceLight(rgb, keep, width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2 ||
      rgb.length !== 3 * width * height || keep.length !== width * height) {
    throw Error('RGB and protection mask must share the source dimensions');
  }
  const { cells, coverage, clippedFraction } = sampleBackdrop(rgb, keep, width, height);
  const exposures = sorted(cells.map(c => c.ev));
  const anchorEV = exposures.length ? q(exposures, 0.5) : -1;
  const diagnostics = { status: 'insufficient', sampleCells: cells.length, coverage, clippedFraction,
    rangeEV: 0, residualEV: 0 };
  const flat = { at: () => 1, anchor: 2 ** anchorEV, diagnostics };
  if (cells.length < 32 || coverage < 0.13) return flat;
  const xx = sorted(cells.map(c => c.x)), yy = sorted(cells.map(c => c.y));
  if (q(xx, 0.95) - q(xx, 0.05) < 0.52 || q(yy, 0.95) - q(yy, 0.05) < 0.52) return flat;
  let weights = cells.map(() => 1), coef, residuals;
  for (let pass = 0; pass < 6; pass++) {
    coef = fit(cells, weights);
    if (!coef) return flat;
    residuals = cells.map(c => c.ev - c.basis.reduce((v, a, i) => v + a * coef[i], 0));
    const median = q(sorted(residuals), 0.5);
    const sigma = Math.max(0.012, 1.4826 * q(sorted(residuals.map(v => Math.abs(v - median))), 0.5));
    // Refit with Tukey weights. A small floor on sigma preserves ordinary
    // quantisation on otherwise uniform backdrops while rejecting local props.
    weights = residuals.map(v => {
      const u = (v - median) / (4.685 * sigma);
      return Math.abs(u) < 1 ? (1 - u * u) ** 2 : 0;
    });
  }
  const inliers = cells.filter((_, i) => weights[i] > 0.25);
  if (inliers.length < 25) return flat;
  const [c, ax, ay, axy, axx, ayy] = coef;
  const value = (x, y) => c + ax * x + ay * y + axy * x * y + axx * x * x + ayy * y * y;
  const predictions = sorted(inliers.map(t => value(t.x, t.y)));
  const mid = q(predictions, 0.5);
  diagnostics.rangeEV = q(predictions, 0.95) - q(predictions, 0.05);
  diagnostics.residualEV = q(sorted(residuals.map(Math.abs)), 0.5);
  diagnostics.status = diagnostics.rangeEV < 0.025 ? 'flat' : 'measured';
  if (diagnostics.status === 'flat') return { ...flat, anchor: 2 ** mid };
  const xs = sorted(inliers.map(t => t.x)), ys = sorted(inliers.map(t => t.y));
  const minX = Math.max(-1, xs[0] - 1/16), maxX = Math.min(1, xs.at(-1) + 1/16);
  const minY = Math.max(-1, ys[0] - 1/16), maxY = Math.min(1, ys.at(-1) + 1/16);
  const low = q(predictions, 0.01) - 0.06, high = q(predictions, 0.99) + 0.06;
  return {
    anchor: 2 ** mid, diagnostics,
    at(x, y) {
      const nx = clamp(2 * x / (width - 1) - 1, minX, maxX);
      const ny = clamp(2 * y / (height - 1) - 1, minY, maxY);
      return 2 ** (clamp(value(nx, ny), low, high) - mid);
    },
  };
}

module.exports = { estimateSourceLight };
