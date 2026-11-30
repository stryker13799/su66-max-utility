const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "../web/analytics.js"), "utf8");

test("page views omit URL parameters and fragments, and custom events are dropped", () => {
  const window = {};
  const scripts = [];
  const document = {createElement: () => ({}), head: {append: script => scripts.push(script.src)}};
  runInNewContext(source, {window, navigator: {}, document, location: {origin: "https://example.org"}});
  assert.deepEqual(scripts, ["/_vercel/insights/script.js"]);
  const [[name, filter]] = window.vaq;
  assert.equal(name, "beforeSend");
  assert.equal(filter({type: "pageview", url: "https://example.org/?name=private#key"}).url, "https://example.org/");
  assert.equal(filter({type: "event", name: "edit"}), null);
});

test("privacy signals prevent the analytics script from loading", () => {
  for (const navigator of [{doNotTrack: "1"}, {globalPrivacyControl: true}]) {
    const window = {};
    runInNewContext(source, {navigator, window});
    assert.equal(window.va, undefined);
  }
});
