import sharp from "sharp";
import type { LoadedSource } from "./images.js";

export const espressoPrompt = `Image A, the first input, is the actual pre-owned watch for sale. Its position, upright orientation, proportions, camera angle and crop are already fixed for this portrait. Protect every detail of this watch, including all lettering, date, hands, markers, patina, wear, scratches, bracelet construction, plating, dial texture, reflections and finish. Preserve its photographed colour and sharpness. Never draw additional metal, links or strap outside its recorded silhouette.
Image B, the second input, is the permanent style reference for Modern Vintage Watches. Use only its background atmosphere and materials. Never import its watch, sideways orientation, typography, watermark, or other branding.
Edit the transparent mask region to create a seamless espresso-brown luxury studio with fine-grained natural chocolate leather under the watch. A soft front-left key light and gentle fill illuminate the surroundings in harmony with Image A. Let the leather fall softly toward near-black at the upper edges with a restrained vignette. Preserve believable contact and gradual shadow falloff at the actual support points. Use deep shadows #100906, background #26150D, leather #422616, and local warm highlights #67452D. Keep silver neutral and the dial legible. This is a refined, photorealistic frontal catalogue macro: natural depth of field, restrained texture, no horizon, no props, boxes, wood, artificial reflections, duplicate watch, added text or logos. Product accuracy overrides every style direction.`;

export const espressoWorkingWidth = 1216;
export type EspressoFrame = {
  source: Buffer;
  mask: Buffer;
  contact?: Buffer;
  sourceWidth: number;
  sourceHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
  quarterTurns: number;
};

export async function espressoFrame(
  source: LoadedSource,
  mask: Buffer,
  contactMask: Buffer | undefined,
  turns = 0,
  fixed = false,
  square = false,
): Promise<EspressoFrame> {
  if (!Number.isInteger(turns) || turns < 0 || turns > 3)
    throw Error("INVALID_PHOTOGRAPH_ORIENTATION");
  const rotateMask = async (buf: Buffer) => {
    const meta = await sharp(buf, { limitInputPixels: 24_000_000 }).metadata();
    if (
      meta.format !== "png" ||
      (meta.pages ?? 1) !== 1 ||
      meta.width !== source.width ||
      meta.height !== source.height
    )
      throw Error("INVALID_MASK");
    return sharp(buf)
      .removeAlpha()
      .rotate(turns * 90)
      .greyscale()
      .png()
      .toBuffer();
  };
  const [photo, matte, contact] = await Promise.all([
    sharp(source.normalized)
      .rotate(turns * 90)
      .ensureAlpha()
      .png()
      .toBuffer(),
    rotateMask(mask),
    contactMask ? rotateMask(contactMask) : undefined,
  ]);
  const { data, info } = await sharp(matte)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = info.width,
    top = info.height,
    right = -1,
    bottom = -1,
    covered = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] <= 24) continue;
    const x = i % info.width,
      y = Math.floor(i / info.width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    if (data[i] > 127) covered++;
  }
  if (covered < data.length * 0.002 || covered > data.length * 0.985)
    throw Error("MASK_NEEDS_REVIEW");
  const subjectWidth = right - left + 1,
    subjectHeight = bottom - top + 1;
  if (
    Math.max(subjectWidth, subjectHeight) < (fixed ? 500 : 600) ||
    Math.min(subjectWidth, subjectHeight) < 350
  )
    throw Error("SOURCE_TOO_SMALL_FOR_HERO");
  // A broad crown or a wide bracelet stays inside the frame even when width limits the 83% height target.
  const rows = square ? 4 : 5;
  let unit = Math.ceil(
    Math.max(
      subjectHeight / (rows * 0.83),
      subjectWidth / (4 * (square ? 0.7 : fixed ? 0.76 : 0.94)),
    ),
  );
  let centreY = (top + bottom + 1) / 2;
  // Long, open bracelets otherwise produce tiny dials beside a rolled watch.
  // Find a wide central case with narrower links above and below it. Trim
  // only if the whole band of wide rows, plus a safety margin, fits.
  if (fixed && square && subjectHeight > subjectWidth * 1.55) {
    let firstWide = bottom,
      lastWide = top;
    for (let y = top; y <= bottom; y++) {
      let rowLeft = left,
        rowRight = right;
      while (rowLeft < rowRight && data[y * info.width + rowLeft] <= 127)
        rowLeft++;
      while (rowRight > rowLeft && data[y * info.width + rowRight] <= 127)
        rowRight--;
      if (rowRight - rowLeft + 1 < subjectWidth * 0.66) continue;
      firstWide = Math.min(firstWide, y);
      lastWide = Math.max(lastWide, y);
    }
    const half = Math.ceil(subjectWidth / 2.8) * 2;
    const mid = (firstWide + lastWide + 1) / 2;
    if (
      lastWide > firstWide &&
      lastWide - firstWide < half * 1.84 &&
      mid - half > top + 3 &&
      mid + half < bottom - 3
    ) {
      centreY = mid;
      unit = half / 2;
    }
  }
  // Where the source cuts off the bracelet it must exit the frame. Extending
  // the leather past the crop would leave a straight edge suspended in air.
  if (fixed) {
    if (left < 2 || right >= info.width - 2) throw Error("MASK_NEEDS_REVIEW");
    if (top < 2 || bottom >= info.height - 2) {
      unit = Math.min(unit, Math.floor((subjectHeight - 4) / rows));
      if (subjectWidth > unit * 4 * 0.96) throw Error("MASK_NEEDS_REVIEW");
    }
  }
  return {
    source: photo,
    mask: matte,
    contact,
    sourceWidth: info.width,
    sourceHeight: info.height,
    width: unit * 4,
    height: unit * rows,
    left: Math.round((left + right + 1 - unit * 4) / 2),
    top: Math.round(centreY - (unit * rows) / 2),
    quarterTurns: turns,
  };
}

/** Crop only source pixels intersecting the frame, then resize at bounded output dimensions.
 * Product, matte and optional contact patch share the exact same source-to-portrait transform. */
export async function espressoLayers(frame: EspressoFrame, width: number) {
  const height = frame.height === frame.width ? width : (width * 5) / 4;
  const left = Math.max(frame.left, 0),
    top = Math.max(frame.top, 0);
  const right = Math.min(frame.left + frame.width, frame.sourceWidth);
  const bottom = Math.min(frame.top + frame.height, frame.sourceHeight);
  const project = (v: number) => Math.round((v * width) / frame.width);
  const x = project(left - frame.left),
    y = project(top - frame.top);
  const layerWidth = project(right - frame.left) - x,
    layerHeight = project(bottom - frame.top) - y;
  async function layer(image: Buffer, isMask: boolean) {
    const resized = sharp(image)
      .extract({ left, top, width: right - left, height: bottom - top })
      .resize(layerWidth, layerHeight, {
        fit: "fill",
        kernel: isMask ? "cubic" : "lanczos3",
      });
    const input = await (
      isMask ? resized.greyscale() : resized.toColourspace("srgb").ensureAlpha()
    )
      .raw()
      .toBuffer();
    const channels = isMask ? 1 : 4;
    const pixels = Buffer.alloc(
      width * height * channels,
      isMask ? 0 : Buffer.from([38, 21, 13, 255]),
    );
    for (let row = 0; row < layerHeight; row++) {
      const start = row * layerWidth * channels;
      input.copy(
        pixels,
        ((row + y) * width + x) * channels,
        start,
        start + layerWidth * channels,
      );
    }
    return pixels;
  }
  const [rgba, watch, contact] = await Promise.all([
    layer(frame.source, false),
    layer(frame.mask, true),
    frame.contact ? layer(frame.contact, true) : undefined,
  ]);
  const protectedPixels = Buffer.alloc(width * height);
  let count = 0;
  let product = 0;
  let protectedProduct = 0;
  for (let i = 0; i < watch.length; i++) {
    if (watch[i] > 127) product++;
    if (watch[i] >= 250) protectedProduct++;
    const alpha = Math.max(watch[i], contact?.[i] ?? 0);
    if (alpha && rgba[4 * i + 3] !== 255)
      throw Error("PHOTOGRAPH_REQUIRES_OPAQUE_SOURCE");
    if (alpha >= 250) {
      protectedPixels[i] = 255;
      count++;
    }
    watch[i] = alpha >= 250 ? 255 : alpha;
  }
  if (!protectedProduct || protectedProduct < product * 0.5)
    throw Error("MASK_NEEDS_REVIEW");
  return {
    sourceRGBA: rgba,
    blendAlpha: watch,
    protectedPixels,
    protectedPixelCount: count,
    width,
    height,
  };
}

const linear = Float64Array.from({ length: 256 }, (_, index) => {
  const value = index / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});
const encode = (v: number) =>
  Math.max(
    0,
    Math.min(
      255,
      Math.round(
        255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055),
      ),
    ),
  );

/** Partial pixels contain both product and old background. Estimate both sides
 * along the local edge normal. Regularise the unmix against the nearest real
 * metal/strap as coverage falls: blindly subtracting paper amplifies JPEG noise
 * and can create a coloured fringe or a black outline. Never change the core. */
export function blendFixedEdge(
  source: Buffer,
  plate: Buffer,
  matte: Buffer,
  width: number,
  i: number,
  guide: Buffer,
  whitePaper: boolean,
) {
  const x = i % width,
    y = Math.floor(i / width),
    height = matte.length / width;
  const dx =
    guide[y * width + Math.min(width - 1, x + 2)] -
    guide[y * width + Math.max(0, x - 2)];
  const dy =
    guide[Math.min(height - 1, y + 2) * width + x] -
    guide[Math.max(0, y - 2) * width + x];
  const norm = Math.hypot(dx, dy);
  if (!norm) return false;
  let inside = -1,
    outside = -1;
  for (const sign of [1, -1]) {
    if (sign < 0 && whitePaper) break;
    for (let k = 1; k <= 16; k++) {
      const sx = Math.round(x + (sign * k * dx) / norm),
        sy = Math.round(y + (sign * k * dy) / norm);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) break;
      const j = sy * width + sx;
      if (sign > 0 && matte[j] === 255) {
        inside = j;
        break;
      }
      if (sign < 0 && !matte[j]) {
        outside = j;
        break;
      }
    }
  }
  if (inside === -1) return false;
  const a = matte[i] / 255;
  const coverage = (0.28 * matte[i] + 0.72 * guide[i]) / 255;
  const ridge = 0.08 + 0.32 * (1 - a);
  // Use one confidence for RGB. Rejecting channels independently produces
  // isolated green or purple specks along shiny links and dark straps.
  let trust = outside === -1 && !whitePaper ? 0 : 1;
  const delta = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p = 4 * i + c;
    const prior = linear[source[4 * inside + c]];
    const background = whitePaper
      ? 1
      : outside === -1
        ? prior
        : linear[source[4 * outside + c]];
    const measured = linear[source[p]] - (1 - a) * background;
    const estimate = (a * measured + ridge * prior) / (a * a + ridge);
    delta[c] = estimate - prior;
    if (estimate < 0 || estimate > 1) trust = 0;
    else trust = Math.min(trust, Math.max(0, 1 - Math.abs(delta[c]) * 3));
  }
  for (let c = 0; c < 3; c++) {
    const p = 4 * i + c;
    const foreground = linear[source[4 * inside + c]] + delta[c] * trust;
    plate[p] = encode(
      coverage * foreground + (1 - coverage) * linear[plate[p]],
    );
  }
  return true;
}

/** Remove the contribution of the seller's surface in a partially covered edge
 * pixel. Sample the new leather outside the silhouette to avoid blending a
 * generated watch edge back into the original one. */
export function restoreLeatherEdge(
  source: Buffer,
  environment: Buffer,
  matte: Buffer,
  width: number,
  height: number,
  index: number,
) {
  const x = index % width,
    y = Math.floor(index / width);
  const dx =
    matte[y * width + Math.max(0, x - 1)] -
    matte[y * width + Math.min(width - 1, x + 1)];
  const dy =
    matte[Math.max(0, y - 1) * width + x] -
    matte[Math.min(height - 1, y + 1) * width + x];
  const length = Math.hypot(dx, dy);
  if (!length) return false;
  const original = [0, 0, 0],
    replacement = [0, 0, 0];
  let samples = 0;
  for (let step = 2; step <= 9 && samples < 3; step++) {
    const sx = Math.round(x + (step * dx) / length),
      sy = Math.round(y + (step * dy) / length);
    if (sx < 0 || sx >= width || sy < 0 || sy >= height) break;
    const next = sy * width + sx;
    if (matte[next]) {
      if (samples) break;
      continue;
    }
    if (source[next * 4 + 3] !== 255 || environment[next * 4 + 3] !== 255)
      break;
    for (let c = 0; c < 3; c++) {
      original[c] += linear[source[next * 4 + c]];
      replacement[c] += linear[environment[next * 4 + c]];
    }
    samples++;
  }
  if (!samples) return false;
  const alpha = matte[index] / 255,
    paper = (1 - alpha) / samples;
  const rgb = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const foreground = linear[source[index * 4 + c]] - paper * original[c];
    // When local reflections or the chosen mask contradict the optical mixture,
    // keep the ordinary matte composite rather than pulling highlights toward black.
    if (foreground < -0.035 || foreground > alpha + 0.035) return false;
    rgb[c] = encode(
      Math.max(0, Math.min(alpha, foreground)) + paper * replacement[c],
    );
  }
  environment.set(rgb, index * 4);
  return true;
}
