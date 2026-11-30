(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const figure = byId("motionSwitch");
  const trace = byId("graph");
  // A suspended or stalled input stream has no measured trajectory across the gap.
  const maxSampleGap = 150;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const finite = Number.isFinite;
  const millimeters = (microns) => (microns / 1000).toFixed(microns % 10 ? 3 : 2);
  let samples = [],
    current = null,
    startDepth = 0,
    displayed = 0;
  let startTime = 0,
    duration = 0,
    frame = 0;

  function canvasContext(canvas) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return null;
    const dpi = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpi) || canvas.height !== Math.round(h * dpi)) {
      canvas.width = Math.round(w * dpi);
      canvas.height = Math.round(h * dpi);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  function drawSwitch() {
    const ctx = canvasContext(figure);
    if (!ctx) return;
    const w = figure.clientWidth,
      h = figure.clientHeight;
    const scale = Math.min(w / 234, h / 139);
    ctx.translate((w - 234 * scale) / 2, (h - 139 * scale) / 2);
    ctx.scale(scale, scale);
    const range = current?.max;
    const movement = range ? clamp(displayed / range) * 44 : 0;
    const shape = (path, fill, stroke) => {
      const geometry = new Path2D(path);
      ctx.fillStyle = fill;
      ctx.fill(geometry);
      if (stroke) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = stroke;
        ctx.stroke(geometry);
      }
    };
    const gradient = (x1, y1, x2, y2, start, end) => {
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, start);
      grad.addColorStop(1, end);
      return grad;
    };
    // Transparent housing, fixed bottom seat and two side guides.
    ctx.fillStyle = "#101212";
    ctx.beginPath();
    ctx.ellipse(108, 126, 62, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    shape("M63 74 L72 57 L140 57 L151 72 L147 113 L136 120 L76 120 L66 111 Z", "#263934", "#627a70");
    shape("M74 77 L141 77 L138 111 L132 114 L83 114 L77 110 Z", "#14221e", "#445950");
    shape("M62 74 L72 58 L77 60 L71 76 L74 108 L80 115 L73 117 L66 111 Z", "#435b51", "#718a7d");
    shape("M139 59 L145 60 L152 73 L148 112 L141 117 L137 113 L143 108 L146 75 Z", "#34463f", "#5d7468");
    shape("M76 109 L137 109 L142 116 L137 121 L79 121 L73 116 Z", "#42524b", "#718177");
    shape("M80 120 L89 120 L87 126 L82 126 Z M128 120 L137 120 L134 126 L129 126 Z", "#52645b");
    const top = 53 + movement,
      bottom = 109,
      turns = 6;
    function coil(front) {
      // Two half-turns per winding let the fixed guide occlude the rear wire.
      ctx.lineCap = "round";
      for (let turn = 0; turn < turns; turn++) {
        const phase = front ? 0 : Math.PI;
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) {
          const theta = phase + (Math.PI * i) / 12;
          const x = 107 + 15 * Math.cos(theta);
          const y = top + ((bottom - top) * (turn + theta / (2 * Math.PI))) / turns + 2 * Math.sin(theta);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.lineWidth = front ? 3 : 2.4;
        ctx.strokeStyle = front ? "#142420" : "#647b71";
        ctx.stroke();
        if (front) {
          ctx.lineWidth = 1.65;
          ctx.strokeStyle = gradient(92, 0, 122, 0, "#9bb2a6", "#e4ede4");
          ctx.stroke();
        }
      }
    }
    coil(false);
    shape("M104 67 L111 67 L111 109 L104 109 Z", gradient(104, 0, 111, 0, "#22362d", "#60776a"));
    coil(true);

    // A single translation moves the keycap, stem and spring seat together.
    const actuated = Boolean(current?.pressed);
    ctx.save();
    ctx.translate(0, movement);
    shape(
      "M96 31 L117 31 L117 47 L123 49 L123 54 L91 54 L91 49 L96 47 Z",
      actuated
        ? gradient(91, 0, 123, 0, "#5ba87f", "#d7f6c9")
        : gradient(91, 0, 123, 0, "#3f7867", "#aedcc2"),
      actuated ? "#9de5bc" : "#729d88",
    );
    shape("M102 33 L109 33 L109 47 L102 47 Z", actuated ? "#95dfb4" : "#608d77");
    shape(
      "M70 12 Q71 8 76 8 L136 8 Q141 8 143 12 L151 31 L146 36 L68 36 L63 32 Z",
      gradient(0, 9, 0, 36, "#687976", "#394743"),
      actuated ? "#ffd457" : "#95a7a0",
    );
    shape(
      "M75 11 L136 11 L142 24 Q140 26 135 26 L76 26 Q72 26 69 24 Z",
      gradient(0, 10, 0, 28, "#879591", "#667773"),
    );
    shape("M68 30 L146 30 L143 34 L70 34 Z", actuated ? "#7a6a38" : "#4a5953");
    ctx.fillStyle = "#f5f7f5";
    ctx.font = "600 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(current?.label || "", 107, 18, 62);
    ctx.restore();
    shape(
      "M62 73 L75 73 L78 79 L73 83 L63 82 Z M138 73 L152 73 L151 82 L143 83 L137 79 Z",
      "#678477c9",
      "#879e90",
    );
    if (!range) return;
    const x = 165,
      y = 35;
    if (finite(current.topDead) && current.topDead > 0) {
      const hTop = clamp(current.topDead / range) * 44;
      ctx.fillStyle = "rgba(232, 118, 118, 0.32)";
      ctx.fillRect(x - 3, y, 8, hTop);
    }
    if (finite(current.bottomDead) && current.bottomDead > 0) {
      const hBot = clamp(current.bottomDead / range) * 44;
      ctx.fillStyle = "rgba(232, 118, 118, 0.32)";
      ctx.fillRect(x - 3, y + 44 - hBot, 8, hBot);
    }
    if (current.rtMode > 0 && finite(current.threshold)) {
      const rtStart =
        current.rtMode === 1
          ? y + (finite(current.topDead) ? clamp(current.topDead / range) * 44 : 0)
          : y + clamp(current.threshold / range) * 44;
      const rtEnd = y + 44 - (finite(current.bottomDead) ? clamp(current.bottomDead / range) * 44 : 0);
      if (rtEnd > rtStart) {
        ctx.fillStyle = "rgba(113, 217, 154, 0.24)";
        ctx.fillRect(x + 1, rtStart, 4, rtEnd - rtStart);
      }
    }
    ctx.strokeStyle = "#65706b";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 44);
    for (let i = 0; i <= 4; i++) {
      const tick = y + i * 11;
      ctx.moveTo(x, tick);
      ctx.lineTo(x + (i % 4 === 0 ? 7 : 4), tick);
    }
    ctx.stroke();
    if (finite(current.threshold)) {
      const at = y + clamp(current.threshold / range) * 44;
      ctx.strokeStyle = "#ffd457";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 4, at);
      ctx.lineTo(x + 7, at);
      ctx.stroke();
    }
    const pointer = y + movement;
    shape(`M${x - 7} ${pointer} l-5 -3 v6 z`, actuated ? "#ffd457" : "#f1f6f2");
    ctx.fillStyle = "#b0b9b4";
    ctx.font = "10px Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("0", x + 10, y);
    ctx.fillText(millimeters(range), x + 10, y + 44);
  }

  function drawTrace(now) {
    const ctx = canvasContext(trace);
    if (!ctx) return;
    const w = trace.clientWidth,
      h = trace.clientHeight;
    ctx.strokeStyle = "#404547";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h - 1);
    ctx.lineTo(w, h - 1);
    ctx.stroke();
    if (!samples.length || !current.max || now - current.time >= 4000) return;
    const xAt = (stamp) => w * (1 - (now - stamp) / 4000);
    const yAt = (v) => 2 + (h - 4) * (1 - clamp(v / current.max));
    if (finite(current.threshold)) {
      const ty = yAt(current.threshold);
      ctx.save();
      ctx.strokeStyle = "#6c706f";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, ty);
      ctx.lineTo(w, ty);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    let lastX = xAt(samples[0].time),
      lastY = yAt(samples[0].depth);
    ctx.moveTo(lastX, lastY);
    for (let i = 1; i < samples.length; i++) {
      const x = xAt(samples[i].time),
        y = yAt(samples[i].depth);
      const mid = (lastX + x) / 2;
      if (samples[i].time - samples[i - 1].time > maxSampleGap) ctx.moveTo(x, y);
      else ctx.bezierCurveTo(mid, lastY, mid, y, x, y);
      lastX = x;
      lastY = y;
    }
    ctx.strokeStyle = "#ffd457";
    ctx.lineWidth = 1.7;
    ctx.stroke();
    if (samples.length) {
      ctx.fillStyle = current.pressed ? "#71d99a" : "#ffd457";
      ctx.beginPath();
      ctx.arc(lastX, lastY, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function interpolate(now) {
    if (!current) return 0;
    const fraction = duration ? clamp((now - startTime) / duration) : 1;
    return startDepth + (current.depth - startDepth) * fraction;
  }
  function paint(now) {
    frame = 0;
    displayed = interpolate(now);
    drawSwitch();
    drawTrace(now);
    if (current && now < startTime + duration && startDepth !== current.depth) queue();
  }
  function queue() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
  }
  function setText(id, value) {
    const el = byId(id);
    if (el && el.textContent !== value) el.textContent = value;
  }
  let ageTimer = 0;
  function checkAge() {
    ageTimer = 0;
    if (!current) return;
    const now = performance.now();
    const age = now - current.time;
    if (age < 750) {
      ageTimer = setTimeout(checkAge, 750 - age);
      return;
    }
    setText("signal", "No recent sample");
    byId("signal").classList.remove("on");
    byId("signal").dataset.stale = "";
    setText("travel", "--");
    setText("motionContact", "");
    delete byId("motionContact").dataset.pressed;
    if (!document.hidden) drawTrace(now);
    if (age < 4000) ageTimer = setTimeout(checkAge, 125);
  }
  function reset() {
    clearTimeout(ageTimer);
    ageTimer = 0;
    delete byId("signal").dataset.stale;
    samples = [];
    current = null;
    displayed = startDepth = duration = 0;
    setText("travel", "--");
    setText("graphKey", "Selected key");
    setText("signal", "Idle");
    byId("signal").classList.remove("on");
    setText("motionRange", "");
    setText("motionThreshold", "");
    setText("motionRt", "");
    setText("motionContact", "");
    delete byId("motionContact").dataset.pressed;
    queue();
  }
  function sample({
    time = performance.now(),
    depth,
    max,
    threshold,
    topDead,
    bottomDead,
    rtMode = 0,
    rtPress,
    rtRelease,
    label = "",
    pressed,
    preview = false,
  }) {
    if (!finite(time) || !finite(depth)) return;
    if (current && (current.label !== label || time < current.time || time - current.time > 4000)) reset();
    const now = performance.now(),
      previous = current && time - current.time <= maxSampleGap ? current : null;
    startDepth = previous ? interpolate(now) : depth;
    startTime = now;
    duration = previous && !reduced.matches ? Math.min(32, Math.max(0, time - previous.time)) : 0;
    current = {
      time,
      depth,
      label,
      max: finite(max) && max > 0 ? max : null,
      threshold,
      topDead: finite(topDead) ? topDead : 0,
      bottomDead: finite(bottomDead) ? bottomDead : 0,
      rtMode: Number(rtMode) || 0,
      rtPress: finite(rtPress) ? rtPress : null,
      rtRelease: finite(rtRelease) ? rtRelease : null,
      pressed: Boolean(pressed),
    };
    samples.push({ time, depth });
    while (samples.length > 1 && samples[1].time < time - 4000) samples.shift();
    setText("travel", (depth / 1000).toFixed(3));
    setText("graphKey", label || "Selected key");
    if (!ageTimer) ageTimer = setTimeout(checkAge, 750);
    delete byId("signal").dataset.stale;
    setText("signal", window.su66Demo?.active ? "Simulated" : "Live");
    byId("signal").classList.add("on");
    const thresholdLabel = preview ? "Actuation preview " : "Actuation ";
    setText("motionThreshold", finite(threshold) ? thresholdLabel + millimeters(threshold) + " mm" : "");
    setText(
      "motionRt",
      current.rtMode > 0 && finite(current.rtPress) && finite(current.rtRelease)
        ? "RT " +
          millimeters(current.rtPress) +
          (current.rtPress === current.rtRelease ? " mm" : " / " + millimeters(current.rtRelease) + " mm")
        : "",
    );
    setText("motionRange", current.max ? "Full travel " + millimeters(max) + " mm" : "");
    const contact = byId("motionContact");
    setText("motionContact", pressed == null ? "" : pressed ? "Actuated" : "Released");
    if (pressed == null) delete contact.dataset.pressed;
    else contact.dataset.pressed = String(Boolean(pressed));
    queue();
  }
  new ResizeObserver(queue).observe(figure);
  document.addEventListener("visibilitychange", queue);
  reduced.addEventListener("change", () => {
    if (reduced.matches) duration = 0;
    queue();
  });
  function select(label) {
    if (current?.label === label) return;
    if (current) reset();
    setText("graphKey", label);
    setText("signal", "Awaiting sample");
  }
  window.travelMotion = { reset, sample, select, maxSampleGap };
  reset();
})();
