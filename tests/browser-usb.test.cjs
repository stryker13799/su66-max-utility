const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

test("disconnect fails outstanding reads, clears the worker, and allows reconnect", async () => {
  const keyboard = {vendorId: 0x1ca6, productId: 0x3009};
  const workers = [];
  class Worker {
    constructor() { workers.push(this); }
    postMessage(message) { this.lastMessage = message; }
    terminate() { this.terminated = true; }
  }
  const window = {isSecureContext: true};
  runInNewContext(readFileSync(join(__dirname, "../web/usb.js"), "utf8"), {
    window, Worker, navigator: {hid: {getDevices: async () => [keyboard]}},
    WebAssembly: {Suspending: true},
  });
  const usb = window.browserUSB;
  let reason;
  usb.ondisconnect = message => { reason = message; };
  const read = usb.request("snapshot", {});
  await new Promise(setImmediate);
  workers[0].onmessage({data: {event: "disconnected"}});
  await assert.rejects(read, /unplugged/);
  assert.match(reason, /Reconnect/);
  assert.equal(workers[0].terminated, true);
  const connect = usb.request("connect", {});
  await new Promise(setImmediate);
  const next = workers[1];
  next.onmessage({data: {id: next.lastMessage.id, reply: "ready"}});
  assert.equal(await connect, "ready");
});
