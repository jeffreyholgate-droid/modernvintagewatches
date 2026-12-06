import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const requireFromRoot = createRequire(path.join(process.cwd(), 'package.json'));
const render = requireFromRoot('./scripts/cream-portrait.cjs');
const width = 160, height = 200;
const toLinear = (byte: number) => ((byte / 255 + .055) / 1.055) ** 2.4;
const toByte = (light: number) => Math.round(255 * (1.055 * light ** (1 / 2.4) - .055));

test('cream proofs follow opposing source gradients, keep real contact and preserve the watch', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mvw-cream-'));
  try {
    const keep = Buffer.alloc(width * height);
    for (let y = 60; y < 140; y++)
      for (let x = 65; x < 95; x++) keep[y * width + x] = 255;
    const mask = path.join(dir, 'keep.png');
    await sharp(keep, { raw: { width, height, channels: 1 } }).png().toFile(mask);
    for (const direction of [-1, 0, 1]) {
      const rgb = Buffer.alloc(keep.length * 3);
      for (let j = 0; j < keep.length; j++) {
        const x = j % width, y = Math.floor(j / width);
        let value = direction === 0 ? 255 : Math.round(166 + direction * (x - 80) * .45);
        if (direction && x >= 95 && x < 104 && y > 70 && y < 130) value -= 42;
        rgb.fill(value, 3 * j, 3 * j + 3);
        if (keep[j]) rgb.set([42, 129, 73], 3 * j);
      }
      const source = path.join(dir, 'original.png'), hero = path.join(dir, 'proof.png');
      await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toFile(source);
      const report = await render({ source, mask, hero });
      assert.equal(report.changedCore, 0);
      assert.equal(report.gradientContrast, 1.44);
      assert.equal(report.protectedInCrop, 30 * 80);
      const output = await sharp(hero).removeAlpha().raw().toBuffer();
      const red = (x: number, y: number) => output[3 * (y * width + x)];
      assert.deepEqual([...output.subarray(3 * (80 * width + 82), 3 * (80 * width + 82) + 3)], [42, 129, 73]);
      if (direction) {
        assert.equal(report.lighting.status, 'measured');
        assert.ok(direction * (red(140, 40) - red(20, 40)) > 12);
        assert.ok(red(99, 100) + 14 < red(110, 100));
        // These two samples are on the shaded side, clear of the highlight limit.
        const xs = direction === 1 ? [16, 48] : [144, 112];
        const stops = (a: number, b: number) => Math.log2(toLinear(b) / toLinear(a));
        const sampled = xs.map(x => rgb[3 * (40 * width + x)]);
        const creamStops = stops(red(xs[0], 40), red(xs[1], 40));
        assert.ok(Math.abs(creamStops - 1.44 * stops(sampled[0], sampled[1])) < .045);
      } else {
        assert.equal(report.lighting.status, 'flat');
        assert.equal(red(5, 5), red(145, 185));
        assert.equal(red(99, 100), red(120, 100));
      }
    }
    await sharp(Buffer.alloc(keep.length, 255), { raw: { width, height, channels: 1 } }).png().toFile(mask);
    await assert.rejects(render({ source: path.join(dir,'original.png'), mask, hero: path.join(dir,'unusable.png') }),
      /too little exposed background/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a soft photographed edge retains partial coverage beside a crisp protected edge', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mvw-cream-edge-'));
  try {
    const keep = Buffer.alloc(width * height);
    const rgb = Buffer.alloc(keep.length * 3, 180);
    const product = 39;
    const coverage = [.72, .34, .09];
    const mix = (paper: number, alpha: number) => toByte(toLinear(product) * alpha + toLinear(paper) * (1 - alpha));
    for (let y = 50; y < 150; y++) {
      for (let x = 60; x < 98; x++) {
        const i = y * width + x;
        if (x < 95) keep[i] = 255;
        rgb.fill(x < 95 ? product : mix(180, coverage[x - 95]), 3 * i, 3 * i + 3);
      }
    }
    const source = path.join(dir, 'source.png'), mask = path.join(dir, 'mask.png'), hero = path.join(dir, 'proof.png');
    await Promise.all([
      sharp(rgb, { raw: { width, height, channels: 3 } }).png().toFile(source),
      sharp(keep, { raw: { width, height, channels: 1 } }).png().toFile(mask),
    ]);
    const report = await render({ source, mask, hero });
    const output = await sharp(hero).raw().toBuffer();
    const red = (x: number) => output[3 * (100 * width + x)];
    assert.equal(report.changedCore, 0);
    assert.ok(report.edgeSamples > 0);
    assert.equal(red(60), product);
    assert.equal(red(59), 237);
    for (const [i, alpha] of coverage.entries()) {
      assert.ok(Math.abs(red(95 + i) - mix(237, alpha)) < 11, `coverage ${alpha}, got ${red(95 + i)}, expected ${mix(237, alpha)}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
