const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const test = require("node:test");
const {runInNewContext} = require("node:vm");

const parse = runInNewContext(readFileSync(join(__dirname, "../polling.js"), "utf8") + "\nreadPollingTrace");

// Eight milliseconds of host polls to device 17, with one missing microframe,
// NAK replies, another endpoint and control traffic. No keyboard input records.
function trace(little, nanos, extra = []) {
  const records = [];
  for (let i = 0; i <= 64; i++) {
    if (i !== 10) records.push([i * 125, [0x69, 0x91, 0x20]]);
    records.push([i * 125 + 1, [0x5a]], [i * 125 + 2, [0x69, 0x11, 0x20]]);
    if (i % 8 === 0) records.push([i * 125 + 3, [0x69, 0x11, 0x01]]);
  }
  records.push(...extra);
  const bytes = new ArrayBuffer(24 + records.reduce((n, r) => n + 16 + r[1].length, 0));
  const view = new DataView(bytes);
  view.setUint32(0, nanos ? 0xa1b23c4d : 0xa1b2c3d4, little);
  view.setUint16(4, 2, little);
  view.setUint16(6, 4, little);
  view.setUint32(20, 295, little);
  let pos = 24;
  for (const [micros, payload] of records) {
    view.setUint32(pos, 123, little);
    view.setUint32(pos + 4, micros * (nanos ? 1000 : 1), little);
    view.setUint32(pos + 8, payload.length, little);
    view.setUint32(pos + 12, payload.length, little);
    new Uint8Array(bytes, pos + 16, payload.length).set(payload);
    pos += 16 + payload.length;
  }
  return bytes;
}

test("measures elapsed IN tokens independently per endpoint across pcap variants", () => {
  for (const little of [true, false]) for (const nanos of [true, false]) {
    const results = parse(trace(little, nanos));
    assert.equal(results.length, 2);
    assert.equal(results[0].address, 17);
    assert.equal(results[0].endpoint, 1);
    assert.equal(results[0].count, 64);
    assert.equal(results[0].hz, 7875);
    assert.equal(results[1].hz, 1000);
  }
});

test("rejects a reused device address after a reconnect", () => {
  const setup = [0x2d, 0, 0];
  const setAddress = [0xc3, 0, 5, 17, 0, 0, 0, 0, 0, 0, 0];
  assert.throws(() => parse(trace(true, false, [[9000, setup],[9001, setAddress]])), /assigned again/);
});

test("rejects transfer-level and truncated recordings", () => {
  const bytes = trace(true, false);
  assert.throws(() => parse(bytes.slice(0, -1)), /ends inside/);
  new DataView(bytes).setUint32(20, 249, true);
  assert.throws(() => parse(bytes), /no raw USB tokens/);
});
