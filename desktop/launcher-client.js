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
    <style>
      :root { color-scheme: dark; font: 16px/1.5 system-ui; background: #191a1b; color: #f1f1f2; }
      body { margin: 0; padding: clamp(24px,12vh,112px) 16px; }
      main { margin: auto; max-width: 28rem; padding: clamp(24px,5vw,42px); border: 1px solid #414445; border-radius: 8px; background: #222425; }
      header { color: #b8bdbe; font-size: .875rem; }
      h1 { margin: .5rem 0; font-size: 1.8rem; line-height: 1.2; }
      p { margin: 1rem 0; color: #d0d2d3; }
      a { color: #ffd557; text-underline-offset: .2em; }
    </style>
    <main><header>SU66 Max Configurator</header><h1>Launcher closed</h1>
    <p>You can close this tab. To update the Windows app, replace the executable and open the new copy.</p>
    <a href="https://su66-max-utility.vercel.app/">Open the web configurator</a></main></html>`],
    {type:"text/html"});
  window.location.replace(URL.createObjectURL(page));
};
