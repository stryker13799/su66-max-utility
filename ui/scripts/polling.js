"use strict";

// Classic pcap with raw USB packets (IANA link types 288 and 293-295).
// For each non-control IN endpoint, keep only the count and first/last token times.
export function readPollingTrace(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 24) throw Error("The capture is missing its file header.");
  const magic = view.getUint32(0);
  const little = [0xd4c3b2a1, 0x4d3cb2a1].includes(magic);
  const nanos = [0xa1b23c4d, 0x4d3cb2a1].includes(magic);
  if (!little && ![0xa1b2c3d4, 0xa1b23c4d].includes(magic)) {
    throw Error("Save the analyzer recording as a classic .pcap file.");
  }
  const get32 = i => view.getUint32(i, little);
  const link = get32(20) & 0xffff;
  if (![288, 293, 294, 295].includes(link)) {
    throw Error("This capture has no raw USB tokens. Import a recording from a USB protocol analyzer.");
  }
  const groups = new Map();
  let firstSecond, split = false, setup = false;
  for (let at = 24; at < view.byteLength;) {
    if (at + 16 > view.byteLength) throw Error("The last packet header is incomplete.");
    const sec = get32(at), fraction = get32(at + 4), length = get32(at + 8);
    const packet = at + 16;
    if (packet + length > view.byteLength) throw Error("The capture ends inside a packet.");
    firstSecond ??= sec;
    const micros = (sec - firstSecond) * 1e6 + fraction / (nanos ? 1000 : 1);
    const pid = length ? view.getUint8(packet) : 0;
    // SET_ADDRESS can reuse an address after a reconnect, invalidating earlier samples.
    if (setup && pid === 0xc3 && length >= 9 && view.getUint16(packet + 1) === 5) {
      const address = view.getUint16(packet + 3, true);
      if ([...groups.values()].some(group => group.address === address))
        throw Error("The keyboard address was assigned again. Record one uninterrupted connection at a single polling rate.");
    }
    setup = pid === 0x2d && length === 3 && !(view.getUint16(packet + 1, true) & 0x780);
    if (pid === 0x69 && length === 3 && !split) {
      const token = view.getUint16(packet + 1, true);
      const address = token & 127, endpoint = (token >> 7) & 15;
      if (address && endpoint) {
        const key = address * 16 + endpoint;
        const group = groups.get(key) || {address, endpoint, first:micros, last:micros, count:0};
        if (micros < group.last) throw Error("The capture contains out-of-order timestamps.");
        group.last = micros;
        group.count++;
        groups.set(key, group);
      }
    }
    split = pid === 0x78; // Split transactions must be captured downstream of the hub.
    at = packet + length;
  }
  const results = [...groups.values()].filter(g => g.count >= 9 && g.last > g.first);
  if (!results.length) throw Error("Capture at least nine IN tokens on the keyboard endpoint, directly between the keyboard and its hub.");
  return results.map(g => ({address:g.address, endpoint:g.endpoint, count:g.count,
    durationMs:(g.last - g.first) / 1000, hz:(g.count - 1) * 1e6 / (g.last - g.first)}));
}

export function renderPollingDiagnostic(host) {
  host.replaceChildren();
  const panel = hwCard(host, "Keyboard connection");
  function row(parent, title) {
    const line = hwNode("div", parent, undefined, "field");
    hwNode("span", line, title);
    return hwNode("strong", line, "Checking…");
  }
  const setting = row(panel, "Configured polling rate");
  const interval = row(panel, "USB endpoint interval");
  const status = hwNode("p", panel, undefined, "hint");
  status.setAttribute("role", "status");
  const refresh = hwButton(panel, "Check again", check);
  async function check() {
    refresh.disabled = true;
    setting.textContent = interval.textContent = "Checking…";
    status.textContent = "";
    try {
      const result = await api("polling_check");
      const rate = hwRatesHz[result.rate];
      setting.textContent = hwRateNames[result.rate] || "Unknown";
      const ep = result.endpoint;
      if (ep?.pipes?.length) {
        const intervals = new Set(ep.pipes.map(p => p.intervalUs));
        const format = us => us + " µs · " + Math.round(1e6 / us).toLocaleString() + " Hz";
        interval.textContent = intervals.size === 1 ? format(ep.pipes[0].intervalUs) :
          ep.pipes.map(p => "IN " + p.endpoint + ": " + format(p.intervalUs)).join(" / ");
        const matches = intervals.size === 1 && Math.round(1e6 / ep.pipes[0].intervalUs) === rate;
        const summary = matches ? "The USB interval matches the configured rate." : "The keyboard reports these intervals for its USB endpoints.";
        status.textContent = summary + " " + ep.speed + " USB · Device " + ep.address + " · Keyboard IN " +
          ep.pipes.map(p => p.endpoint).join(", ") + ".";
      } else {
        interval.textContent = window.browserUSB ? "Available in the Windows launcher" : "Unavailable";
        status.textContent = ep?.reason || "Open the Windows utility to read the keyboard’s USB endpoint interval.";
      }
    } catch (error) {
      setting.textContent = interval.textContent = "Unavailable";
      status.textContent = error.message;
    } finally {
      refresh.disabled = false;
    }
  }
  const trace = hwCard(host, "Measure from a USB capture");
  hwNode("p", trace, "To measure actual host polls, import a .pcap from a USB 2.0 hardware analyzer. Record one uninterrupted connection at a single polling rate.", "hint");
  const file = hwNode("input", trace);
  file.type = "file";
  file.hidden = true;
  file.accept = ".pcap,.cap,application/vnd.tcpdump.pcap";
  file.setAttribute("aria-label", "Import USB analyzer capture");
  const controls = hwNode("div", trace, undefined, "field");
  hwButton(controls, "Import capture…", () => file.click());
  const filename = hwNode("span", controls, undefined, "hint");
  const results = hwNode("div", trace);
  results.setAttribute("aria-live", "polite");
  file.onchange = async () => {
    results.replaceChildren();
    const capture = file.files[0];
    filename.textContent = capture?.name || "";
    if (!capture) return;
    try {
      if (capture.size > 32 * 1024 * 1024) throw Error("Use a capture of 32 MB or smaller.");
      const groups = readPollingTrace(await capture.arrayBuffer());
      if (file.files[0] !== capture) return;
      const choices = groups.map((g, i) => [i, "Device " + g.address + " · IN " + g.endpoint]);
      const select = hwSelect(results, "Capture endpoint", "pollingEndpoint", choices, 0);
      const measured = row(results, "Measured host polls");
      const sample = hwNode("p", results, undefined, "hint");
      const show = () => {
        const group = groups[Number(select.value)];
        if (group.hz > 8400) {
          measured.textContent = "Check capture timing";
          sample.textContent = "These timestamps exceed the SU66 Max’s 8,000 Hz limit. Choose a keyboard endpoint and a recording that preserves idle time.";
        } else {
          measured.textContent = Math.round(group.hz).toLocaleString() + " Hz";
          sample.textContent = group.count.toLocaleString() + " IN tokens over " + (group.durationMs / 1000).toFixed(3) + " s.";
        }
      };
      if (groups.length > 1) {
        select.add(new Option("Choose the keyboard endpoint", "", true, true), 0);
        measured.textContent = "Choose endpoint";
      } else show();
      select.onchange = () => {
        if (select.value !== "") show();
        else { measured.textContent = "Choose endpoint"; sample.textContent = ""; }
      };
    } catch (error) {
      if (file.files[0] === capture) hwNode("p", results, error.message, "hint");
    }
  };
  return check();
}
