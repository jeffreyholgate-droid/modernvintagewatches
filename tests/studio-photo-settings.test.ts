import test from "node:test";
import assert from "node:assert/strict";
import { matchesPhotographSettings } from "../lib/virtual-studio.js";

test("saved Oak sessions work without style metadata and cannot become espresso approvals", () => {
  const legacy = { width: 1200, height: 1200 };
  assert.equal(matchesPhotographSettings(legacy, "oak-study", 0), true);
  assert.equal(matchesPhotographSettings(legacy, "espresso-leather", 0), false);
});

test("an espresso proof must match the chosen orientation and supported portrait master dimensions", () => {
  for (const width of [1600, 1280, 1024]) {
    const manifest = { stylePreset: "espresso-leather", width, height: width * 5 / 4, quarterTurns: 3 };
    assert.equal(matchesPhotographSettings(manifest, "espresso-leather", 3), true);
    assert.equal(matchesPhotographSettings(manifest, "espresso-leather", 1), false);
    assert.equal(matchesPhotographSettings(manifest, "oak-study", 3), false);
    assert.equal(matchesPhotographSettings({ ...manifest, height: width }, "espresso-leather", 3), false);
    const square = { ...manifest, model: "mvw-leather-v2", height: width };
    assert.equal(matchesPhotographSettings(square, "espresso-leather", 3), true);
    assert.equal(matchesPhotographSettings(square, "espresso-leather", 0), false);
    assert.equal(matchesPhotographSettings({ ...square, model: "mvw-leather-v1" }, "espresso-leather", 3), false);
  }
});
