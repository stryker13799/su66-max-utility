import { loadPyodide } from "./runtime/pyodide.mjs";

let handles = [], active, receiver, releaseLock;
const queue = [];
function onReport(event) {
  if (event.device !== active || event.reportId !== 0) return;
  const view = new Uint8Array(event.data.buffer,event.data.byteOffset,event.data.byteLength);
  const hex = Array.from(view, b => b.toString(16).padStart(2,"0")).join("");
  if (receiver) receiver(hex);
  else {
    if (queue.length >= 128) queue.shift();
    queue.push(hex);
  }
}
const usb = {
  async read_cloud(url,payload) {
    const response = await fetch(url,{
      method:payload ? "POST" : "GET",body:payload || undefined,
      headers:payload ? {"Content-Type":"application/json"} : {},
      credentials:"omit",redirect:"error",signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("SparkLink returned HTTP " + response.status);
    const reader = response.body.getReader(), decoder = new TextDecoder("utf-8",{fatal:true});
    let size = 0, text = "";
    while (true) {
      const {value,done} = await reader.read();
      if (done) return text + decoder.decode();
      size += value.length;
      if (size > 2000000) { await reader.cancel(); throw Error("The shared profile is too large."); }
      text += decoder.decode(value,{stream:true});
    }
  },
  async devices(vid,pid) {
    handles = (await navigator.hid.getDevices()).filter(d => d.vendorId === vid && d.productId === pid &&
      d.collections.some(c => c.usagePage === 0xffb0 && c.usage === 1));
    return JSON.stringify(handles.map((d,path) => ({path,product_string:d.productName,usage_page:0xffb0,usage:1})));
  },
  async open_device(path) {
    const d = handles[path];
    if (!d) throw Error("Choose the SU66 Max again.");
    const acquired = Promise.withResolvers();
    navigator.locks.request("su66-max-usb",{ifAvailable:true}, lock => {
      if (!lock) { acquired.reject(Error("The keyboard is open in another utility tab. Close that tab to connect.")); return; }
      return new Promise(resolve => { releaseLock = resolve; acquired.resolve(); });
    }).catch(acquired.reject);
    await acquired.promise;
    try { await d.open(); }
    catch (error) { releaseLock(); releaseLock = null; throw error; }
    active = d;
    queue.length = 0;
    d.addEventListener("inputreport",onReport);
  },
  async close_device() {
    const d = active;
    const unlock = releaseLock;
    releaseLock = null;
    active = null;
    receiver?.("");
    queue.length = 0;
    if (d) {
      d.removeEventListener("inputreport",onReport);
      if (d.opened) await d.close().catch(() => {});
    }
    unlock?.();
  },
  async send(id,hex) {
    if (!active?.opened) throw Error("Keyboard disconnected.");
    await active.sendReport(id,Uint8Array.from(hex.match(/../g), b => parseInt(b,16)));
  },
  poll() { return queue.shift() || ""; },
  async read(timeout) {
    if (!active?.opened) throw Error("Keyboard disconnected.");
    const ready = usb.poll();
    if (ready) return ready;
    return new Promise(resolve => {
      const timer = setTimeout(() => receiver(""),timeout);
      receiver = value => { clearTimeout(timer); receiver = null; resolve(value); };
    });
  },
};
navigator.hid.addEventListener("disconnect", event => {
  if (event.device === active) {
    void usb.close_device();
    self.postMessage({event:"disconnected"});
  }
});
let runtime;
async function initialize() {
  const files = ["hid","studio","advanced","hardware","keycodes","profiles","vendor_profiles"];
  const [py, sources] = await Promise.all([
    loadPyodide({indexURL:new URL("./runtime/",self.location).href}),
    Promise.all(files.map(async name => {
      const response = await fetch("./protocol/" + name + ".py");
      if (!response.ok) throw Error("Could not load keyboard support. Reload this page.");
      return response.text();
    })),
  ]);
  py.registerJsModule("browser_usb",usb);
  files.forEach((name, index) => py.FS.writeFile(name + ".py", sources[index]));
  await py.runPythonAsync(`import json
from studio import Studio
studio = Studio()
def request_json(action, payload):
    return json.dumps(studio.request(action, json.loads(payload)))`);
  return py.globals.get("request_json");
}
let previous = Promise.resolve();
self.onmessage = ({data:{id,action,data}}) => {
  previous = previous.then(async () => {
    try {
      runtime ??= initialize().catch(e => { runtime = null; throw e; });
      const request = await runtime;
      if (action === "prepare") return;
      const reply = JSON.parse(await request.callPromising(action,JSON.stringify(data)));
      self.postMessage({id,reply});
    } catch (e) {
      if (action !== "prepare")
        self.postMessage({id,reply:{offline:true,error:"Browser USB could not complete this request. " + e.message}});
    }
  });
};
