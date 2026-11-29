const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

test("the chooser warms one worker, releases it on cancel and reuses it after consent", async () => {
  const workers = [];
  let finishChoice;
  const keyboard = {vendorId: 0x1ca6, productId: 0x3009};
  const hid = {
    requestDevice: () => new Promise(resolve => { finishChoice = resolve; }),
    getDevices: async () => [],
  };
  class Worker {
    constructor() { this.messages = []; workers.push(this); }
    postMessage(message) { this.messages.push(message); }
    terminate() { this.terminated = true; }
  }
  const window = {isSecureContext:true};
  runInNewContext(readFileSync(join(__dirname, "../web/usb.js"), "utf8"), {
    window, Worker, navigator:{hid}, WebAssembly:{Suspending:true},
  });
  const usb = window.browserUSB;
  const cancelled = usb.pair();
  assert.deepEqual(workers[0].messages.map(message => message.action), ["prepare"]);
  assert.equal((await usb.request("connect", {})).offline, true);
  finishChoice([]);
  await assert.rejects(cancelled, /No keyboard selected/);
  assert.equal(workers[0].terminated, true);
  const accepted = usb.pair();
  finishChoice([keyboard]);
  await accepted;
  const connected = usb.request("connect", {});
  assert.equal(workers.length, 2);
  const active = workers[1];
  assert.deepEqual(active.messages.map(message => message.action), ["prepare", "connect"]);
  active.onmessage({data:{id:active.messages[1].id,reply:"connected"}});
  assert.equal(await connected, "connected");
});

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
