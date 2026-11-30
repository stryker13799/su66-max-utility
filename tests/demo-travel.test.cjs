const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

test("holding in a dead zone does not repeat or release the demo key", async () => {
  const window = {addEventListener() {}, removeEventListener() {}};
  runInNewContext(readFileSync(join(__dirname, "../ui/scripts/demo.js"), "utf8"), {window, performance});
  const demo = window.su66Demo;
  demo.start();
  const id = "2-2"; // W, 0.40 mm first actuation and 0.15 mm Rapid Trigger
  const {value: original} = await demo.request("read", {row: 2, col: 2});
  await demo.request("save_selection", {originals: {[id]: original}, changes: {top: 800, bottom: 800}});
  for (const [depth, pressed] of [[590, false], [590, false], [810, true], [3550, true],
    [3310, true], [2610, true], [2590, false], [2750, true], [590, false], [590, false]]) {
    demo.setPress(id, depth);
    const {value} = await demo.request("telemetry", {row: 2, col: 2, scan: true});
    assert.equal(value.depth, depth);
    assert.equal(value.pressed, pressed, "At " + depth + " microns");
  }
  demo.stop();
});
