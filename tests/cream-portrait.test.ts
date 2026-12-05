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
      assert.equal(report.protectedInCrop, 30 * 80);
      const output = await sharp(hero).removeAlpha().raw().toBuffer();
      const red = (x: number, y: number) => output[3 * (y * width + x)];
      assert.deepEqual([...output.subarray(3 * (80 * width + 82), 3 * (80 * width + 82) + 3)], [42, 129, 73]);
      if (direction) {
        assert.equal(report.lighting.status, 'measured');
        assert.ok(direction * (red(140, 40) - red(20, 40)) > 12);
        assert.ok(red(99, 100) + 14 < red(110, 100));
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
