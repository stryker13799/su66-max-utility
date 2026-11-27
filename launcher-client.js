"use strict";

// Each native tab keeps one connection open, including while it is in the background.
const launcherClient = crypto.randomUUID();
const launcherSession = new EventSource("/launcher-session/" + launcherClient);
window.quitNativeLauncher = async () => {
  if (launcherSession.readyState !== EventSource.OPEN)
    throw Error("This tab is reconnecting to the launcher. Try again.");
  const response = await fetch("/api", {
    method: "POST",
    headers: {"Content-Type":"application/json", "X-Switchboard":"1"},
    body: JSON.stringify({action:"quit_launcher", data:{client:launcherClient}}),
  });
  const reply = await response.json();
  if (!response.ok || !reply.closed) throw Error(reply.error || "The launcher could not close.");
  launcherSession.close();
  const page = new Blob([`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Launcher closed · SU66 Max</title>
    <style>:root{color-scheme:dark}body{background:#171719;color:#f1f1f2;font:16px/1.55 system-ui;margin:clamp(32px,10vw,140px);max-width:38rem}h1{font-size:1.8rem}p{color:#c1c1c4}</style>
    <main><h1>Launcher closed</h1><p>You can now replace the Windows executable and open the new copy.</p></main></html>`],
    {type:"text/html"});
  window.location.replace(URL.createObjectURL(page));
};
