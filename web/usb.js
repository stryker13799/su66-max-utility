"use strict";
window.browserUSB = (() => {
  const filter = { vendorId: 0x1ca6, productId: 0x3009, usagePage: 0xffb0, usage: 1 };
  let worker, sequence = 0;
  const pending = new Map();
  const supported = Boolean(navigator.hid && window.isSecureContext && WebAssembly.Suspending);
  async function pair() {
    if (!supported) throw Error("Use current desktop Chrome or Edge over HTTPS, or open the Windows launcher.");
    const devices = await navigator.hid.requestDevice({filters:[filter]});
    if (!devices.length) throw Error("No keyboard selected. Choose your SU66 Max to connect.");
  }
  function failed(message) {
    worker?.terminate();
    worker = null;
    for (const {reject} of pending.values()) reject(Error(message));
    pending.clear();
    window.browserUSB.ondisconnect?.(message);
  }
  async function request(action, data) {
    if (!supported) return {offline:true,error:"Use current desktop Chrome or Edge over HTTPS, or open the Windows launcher."};
    if (!worker) {
      const granted = await navigator.hid.getDevices();
      if (!granted.some(d => d.vendorId === filter.vendorId && d.productId === filter.productId))
        return {offline:true,error:"Choose your SU66 Max to allow USB access on this computer."};
      worker = new Worker("./worker.js", {type:"module"});
      const stopped = () => failed("The USB worker stopped. Choose the keyboard to reconnect.");
      worker.onerror = stopped;
      worker.onmessageerror = stopped;
      worker.onmessage = ({data: {id, reply, event}}) => {
        if (event === "disconnected") {
          failed("Keyboard unplugged. Reconnect the SU66 Max with a USB data cable.");
          return;
        }
        pending.get(id)?.resolve(reply);
        pending.delete(id);
      };
    }
    const id = ++sequence;
    return new Promise((resolve,reject) => {
      pending.set(id,{resolve,reject});
      worker.postMessage({id,action,data});
    });
  }
  return {request,pair,supported};
})();
