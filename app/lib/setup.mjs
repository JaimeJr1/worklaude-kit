// The setup the page asks for: install Claude Code, sign in to Claude, is Google Drive connected, one notification.
// The page shows text from strangers, so nothing here takes a program, path, address or text from it: every program and
// argument below is fixed. A login code, token, Claude's own files and the login command's output are never read.
import cp from "node:child_process"; import fs from "node:fs"; import path from "node:path";
import {cleanEnv, endTree, win, WlError} from "./common.mjs";
import * as rules from "./rules.mjs";

export const CONNECTORS = "https://claude.ai/settings/connectors";
const MAC_INSTALL = "set -o pipefail; /usr/bin/curl -fsSL https://claude.ai/install.sh | bash", WIN_INSTALL = "irm https://claude.ai/install.ps1 | iex";
const OFFLINE = /could not resolve|couldn't resolve|could not connect|couldn't connect|failed to connect|unable to connect|network is unreachable|name or service not known|no such host|remote name could not be resolved|curl: \((6|7|28|35|56)\)|timed out|offline/i;
const SECRETS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];

// Anthropic's own installer, as one fixed command line.
export function installCommand(platform = process.platform, env = process.env){
  if (platform === "win32"){
    const root = String(env.SystemRoot || env.windir || "C:\\Windows");
    return {cmd: path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", WIN_INSTALL]};
  }
  return {cmd: "/bin/bash", args: ["-c", MAC_INSTALL]};
}
const shq = s => "'" + String(s).replace(/'/g, "'\\''") + "'";   // one word for bash
const psq = s => "'" + String(s).replace(/'/g, "''") + "'";      // one word for PowerShell
// What a new terminal window runs. Only the path to Claude Code is not a constant; the keys are removed first, as everywhere.
export function terminalScript(parts, platform = process.platform){
  if (parts.some(p => typeof p !== "string" || !p || /[\u0000-\u001f\u007f]/.test(p))) throw new WlError("failed", "Claude Code isn't where it should be.");
  if (platform === "win32") return `Remove-Item ${SECRETS.map(k => "Env:" + k).join(",")} -ErrorAction SilentlyContinue; & ${parts.map(psq).join(" ")} auth login --claudeai`;
  return `#!/bin/bash\nunset ${SECRETS.join(" ")}\nclear\necho "Sign in to Claude here. When it says you are signed in, close this window."\necho\n${parts.map(shq).join(" ")} auth login --claudeai\necho\necho "You can close this window and go back to the app."\n`;
}
// Opens {file} (a Mac: the system's own open) or {cmd, args} (Windows: a window of its own).
function openHere(spec){
  return new Promise((ok, no) => {
    const c = spec.file ? cp.spawn("/usr/bin/open", [spec.file], {stdio: "ignore"}) : cp.spawn(spec.cmd, spec.args, {detached: true, stdio: "ignore", windowsHide: false, shell: false});
    c.on("error", () => no(new WlError("terminal_failed", "The sign-in window didn't open."))); c.on("close", code => code ? no(new WlError("terminal_failed", "The sign-in window didn't open.")) : ok());
    c.on("spawn", () => { if (!spec.file){ c.unref(); ok(); } });
  });
}

export function createSetup({claude, env, home, tmp, openLink, openTerminal = openHere, notify, install, platform = process.platform, log = () => {},
  installMs = 5 * 6e4, signInMs = 5 * 6e4, driveMs = 2e4, statusMs = 15e3, cleanupMs = 10 * 6e4, gapMs = 3000, noteMs = 60000, needsMs = 10000}){
  const E = cleanEnv(env, home), procs = new Set(), folders = new Map();
  for (const k of ["BASH_ENV", "ENV"]) delete E[k]; // bash would run what they name before Anthropic's installer
  let sign = null, installing = null;
  // The page shows text from strangers. If it were ever taken over, it still can't cover the screen with windows or start a program a hundred times.
  const opened = {}, soon = (what, ms) => { const t = Date.now(); if (t - (opened[what] || 0) < ms) return true; opened[what] = t; return false; };
  const oneAtATime = f => { let now = null, next = null; return () => { // a call while one runs shares the next one: the one running may have begun before what the caller did
    if (!now){ const p = now = f().finally(() => { if (now === p) now = null; }); return p; }
    return next ||= now.catch(() => {}).then(() => { next = null; return now = f().finally(() => { now = null; }); });
  }; };
  install = install || (() => installCommand(platform, E));

  // One short program, with its output (all of it up to `cap`, or the last `cap` characters) and an end time.
  function run(spec, {ms, cap = 1e5, tail = false}){
    return new Promise(resolve => {
      let out = "", timedOut = false, over = false, child;
      try { fs.mkdirSync(tmp, {recursive: true}); child = cp.spawn(spec.cmd, [...(spec.pre || []), ...spec.args], {cwd: tmp, env: E, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false, detached: !win}); }
      catch { return resolve({code: null, out: "", timedOut: false}); }
      const p = {stop: () => endTree(child)}; procs.add(p);
      const fin = code => { if (over) return; over = true; clearTimeout(timer); procs.delete(p); resolve({code, out, timedOut}); };
      const add = d => { out += d; if (out.length > cap) out = tail ? out.slice(-cap) : out.slice(0, cap); };
      child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8"); child.stdout.on("data", add); child.stderr.on("data", add);
      child.on("error", () => fin(null));
      child.on("close", code => { endTree(child).then(() => fin(code)); }); // whatever it left behind goes too
      child.on("exit", code => { setTimeout(() => { endTree(child).then(() => setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); fin(code); }, 200)); }, 300); }); // a helper that holds the output open doesn't hold us
      const timer = setTimeout(() => { timedOut = true; p.stop().then(() => fin(null)); }, ms);
    });
  }
  const say = o => { try { log(o); } catch {} };

  const claudeState = oneAtATime(async () => {
    const none = {installed: false, signedIn: false, email: "", plan: "", other: false};
    try {
      const c = claude(); if (!c) return none;
      const r = await run({cmd: c.cmd, pre: c.pre, args: ["auth", "status"]}, {ms: statusMs});
      let s = {}; try { s = JSON.parse(r.out); } catch {}
      if (!s || typeof s !== "object" || Array.isArray(s) || s.loggedIn !== true) return {...none, installed: true};
      const mine = s.authMethod === "claude.ai", text = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
      return {installed: true, signedIn: mine, email: mine ? text(s.email, 254) : "", plan: mine ? text(s.subscriptionType, 40) : "", other: !mine};
    } catch { return {...none, installed: true}; }
  });

  const works = async () => { const c = claude(); if (!c) return false; const r = await run({cmd: c.cmd, pre: c.pre, args: ["--version"]}, {ms: statusMs}); return r.code === 0 && /\d+\.\d+/.test(r.out); };
  function installClaude(){
    if (installing) return installing;
    return installing = (async () => {
      try {
        if (claude()) return true;
        const spec = install(); if (!spec) throw new WlError("install_failed", "Claude Code didn't install.");
        const r = await run(spec, {ms: installMs, cap: 300, tail: true});
        say({install: r.timedOut ? "timeout" : r.code});
        if ((r.timedOut || r.code !== 0) && await works()) return true; // it complained, but Claude Code is there and starts
        if (r.timedOut) throw new WlError("install_failed", "Claude Code didn't install.");
        if (r.code !== 0) throw new WlError(OFFLINE.test(r.out) ? "offline" : "install_failed", OFFLINE.test(r.out) ? "No internet." : "Claude Code didn't install.");
        if (!claude()) throw new WlError("install_failed", "Claude Code didn't install.");
        return true;
      } finally { installing = null; }
    })();
  }

  const stopOne = s => { s.why ||= "stopped"; if (s.child) endTree(s.child); };
  function signIn(){
    const prev = sign, mine = {why: "", child: null, done: null}; sign = mine;
    if (prev) stopOne(prev);
    mine.done = (async () => {
      try {
        if (prev) await prev.done;
        if (mine.why) return mine.why;
        const c = claude(); if (!c) return "failed";
        let child; try { child = cp.spawn(c.cmd, [...(c.pre || []), "auth", "login", "--claudeai"], {cwd: (fs.mkdirSync(tmp, {recursive: true}), tmp), env: E, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false, detached: !win}); child.stdout.resume(); child.stderr.resume(); /* thrown away unread: a login code can be in it */ } catch { return "failed"; }
        mine.child = child;
        const code = await new Promise(res => {
          const t = setTimeout(() => { mine.why ||= "timeout"; endTree(child); }, signInMs);
          child.on("error", () => { clearTimeout(t); res(null); }); child.on("exit", c => { clearTimeout(t); res(c); });
        });
        await endTree(child);
        if (mine.why) return mine.why;
        if (code !== 0) return "failed";
        const st = await claudeState();
        return mine.why || (st.signedIn ? "ok" : "failed");
      } finally { if (sign === mine) sign = null; }
    })().then(r => { say({signIn: r}); return r; });
    return mine.done;
  }
  const stopSignIn = async () => { const s = sign; if (s){ stopOne(s); await s.done; } return true; };

  const drop = dir => { const t = folders.get(dir); clearTimeout(t); folders.delete(dir); try { fs.rmSync(dir, {recursive: true, force: true}); } catch {} };
  async function signInOther(){
    const c = claude(); if (!c) throw new WlError("no_claude", "Claude Code isn't installed.");
    if (soon("window", gapMs)) return true;
    await stopSignIn(); // two ways of signing in at the same time would only confuse
    const parts = [c.cmd, ...(c.pre || [])];
    if (platform === "win32"){
      await openTerminal({cmd: path.win32.join(String(E.SystemRoot || E.windir || "C:\\Windows"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", terminalScript(parts, "win32")]});
      return true;
    }
    const script = terminalScript(parts, platform); // checked before anything is written
    fs.mkdirSync(tmp, {recursive: true});
    const dir = fs.mkdtempSync(path.join(tmp, "wl-signin-")); fs.chmodSync(dir, 0o700);
    const file = path.join(dir, "sign-in.command");
    try { fs.writeFileSync(file, script, {mode: 0o700}); fs.chmodSync(file, 0o700); folders.set(dir, setTimeout(() => drop(dir), cleanupMs).unref()); await openTerminal({file}); }
    catch (e){ drop(dir); throw e instanceof WlError ? e : new WlError("terminal_failed", "The sign-in window didn't open."); }
    return true;
  }

  const driveState = oneAtATime(async () => {
    try {
      const c = claude(); if (!c) return "unknown";
      const r = await run({cmd: c.cmd, pre: c.pre, args: ["mcp", "list"]}, {ms: driveMs});
      if (r.timedOut || r.code !== 0 || !r.out.trim()) return "unknown";
      const line = r.out.split(/\r?\n/).find(l => l.startsWith("claude.ai Google Drive:"));
      if (!line) return "missing";
      const status = line.slice(line.lastIndexOf(" - ") + 3);
      if (/needs authentication/i.test(status)) return "expired";
      return /^\s*(?:✔|✓)?\s*Connected\s*$/.test(status) ? "connected" : "unknown";
    } catch { return "unknown"; }
  });

  const openConnectors = async () => { if (!soon("page", gapMs)) await openLink(CONNECTORS); return true; };
  async function notifyFound(kind, n, ...extra){
    const m = rules.notifyArgs(kind, n, ...extra), key = kind === "needs" ? "needs" : "note"; // each kind has its own time limit
    if (soon(key, key === "needs" ? needsMs : noteMs)) return false;
    try { const shown = await notify(m, kind) !== false; if (!shown) opened[key] = 0; return shown; } catch { opened[key] = 0; return false; }
  }

  async function stopAll(){
    await Promise.all([stopSignIn(), ...[...procs].map(p => p.stop())]);
    for (const dir of [...folders.keys()]) drop(dir);
  }
  return {claudeState, installClaude, signIn, stopSignIn, signInOther, driveState, openConnectors, notify: notifyFound, stopAll};
}

// What the app does for a notification, with the parts that need Electron given in. "found" is only shown. "needs" is for a person
// who isn't looking: nothing when the window is visible and focused; otherwise the notification AND a signal that works without
// notifications (Windows: the taskbar button flashes; Mac: the Dock icon bounces once). One failing never stops the other.
export function createAlerts({show, focused, flash, bounce, platform = process.platform, log = () => {}}){
  return async (m, kind) => {
    if (kind !== "needs"){ await show(m, false); return true; }
    if (focused()) return false;
    let done = false;
    try { await show(m, true); done = true; } catch (e){ log({notifyFailed: String(e && e.message || e).slice(0, 200)}); }
    try { if (platform === "win32") { flash(); done = true; } else if (platform === "darwin") { bounce(); done = true; } } catch (e){ log({signalFailed: String(e && e.message || e).slice(0, 200)}); }
    return done;
  };
}
