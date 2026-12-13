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

/** The key is above and left. Move the softer cast farther than the
 * short contact shadow. Never darken or tint the actual source watch. */
export async function leatherBackdrop(frame: Layers) {
  const { width, height, blendAlpha } = frame;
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
    shadow(0.003, 0.0016, 0.003),
    shadow(0.012, 0.008, 0.016),
    shadow(0.036, 0.018, 0.035),
    sharp(blendAlpha, { raw: { width, height, channels: 1 } })
      .blur(width * 0.0008)
      .greyscale()
      .raw()
      .toBuffer(),
  ]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (blendAlpha[i] === 255) continue;
      const light =
        (1 - 0.46 * contact(x, y)) *
        (1 - 0.34 * near(x, y)) *
        (1 - 0.25 * far(x, y));
      for (let c = 0; c < 3; c++)
        pixels[4 * i + c] = Math.round(pixels[4 * i + c] * light);
    }
  }
  return { pixels, guide, whitePaper: clippedPaper(frame) };
}
