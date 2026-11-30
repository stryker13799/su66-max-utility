"use strict";

const strokeComparison = (() => {
  const panel = $("strokeCompare"), status = $("strokeStatus"), depthInput = $("strokeDepth");
  const plot = $("strokePlot"), trace = $("strokeTrace"), rows = $("strokeResults");
  const restBand = 40; // Microns of travel allowed at rest.
  const mm = depth => (depth / 1000).toFixed(depth % 10 ? 3 : 2) + " mm";
  let phase = "idle", points = [], lastSample = null, gapTimer = 0, demoTimer = 0;

  function clear() {
    clearTimeout(gapTimer);
    if (demoTimer) {
      clearTimeout(demoTimer);
      window.su66Demo.setPress(null);
      demoTimer = 0;
    }
    points = [];
    lastSample = null;
    phase = "idle";
    trace.hidden = true;
    trace.open = false;
    $("strokeAgain").hidden = $("strokePad").hidden = true;
  }
  function reset() {
    clear();
    if (panel.open) panel.close();
  }

  function render(depth) {
    let reached = 0;
    for (const row of rows.children) {
      const threshold = Number(row.dataset.threshold);
      const hit = depth !== null && depth >= threshold;
      if (hit) reached++;
      row.dataset.hit = String(hit);
      row.querySelector(".preset-verdict").textContent = depth === null ? "Awaiting press"
        : hit ? "Registers" : mm(threshold - depth) + " short";
    }
    rows.style.setProperty("--travel", (100 * (depth ?? 0) / travelSettings.max) + "%");
    $("compareSummary").textContent = depth === null ? "First press thresholds"
      : reached + " of " + rows.childElementCount + " presets register at " + mm(depth);
  }
  function previewDepth() {
    const depth = depthInput.valueAsNumber;
    render(depth);
    $("strokeDepthValue").textContent = mm(depth);
    depthInput.setAttribute("aria-valuetext", $("compareSummary").textContent);
  }
  function setSource(record) {
    clear();
    $("strokePreview").setAttribute("aria-pressed", String(!record));
    $("strokeRecord").setAttribute("aria-pressed", String(record));
    $("depthInput").hidden = record;
    $("captureInput").hidden = !record;
    if (record) {
      phase = "waiting";
      status.textContent = "Release " + travelSettings.label + " to start.";
      status.focus({preventScroll:true});
      render(null);
    } else previewDepth();
  }
  function open(presetMax) {
    if (!travelSettings || panel.open) return;
    depthInput.max = travelSettings.max;
    depthInput.step = travelSettings.max % 10 ? 1 : 10;
    depthInput.value = Math.min(1000, travelSettings.max);
    $("depthLimit").textContent = "Full travel · " + mm(travelSettings.max);
    rows.replaceChildren();
    for (const preset of tuningPresets) {
      const settings = presetSettings(preset, board.minimum, presetMax);
      const threshold = Math.max(settings.first ?? settings.actuation, settings.top + 1);
      const row = hwNode("li", rows);
      row.dataset.threshold = threshold;
      row.style.setProperty("--threshold", 100 * threshold / travelSettings.max + "%");
      const title = hwNode("span", row, undefined, "preset-name");
      hwNode("strong", title, preset.name);
      hwNode("small", title, mm(threshold));
      hwNode("span", row, undefined, "depth-track").setAttribute("aria-hidden", "true");
      hwNode("span", row, undefined, "preset-verdict");
    }
    setSource(false);
    panel.showModal();
  }
  function ready() {
    phase = "ready";
    status.textContent = "Press and release " + travelSettings.label + " once.";
    $("strokePad").hidden = !window.su66Demo?.active;
  }
  function interrupt() {
    if (phase !== "recording") return;
    clear();
    status.textContent = "Recording interrupted. Release the key and try again.";
    $("strokeAgain").hidden = false;
    render(null);
  }
  function drawTrace() {
    if (!trace.open || !points.length) return;
    const w = plot.clientWidth, h = plot.clientHeight;
    if (!w || !h) return;
    const dpi = window.devicePixelRatio || 1;
    plot.width = Math.round(w * dpi);
    plot.height = Math.round(h * dpi);
    const ctx = plot.getContext("2d");
    ctx.scale(dpi, dpi);
    const duration = Math.max(1, points.at(-1).time - points[0].time);
    ctx.strokeStyle = getComputedStyle(plot).color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [i, p] of points.entries()) {
      const x = 5 + (w - 10) * (p.time - points[0].time) / duration;
      const y = h - 4 - (h - 8) * p.depth / travelSettings.max;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  function sample(depth, time) {
    if (phase === "idle" || phase === "done" || !Number.isFinite(depth) || !Number.isFinite(time)) return;
    const point = {depth, time};
    if (lastSample && time - lastSample.time > window.travelMotion.maxSampleGap) {
      if (phase === "recording") return interrupt();
      phase = "waiting";
      status.textContent = "Release " + travelSettings.label + " to start.";
      $("strokePad").hidden = true;
    }
    if (phase === "waiting" && depth <= restBand) ready();
    else if (phase === "ready" && depth > restBand) {
      points = [lastSample];
      phase = "recording";
      status.textContent = "Recording " + travelSettings.label + " · release to compare";
    }
    lastSample = point;
    if (phase !== "recording") return;
    points.push(point);
    clearTimeout(gapTimer);
    if (time - points[0].time > 8000) return interrupt();
    if (depth > restBand) {
      gapTimer = setTimeout(interrupt, window.travelMotion.maxSampleGap);
      return;
    }
    phase = "done";
    const peak = Math.max(...points.map(p => p.depth));
    status.textContent = (window.su66Demo?.active ? "Demo press" : "Recorded press") + " · " + travelSettings.label + " · " + mm(peak) + " peak";
    $("strokePad").hidden = true;
    trace.hidden = $("strokeAgain").hidden = false;
    render(peak);
  }
  $("strokePad").onclick = () => {
    if (!window.su66Demo?.active || phase !== "ready" || demoTimer) return;
    status.focus({preventScroll:true});
    window.su66Demo.setPress(posId(key), Math.min(1500, travelSettings.max));
    demoTimer = setTimeout(() => { window.su66Demo.setPress(null); demoTimer = 0; }, 220);
  };
  $("strokeRecord").onclick = $("strokeAgain").onclick = () => setSource(true);
  $("strokePreview").onclick = () => { setSource(false); depthInput.focus({preventScroll:true}); };
  depthInput.oninput = previewDepth;
  panel.onclose = () => { if (!panel.open) clear(); };
  status.onkeydown = event => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
        codeToHidUsage(event.code) === key[2] && event.code !== "Tab") event.preventDefault();
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) interrupt(); });
  trace.ontoggle = drawTrace;
  new ResizeObserver(drawTrace).observe(plot);
  return {sample, reset, open, get capturing() { return ["waiting", "ready", "recording"].includes(phase); }};
})();
