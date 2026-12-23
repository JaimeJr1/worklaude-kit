// GitHub's Windows computer: runs the proof window with its check on, and reads what it wrote. node check.mjs dev|dir|store
import assert from "node:assert/strict"; import {spawn, spawnSync} from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {createRequire} from "node:module"; import {fileURLToPath} from "node:url";
// The folder is in the home folder: Windows gives a Store app its own copy of the temporary one.
const how = process.argv[2], win0 = fileURLToPath(new URL("../window", import.meta.url)), dir = fs.mkdtempSync(path.join(os.homedir(), "wl-check-")), out = path.join(dir, "check.json");
fs.writeFileSync(path.join(dir, "check"), "1"); fs.writeFileSync(path.join(os.tmpdir(), "wl-proof-dir"), dir);
const env = {...process.env, PROOF_DIR: dir, PROOF_CHECK: "1", PROOF_INSTALL: "1"};
if (how === "store") fs.rmSync(path.join(os.homedir(), ".local", "bin", "claude.exe"), {force: true}); // so that this one has to install it too
if (how === "store"){ // started the way the Start menu starts it, so it gets no settings from here
  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", "$p = Get-AppxPackage WorklaudeProof; if (-not $p) { exit 3 }; Start-Process ('shell:AppsFolder\\' + $p.PackageFamilyName + '!ProofWindow')"], {encoding: "utf8"}); assert.equal(r.status, 0, r.stderr || "the Store shape isn't installed");
} else spawn(how === "dir" ? path.join(win0, "dist", "win-unpacked", "Proof Window.exe") : createRequire(path.join(win0, "package.json"))("electron"), how === "dir" ? [] : [win0], {env, stdio: "inherit"});
const t = Date.now(), windows = new Set();
while (!fs.existsSync(out) && Date.now() - t < 6 * 6e4){ // a black window would belong to one of these, with a title
  for (const l of (spawnSync("powershell.exe", ["-NoProfile", "-Command", "Get-Process claude,powershell,conhost,cmd -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -ne 0 } | % { $_.ProcessName }"], {encoding: "utf8", windowsHide: true}).stdout || "").split(/\s+/)) if (l) windows.add(l);
  await new Promise(r => setTimeout(r, 1000));
}
assert.ok(fs.existsSync(out), "the window never finished its check"); await new Promise(r => setTimeout(r, 500));
const r = JSON.parse(fs.readFileSync(out, "utf8")); console.log(how, r, "black windows seen:", [...windows]);
assert.ok(r.install, "it never had to install Claude Code"); assert.equal(r.exe, true, "claude.exe isn't in the usual folder"); assert.match(r.version, /\d+\.\d+/); assert.match(r.signin, /^https:\/\/claude\.(ai|com)\//); assert.equal(r.store, how === "store"); assert.equal(windows.size, 0);
console.log(how + " passed"); process.exit(0);
