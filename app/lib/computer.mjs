// What the page may do on this computer: files, three programs, opening things, two web lookups. Every call is
// checked by rules.mjs first and uses the checked value. No shell anywhere: programs get their arguments as a list.
import cp from "node:child_process";
import fs from "node:fs";
import dns from "node:dns";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {StringDecoder} from "node:string_decoder";
import {WlError, win, dataDir} from "./common.mjs";
import * as rules from "./rules.mjs";
import {reachSettings} from "./reach.mjs";

const CLAUDE_EXT = "fcoeoabgfenejglbffodgkkbkcdhcgfn"; // "Claude" in the Chrome Web Store
const MAX_FILE = 64 * 1024 * 1024, MAX_LINE = 4 * 1024 * 1024;
const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)*(?:google\.com|gstatic\.com|googleusercontent\.com)$/;

// Where Chrome is on Windows. Windows ignores capitals in these names and really writes ProgramFiles; a copy of the environment doesn't, so look them up without capitals.
export const chromePlaces = E => ["programfiles", "programfiles(x86)", "localappdata"].map(n => E[Object.keys(E).find(k => k.toLowerCase() === n)]).filter(Boolean).map(d => path.win32.join(d, "Google", "Chrome", "Application", "chrome.exe"));

// extra (not in the plan's signature, for tests): launch(cmd, args) starts Chrome to show a page, chromePath names a stand-in program, curl and chrome are () => {cmd, pre} like claude, ext is () => is the extension there.
export function createComputer({home, tmp, claude, env, settings, openExternal, openPath, drag, focused = () => true, now = Date.now, fetch: doFetch, log = () => {}, launch, chromePath, chrome, ext, curl, lookup}){
  const ctx = {home, tmp, settings};
  const P = (p, how) => rules.filePath(p, how, ctx);
  const running = new Set();

  // ---- what the app saves in ~/.workamigo is for this person only: files 0600, folders 0700 (not on Windows) ----
  const wlDir = path.join(home, dataDir(home));
  const inWl = r => { if (win) return false; try { const b = fs.realpathSync.native(wlDir); return r === b || r.startsWith(b + path.sep); } catch { return false; } };
  const lock = (r, mode) => { if (inWl(r)) try { fs.chmodSync(r, mode); } catch {} };
  if (!win) try { if (fs.lstatSync(wlDir).isDirectory()) fs.chmodSync(wlDir, 0o700); } catch {} // an older version made it open to others

  // ---- files ----
  const enc = e => e === undefined || e === "utf8" ? "utf8" : e === "base64" ? "base64" : (() => { throw new WlError("bad_input", "Unknown encoding."); })();
  const bool = v => v === undefined ? false : typeof v === "boolean" ? v : (() => { throw new WlError("bad_input", "Expected true or false."); })();
  const files = {
    async exists(p){ try { await fs.promises.access(P(p, "exists")); return true; } catch (e){ if (e instanceof WlError) throw e; return false; } },
    async readFile(p, e){
      const r = P(p, "read"), en = enc(e);
      if ((await fs.promises.stat(r)).size > MAX_FILE) throw new WlError("too_big", "That file is too big.");
      return (await fs.promises.readFile(r)).toString(en);
    },
    async writeFile(p, data, e){
      const r = P(p, "write"); let buf;
      if (typeof data === "string") buf = Buffer.from(data, enc(e));
      else if (data instanceof Uint8Array) buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      else throw new WlError("bad_input", "Expected text or bytes.");
      if (buf.length > MAX_FILE) throw new WlError("too_big", "That is too big to save.");
      await fs.promises.writeFile(r, buf, {mode: 0o600}); lock(r, 0o600); // the mode only counts for a new file: an old one is tightened
    },
    async rm(p, o){ const r = P(p, "rm"), x = o || {}; await fs.promises.rm(r, {recursive: bool(x.recursive), force: bool(x.force)}); },
    async mkdir(p, o){ const r = P(p, "mkdir"); await fs.promises.mkdir(r, {recursive: bool((o || {}).recursive), mode: 0o700}); },
    async readdir(p){ return (await fs.promises.readdir(P(p, "list"), {withFileTypes: true})).map(d => ({name: d.name, isDirectory: d.isDirectory()})); },
    async copyFile(from, to){ const a = P(from, "read"), b = P(to, "write"); await fs.promises.copyFile(a, b); lock(b, 0o600); },
  };

  // ---- programs the app finds itself ----
  const E = env || process.env;
  const exists = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  function findChrome(){
    if (chrome){ const c = chrome(); return c && {app: c.cmd, bin: c.cmd, pre: c.pre || []}; }
    if (chromePath) return exists(chromePath) ? {app: chromePath, bin: chromePath} : null;
    if (process.platform === "darwin"){
      for (const base of ["/Applications", path.join(home, "Applications")]){
        const app = path.join(base, "Google Chrome.app"), bin = path.join(app, "Contents/MacOS/Google Chrome");
        if (exists(bin)) return {app, bin};
      }
      return null;
    }
    const list = win ? chromePlaces(E)
      : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"];
    const bin = list.find(exists); return bin ? {app: bin, bin} : null;
  }
  const curlCmd = curl || (() => ({cmd: win ? path.join(E.SystemRoot || E.SYSTEMROOT || "C:\\Windows", "System32", "curl.exe") : process.platform === "darwin" ? "/usr/bin/curl" : "curl", pre: []}));

  // ---- curl ----
  // One request per call, and curl never follows a redirect: the page reads the redirect address and asks again, so every
  // stop comes through the same check. The name is looked up here, a private answer is refused, and curl is told to use
  // that answer. No answer at all: curl doesn't start (it would look the name up itself, past the check).
  // At most 8 at once (the rest wait their turn) and at most 400 in ten minutes.
  const find = lookup || (async h => (await dns.promises.lookup(h, {all: true})).map(x => x.address));
  const WAIT = [], started = []; let active = 0;
  const next = () => { while (active < 8 && WAIT.length) WAIT.shift()(); };
  function runCurl(args, cb){
    const c = curlCmd(); if (!c) throw new WlError("no_curl", "curl isn't available.");
    const url = rules.curlArgs(args).at(-1), now = Date.now(), end = now + 15000, e = {chrome: false, over: false, child: null, curl: true};
    while (started.length && started[0] < now - 600000) started.shift();
    if (started.length >= 400) throw new WlError("not_allowed", "Too many checks for now. Try again in a few minutes.");
    started.push(now);
    const safe = (fn, ...a) => { try { if (fn) fn(...a); } catch (err){ log("callback failed: " + (err && err.code || "error")); } };
    e.done = new Promise(res => { e.finish = res; }); running.add(e);
    let slot = false, timer = null;
    const stop = (out, code, signal) => {
      if (e.over) return; e.over = true; running.delete(e); clearTimeout(timer);
      const at = WAIT.indexOf(e.go); if (at >= 0) WAIT.splice(at, 1);
      if (slot){ slot = false; active--; next(); }
      if (out) safe(cb.onOut, out); e.finish(); safe(cb.onExit, code, signal || null);
    };
    const once = async () => {
      const h = new URL(url).hostname; let ips = []; try { ips = await find(h); } catch {}
      if (e.over) return null;
      if (!Array.isArray(ips) || !ips.length) return {code: 6, out: ""}; // as curl says it for a name it can't find
      if (ips.some(ip => !rules.publicAddress(ip))) return {code: 7, out: ""};
      return new Promise(res => {
        const child = e.child = cp.spawn(c.cmd, [...(c.pre || []), "-g", "-s", "-m", String(Math.max(1, Math.ceil((end - Date.now()) / 1000))), "--proto", "=https", "-A", "Mozilla/5.0", "--resolve", `${h}:443:${ips.map(ip => ip.includes(":") ? `[${ip}]` : ip).join(",")}`, "-w", "\\n%{http_code} %{redirect_url}", url], {env: E, stdio: ["ignore", "pipe", "ignore"], windowsHide: true, shell: false});
        const dec = new StringDecoder("utf8"); let head = "", tail = "";
        const add = t => { if (head.length < 5e6) head += t; else tail = (tail + t).slice(-20000); }; // the last line stays whatever the page was
        child.stdout.on("data", d => add(dec.write(d))); child.on("error", () => res({code: 2, out: ""})); child.on("close", code => { add(dec.end()); res({code, out: head + tail}); });
      });
    };
    e.go = () => { if (e.over) return; slot = true; active++; once().then(r => { if (r) stop(r.out, r.code === null ? 1 : r.code); }).catch(() => stop("", 1)); };
    timer = setTimeout(() => { const k = e.child; stop("", 28); if (k && k.exitCode === null) k.kill("SIGKILL"); }, Math.max(1, end - Date.now())); // 15 seconds in all, waiting included
    timer.unref();
    if (active < 8) e.go(); else WAIT.push(e.go);
    e.kill = async () => { const k = e.child; stop("", null, "SIGTERM"); if (k && k.exitCode === null){ const gone = new Promise(r => k.once("close", r)); k.kill("SIGKILL"); await Promise.race([gone, new Promise(r => setTimeout(r, 2000).unref())]); } };
    return {pid: undefined, write: async () => {}, end: async () => {}, kill: e.kill};
  }

  // ---- spawn ----
  function spawn(name, args, o, cb){
    o = o || {}; cb = cb || {};
    if (name === "curl") return runCurl(args, cb);
    let cmd, pre = [], argv, ownDir = "";
    if (name === "claude"){
      const c = claude(); if (!c) throw new WlError("no_claude", "Claude Code isn't installed.");
      argv = rules.claudeArgs(args); cmd = c.cmd; pre = c.pre || [];
    } else if (name === "chrome"){
      const c = findChrome(); if (!c) throw new WlError("no_chrome", "Chrome isn't installed.");
      argv = rules.chromeArgs(args, home); cmd = c.bin; pre = c.pre || [];
    } else throw new WlError("not_allowed", "That program isn't allowed.");
    let cwd;
    if (o.cwd === undefined || o.cwd === null || o.cwd === ""){ cwd = path.join(home, dataDir(home)); fs.mkdirSync(cwd, {recursive: true, mode: 0o700}); if (name === "claude") cwd = P(cwd, "cwd"); }
    else cwd = P(o.cwd, "cwd");

    if (name === "chrome"){ // Chrome never sees the page's own file: it prints a harmless copy, in a folder the page can't reach
      const src = argv.at(-1).slice("file://".length), file = decodeURI(win ? src.replace(/^\//, "") : src);
      let html; try { if (fs.statSync(file).size > 20e6) throw 0; html = fs.readFileSync(file, "utf8"); } catch { throw new WlError("not_found", "The page to print isn't there."); }
      ownDir = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, "wl-print-"))); const f = path.join(ownDir, "page.html"); fs.writeFileSync(f, rules.printSafe(html), {mode: 0o600});
      argv = [...argv.slice(0, -1), pathToFileURL(f).href];
    }
    const at = name === "claude" ? argv.slice(0, argv.indexOf("--")).indexOf("--reach-upload") : -1;
    if (at >= 0){ // the one script, and the lock that keeps it to that one (reach.mjs), in a folder the page can't reach
      ownDir = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, "wl-reach-")));
      argv = [...argv.slice(0, at), "--settings", reachSettings(ownDir, Number(argv[at + 1])), ...argv.slice(at + 2)];
    }
    const e = {chrome: name === "claude" && argv.includes("--chrome"), exited: false, failed: false, done: null};
    e.done = new Promise(res => { e.finish = () => { if (ownDir) try { fs.rmSync(ownDir, {recursive: true, force: true}); } catch {} res(); }; });
    const child = cp.spawn(cmd, [...pre, ...argv], {cwd, env: E, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: false, detached: !win});
    e.child = child; running.add(e);
    const safe = (fn, ...a) => { try { if (fn) fn(...a); } catch (err){ log("callback failed: " + (err && err.code || "error")); } };
    const decOut = new StringDecoder("utf8"), decErr = new StringDecoder("utf8"); // a character split between two pieces stays whole
    child.stdout.on("data", c => { const t = decOut.write(c); if (t) safe(cb.onOut, t); });
    child.stderr.on("data", c => { const t = decErr.write(c); if (t) safe(cb.onErr, t); });
    child.stdin.on("error", () => {});
    child.on("error", err => { // could not start at all
      if (e.exited) return;
      e.failed = true; e.exited = true; running.delete(e); e.finish();
      safe(cb.onError, err && err.code === "ENOENT" ? "The program wasn't found." : "The program couldn't start.");
    });
    child.on("close", (code, signal) => {
      if (e.failed) return;
      e.exited = true; running.delete(e);
      const a = decOut.end(), b = decErr.end(); if (a) safe(cb.onOut, a); if (b) safe(cb.onErr, b);
      e.finish(); safe(cb.onExit, code, signal);
    });

    // `mcp serve`: each complete line is checked, and what is written is the checked version
    const mcp = name === "claude" && argv[0] === "mcp"; let held = "", ended = false;
    const raw = text => new Promise((res, rej) => child.stdin.write(text, err => err ? rej(new WlError("write_failed", "Couldn't write to the program.")) : res()));
    const kill = async () => {
      if (e.exited) return;
      const pid = child.pid;
      if (win){ if (pid) cp.execFile("taskkill", ["/pid", String(pid), "/T", "/F"], {windowsHide: true}, () => {}); else child.kill(); await Promise.race([e.done, new Promise(r => setTimeout(r, 6000).unref())]); return; }
      // a group of its own (detached): stop everything in it, then force whatever ignores that; the group may outlive the program that started it
      const sig = s => { try { process.kill(-pid, s); } catch { try { child.kill(s); } catch {} } };
      const group = () => { try { process.kill(-pid, 0); return true; } catch { return false; } };
      sig("SIGTERM");
      for (let ms = 0; ms < 6000 && group(); ms += 50){ if (ms === 1500) sig("SIGKILL"); await new Promise(r => setTimeout(r, 50)); }
      if (group()) sig("SIGKILL");
      await Promise.race([e.done, new Promise(r => setTimeout(r, 1000).unref())]);
    };
    e.kill = kill;
    return {
      pid: child.pid,
      write(text){
        if (ended) return Promise.reject(new WlError("write_failed", "Already closed."));
        if (typeof text !== "string") return Promise.reject(new WlError("bad_input", "Expected text."));
        if (!mcp) return raw(text);
        held += text;
        const lines = held.split("\n"); held = lines.pop();
        if (held.length > MAX_LINE || lines.some(l => l.length > MAX_LINE)){ held = ""; return Promise.reject(new WlError("not_allowed", "That message is too long.")); }
        try {
          const out = lines.map(l => l.replace(/\r$/, "")).filter(l => l.trim()).map(l => rules.mcpLine(l) + "\n");
          return out.length ? raw(out.join("")) : Promise.resolve();
        } catch (err){ held = ""; return Promise.reject(err); }
      },
      end(){ ended = true; held = ""; return new Promise(res => child.stdin.end(res)); }, // a half line is dropped, never sent
      kill,
    };
  }

  // ---- host ----
  function hasClaudeExt(){
    if (ext) return !!ext();
    const data = win ? path.join(home, "AppData", "Local", "Google", "Chrome", "User Data") : process.platform === "darwin" ? path.join(home, "Library", "Application Support", "Google", "Chrome") : path.join(home, ".config", "google-chrome");
    let ents = []; try { ents = fs.readdirSync(data, {withFileTypes: true}); } catch { return false; }
    return ents.some(d => d.isDirectory() && /^(Default|Profile \d+)$/.test(d.name) && fs.existsSync(path.join(data, d.name, "Extensions", CLAUDE_EXT)));
  }
  const startChrome = (cmd, args) => launch ? launch(cmd, args) : process.platform === "darwin"
    ? new Promise((res, rej) => cp.execFile(cmd, args, {timeout: 10000}, err => err ? rej(new WlError("chrome_failed", "Chrome didn't open.")) : res()))
    : new Promise((res, rej) => { const c = cp.spawn(cmd, args, {detached: true, stdio: "ignore", shell: false, windowsHide: true}); c.on("error", () => rej(new WlError("chrome_failed", "Chrome didn't open."))); c.on("spawn", () => { c.unref(); res(); }); });

  async function get(url, limit, ms = 10000){ // one GET; at most 3 hops, only between Google's own hosts; at most `limit` bytes
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms);
    try {
      let u = url;
      for (let hop = 0; hop < 4; hop++){
        const res = await doFetch(u, {redirect: "manual", signal: ac.signal, headers: {"user-agent": "Workamigo"}});
        if ([301, 302, 303, 307, 308].includes(res.status) && res.headers && res.headers.get && res.headers.get("location") && url.startsWith("https://www.google.com/")){
          const n = new URL(res.headers.get("location"), u);
          if (n.protocol !== "https:" || !GOOGLE_HOST.test(n.hostname) || n.username || n.password || n.port) return null;
          u = n.href; continue;
        }
        if (res.status !== 200 && res.ok !== true) return null;
        const len = Number(res.headers && res.headers.get && res.headers.get("content-length"));
        if (len > limit) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > limit ? null : buf;
      }
      return null;
    } catch { return null; } finally { clearTimeout(timer); }
  }

  let lastDrag = null;
  const host = {
    has(n){ return n === "chrome" ? !!findChrome() : n === "claude" ? !!claude() : n === "curl" ? !!curlCmd() : false; },
    hasClaudeExt,
    async openInChrome(url){
      const href = rules.chromeLink(url), c = findChrome();
      if (!c) throw new WlError("no_chrome", "Chrome isn't installed.");
      await startChrome(process.platform === "darwin" && !chromePath ? "/usr/bin/open" : c.bin, process.platform === "darwin" && !chromePath ? ["-a", c.app, ...(href ? [href] : [])] : (href ? [href] : []));
    },
    async openFile(p){
      const r = P(p, "open"), bad = await openPath(r);
      if (bad) throw new WlError("open_failed", "It didn't open.");
    },
    // A drag out of the window: the person's own, so not while the window is behind, and not again within half a second.
    async dragFile(p, sender){
      const r = rules.dragArgs(p, ctx);
      if (typeof drag !== "function" || !focused()) throw new WlError("not_allowed", "That needs you to be in the window.");
      const t = now(); if (lastDrag !== null && t - lastDrag < 500) throw new WlError("not_allowed", "Too quickly."); lastDrag = t;
      drag(r, sender); return true;
    },
    async openLink(url){ await openExternal(rules.link(url)); },
    async logo(domain){
      try {
        const d = rules.logoDomain(domain), buf = await get(`https://www.google.com/s2/favicons?domain=${d}&sz=128`, 1e6);
        return buf && buf.length ? buf.toString("base64") : "";
      } catch { return ""; }
    },
    async quote(){
      try {
        const buf = await get("https://zenquotes.io/api/today", 1e6, 10000); if (!buf) return [];
        const j = JSON.parse(buf.toString("utf8"));
        return (Array.isArray(j) ? j : []).slice(0, 1).filter(x => x && typeof x.q === "string" && typeof x.a === "string").map(x => ({q: x.q.slice(0, 1000), a: x.a.slice(0, 200)}));
      } catch { return []; }
    },
  };

  return {
    fs: files, spawn, host,
    busy: () => [...running].filter(e => e.chrome).length,
    stopAll: () => Promise.all([...running].map(e => e.kill())).then(() => {}),
    stopCurl: () => Promise.all([...running].filter(e => e.curl).map(e => e.kill())).then(() => {}), // the page that asked is gone
  };
}
