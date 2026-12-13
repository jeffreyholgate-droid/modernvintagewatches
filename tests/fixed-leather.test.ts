import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import studio from "../api/studio.js";
import { loadSource, pngUrl, digest } from "../api/_lib/studio/images.js";
import {
  espressoFrame,
  espressoLayers,
  blendFixedEdge,
} from "../api/_lib/studio/espresso.js";
import { photographWatch } from "../api/_lib/studio/photograph.js";

test("fixed leather uses a private plate with no external calls and returns an exact protected product", async (t) => {
  const originalKey = process.env.MVW_STUDIO_SERVICE_KEY;
  process.env.MVW_STUDIO_SERVICE_KEY = "fixed-backdrop-operator-key-test-only";
  t.after(() => {
    if (originalKey === undefined) delete process.env.MVW_STUDIO_SERVICE_KEY;
    else process.env.MVW_STUDIO_SERVICE_KEY = originalKey;
  });
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw Error("no provider expected");
  });
  const fixture = async (mask: boolean) =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900">
    <rect width="800" height="900" fill="${mask ? "black" : "white"}"/>
    <g fill="${mask ? "white" : "#a8b6c4"}">
      <rect x="308" width="184" height="900"/>
      <circle cx="400" cy="450" r="212"/>
    </g>
    ${mask ? "" : '<path d="M295 460 L434 347" stroke="#151515" stroke-width="2"/>'}
    </svg>`,
      ),
    )
      .png()
      .toBuffer();
  const [photo, mask] = await Promise.all([fixture(false), fixture(true)]);
  const source = await loadSource({ dataUrl: pngUrl(photo) });
  const frame = await espressoFrame(source, mask, undefined, 0, true);
  assert.ok(frame.top > 0 && frame.top + frame.height < 900);
  const input = {
    action: "photograph",
    stylePreset: "espresso-leather",
    backgroundMode: "fixed-leather",
    source: { dataUrl: pngUrl(photo) },
    maskDataUrl: pngUrl(mask),
    sourceSha256: source.sha256,
    responseFormat: "png",
    reviewedCrop: { left: 200, top: 200, width: 400, height: 500 },
  };
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    body: Buffer.alloc(0) as Buffer,
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    end(bytes: Buffer) {
      this.body = bytes;
    },
  };
  await studio(
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + process.env.MVW_STUDIO_SERVICE_KEY,
      },
      body: input,
    },
    res,
  );
  assert.equal(res.statusCode, 200);
  const manifest = JSON.parse(decodeURIComponent(headers["X-Studio-Manifest"]));
  assert.equal(manifest.model, "mvw-leather-v2");
  assert.equal(manifest.reviewRequired, true);
  assert.equal(manifest.backgroundGenerated, false);
  assert.equal(manifest.productGenerated, false);
  assert.equal(manifest.outputSha256, digest(res.body));
  assert.equal(
    manifest.sourceScale,
    1600 / frame.width,
    "client cannot override reviewed crop",
  );
  assert.equal(manifest.protectedRgbVerified, true);
  const ref = await espressoLayers(frame, manifest.width);
  const pixels = await sharp(res.body).ensureAlpha().raw().toBuffer();
  let errors = 0;
  for (let i = 0; i < ref.protectedPixels.length; i++) {
    if (!ref.protectedPixels[i]) continue;
    if (pixels.readUInt32BE(i * 4) !== ref.sourceRGBA.readUInt32BE(i * 4))
      errors++;
  }
  assert.equal(errors, 0);
  assert.ok(pixels[0] < 100 && pixels[0] > pixels[2]);
  const square = await espressoFrame(source, mask, undefined, 0, true, true);
  assert.equal(square.width, square.height);
  assert.ok(square.top > 0 && square.top + square.height < source.height);
  assert.ok(424 / square.width > 0.68 && 424 / square.width < 0.72);
  const result = await photographWatch(source, mask, {
    stylePreset: "espresso-leather", backgroundMode: "fixed-leather", square: true,
  });
  assert.equal(result.manifest.width, result.manifest.height);
  assert.equal(result.manifest.protectedRgbVerified, true);
  assert.equal(result.manifest.model, "mvw-leather-v2");
  await assert.rejects(photographWatch(source, mask, {stylePreset:"espresso-leather",square:true}),
    /INVALID_PHOTOGRAPH_STYLE/);
  await assert.rejects(
    photographWatch(source, mask, {
      stylePreset: "oak-study",
      backgroundMode: "fixed-leather",
    }),
    /INVALID_PHOTOGRAPH_STYLE/,
  );
  await assert.rejects(
    photographWatch(source, mask, {
      stylePreset: "espresso-leather",
      backgroundMode: "typo" as any,
    }),
    /INVALID_PHOTOGRAPH_STYLE/,
  );
  assert.equal(network.mock.callCount(), 0);
});

test("bright paper beside dark straps does not leave a light rim or a crushed black line", () => {
  const matte = Buffer.from([255, 255, 255, 128, 0, 0, 0]);
  const plate = Buffer.alloc(7 * 4, Buffer.from([54, 29, 19, 255]));
  const source = Buffer.alloc(7 * 4, Buffer.from([42, 42, 42, 255]));
  source.set([148, 148, 148, 255], 12);
  source.fill(255, 16);
  assert.equal(blendFixedEdge(source, plate, matte, 7, 3, matte, true), true);
  for (const value of plate.subarray(12, 15))
    assert.ok(value >= 28 && value <= 54);
});
