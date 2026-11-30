"use strict";

const strokeComparison = (() => {
  const panel = $("strokeCompare"), status = $("strokeStatus"), plot = $("strokePlot");
  const choices = [$("strokeA"), $("strokeB")];
  const colors = ["#ffd457", "#92cbed"];
  const restBand = 40; // Microns of travel allowed at rest.
  let phase = "idle", points = [], lastSample = null, gapTimer = 0;

  function clear() {
    clearTimeout(gapTimer);
    points = [];
    lastSample = null;
    phase = "idle";
    $("strokeResults").hidden = $("strokeAgain").hidden = true;
    status.textContent = "";
  }
  function reset() {
    clear();
    panel.hidden = true;
    panel.open = false;
  }
  function showCapture() {
    requestAnimationFrame(() => {
      if (!panel.open) return;
      const target = window.su66Demo?.active && phase !== "done" ? demoPress.closest(".motion-stage") : panel;
      target.scrollIntoView({block:"center"});
    });
  }
  function open() {
    if (panel.open) {
      status.focus({preventScroll:true});
      showCapture();
    } else panel.open = true;
  }
  function arm() {
    const previous = lastSample;
    clear();
    if (!travelSettings || !panel.open || panel.hidden) return;
    phase = "waiting";
    status.textContent = "Waiting for " + travelSettings.label + " to rest…";
    status.focus({preventScroll:true});
    showCapture();
    if (previous && performance.now() - previous.time <= window.travelMotion.maxSampleGap && previous.depth <= restBand) {
      lastSample = previous;
      ready();
    }
  }
  function ready() {
    phase = "ready";
    const keyName = travelSettings.label;
    status.textContent = window.su66Demo?.active
      ? "Press and release " + keyName + " on your keyboard, or drag the demo switch above."
      : "Press and release " + keyName + " once, starting with the key at rest.";
  }
  function interrupt() {
    if (phase !== "recording") return;
    clear();
    status.textContent = "Recording interrupted. Start again with the key at rest.";
    $("strokeAgain").hidden = false;
  }
  function render() {
    if (phase !== "done") return;
    const peak = Math.max(...points.map(p => p.depth));
    const mm = v => (v / 1000).toFixed(v % 10 ? 3 : 2) + " mm";
    const source = window.su66Demo?.active ? "Demo stroke" : "Recorded stroke";
    status.textContent = source + " · " + travelSettings.label + " · " + mm(peak) + " peak";
    const crossings = choices.map((choice, i) => {
      const preset = tuningPresets.find(p => p.id === choice.value);
      const settings = presetSettings(preset, board.minimum, travelSettings.max);
      const depth = settings.first ?? settings.actuation;
      const first = points.find(p => p.depth >= depth && p.depth > settings.top);
      const output = i === 0 ? $("strokeResultA") : $("strokeResultB");
      output.textContent = first ? "Reached " + mm(depth) : mm(Math.max(0, depth - peak)) + " short of " + mm(depth);
      return {depth, first};
    });
    const w = plot.clientWidth, h = plot.clientHeight;
    if (!w || !h) return;
    const dpi = window.devicePixelRatio || 1;
    plot.width = Math.round(w * dpi);
    plot.height = Math.round(h * dpi);
    const ctx = plot.getContext("2d");
    ctx.scale(dpi, dpi);
    const range = Math.max(peak, ...crossings.map(c => c.depth));
    const duration = points.at(-1).time - points[0].time;
    const x = t => 18 + (w - 36) * (t - points[0].time) / Math.max(1, duration);
    const y = d => h - 9 - (h - 22) * d / range;
    ctx.strokeStyle = "#e0e6e4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [i, p] of points.entries()) {
      if (i === 0) ctx.moveTo(x(p.time), y(p.depth));
      else ctx.lineTo(x(p.time), y(p.depth));
    }
    ctx.stroke();
    crossings.forEach(({depth, first}, i) => {
      ctx.fillStyle = ctx.strokeStyle = colors[i];
      ctx.font = "bold 11px sans-serif";
      ctx.fillText(i === 0 ? "A" : "B", i === 0 ? 4 : w - 12, y(depth) + 4);
      ctx.setLineDash(i === 0 ? [6, 4] : [2, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(16, y(depth)); ctx.lineTo(w - 16, y(depth));
      ctx.stroke();
      ctx.setLineDash([]);
      if (first) {
        ctx.beginPath();
        ctx.arc(x(first.time), y(first.depth), i === 0 ? 5 : 3, 0, 2 * Math.PI);
        ctx.fill();
      }
    });
  }
  function sample(depth, time) {
    if (!Number.isFinite(depth) || !Number.isFinite(time)) return;
    const point = {depth, time};
    if (phase === "idle" || phase === "done") {
      lastSample = point;
      return;
    }
    if (lastSample && time - lastSample.time > window.travelMotion.maxSampleGap) {
      if (phase === "recording") return interrupt();
      phase = "waiting";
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
    $("strokeResults").hidden = $("strokeAgain").hidden = false;
    render();
  }
  for (const choice of choices) {
    for (const preset of tuningPresets) choice.add(new Option(preset.name, preset.id));
    choice.onchange = render;
  }
  choices[0].value = "fps";
  choices[1].value = "typing";
  panel.ontoggle = () => panel.open ? arm() : clear();
  $("strokeAgain").onclick = arm;
  status.onkeydown = event => {
    const scrollKeys = ["Space", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Home", "End"];
    if (!event.ctrlKey && !event.metaKey && !event.altKey && scrollKeys.includes(event.code) &&
        codeToHidUsage(event.code) === key[2]) event.preventDefault();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) interrupt();
  });
  new ResizeObserver(render).observe(plot);
  return {sample, reset, open, get capturing() { return ["waiting", "ready", "recording"].includes(phase); }};
})();
