import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const out = "dist/web";
await mkdir(join(out, "runtime"), { recursive: true });
await mkdir(join(out, "protocol"), { recursive: true });
const assets = ["studio.css","motion.css","studio.js","motion.js","shell.js","hardware.js","advanced.js","vendor-profile.js","vendor-sdk.js","ThirdParty.txt"];
for (const file of assets) await copyFile(file, join(out, file));
for (const file of ["studio.py","keycodes.py","hardware.py","advanced.py","profiles.py","vendor_profiles.py"])
  await copyFile(file, join(out,"protocol",file));
for (const file of ["usb.js","worker.js"]) await copyFile(join("web",file),join(out,file));
await copyFile("web/hid.py",join(out,"protocol","hid.py"));
for (const file of ["pyodide.mjs","pyodide.asm.js","pyodide.asm.wasm","python_stdlib.zip","pyodide-lock.json"])
  await copyFile(join("node_modules","pyodide",file),join(out,"runtime",file));
const page = (await readFile("index.html","utf8"))
  .replace('<script src="motion.js">','<script src="usb.js"></script>\n  <script src="motion.js">')
  .replace("Plug the keyboard in with a USB data cable and close any other keyboard editors. The utility will reconnect automatically.","Connect the keyboard with a USB data cable. Chrome or Edge will ask which keyboard to use.")
  .replace(">Check connection<",">Choose keyboard<")
  .replace("keep the local utility launcher running","choose the keyboard when your browser asks");
await writeFile(join(out,"index.html"),page);
