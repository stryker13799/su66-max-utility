import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const out = "dist/web";
const digest = createHash("sha256");
async function copyFile(source, target) {
  const content = await readFile(source);
  digest.update(target.slice(out.length + 1).replaceAll("\\", "/")).update("\0").update(content);
  await writeFile(target, content);
}
await mkdir(join(out, "runtime"), { recursive: true });
await mkdir(join(out, "protocol"), { recursive: true });
const assets = {
  styles: ["studio.css","motion.css","editor.css","profile.css","remap.css"],
  scripts: ["demo.js","studio.js","compare.js","motion.js","interface-motion.js","shell.js","search.js","hardware.js","remap.js","advanced.js","polling.js","updates.js","vendor-profile.js"],
  vendor: ["vendor-sdk.js","gsap.min.js","ThirdParty.txt"],
  assets: ["su66-max.webp","observed-effects.webp"],
};
for (const [folder, files] of Object.entries(assets))
  for (const file of files) await copyFile(join("ui",folder,file), join(out,file));
for (const file of ["studio.py","keycodes.py","hardware.py","advanced.py","profiles.py","vendor_profiles.py"])
  await copyFile(join("protocol",file), join(out,"protocol",file));
for (const file of ["usb.js","worker.js"]) await copyFile(join("web",file),join(out,file));
await copyFile("web/hid.py",join(out,"protocol","hid.py"));
for (const file of ["pyodide.mjs","pyodide.asm.js","pyodide.asm.wasm","python_stdlib.zip","pyodide-lock.json"])
  await copyFile(join("node_modules","pyodide",file),join(out,"runtime",file));
let page = (await readFile("ui/index.html","utf8"))
  .replace('<script src="motion.js">','<script src="usb.js"></script>\n  <script src="motion.js">');
if (process.env.VERCEL_ENV === "production") {
  await copyFile("web/analytics.js", join(out, "analytics.js"));
  page = page.replace("</head>", '<script async src="analytics.js"></script>\n</head>')
    .replace("<!-- Web analytics disclosure -->", "<p>This site uses Vercel to count visits. Keyboard input and settings stay out of analytics.</p>");
}
const build = digest.update(page).digest("hex").slice(0, 12);
await writeFile(join(out, "index.html"), page.replace("<head>", `<head><meta name="su66-build" content="${build}">`));
await writeFile(join(out, "release.json"), JSON.stringify({product: "su66-max-utility", edition: "web", build}));
