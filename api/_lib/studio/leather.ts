import sharp from "sharp";
import path from "node:path";
import type { espressoLayers } from "./espresso.js";

export type LeatherCrop = {
  left: number;
  top: number;
  width: number;
  height: number;
};
type Layers = Awaited<ReturnType<typeof espressoLayers>>;

// Only treat the original as clipped white if that is what we actually
// measure around the silhouette. White dials and polished bezels are excluded.
function clippedPaper({ width, height, blendAlpha, sourceRGBA }: Layers) {
  let count = 0,
    white = 0;
  const d = Math.max(4, Math.round(width * 0.007));
  for (let y = d; y < height - d; y += 2) {
    for (let x = d; x < width - d; x += 2) {
      const i = y * width + x;
      if (
        blendAlpha[i] ||
        !(
          blendAlpha[i - d] ||
          blendAlpha[i + d] ||
          blendAlpha[i - d * width] ||
          blendAlpha[i + d * width]
        )
      )
        continue;
      count++;
      if (
        Math.min(
          sourceRGBA[i * 4],
          sourceRGBA[i * 4 + 1],
          sourceRGBA[i * 4 + 2],
        ) >= 249
      )
        white++;
    }
  }
  return count > 100 && white > count * 0.89;
}

// A rolled bracelet touches the surface along its lower links. Estimate
// their horizontal span from the last continuous rows, ignoring stray pixels.
// Bracelets that run through the frame cast a different, flatter shadow.
function footOfWatch({ width, height, blendAlpha }: Layers) {
  let foot = -1,
    first = width,
    last = 0;
  for (let y = height - 1; y >= 0; y--) {
    if (foot >= 0 && foot - y > width * 0.026) break;
    let count = 0,
      left = width,
      right = 0;
    for (let x = 0; x < width; x++) {
      if (blendAlpha[y * width + x] < 192) continue;
      left = Math.min(left, x);
      right = x;
      count++;
    }
    if (count < width * 0.035) continue;
    if (foot < 0) foot = y;
    first = Math.min(first, left);
    last = Math.max(last, right);
  }
  if (foot < 0 || foot > height * 0.985) return null;
  return {
    x: (first + last) / (2 * width),
    y: foot / height,
    radius: Math.min(0.35, Math.max(0.15, (0.64 * (last - first)) / width)),
  };
}

/** Broad directional light falls over the grain on the left. Contact and
 * cast shadows stay below the real product. No light is applied to metal. */
export async function leatherBackdrop(frame: Layers) {
  const { width, height, blendAlpha } = frame;
  const foot = footOfWatch(frame);
  const shadow = async (sigma: number, dx: number, dy: number) => {
    const blurred = await sharp(blendAlpha, {
      raw: { width, height, channels: 1 },
    })
      .blur(width * sigma)
      .greyscale()
      .raw()
      .toBuffer();
    const left = Math.round(width * dx),
      top = Math.round(width * dy);
    return (x: number, y: number) =>
      blurred[Math.max(0, y - top) * width + Math.max(0, x - left)] / 255;
  };
  const [pixels, contact, near, far, guide] = await Promise.all([
    sharp(
      path.resolve(process.cwd(), "server/studio-assets/espresso-leather.webp"),
    )
      .resize(width, height)
      .ensureAlpha()
      .raw()
      .toBuffer(),
    shadow(0.003, 0.001, 0.0035),
    shadow(0.019, 0.014, 0.025),
    shadow(0.054, 0.046, 0.057),
    sharp(blendAlpha, { raw: { width, height, channels: 1 } })
      .blur(width * 0.0008)
      .greyscale()
      .raw()
      .toBuffer(),
  ]);
  for (let y = 0; y < height; y++) {
    const v = y / height;
    const support = foot
      ? Math.max(0, Math.min(1, (v - foot.y + 0.33) * 3.1))
      : 1;
    const contactBand = foot
      ? Math.exp(-(((v - foot.y - 0.003) / 0.024) ** 2))
      : 0;
    const castBand = foot
      ? Math.exp(-(((v - foot.y - 0.006) / 0.068) ** 2))
      : 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (blendAlpha[i] === 255) continue;
      const u = x / width;
      const key = Math.exp(
        -3.8 * (u + 0.17 * v - 0.23) ** 2 - 5 * (v - 0.47 + 0.34 * u) ** 2,
      );
      const fill = Math.exp(-4 * (u - 0.58) ** 2 - 8 * (v - 0.61) ** 2);
      const wash = key * 0.82 + 0.34 * fill;
      const base = foot
        ? Math.exp(-(((u - foot.x) / foot.radius) ** 2)) * contactBand
        : 0;
      const spread = foot
        ? Math.exp(-(((u - foot.x - 0.032) / (foot.radius * 1.45)) ** 2)) *
          castBand
        : 0;
      const light =
        (1 - (0.1 + 0.45 * support) * contact(x, y)) *
        (1 - (0.12 + 0.37 * support) * near(x, y)) *
        (1 - (0.17 + 0.28 * support) * far(x, y)) *
        (1 - 0.68 * base) *
        (1 - 0.48 * spread);
      const j = i * 4;
      const lift = 2 + 48 * wash;
      const exposure = 1 + wash * 0.31;
      pixels[j] = Math.min(
        255,
        Math.round((pixels[j] * 0.78 * exposure + lift * 1.2) * light),
      );
      pixels[j + 1] = Math.min(
        255,
        Math.round((pixels[j + 1] * 0.89 * exposure + lift * 1.03) * light),
      );
      pixels[j + 2] = Math.min(
        255,
        Math.round((pixels[j + 2] * 0.98 * exposure + lift * 0.91) * light),
      );
    }
  }
  return { pixels, guide, whitePaper: clippedPaper(frame) };
}
