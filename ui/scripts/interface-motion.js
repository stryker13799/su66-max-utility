"use strict";

const interfaceMotion = (() => {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const progressTargets = new WeakMap();
  const rgbTweens = new WeakMap();
  let galleryElement, galleryTimeline;

  function tween(targets, properties, duration) {
    if (!targets.length) return;
    gsap.to(targets, {...properties, duration: reducedMotion.matches ? 0 : duration, ease: "power2.out", overwrite: true});
  }

  function keyPreview({show, hide, showMap, hideMap}, immediate = false) {
    const duration = immediate ? 0 : 0.16;
    tween(show, {opacity: 1}, duration);
    tween(hide, {opacity: 0}, duration);
    tween(showMap, {"--map-label-opacity": 1}, duration);
    tween(hideMap, {"--map-label-opacity": 0}, duration);
  }

  function keyPreviewLighting(keyboard, dim, immediate) {
    tween([keyboard], {"--keycap-dim": dim ? "54%" : "0%"}, immediate ? 0 : 0.16);
  }

  function panel(element) {
    if (reducedMotion.matches || !element.hasChildNodes()) return;
    gsap.fromTo(element, {opacity: 0.95}, {
      opacity: 1, duration: 0.12, ease: "power2.out", overwrite: true, clearProps: "opacity",
    });
  }

  function menu(sidebar, shade, open) {
    gsap.killTweensOf([sidebar, shade]);
    gsap.set([sidebar, shade], {clearProps: "opacity,transform"});
    if (!open || reducedMotion.matches) return;
    gsap.from(sidebar, {x: -10, duration: 0.18, ease: "power2.out", clearProps: "transform"});
    gsap.from(shade, {opacity: 0, duration: 0.16, ease: "power2.out", clearProps: "opacity"});
  }

  function progress(element, fraction) {
    let progress = progressTargets.get(element);
    if (progress?.target === fraction && !reducedMotion.matches) return;
    if (!progress) {
      progress = {target: fraction, to: null};
      progressTargets.set(element, progress);
    }
    progress.target = fraction;
    if (reducedMotion.matches) {
      progress.to?.tween.kill();
      progress.to = null;
      gsap.set(element, {scaleX: fraction});
    } else {
      progress.to ??= gsap.quickTo(element, "scaleX", {duration: 0.16, ease: "power2.out"});
      progress.to(fraction);
    }
  }

  function stopGallery() {
    galleryTimeline?.kill();
    galleryElement?.style.removeProperty("--effect-frame");
    galleryTimeline = galleryElement = null;
  }

  function gallery(element, playing) {
    if (galleryElement === element) stopGallery();
    if (!playing) return;
    stopGallery();
    galleryElement = element;
    galleryTimeline = gsap.timeline({repeat: -1, defaults: {ease: "none"}});
    for (let frame = 0; frame < 4; frame++) {
      galleryTimeline.set(element, {"--effect-frame": (frame * 100 / 3) + "%"}, frame * 0.4);
    }
    galleryTimeline.to(element, {"--effect-frame": "100%", duration: 0.4}, 1.2);
  }

  function settleRgb(root) {
    rgbTweens.get(root)?.kill();
    rgbTweens.delete(root);
    root.style.setProperty("--rgb-blend", "100%");
  }

  function rgbFrame(root, samples, immediate = false) {
    if (!samples.some(([element, color]) => element.style.getPropertyValue("--key-rgb") !== color)) return;
    const blend = (parseFloat(root.style.getPropertyValue("--rgb-blend")) || 0) / 100;
    let changed = false;
    for (const [element, color] of samples) {
      const previous = element.style.getPropertyValue("--key-rgb");
      const before = element.style.getPropertyValue("--rgb-before");
      const start = previous && before && blend < 1 ? gsap.utils.interpolate(before, previous, blend) : previous || color;
      if (start !== before) element.style.setProperty("--rgb-before", start);
      if (color !== previous) element.style.setProperty("--key-rgb", color);
      changed ||= color !== start;
    }
    if (immediate || reducedMotion.matches || !changed) {
      settleRgb(root);
      return;
    }
    let animation = rgbTweens.get(root);
    if (!animation) {
      animation = gsap.fromTo(root, {"--rgb-blend": "0%"}, {
        "--rgb-blend": "100%", duration: 0.03, ease: "none", paused: true, immediateRender: false,
      });
      rgbTweens.set(root, animation);
    }
    animation.restart();
  }

  return {keyPreview, keyPreviewLighting, panel, menu, progress, gallery, stopGallery, settleRgb, rgbFrame};
})();
