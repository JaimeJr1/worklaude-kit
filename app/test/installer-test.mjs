// Installs the app from the real installer in app/dist and uses it like somebody who has never had it. Only on GitHub's empty
// computers: the installed app takes no test settings, so anywhere else it would open the person's own account.
//   npm run dist --prefix app && WL_NEXT_VERSION=99.0.0 npm run dist --prefix app && node app/test/installer-test.mjs
import cp from "node:child_process"; import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {fileURLToPath} from "node:url";
if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted"){ console.log("SKIP installer-test: it only runs on GitHub's own computers"); process.exit(0); }
const win = process.platform === "win32", dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist"), home = os.homedir(), sleep = ms => new Promise(r => setTimeout(r, ms));
const data = win ? path.join(process.env.APPDATA, "io.github.workamigo") : path.join(home, "Library", "Application Support", "io.github.workamigo");
const claude = path.join(home, ".local", "bin", win ? "claude.exe" : "claude"), must = (ok, msg) => { if (!ok) throw new Error(msg); };
const sh = (cmd, args, o = {}) => { const r = cp.spawnSync(cmd, args, {encoding: "utf8", timeout: 240000, ...o}); return {code: r.status, out: (r.stdout || "") + (r.stderr || "")}; };
const running = re => (win ? sh("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"]) : sh("ps", ["-axo", "pid,command"])).out.split("\n").filter(l => re.test(l) && !/installer-test|Get-CimInstance/.test(l));
const until = async (what, f, ms = 60000) => { const end = Date.now() + ms; let last; while (Date.now() < end){ try { if (last = await f()) return last; } catch (e){ last = e.message; } await sleep(300); } throw new Error(`waited ${ms / 1000} s for ${what}` + (last ? ": " + last : "")); };
let bad = 0, exe = "";
async function check(name, f){ const t = Date.now(); try { const more = await f(); console.log(`ok   ${name}${more ? " (" + more + ")" : ""}, ${((Date.now() - t) / 1000).toFixed(1)} s`); } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 900)); } }

async function install(){
  if (win){
    const root = path.join(process.env.LOCALAPPDATA, "Programs"), size = d => { try { return fs.readdirSync(d, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).reduce((n, f) => n + fs.statSync(path.join(f.parentPath, f.name)).size, 0) / 1e6 | 0; } catch { return -1; } };
    const said = [], look = () => said.push(`${size(path.join(root, "workamigo"))} MB in place, ${fs.readdirSync(os.tmpdir()).filter(d => /^ns/i.test(d)).map(d => d + " " + size(path.join(os.tmpdir(), d)) + " MB").join(", ") || "nothing"} in Temp; running: ${running(/Workamigo|ns[a-z0-9]+\.tmp|tasklist|powershell|cmd\.exe/i).map(l => l.trim().slice(0, 160)).join(" / ")}`);
    // Programs the setup looks up must come from the Windows folder, not from the folder it was opened from: plant look-alikes there.
    const mark = path.join(os.tmpdir(), "wl-planted-ran"), planted = ["tasklist.bat", "tasklist.cmd", "tasklist.exe", "taskkill.bat", "taskkill.cmd", "findstr.bat", "findstr.cmd", "cmd.bat"].map(f => path.join(dist, f));
    fs.rmSync(mark, {force: true}); for (const f of planted) fs.writeFileSync(f, /\.(bat|cmd)$/.test(f) ? `@echo ran> "${mark}"\r\n` : "MZ not a program");
    const child = cp.spawn(path.join(dist, "Workamigo-Setup.exe"), ["/S"], {stdio: "ignore", cwd: dist}), ended = new Promise(r => child.once("exit", r)); let code = "open";
    for (let i = 0; i < 20 && code === "open"; i++){ code = await Promise.race([ended, sleep(30000).then(() => "open")]); if (code === "open") look(); }
    if (said.length) console.log("     it took long:\n     " + said.join("\n     ")); for (const f of planted) fs.rmSync(f, {force: true}); must(!fs.existsSync(mark), "the setup program started a program planted next to it"); must(code === 0, "the setup program: " + code); exe = fs.readdirSync(root).map(d => path.join(root, d, "Workamigo.exe")).find(f => fs.existsSync(f)); must(exe, "Workamigo.exe isn't in " + root); return;
  }
  const at = path.join(os.tmpdir(), "wl-dmg"), apps = path.join(home, "Applications"); fs.mkdirSync(apps, {recursive: true});
  let r = sh("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", at, path.join(dist, "Workamigo.dmg")]); must(r.code === 0, r.out);
  try { must(fs.readlinkSync(path.join(at, "Applications")) === "/Applications", "no Applications folder to drag it to"); r = sh("ditto", [path.join(at, "Workamigo.app"), path.join(apps, "Workamigo.app")]); must(r.code === 0, r.out); } finally { sh("hdiutil", ["detach", at, "-force"]); }
  exe = path.join(apps, "Workamigo.app", "Contents", "MacOS", "Workamigo");
}
async function open(env = {}){
  fs.rmSync(path.join(data, "DevToolsActivePort"), {force: true});
  const child = cp.spawn(exe, ["--remote-debugging-port=0"], {env: {...process.env, ...env}, stdio: "ignore", detached: !win}), ended = new Promise(r => child.once("exit", r));
  const port = await until("the app to open", () => { must(child.exitCode === null, "it ended with " + child.exitCode); return fs.readFileSync(path.join(data, "DevToolsActivePort"), "utf8").split("\n")[0]; });
  const page = await until("its page", async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page" && t.url.startsWith("wl-app:")));
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); let id = 0; const wait = new Map(), errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id){ wait.get(d.id)?.(d); wait.delete(d.id); } if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise(ok => { wait.set(++id, ok); ws.send(JSON.stringify({id, method, params})); }); await send("Runtime.enable");
  const run = async expression => { const r = (await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture: true})).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const close = async () => { run("window.close()").catch(() => {}); must(await Promise.race([ended.then(() => 1), sleep(20000)]) === 1, "the app didn't close"); };
  return {run, close, errors, child, ended, text: () => run(`document.querySelector("main").innerText`), press: sel => until(sel, () => run(`(e => e && !e.disabled && e.getClientRects().length ? (e.click(), true) : false)(document.querySelector(${JSON.stringify(sel)}))`))};
}

must(!fs.existsSync(data), "this computer had the app before");
await check("the installer puts the app in place, without asking for an administrator", async () => { await install(); return exe.replace(home, "~"); });
if (bad) process.exit(1);
let a;
await check("it opens on the first screen, and test settings are ignored", async () => {
  const trap = path.join(os.tmpdir(), "wl-trap"); a = await open({WL_HOME: trap, WL_DATA: trap, WL_CLAUDE: trap, WL_NODE: process.execPath, WL_LOG: path.join(trap, "log")});
  await until("the first screen", async () => /Get started/.test(await a.text())); must(!fs.existsSync(trap), "it used the test settings"); must(!a.errors.length, a.errors.join(" | ")); must((await a.run("HOST.platform")) === process.platform, "wrong computer"); must((await a.run("HOST.claudeState()")).installed === fs.existsSync(claude), "Claude Code"); });
await check("Get started, then Sign in: Claude Code is really installed, and the sign-in is waiting in the browser", async () => {
  must(!fs.existsSync(claude), "Claude Code was here before"); await a.press('[data-six="next"]'); await a.press('[data-six="signin"]');
  await until("Claude Code", () => fs.existsSync(claude), 300000); await until("the sign-in", () => running(/auth login/).length > 0, 60000).catch(async e => { throw new Error(e.message + ". On the page: " + (await a.text()).replace(/\s+/g, " ").slice(0, 400)); });
  return sh(claude, ["--version"]).out.trim(); });
await check("closing it ends everything it started", async () => { await a.close(); await until("no program left", () => !running(/auth login|Workamigo\.(app|exe)/).length, 15000).catch(e => { throw new Error(e.message + running(/auth login|Workamigo\.(app|exe)/).join(" | ").slice(0, 400)); }); });
await check("it opens again where the person was, with Claude Code there", async () => { a = await open(); await until("the sign-in screen", async () => /Sign in to Claude/.test(await a.text())); must((await a.run("HOST.claudeState()")).installed, "it doesn't see Claude Code"); must(!a.errors.length, a.errors.join(" | ")); await a.close(); });
await check("the program can't be used to run something else", () => { const mark = path.join(os.tmpdir(), "wl-ran"); fs.writeFileSync(mark + ".js", `require("fs").writeFileSync(${JSON.stringify(mark)}, "1")`);
  for (const env of [{ELECTRON_RUN_AS_NODE: "1"}, {NODE_OPTIONS: "--require " + mark + ".js"}]){ const c = cp.spawnSync(exe, [mark + ".js"], {env: {...process.env, ...env}, timeout: 8000, stdio: "ignore", killSignal: "SIGKILL"}); void c; if (win) sh("taskkill", ["/IM", "Workamigo.exe", "/T", "/F"]); must(!fs.existsSync(mark), Object.keys(env)[0] + " ran a script"); } });
await check("a changed app file is refused", async () => {
  const asar = win ? path.join(path.dirname(exe), "resources", "app.asar") : path.join(path.dirname(exe), "..", "Resources", "app.asar"), was = fs.readFileSync(asar), now = Buffer.from(was), i = now.indexOf("Workamigo: one window"); must(i > 0, "the text to change isn't there"); now.write("X", i);
  fs.writeFileSync(asar, now); try { fs.rmSync(path.join(data, "DevToolsActivePort"), {force: true}); const c = cp.spawn(exe, ["--remote-debugging-port=0"], {stdio: "ignore"}); const code = await Promise.race([new Promise(r => c.once("exit", (n, s) => r(n ?? s))), sleep(12000).then(() => "open")]); if (code === "open") c.kill("SIGKILL"); must(code !== "open" && code !== 0, "it opened: " + code); return "ended with " + code; } finally { fs.writeFileSync(asar, was); if (win) sh("taskkill", ["/IM", "Workamigo.exe", "/T", "/F"]); } });
if (win) await check("installed while the app is open: the setup program closes it first", async () => { a = await open(); await install(); must(await Promise.race([a.ended.then(() => 1), sleep(5000)]) === 1, "the old one is still open"); });
await check("installed again over itself: still where the person was, and nothing of theirs deleted", async () => { const mine = path.join(data, "keep-me.txt"); fs.writeFileSync(mine, "x"); await install(); must(fs.existsSync(mine), "an update deleted the app's data"); a = await open(); await until("the sign-in screen", async () => /Sign in to Claude/.test(await a.text())); await a.close(); });
// Updates, for real: a local server stands in for GitHub, and the installed app is pointed at it.
{
  const next = path.join(dist, "..", "dist-next"), yml = win ? "latest.yml" : "latest-mac.yml", want = (/^version: (.+)$/m.exec(fs.readFileSync(path.join(next, yml), "utf8")) || [])[1].trim(), asked = []; let harm = false, down = false;
  const server = http.createServer((q, r) => { const f = path.basename(new URL(q.url, "http://x").pathname), at = path.join(next, f); asked.push(f); if (down){ r.writeHead(503).end(); return; } if (!fs.existsSync(at)){ r.writeHead(404).end(); return; }
    let body = fs.readFileSync(at); if (harm && /\.(exe|zip)$/.test(f)){ body = Buffer.from(body); body[body.length >> 1] ^= 255; }
    const m = /^bytes=(\d+)-(\d+)$/.exec(q.headers.range || ""); if (m){ const a = +m[1], b = Math.min(+m[2], body.length - 1); r.writeHead(206, {"content-range": `bytes ${a}-${b}/${body.length}`, "content-length": b - a + 1}); r.end(body.subarray(a, b + 1)); } else { r.writeHead(200, {"content-length": body.length}); r.end(body); } });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const point = () => fs.writeFileSync(path.join(path.dirname(exe), ...(win ? ["resources"] : ["..", "Resources"]), "app-update.yml"), `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: workamigo-updater\n`);
  const version = () => win ? sh("powershell", ["-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo.ProductVersion`]).out.trim().replace(/^(\d+\.\d+\.\d+)\.0$/, "$1") : sh("plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(path.dirname(exe), "..", "Info.plist")]).out.trim();
  const state = () => a.run("HOST.updateState()"), was = version(), away = () => { if (win) sh("taskkill", ["/IM", "Workamigo.exe", "/T", "/F"]); };
  await check("a server that is down: the app says nothing and works", async () => { down = true; point(); a = await open(); await until("a look for updates", () => asked.length, 60000); await sleep(4000); must((await state()).status === "none", JSON.stringify(await state())); must(!/update/i.test(await a.text()), "it says something about updates"); await a.close(); down = false; });
  if (!win && !/TeamIdentifier=not set/.test(sh("codesign", ["-dv", path.join(path.dirname(exe), "..", "..")]).out)) console.log("     a signed Mac copy: its own update has to be tried by hand, with two signed versions");
  else if (!win) await check("an unsigned Mac copy only says that a new version is there, and downloads nothing", async () => { asked.length = 0; a = await open(); await until("the news", async () => (await state()).status === "manual", 60000); must((await state()).version === want && !asked.some(f => /zip|dmg/.test(f)), asked.join()); await a.close(); must(version() === was, "it changed itself"); });
  else {
    await check("a damaged update is not installed", async () => { harm = true; asked.length = 0; a = await open(); await until("the download to be refused", async () => asked.some(f => /\.exe$/.test(f)) && (await state()).status === "none", 180000); await a.close(); await sleep(5000); must(version() === was, "it became " + version()); harm = false; });
    await check("a good one is downloaded quietly; the button installs it, and the app opens again", async () => { a = await open(); await until("the update", async () => (await state()).status === "ready", 180000); must((await state()).version === want, JSON.stringify(await state())); const b = a; b.run("HOST.updateNow()").catch(() => {}); await Promise.race([b.ended, sleep(60000).then(() => { throw new Error("the app didn't close"); })]);
      await until("the new version", () => version() === want, 180000); await until("the app to open again", () => running(/Workamigo\.exe/).length > 0, 60000); away(); a = await open(); await until("the sign-in screen", async () => /Sign in to Claude/.test(await a.text())); await a.close(); return was + " to " + version(); });
    await check("without the button it is installed when the app is closed", async () => { await install(); must(version() === was, "the older one isn't back: " + version()); point(); a = await open(); await until("the update", async () => (await state()).status === "ready", 180000); await a.close(); await until("the new version", () => version() === want, 180000); });
  }
  server.close();
}
if (win) await check("removing it takes the program and the app's saved data away, and leaves the person's own files", async () => {
  const mine = path.join(home, ".workamigo"); fs.mkdirSync(mine, {recursive: true}); fs.writeFileSync(path.join(mine, "cv.pdf"), "x");
  const cache = path.join(process.env.LOCALAPPDATA, "workamigo-updater"), things = [path.join(data, "drive-files", "a.json"), path.join(data, "Local Storage", "leveldb", "000003.log"), path.join(data, "settings.json"), path.join(cache, "pending", "x.exe")];
  for (const f of things){ fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, "{}"); }
  const un = fs.readdirSync(path.dirname(exe)).find(f => /^Uninstall.*\.exe$/.test(f)); must(un, "no uninstaller"); sh(path.join(path.dirname(exe), un), ["/S"]); await until("the program to go", () => !fs.existsSync(exe));
  must(fs.existsSync(path.join(mine, "cv.pdf")), "the person's CV is gone"); for (const f of things) must(!fs.existsSync(f), f + " is still there");
  must(!fs.existsSync(data), "the app's data folder is still there"); must(!fs.existsSync(cache), "the updater's folder is still there"); });
console.log(bad ? `\n${bad} failed` : "\ninstaller-test passed"); process.exit(bad ? 1 : 0);
