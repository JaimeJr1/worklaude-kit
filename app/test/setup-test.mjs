// Tests for app/lib/setup.mjs (installing Claude Code, signing in, Drive, the notification) with the stand-in for Claude
// Code and a stand-in installer. Nothing real is started: no installer, no sign-in, no terminal window. node app/test/setup-test.mjs
import cp from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {fileURLToPath} from "node:url";
import {createSetup, createAlerts, installCommand, terminalScript, CONNECTORS} from "../lib/setup.mjs";

const FAKE = fileURLToPath(new URL("./fake-claude.mjs", import.meta.url)), win = process.platform === "win32";
const nap = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const ok = (cond, what) => { if (!cond) failed++; console.log(cond ? "ok  " : "FAIL", what); };
const caught = async p => { try { await p; return null; } catch (e){ return e; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dead = async (pids, ms = 4000) => { for (let t = 0; t < ms; t += 50){ if (!pids.some(alive)) return true; await nap(50); } return false; };
const roots = [], logs = [], strays = new Set();

const INSTALLER = `import fs from "node:fs"; import path from "node:path"; import cp from "node:child_process";
const [mode, dir] = process.argv.slice(2), add = (f, t) => fs.appendFileSync(path.join(dir, f), t + "\\n");
add("runs.log", process.pid); add("env.log", JSON.stringify(Object.keys(process.env).filter(k => /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|BASH_ENV|ENV)$/i.test(k))));
if (mode === "ok"){ fs.writeFileSync(path.join(dir, "claude-here"), "1"); process.exit(0); }
if (mode === "fail"){ console.error("boom"); process.exit(1); }
if (mode === "offline"){ process.stderr.write("x".repeat(2000) + "curl: (6) Could not resolve host: claude.ai\\n"); process.exit(6); }
if (mode === "early"){ process.stderr.write("curl: (6) Could not resolve host" + "y".repeat(2000) + "\\n"); process.exit(1); }
if (mode === "nomark") process.exit(0);
if (mode === "grumble"){ fs.writeFileSync(path.join(dir, "claude-here"), "1"); process.exit(1); }
if (mode === "helper"){ fs.writeFileSync(path.join(dir, "claude-here"), "1"); const c = cp.spawn(process.execPath, ["-e", "setTimeout(() => {}, 15000)"], {stdio: ["ignore", "inherit", "inherit"]}); add("children.log", c.pid); c.unref(); process.exit(0); }
if (mode === "hang"){ add("children.log", cp.spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {stdio: "ignore"}).pid); setInterval(() => {}, 1000); }
`;
const LISTER = `import fs from "node:fs"; const [f] = process.argv.slice(2); const j = JSON.parse(fs.readFileSync(f, "utf8")); process.stdout.write(j.out); process.exit(j.code || 0);`;
const HANG = `require("fs").appendFileSync(process.env.WL_PIDS, process.pid + "\\n"); setInterval(() => {}, 1000)`;

function world(extra = {}){
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wl-setup-test-"))); roots.push(root);
  const w = {root, fake: path.join(root, "fake"), tmp: path.join(root, "tmp"), home: path.join(root, "home"), t: extra};
  for (const d of [w.fake, w.tmp, w.home]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(root, "install.mjs"), INSTALLER); fs.writeFileSync(path.join(root, "lister.mjs"), LISTER);
  const put = (f, v) => fs.writeFileSync(path.join(w.fake, f), JSON.stringify(v));
  w.mode = v => put("mode.json", v); w.mode({});
  const read = f => { try { return fs.readFileSync(path.join(f), "utf8").split("\n").filter(Boolean); } catch { return []; } };
  w.lines = f => read(path.join(root, f));
  w.log = () => read(path.join(w.fake, "calls.log")).map(l => JSON.parse(l));
  w.starts = (a, b) => w.log().filter(l => l.kind === "start" && l.args[0] === a && l.args[1] === b);
  w.pids = () => [...w.log().filter(l => l.kind === "start" || l.kind === "child").map(l => l.pid), ...w.lines("children.log").map(Number)];
  w.env = {...process.env, WL_FAKE_DIR: w.fake, WL_PIDS: path.join(root, "pids.log"), BASH_ENV: "/x", ENV: "/x", ANTHROPIC_API_KEY: "k", ANTHROPIC_AUTH_TOKEN: "t", CLAUDE_CODE_OAUTH_TOKEN: "o"};
  w.has = path.join(root, "claude-here"); // the installer makes this: that is when Claude Code "is there"
  w.opened = []; w.notes = []; w.links = [];
  w.use = (more = {}) => {
    w.setup = createSetup({claude: () => fs.existsSync(w.has) || extra.there !== false && !extra.absent ? {cmd: process.execPath, pre: [FAKE]} : null, env: w.env, home: w.home, tmp: w.tmp,
      openLink: async u => { w.links.push(u); }, openTerminal: async s => { w.opened.push(s); }, notify: async m => { w.notes.push(m); },
      install: () => ({cmd: process.execPath, args: [path.join(root, "install.mjs"), w.imode || "ok", root]}), log: o => logs.push(JSON.stringify(o)),
      signInMs: 3000, installMs: 3000, driveMs: 3000, statusMs: 3000, cleanupMs: 400, gapMs: 0, noteMs: 0, ...more});
    return w.setup;
  };
  if (extra.absent) fs.rmSync(w.has, {force: true});
  return w;
}
const absent = more => { const w = world({absent: true}); w.use(more); return w; };
const done = async w => { await w.setup.stopAll(); for (const p of w.pids()) if (alive(p)) strays.add(p); };

// ---- the state of Claude
{
  const w = world(); const s = w.use();
  const a = await s.claudeState();
  ok(a.installed === true && a.signedIn === true && a.email === "test@example.com" && a.plan === "pro" && a.other === false, "signed in: installed, signedIn, e-mail, plan, other false");
  w.mode({signedOut: true}); const b = await s.claudeState();
  ok(b.installed && !b.signedIn && !b.other && b.email === "" && b.plan === "", "signed out: installed, not signed in, nothing else");
  w.mode({authMethod: "api_key"}); const c = await s.claudeState();
  ok(c.installed && !c.signedIn && c.other === true && c.email === "" && c.plan === "", "signed in with an API key counts as other, and shows no e-mail or plan");
  await done(w);
}
{
  const w = world({absent: true}); const s = w.use();
  const a = await s.claudeState();
  ok(a.installed === false && !a.signedIn && !a.other && !w.log().length, "no Claude Code: installed false, and nothing is started");
  ok((await s.driveState()) === "unknown", "no Claude Code: Drive is unknown");
}
{
  const w = world(); const s = w.use({claude: () => ({cmd: path.join(w.root, "not-there")}), statusMs: 500});
  const a = await caught(s.claudeState()), r = await s.claudeState();
  ok(!a && r.installed === true && !r.signedIn && !r.other, "a program that can't start: no throw, not signed in");
}
{
  const w = world(); const h = {cmd: process.execPath, pre: ["-e", HANG]}; const s = w.use({claude: () => h, statusMs: 400});
  const t = Date.now(), r = await s.claudeState(), pids = w.lines("pids.log").map(Number);
  ok(r.installed && !r.signedIn && Date.now() - t < 3000 && pids.length === 1, "a status that never answers ends after its time limit as not signed in");
  ok(await dead(pids), "and the program is gone");
  ok(JSON.stringify(await w.use({claude: () => ({cmd: process.execPath, pre: ["-e", "console.log('not json')"]})}).claudeState()) === JSON.stringify({installed: true, signedIn: false, email: "", plan: "", other: false}), "answers that aren't JSON: installed, not signed in");
}

// ---- signing in
{
  const w = world(); const s = w.use(); w.mode({signedOut: true});
  const r = await s.signIn();
  ok(r === "ok", "signIn: \"ok\" when the login ends well and Claude says signed in");
  const st = await s.claudeState(); ok(st.signedIn && st.email === "test@example.com", "and the state shows it");
  ok(JSON.stringify(w.starts("auth", "login")[0].args) === JSON.stringify(["auth", "login", "--claudeai"]), "it runs exactly: auth login --claudeai");
  ok((await s.stopSignIn()) === true, "stopSignIn with nothing running is fine");
  await done(w);
}
{
  const w = world(); const s = w.use(); w.mode({signedOut: true, login: "fail"});
  ok((await s.signIn()) === "failed", "signIn: \"failed\" when the login ends badly");
  w.mode({authMethod: "api_key", signedOut: false, loginMs: 20});
  ok((await w.use().signIn()) === "failed", "signIn: a login that ends well but leaves an API-key sign-in is \"failed\", not \"ok\"");
  ok((await absent().setup.signIn()) === "failed", "signIn: no Claude Code is \"failed\"");
  await done(w);
}
{
  const w = world(); const s = w.use({signInMs: 700}); w.mode({signedOut: true, login: "never"});
  const t = Date.now(), r = await s.signIn(), pids = w.pids();
  ok(r === "timeout" && Date.now() - t < 5000, "a login that never ends: \"timeout\" after the time limit");
  ok(pids.length >= 2 && await dead(pids), "and the login and what it started are gone (" + pids.length + " process ids)");
  ok((await s.claudeState()).signedIn === false, "still signed out");
  await done(w);
}
{
  const w = world(); const s = w.use({signInMs: 20000}); w.mode({signedOut: true, login: "never"});
  const p = s.signIn(); for (let i = 0; i < 100 && w.pids().length < 2; i++) await nap(50);
  const pids = w.pids(); ok(pids.length >= 2 && pids.every(alive), "a login is running with its own child");
  const [r, again] = [await Promise.all([s.stopSignIn(), p]).then(x => x[1]), await s.stopSignIn()];
  ok(r === "stopped" && again === true, "stopSignIn: the login answers \"stopped\", and stopping again is fine");
  ok(await dead(pids), "nothing is left running");
  const q = s.signIn(); await nap(300); await s.stopSignIn(); ok((await q) === "stopped", "a new sign-in can follow a stopped one");
  await done(w);
}
{
  const w = world(); const s = w.use({signInMs: 20000}); w.mode({signedOut: true, login: "never"});
  const a = s.signIn(); for (let i = 0; i < 100 && w.pids().length < 2; i++) await nap(50);
  const first = w.pids(), b = s.signIn(), ra = await a;
  ok(ra === "stopped" && await dead(first), "a second signIn stops the first one completely");
  for (let i = 0; i < 100 && w.pids().length < first.length + 2; i++) await nap(50);
  const second = w.pids().filter(p => !first.includes(p)); ok(second.length >= 2 && second.every(alive) && first.every(p => !alive(p)), "and only the second is running");
  await s.stopSignIn(); ok((await b) === "stopped" && await dead(second), "stopped: nothing left");
  const three = [s.signIn(), s.signIn(), s.signIn()]; await nap(150); await s.stopSignIn();
  ok((await Promise.all(three)).every(x => x === "stopped"), "three at once: they all end \"stopped\"");
  ok(await dead(w.pids()), "and no process of any of them is left");
  await done(w);
}
{
  const w = world(); const s = w.use({signInMs: 20000}); w.mode({signedOut: true, login: "never"});
  const a = s.signIn(); for (let i = 0; i < 100 && w.pids().length < 2; i++) await nap(50);
  await s.stopAll(); ok((await a) === "stopped" && await dead(w.pids()), "stopAll (quitting) ends a sign-in with everything it started");
  const ids = s.signIn(); await s.stopAll(); ok((await ids) === "stopped", "stopAll right at the start of a sign-in");
  await done(w);
}

// ---- the installer
const cmdOf = (w, mode) => { w.imode = mode; return w.setup.installClaude(); };
{
  const w = world({absent: true}); const s = w.use();
  ok((await cmdOf(w, "ok")) === true && fs.existsSync(w.has), "installClaude: true when it ran and Claude Code is there after");
  ok((await s.installClaude()) === true && w.lines("runs.log").length === 1, "with Claude Code there it does nothing and runs nothing");
  ok(JSON.stringify(w.lines("env.log")) === JSON.stringify(["[]"]), "the installer has no ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or CLAUDE_CODE_OAUTH_TOKEN");
}
{
  const w = world({absent: true}); w.use();
  let e = await caught(cmdOf(w, "fail")); ok(e && e.code === "install_failed", "installer fails: install_failed");
  e = await caught(cmdOf(w, "offline")); ok(e && e.code === "offline", "no internet (said at the end of the output): offline");
  e = await caught(cmdOf(w, "early")); ok(e && e.code === "install_failed", "only the last 300 characters count for \"offline\"");
  e = await caught(cmdOf(w, "nomark")); ok(e && e.code === "install_failed", "installer says fine but Claude Code isn't there: install_failed");
  ok((await cmdOf(w, "ok")) === true, "and after a failure it can be tried again");
}
{
  const w = world({absent: true}); w.use({installMs: 500}); const t = Date.now();
  const e = await caught(cmdOf(w, "hang"));
  ok(e && e.code === "install_failed" && Date.now() - t < 4500, "an installer that hangs ends at its time limit: install_failed");
  ok(await dead([...w.lines("runs.log").map(Number), ...w.lines("children.log").map(Number)]) && w.lines("children.log").length === 1, "and it, with what it started, is gone");
}
{
  const w = world({absent: true}); const s = w.use(); w.imode = "ok";
  const [a, b] = [s.installClaude(), s.installClaude()];
  ok((await Promise.all([a, b])).every(x => x === true) && w.lines("runs.log").length === 1, "two installs at once: one installer runs, both get its answer");
  const x = createSetup({claude: () => null, env: w.env, home: w.home, tmp: w.tmp, openLink() {}, notify() {}, install: () => null});
  const e = await caught(x.installClaude()); ok(e && e.code === "install_failed", "no installer command: install_failed");
}
{
  const w = world({absent: true}); const s = w.use({installMs: 1500}); w.imode = "hang";
  const p = caught(s.installClaude()); for (let i = 0; i < 100 && !w.lines("children.log").length; i++) await nap(50);
  const ids = [...w.lines("runs.log").map(Number), ...w.lines("children.log").map(Number)];
  await s.stopSignIn(); await nap(300); ok(ids.every(alive), "stopSignIn (the page going away) lets an install go on");
  await s.stopAll(); const e = await p; ok(e && e.code === "install_failed" && await dead(ids), "quitting ends an install and what it started");
}
{
  const mac = installCommand("darwin", {}), w = installCommand("win32", {SystemRoot: "C:\\Windows"});
  ok(mac.cmd === "/bin/bash" && JSON.stringify(mac.args) === JSON.stringify(["-c", "set -o pipefail; /usr/bin/curl -fsSL https://claude.ai/install.sh | bash"]), "Mac installer: /bin/bash -c with the fixed pipeline and pipefail");
  ok(w.cmd === "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" && JSON.stringify(w.args) === JSON.stringify(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"]), "Windows installer: the system's powershell.exe by full path, fixed arguments");
  ok(installCommand("win32", {PATH: "C:\\evil"}).cmd.startsWith("C:\\Windows\\System32\\"), "Windows folder falls back to C:\\Windows, never from PATH");
}

// ---- the other way to sign in (a terminal window)
{
  const w = world(); const s = w.use({platform: "darwin", claude: () => ({cmd: path.join(w.root, "it's here", "claude"), pre: []})});
  ok((await s.signInOther()) === true && w.opened.length === 1 && typeof w.opened[0].file === "string", "signInOther (Mac): opens one file with the system's open");
  const f = w.opened[0].file, txt = fs.readFileSync(f, "utf8"), dir = path.dirname(f);
  ok(path.dirname(dir) === w.tmp && path.basename(dir).startsWith("wl-signin-") && f.endsWith(".command"), "in a new folder of its own under the temporary folder, as a .command file");
  ok(win || ((fs.statSync(dir).mode & 0o777) === 0o700 && (fs.statSync(f).mode & 0o777) === 0o700), "folder and file are private (0700)");
  const q = path.join(w.root, "it's here", "claude").replace(/'/g, "'\\''");
  ok(txt.startsWith("#!/bin/bash\n") && txt.includes(`\n'${q}' auth login --claudeai\n`) && /\nunset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN\n/.test(txt), "fixed content, the path to Claude Code quoted, the keys removed first");
  await nap(900); ok(!fs.existsSync(dir), "it is removed after a while");
  await s.signInOther(); const d2 = path.dirname(w.opened[1].file); await s.stopAll(); ok(!fs.existsSync(d2), "and when the app quits");
}
if (!win){
  const w = world(), dir = path.join(w.root, `it's "a" $HOME \`x\` here`); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nprintf '%s|' "$@" > ${JSON.stringify(path.join(w.root, "ran.txt"))}\n`, {mode: 0o700});
  const s = w.use({platform: "darwin", claude: () => ({cmd: path.join(dir, "claude"), pre: []})}); await s.signInOther();
  const r = cp.spawnSync("/bin/bash", [w.opened[0].file], {env: {...process.env, ANTHROPIC_API_KEY: "k"}, encoding: "utf8"});
  ok(r.status === 0 && fs.readFileSync(path.join(w.root, "ran.txt"), "utf8") === "auth|login|--claudeai|", "the quoted path runs, even with quotes, spaces and $ in it");
  await s.stopAll();
}
{
  const w = world(); const s = w.use({platform: "win32", env: {...w.env, SystemRoot: "C:\\Windows"}, claude: () => ({cmd: "C:\\Users\\it's me\\.local\\bin\\claude.exe", pre: []})});
  await s.signInOther(); const o = w.opened[0], c = o.args.at(-1);
  ok(o.cmd === "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" && JSON.stringify(o.args.slice(0, -1)) === JSON.stringify(["-NoProfile", "-ExecutionPolicy", "Bypass", "-NoExit", "-Command"]), "signInOther (Windows): powershell in a window of its own, fixed arguments");
  ok(c.endsWith("& 'C:\\Users\\it''s me\\.local\\bin\\claude.exe' auth login --claudeai") && c.startsWith("Remove-Item Env:ANTHROPIC_API_KEY,Env:ANTHROPIC_AUTH_TOKEN,Env:CLAUDE_CODE_OAUTH_TOKEN"), "the path is quoted for PowerShell, the keys removed first");
  ok(w.opened.length === 1 && !fs.readdirSync(w.tmp).length, "nothing written on Windows");
}
{
  const w = world(); const bad = absent(), s = w.use({platform: "darwin", openTerminal: async () => { throw new Error("no"); }});
  const e = await caught(s.signInOther()); ok(e && e.code === "terminal_failed" && !fs.readdirSync(w.tmp).length, "the window didn't open: an error, and the folder is removed");
  const e2 = await caught(bad.setup.signInOther()); ok(e2 && e2.code === "no_claude", "no Claude Code: no_claude");
  ok(terminalScript(["/a/b"], "darwin").includes("'/a/b' auth login --claudeai"), "terminalScript quotes the path");
  let t = null; try { terminalScript(["/a\nb"]); } catch (x){ t = x; } ok(!!t, "terminalScript throws for a control character in the path");
}
{
  const w = world(); const s = w.use({platform: "darwin", signInMs: 20000}); w.mode({signedOut: true, login: "never"});
  const a = s.signIn(); for (let i = 0; i < 100 && w.pids().length < 2; i++) await nap(50);
  await s.signInOther(); ok((await a) === "stopped" && await dead(w.pids()), "the terminal sign-in replaces one running in the app");
  await done(w);
}

// ---- Google Drive
{
  const w = world(); const s = w.use();
  ok((await s.driveState()) === "connected", "driveState: connected");
  w.mode({connectors: {"Google Drive": "missing"}}); ok((await s.driveState()) === "missing", "missing: no such line");
  w.mode({connectors: {"Google Drive": "expired"}}); ok((await s.driveState()) === "expired", "expired: Needs authentication");
  w.mode({connectors: {"Google Drive": "connected", "Gmail": "missing"}}); ok((await s.driveState()) === "connected", "other connectors don't matter");
  ok(JSON.stringify(w.starts("mcp", "list")[0].args) === JSON.stringify(["mcp", "list"]), "it runs exactly: mcp list");
}
{
  const w = world(); const out = (text, code = 0) => { fs.writeFileSync(path.join(w.root, "l.json"), JSON.stringify({out: text, code})); return w.use({claude: () => ({cmd: process.execPath, pre: [path.join(w.root, "lister.mjs"), path.join(w.root, "l.json")]})}).driveState(); };
  const G = "claude.ai Google Drive: https://drivemcp.googleapis.com/mcp/v1 - ";
  ok(await out("Checking...\r\n" + G + "✔ Connected\r\n") === "connected", "a line with \\r\\n (Windows) still reads");
  ok(await out("x: y - ✔ Connected\nplugin:claude.ai Google Drive: u - ✔ Connected\n  " + G + "✔ Connected\n") === "missing", "only a line that starts with \"claude.ai Google Drive:\" counts");
  ok(await out(G + "✗ Failed to connect\n") === "unknown" && await out(G + "✘ Not connected\n") === "unknown", "anything unclear is unknown");
  ok(await out(G + "✔ Connected\n", 1) === "unknown" && await out("", 0) === "unknown", "a failed command or no output is unknown");
  ok(await out("No MCP servers configured.\n") === "missing", "other lines but not Drive: missing");
}
{
  const w = world(); const h = {cmd: process.execPath, pre: ["-e", HANG]}; const s = w.use({claude: () => h, driveMs: 400});
  const t = Date.now(); ok((await s.driveState()) === "unknown" && Date.now() - t < 3000, "a list that never ends: unknown after its time limit");
  ok(await dead(w.lines("pids.log").map(Number)), "and the program is gone");
}
{
  const w = world(); const h = {cmd: process.execPath, pre: ["-e", HANG]}; const s = w.use({claude: () => h, driveMs: 20000});
  const p = s.driveState(); for (let i = 0; i < 100 && !w.lines("pids.log").length; i++) await nap(50);
  await s.stopAll(); ok((await p) === "unknown" && await dead(w.lines("pids.log").map(Number)), "quitting ends a running check");
}
{
  const w = world(); const s = w.use();
  ok((await s.openConnectors("https://evil.example/", "x")) === true && JSON.stringify(w.links) === JSON.stringify(["https://claude.ai/settings/connectors"]) && CONNECTORS === "https://claude.ai/settings/connectors", "openConnectors opens exactly the connectors page, whatever it is given");
}

// ---- the notification
{
  const w = world(); const s = w.use();
  ok((await s.notify("found", 0)) === true && (await s.notify("found", 7)) === true && (await s.notify("found", 99)) === true && w.notes.length === 3, "notify: found with 0, 7 and 99");
  ok(w.notes.every(n => n.title === "Your first internships are here") && w.notes[1].body.includes("7") && w.notes[2].body.includes("99"), "title, and the number in the text");
  const bad = [["lost", 3], ["FOUND", 3], [undefined, 3], [{toString: () => "found"}, 3], ["found", "3"], ["found", 1.5], ["found", -1], ["found", 100], ["found", NaN], ["found", Infinity], ["found"], ["found", null], ["found", -0], ["found", 3n], ["found", [3]], ["found", {valueOf: () => 3}]];
  const errs = []; for (const a of bad) errs.push(await caught(s.notify(...a)));
  ok(errs.every(e => e && e.code === "not_allowed") && w.notes.length === 3, "anything else is refused, and nothing is shown (" + bad.length + " tries)");
  const f = w.use({notify: async () => { throw new Error("no"); }}); ok((await f.notify("found", 2)) === false, "a notification that can't be shown: false, no error");
}

// ---- the "needs you" notification
{
  const w = world(); const kinds = []; const s = w.use({notify: async (m, k) => { w.notes.push(m); kinds.push(k); }, noteMs: 60000, needsMs: 10000});
  ok((await s.notify("needs", 1)) === true && w.notes[0].title === "Claude needs you" && w.notes[0].body === "1 job needs you. Open the app to see it." && kinds[0] === "needs", "needs 1: fixed text, kind passed on");
  const w2 = world(); const s2 = w2.use({noteMs: 60000, needsMs: 0});
  await s2.notify("needs", 3); await s2.notify("needs", 99);
  ok(w2.notes[0].body === "3 jobs need you. Open the app to see them." && w2.notes[1].body === "99 jobs need you. Open the app to see them.", "needs 3 and 99: fixed text, plural");
  const bad = [["needs", 0], ["needs", 100], ["needs", 1.5], ["needs", -0], ["needs", -1], ["needs", "2"], ["needs", NaN], ["needs", Infinity], ["needs", null], ["needs"], ["NEEDS", 2], ["need", 2], ["found ", 2], ["needs", 2, "Claude needs you: evil"], ["found", 1, "x"]];
  const w3 = world(); const s3 = w3.use(); const errs = []; for (const a of bad) errs.push(await caught(s3.notify(...a)));
  ok(errs.every(e => e && e.code === "not_allowed") && w3.notes.length === 0, "needs: 0, 100, 1.5, -0, \"2\", NaN, other kinds and extra arguments are refused (" + bad.length + " tries)");
  const w4 = world(); const s4 = w4.use({noteMs: 60000, needsMs: 60000});
  ok((await s4.notify("found", 2)) === true && (await s4.notify("needs", 2)) === true && w4.notes.length === 2, "found and needs: neither swallows the other");
  ok((await s4.notify("found", 2)) === false && (await s4.notify("needs", 2)) === false && w4.notes.length === 2, "each kind keeps its own limit");
  const w5 = world(); const s5 = w5.use({noteMs: 60000, needsMs: 300});
  await s5.notify("needs", 1); ok((await s5.notify("needs", 1)) === false, "needs: a second one at once is skipped"); await nap(350);
  ok((await s5.notify("needs", 1)) === true && w5.notes.length === 2, "needs: shown again after its own, short limit");
  const w6 = world(); let skip = true; const s6 = w6.use({notify: async m => { w6.notes.push(m); return skip ? false : undefined; }, noteMs: 60000, needsMs: 60000});
  ok((await s6.notify("needs", 1)) === false, "a skipped alert answers false"); skip = false;
  ok((await s6.notify("needs", 1)) === true, "a skipped alert doesn't use up the limit");
  const f = w.use({notify: async () => { throw new Error("no"); }, needsMs: 0}); ok((await f.notify("needs", 2)) === false, "needs that can't be shown: false, no error");
}
// the alert: shown when the window isn't being looked at, plus a signal that needs no notifications
{
  const mk = o => { const e = {shown: [], flash: 0, bounce: 0, logs: []}; e.fn = createAlerts({show: async (m, n) => { if (o.showFails) throw new Error("denied"); e.shown.push([m.body, n]); }, focused: () => !!o.focused, flash: () => { if (o.flashFails) throw new Error("x"); e.flash++; }, bounce: () => { if (o.bounceFails) throw new Error("x"); e.bounce++; }, platform: o.platform || "darwin", log: l => e.logs.push(l)}); return e; };
  const m = {title: "t", body: "b"};
  let e = mk({focused: true}); ok((await e.fn(m, "needs")) === false && !e.shown.length && !e.flash && !e.bounce, "needs: nothing when the window is visible and focused");
  e = mk({focused: true}); ok((await e.fn(m, "found")) === true && e.shown.length === 1 && !e.bounce && !e.flash, "found: shown even when focused, and never a signal");
  e = mk({platform: "darwin"}); ok((await e.fn(m, "needs")) === true && e.shown[0][1] === true && e.bounce === 1 && e.flash === 0, "Mac: notification and one bounce");
  e = mk({platform: "win32"}); ok((await e.fn(m, "needs")) === true && e.shown.length === 1 && e.flash === 1 && e.bounce === 0, "Windows: notification and the taskbar flash");
  e = mk({platform: "linux"}); ok((await e.fn(m, "needs")) === true && e.shown.length === 1 && !e.flash && !e.bounce, "Linux: notification only");
  e = mk({platform: "darwin", showFails: true}); ok((await e.fn(m, "needs")) === true && e.bounce === 1 && e.logs.length === 1, "the notification fails: the bounce still happens, and it is logged");
  e = mk({platform: "win32", flashFails: true}); ok((await e.fn(m, "needs")) === true && e.shown.length === 1, "the flash fails: the notification stays");
  e = mk({platform: "win32", flashFails: true, showFails: true}); ok((await e.fn(m, "needs")) === false, "both fail: false, no error");
  e = mk({showFails: true}); ok(!!(await caught(e.fn(m, "found"))), "found: a failure still goes to the caller (which answers false)");
}

{
  const w = world({absent: true}); w.use({installMs: 12000}); const t = Date.now();
  ok((await cmdOf(w, "helper")) === true && Date.now() - t < 9000, "an installer that leaves a helper holding its output open doesn't hold us (" + (Date.now() - t) + " ms)");
  if (process.platform !== "win32") ok(await dead(w.lines("children.log").map(Number)), "and the helper is gone"); else for (const p of w.lines("children.log")) strays.add(Number(p));
}
{
  const w = world({absent: true}); w.use(); ok((await cmdOf(w, "grumble")) === true, "the installer complains, but Claude Code is there and starts: installed");
  const b = world({absent: true}); b.use(); b.mode({broken: true}); const e = await caught(cmdOf(b, "grumble")); ok(e && e.code === "install_failed", "it is there but doesn't start: install_failed");
}

// ---- limits
{
  const w = world(); const s = w.use({gapMs: 400, noteMs: 400});
  await Promise.all(Array.from({length: 40}, () => s.signInOther())); for (let i = 0; i < 40; i++){ await s.openConnectors(); await s.notify("found", 3); }
  ok(w.opened.length === 1 && w.links.length === 1 && w.notes.length === 1, "40 calls: one window, one page, one notification");
  await nap(450); await s.openConnectors(); ok(w.links.length === 2, "a little later it opens again");
  const all = await Promise.all(Array.from({length: 40}, () => s.driveState())), st = await Promise.all(Array.from({length: 40}, () => s.claudeState()));
  ok(w.starts("mcp", "list").length === 2 && w.starts("auth", "status").length === 2 && new Set(all).size === 1 && st.every(x => x.signedIn), "40 looks at Drive and 40 at the sign-in: two programs each");
  const first = s.claudeState(); await nap(30); w.mode({signedOut: true}); const second = await s.claudeState(); await first; ok(second.signedIn === false, "a look asked for after a change sees the change");
  await done(w);
}

// ---- the page tries things
{
  const w = world(); const s = w.use(); w.mode({signedOut: true});
  const evil = [path.join(w.root, "PWNED"), "; touch " + path.join(w.root, "PWNED2"), {cmd: "/bin/sh", args: ["-c", "touch " + path.join(w.root, "PWNED3")]}, ["-c", "x"], "https://evil.example/x"];
  for (const a of evil){ await s.claudeState(a); await s.driveState(a); await s.signIn(a).then(() => s.stopSignIn(a)); await s.installClaude(a); await s.openConnectors(a); }
  const all = JSON.stringify(w.log().map(l => l.args)), extra = [...w.lines("runs.log")];
  ok(!/PWNED|evil|"-c"|touch/.test(all) && fs.readdirSync(w.root).every(f => !/PWNED/.test(f)), "arguments from the page change nothing that is started");
  ok(JSON.stringify(w.links.filter(l => l !== CONNECTORS)) === "[]", "and no address from the page is opened");
  await done(w);
}
{
  const w = world(); const s = w.use(); w.mode({signedOut: true});
  await s.claudeState(); await s.driveState(); await s.signIn(); w.mode({}); await s.claudeState();
  const starts = w.log().filter(l => l.kind === "start");
  ok(starts.length >= 4 && starts.every(l => l.env.apiKey === false && l.env.authToken === false && l.env.oauth === false), "claude is started without ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN and CLAUDE_CODE_OAUTH_TOKEN (" + starts.length + " starts)");
  await done(w);
}
{
  const all = logs.join("\n");
  ok(!/SECRET|LOGIN-CODE|example\.com|oauth/i.test(all), "nothing the login or the account says is in the log (" + logs.length + " lines)");
}

for (const p of strays){ try { process.kill(p, "SIGKILL"); } catch {} }
for (const r of roots) fs.rmSync(r, {recursive: true, force: true, maxRetries: 20, retryDelay: 200});
console.log(failed ? `\n${failed} FAILED` : "\nsetup-test passed");
process.exit(failed ? 1 : 0);
