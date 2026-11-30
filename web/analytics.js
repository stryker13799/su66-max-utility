"use strict";

if (navigator.doNotTrack !== "1" && !navigator.globalPrivacyControl) {
  window.va = window.va || function (...args) {
    (window.vaq ||= []).push(args);
  };
  // The configurator is a single page. Drop query strings and fragments from visits.
  window.va("beforeSend", event => event.type === "pageview"
    ? { ...event, url: location.origin + "/" }
    : null);
  const script = document.createElement("script");
  script.src = "/_vercel/insights/script.js";
  document.head.append(script);
}
