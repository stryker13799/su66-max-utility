"use strict";

const strokeComparison = (() => {
  const panel = $("strokeCompare"), status = $("strokeStatus"), depthInput = $("strokeDepth");
  const plot = $("strokePlot"), trace = $("strokeTrace"), rows = $("strokeResults");
  const seek = $("strokeSeek"), play = $("strokePlay"), replayValue = $("strokeReplayValue"), cursor = $("strokeCursor");
  const moveCursor = gsap.quickSetter(cursor, "x", "px");
  const moveMarker = gsap.quickSetter(cursor.firstElementChild, "y", "px");
  const plotInset = 5;
  const restBand = 40; // Microns of travel allowed at rest.
  const mm = depth => (depth / 1000).toFixed(depth % 10 ? 3 : 2) + " mm";
  let phase = "idle", points = [], lastSample = null, gapTimer = 0, demoTimer = 0;
  let replay = null, graphPointer = null;

  function clear() {
    clearTimeout(gapTimer);
    if (demoTimer) {
      clearTimeout(demoTimer);
      window.su66Demo.setPress(null);
      demoTimer = 0;
    }
    points = [];
    replay?.timeline.kill();
    replay = null;
    graphPointer = null;
    cursor.hidden = true;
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

  function render(depth, reviewing = false) {
    let reached = 0;
    let presets = 0;
    for (const row of rows.children) {
      const threshold = Number(row.dataset.threshold);
      const hit = depth !== null && depth >= threshold;
      if (!row.hasAttribute("data-current")) {
        presets++;
        if (hit) reached++;
      }
      row.dataset.hit = String(hit);
      const verdict = row.querySelector(".preset-verdict");
      const text = depth === null ? "Awaiting press"
        : hit ? (reviewing ? "Threshold met" : "Registers") : mm(threshold - depth) + " short";
      if (verdict.textContent !== text) verdict.textContent = text;
    }
    rows.style.setProperty("--travel", (100 * (depth ?? 0) / travelSettings.max) + "%");
    const summary = $("compareSummary");
    const text = depth === null ? "First press thresholds" : reviewing
      ? reached + " of " + presets + " preset thresholds met · " + mm(depth)
      : reached + " of " + presets + " presets register at " + mm(depth);
    if (summary.textContent !== text) summary.textContent = text;
  }
  function previewDepth() {
    const depth = depthInput.valueAsNumber;
    render(depth);
    depthInput.style.setProperty("--fill", rows.style.getPropertyValue("--travel"));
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
  async function open(presetMax) {
    if (!travelSettings || panel.open || busy) return;
    if (!editorValid()) {
      $("fields").querySelector("input:invalid, select:invalid")?.focus();
      notice("Enter a valid value before comparing presets.");
      return;
    }
    if (changed()) {
      await job(saveEdits);
      if (!travelSettings || busy || changed() || saveError) return;
    }
    depthInput.max = travelSettings.max;
    depthInput.step = travelSettings.max % 10 ? 1 : 10;
    depthInput.value = Math.min(1000, travelSettings.max);
    $("depthLimit").textContent = "Full travel · " + mm(travelSettings.max);
    rows.replaceChildren();
    const addResult = (name, actuation, deadZone) => {
      const threshold = Math.max(actuation, deadZone + 1);
      const row = hwNode("li", rows);
      row.dataset.threshold = threshold;
      row.style.setProperty("--threshold", 100 * threshold / travelSettings.max + "%");
      const title = hwNode("span", row, undefined, "preset-name");
      hwNode("strong", title, name);
      hwNode("small", title, mm(threshold));
      hwNode("span", row, undefined, "depth-track").setAttribute("aria-hidden", "true");
      hwNode("span", row, undefined, "preset-verdict");
      return row;
    };
    const { label, mode, actuation, first, top } = travelSettings;
    addResult("Current · " + label, mode === 0 ? actuation : first, top).setAttribute("data-current", "");
    for (const preset of tuningPresets) {
      const settings = presetSettings(preset, board.minimum, presetMax);
      addResult(preset.name, settings.first ?? settings.actuation, settings.top);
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
  function updateReplay() {
    if (!replay || !trace.open || !replay.width) return;
    const {position, duration, width, height} = replay;
    const elapsed = duration * position;
    const time = points[0].time + elapsed;
    const index = points.findIndex(point => point.time >= time);
    const after = points[index === -1 ? points.length - 1 : index];
    const before = points[Math.max(0, (index === -1 ? points.length - 1 : index) - 1)];
    const fraction = after.time === before.time ? 1 : (time - before.time) / (after.time - before.time);
    const depth = Math.round(before.depth + (after.depth - before.depth) * fraction);
    moveCursor(plotInset + (width - 2 * plotInset) * position);
    moveMarker((height - 8) * (1 - Math.min(1, depth / travelSettings.max)));
    cursor.hidden = false;
    seek.value = Math.round(Number(seek.max) * position);
    seek.style.setProperty("--fill", 100 * position + "%");
    const caption = Math.round(elapsed) + " ms · " + mm(depth);
    if (replayValue.textContent !== caption) {
      replayValue.textContent = caption;
      seek.setAttribute("aria-valuetext", caption);
    }
    render(depth, true);
  }
  function pauseReplay() {
    replay?.timeline.pause();
    play.textContent = "Play recording";
  }
  function prepareReplay(peak) {
    const duration = Math.max(1, points.at(-1).time - points[0].time);
    replay = {position: 0, duration, peak, width: 0, height: 0, viewed: false};
    replay.timeline = gsap.timeline({paused: true, onUpdate: updateReplay, onComplete: pauseReplay});
    replay.timeline.to(replay, {position: 1, duration: Math.max(0.8, duration / 250), ease: "none"});
    seek.max = String(Math.round(duration));
    seek.value = "0";
    seek.style.setProperty("--fill", "0%");
    replayValue.textContent = "0 ms · " + mm(points[0].depth);
    seek.setAttribute("aria-valuetext", replayValue.textContent);
    pauseReplay();
  }
  function drawTrace() {
    if (!trace.open || !replay) return;
    const w = plot.clientWidth, h = plot.clientHeight;
    if (!w || !h) return;
    const dpi = window.devicePixelRatio || 1;
    plot.width = Math.round(w * dpi);
    plot.height = Math.round(h * dpi);
    const ctx = plot.getContext("2d");
    ctx.scale(dpi, dpi);
    replay.width = w;
    replay.height = h;
    const threshold = Number(rows.querySelector("[data-current]").dataset.threshold);
    ctx.save();
    ctx.strokeStyle = getComputedStyle(cursor).color;
    ctx.globalAlpha = 0.55;
    ctx.setLineDash([3, 4]);
    const rule = h - 4 - (h - 8) * threshold / travelSettings.max;
    ctx.beginPath();
    ctx.moveTo(plotInset, rule);
    ctx.lineTo(w - plotInset, rule);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = getComputedStyle(plot).color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [i, p] of points.entries()) {
      const x = plotInset + (w - 2 * plotInset) * (p.time - points[0].time) / replay.duration;
      const y = h - 4 - (h - 8) * p.depth / travelSettings.max;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (replay.viewed) updateReplay();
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
    prepareReplay(peak);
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
  play.onclick = () => {
    if (!replay || !trace.open) return;
    const timeline = replay.timeline;
    if (!timeline.paused()) return pauseReplay();
    replay.viewed = true;
    if (timeline.progress() === 1) timeline.progress(0, true);
    updateReplay();
    play.textContent = "Pause recording";
    timeline.play();
  };
  function seekReplay(position) {
    if (!replay || !trace.open) return;
    pauseReplay();
    replay.viewed = true;
    replay.timeline.progress(gsap.utils.clamp(0, 1, position), true);
    updateReplay();
  }
  seek.oninput = () => seekReplay(seek.valueAsNumber / Number(seek.max));
  plot.onpointerdown = (event) => {
    if (!replay || !trace.open || !event.isPrimary || event.button !== 0) return;
    const {left, width} = plot.getBoundingClientRect();
    const dragging = event.pointerType !== "touch";
    graphPointer = {id: event.pointerId, x: event.clientX, y: event.clientY, left, width, dragging};
    plot.setPointerCapture(event.pointerId);
    if (dragging) seekGraph(event);
  };
  function seekGraph(event) {
    const {left, width} = graphPointer;
    seekReplay((event.clientX - left - plotInset) / Math.max(1, width - 2 * plotInset));
  }
  plot.onpointermove = (event) => {
    if (graphPointer?.id !== event.pointerId) return;
    if (!graphPointer.dragging) {
      const dx = Math.abs(event.clientX - graphPointer.x), dy = Math.abs(event.clientY - graphPointer.y);
      if (dy >= 6 && dy >= dx) {
        graphPointer = null;
        return;
      }
      if (dx < 6) return;
      graphPointer.dragging = true;
    }
    seekGraph(event);
  };
  plot.onpointerup = (event) => {
    if (graphPointer?.id !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - graphPointer.x, event.clientY - graphPointer.y);
    if (graphPointer.dragging || moved < 6) seekGraph(event);
    graphPointer = null;
  };
  plot.onlostpointercapture = plot.onpointercancel = (event) => {
    if (graphPointer?.id === event.pointerId) graphPointer = null;
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    interrupt();
    pauseReplay();
  });
  trace.ontoggle = () => {
    if (trace.open) drawTrace();
    else if (replay) {
      pauseReplay();
      render(replay.peak);
    }
  };
  new ResizeObserver(drawTrace).observe(plot);
  return {sample, reset, open, get capturing() { return ["waiting", "ready", "recording"].includes(phase); }};
})();
