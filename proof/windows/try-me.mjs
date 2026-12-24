// The tests of stage 1, one after the other, on somebody's own Windows PC. try-me.ps1 gets Node and these files, starts
// this, and deletes the folder afterwards. Everything goes in that one folder; only Claude Code itself stays.
// node try-me.mjs <folder>         run everything, clean up, print the table
// node try-me.mjs clean <folder>   only clean up, after a run that was cut off
// WL_TRY_ME_UNATTENDED=1 (GitHub): leaves out what needs a person.
import {spawn, spawnSync} from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import readline from "node:readline"; import {fileURLToPath} from "node:url";
import {claudeBin, cleanEnv, driveCalls} from "../drive.mjs"; import {signIn, status, driveConnected} from "../sign-in-test.mjs"; import {countRoutines} from "./routines.mjs"; import {snapshot, restore, ps} from "./native-host.mjs";
const win = process.platform === "win32", only = process.argv[2] === "clean", work = path.resolve(process.argv[only ? 3 : 2] || ""), NAME = /^workamigo-test-[0-9a-f]{8}$/, alone = process.env.WL_TRY_ME_UNATTENDED === "1";
if (!NAME.test(path.basename(work)) || !fs.existsSync(work)) throw new Error("start this with try-me.ps1");
const proof = fileURLToPath(new URL("..", import.meta.url)), win0 = path.join(proof, "window"), conf = path.join(work, "claude"), stateFile = path.join(work, "state.json"), TESTED = "2.1.352", DRIVE_NAME = "Workamigo test (delete me)";
const usual = path.join(os.homedir(), ".local", "bin", win ? "claude.exe" : "claude"), nap = ms => new Promise(r => setTimeout(r, ms)), log = process.env.WL_TRY_ME_LOG || "", say = (...a) => { console.log(...a); if (log) try { fs.appendFileSync(log, a.join(" ") + "\n"); } catch {} }; // WL_TRY_ME_LOG: the same lines in a file, to follow a run from another computer
process.env.TEMP = process.env.TMP = process.env.TMPDIR = path.join(work, "tmp"); fs.mkdirSync(process.env.TEMP, {recursive: true});
const testEnv = () => ({...cleanEnv(), CLAUDE_CONFIG_DIR: conf, PROOF_USERDATA: path.join(work, "userdata")});
const load = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } }, keep = (s, f = stateFile) => fs.writeFileSync(f, JSON.stringify(s), {mode: 0o600});
const alive = p => { try { process.kill(p, 0); return true; } catch { return false; } }, hasClaude = () => { try { return claudeBin(); } catch { return ""; } };
const ownStatus = () => hasClaude() ? status() : {loggedIn: false, authMethod: ""};
const kindOf = exe => { try { const f = fs.openSync(exe, "r"), b = Buffer.alloc(4096); fs.readSync(f, b, 0, 4096, 0); fs.closeSync(f); const m = b.readUInt16LE(b.readUInt32LE(60) + 4); return m === 0xaa64 ? "arm64" : m === 0x8664 ? "x64" : ""; } catch { return ""; } }; // what a Windows program was built for

// What gets on the screen may end up in a photo: no address, e-mail, id, code or name.
const me = os.userInfo().username;
const safe = s => { let t = String(s || "").replace(/\x1b\[[0-9;]*m/g, "").replace(/\b[a-z]{2,}:\/\/\S+/gi, "<address>").replace(/[^\s@"'<]+@[^\s@"'>]+/g, "<e-mail>").replace(/(?:[a-z]:)?[\\/][^\s"']*[\\/][^\s"']*/gi, "<path>").replace(/[A-Za-z0-9_-]{20,}/g, "<id>"); if (me.length > 2) t = t.split(me).join("<name>"); return t.replace(/\s+/g, " ").trim(); };

// --- cleaning up: safe to run twice, and on a folder that a cut-off run left behind
const killTree = p => spawnSync("taskkill", ["/PID", String(p), "/T", "/F"], {windowsHide: true}), numbers = s => String(s || "").split(/\s+/).map(Number).filter(p => p && p !== process.pid);
async function clean(folder, s){
  const problems = [], c = path.join(folder, "claude"), env = {...cleanEnv(), CLAUDE_CONFIG_DIR: c}, bin = hasClaude();
  const stop = () => { // programs started from this folder, or told to use it. Not this one
    if (!win) return 0; const ids = numbers(ps("Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($env:WL_FIND, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | ForEach-Object { $_.ProcessId }; exit 0", {WL_FIND: folder}));
    ids.forEach(killTree); return ids.length;
  };
  stop();
  if (s.saving && bin) try { // only folders with the test's name, made since that run started
    const find = async () => { const a = (await driveCalls([{tool: "search_files", input: {query: `title = '${DRIVE_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and owner = 'me'`, excludeContentSnippets: true}}], {env})).answers[0]; if (!a.ok) throw new Error(a.error); return (a.value.files || []).filter(f => f.title === DRIVE_NAME && Date.parse(f.createdTime) > s.started - 6e4); };
    const left = await find(); if (left.length){ await driveCalls(left.map(f => ({tool: "trash_file", input: {fileId: f.id}})), {env}); await nap(4000); if ((await find()).length) throw new Error("still there"); }
  } catch { problems.push(`look in Google Drive for "${DRIVE_NAME}" and delete it`); }
  if (s.signing && bin){ if (status(c).loggedIn) spawnSync(bin, ["auth", "logout"], {env, windowsHide: true, timeout: 60000}); if (status(c).loggedIn) problems.push("the test sign-in is still there"); }
  stop(); if (win && !restore(s.native, folder)) problems.push("Claude's link to Chrome couldn't be put back. Starting Claude Code with --chrome renews it");
  keep({...s, cleaned: true}, path.join(folder, "state.json")); await nap(500); if (stop()){ await nap(1500); if (stop()) problems.push("a program of the test is still running: restart the PC"); }
  return problems;
}
const empty = () => { for (const d of ["claude", "tmp", "userdata", "packaged", "npm", "electron", path.relative(work, path.join(win0, "node_modules"))]) if (!d.startsWith("..")) try { fs.rmSync(path.join(work, d), {recursive: true, force: true, maxRetries: 5, retryDelay: 300}); } catch {} }; // PowerShell deletes the rest, but it can't delete very long paths
if (only){ const s = load(stateFile); if (s && !s.cleaned) for (const p of await clean(work, s)) say("  ! " + p); empty(); process.exit(0); }

// --- running things, and stopping with Ctrl+C
let stopped = false, current = null, asking = null; const rows = [], details = [];
class Stop extends Error {} const skip = why => { const e = new Error(why); e.skip = true; throw e; };
function onStop(){
  if (stopped) return; stopped = true; say("\nStopping and cleaning up. Please wait, don't close this window."); if (asking) asking(); if (current) current.kill();
  if (win) numbers(ps("Get-CimInstance Win32_Process -Filter \"ParentProcessId=$env:WL_PID\" | ForEach-Object { $_.ProcessId }; exit 0", {WL_PID: String(process.pid)})).forEach(killTree); // what runs without a window doesn't hear Ctrl+C
}
process.on("SIGINT", onStop); if (win) process.on("SIGBREAK", onStop);
function run(file, args, {env = testEnv(), cwd = work, ms = 6e5} = {}){
  return new Promise(resolve => {
    let out = "", late = false; const c = current = spawn(file, args, {env, cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true}), t = setTimeout(() => { late = true; c.kill(); }, ms);
    c.stdout.on("data", d => out += d); c.stderr.on("data", d => out += d); const end = code => { clearTimeout(t); current = null; resolve({code, out, late}); }; c.on("error", e => { out += e.code; end(-1); }); c.on("close", end);
  });
}
const test = (file, args, ms) => run(process.execPath, [path.join(proof, file), ...args], {ms});
function ask(text){ // resolves what was typed, in small letters
  if (log) try { fs.appendFileSync(log, "ASKED: " + text + "\n"); } catch {}
  return new Promise((ok, no) => { const r = readline.createInterface({input: process.stdin, output: process.stdout}); asking = () => { asking = null; r.close(); no(new Stop()); }; r.on("SIGINT", onStop); r.question(text, a => { asking = null; r.close(); ok(a.trim().toLowerCase()); }); });
}
const TOTAL = alone ? 4 : 10; let n = 0;
async function step(name, does, needs = true){
  n++; const t = Date.now(), row = {name, result: "skipped", s: 0, note: ""}; rows.push(row); if (stopped){ row.note = "stopped"; return false; }
  if (needs !== true){ row.note = needs; return false; }
  say(`\nStep ${n} of ${TOTAL}: ${name}`);
  try { row.note = await does() || ""; row.result = "pass"; } catch (e){ row.result = e.skip || stopped ? "skipped" : "FAIL"; row.note = stopped ? "stopped" : safe(e.message).slice(0, 90); if (e.more && !stopped) details.push([name, e.more]); }
  row.s = Math.round((Date.now() - t) / 1000); say(`  ${row.result}, ${row.s} s${row.note ? ". " + row.note : ""}`); return row.result === "pass";
}
function must(r, what){ // a test that ended badly: keep the few lines that say why
  if (r.code === 0 && !r.late) return r; const lines = r.out.split(/\r?\n/).map(l => l.trim()).filter(Boolean), at = lines.findIndex(l => /^\w*Error\b/.test(l)), bad = lines.filter(l => /^FAIL\b/.test(l)).map(l => l.replace(/, first difference.*/, ""));
  const e = new Error(r.late ? "took too long" : bad.length ? `${bad.length} of ${lines.filter(l => /^(ok|FAIL)\b/.test(l)).length} checks failed` : what); e.more = (bad.length ? bad : at >= 0 ? lines.slice(at, at + 3) : lines.slice(-2)).slice(0, 4).map(l => safe(l).slice(0, 150)); throw e;
}

// --- the tests
const state = {pid: process.pid, started: Date.now(), cleaned: false, native: win ? snapshot() : null}; keep(state);
let own = hasClaude() ? ownStatus() : null; const packaged = path.join(work, "packaged"), app = path.join(packaged, "Proof Window.exe"); let claude = false, signed = false, parts = false, chrome = false, version = "";
try {
  for (const d of fs.readdirSync(path.dirname(work))){ // a run that was closed with the X leaves its folder behind
    const old = path.join(path.dirname(work), d); if (!NAME.test(d) || old === work) continue;
    const s = load(path.join(old, "state.json")); if (s ? !s.cleaned && alive(s.pid) : Date.now() - fs.statSync(old).mtimeMs < 36e5) continue;
    say("Cleaning up after an earlier run."); if (s && !s.cleaned) for (const p of await clean(old, s)) say("  ! " + p); try { fs.rmSync(old, {recursive: true, force: true, maxRetries: 5, retryDelay: 300}); } catch {}
  }
  parts = await step("Get the parts of the test window", async () => {
    const npm = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"), env = {...cleanEnv(), npm_config_cache: path.join(work, "npm"), electron_config_cache: path.join(work, "electron")}, P = Object.keys(env).find(k => /^path$/i.test(k)) || "PATH"; env[P] = path.dirname(process.execPath) + path.delimiter + (env[P] || "");
    must(await run(process.execPath, [npm, "ci", "--no-audit", "--no-fund"], {cwd: win0, env, ms: 9e5}), "the download failed");
    const e = must(await run(process.execPath, ["-e", "process.stdout.write('\\n' + require('electron'))"], {cwd: win0, env}), "Electron didn't arrive"), exe = e.out.trim().split(/\r?\n/).pop(); if (!fs.existsSync(exe)) throw new Error("Electron didn't arrive"); if (!win) return "";
    const kind = kindOf(exe); if (kind !== process.arch) throw new Error(`Electron is for ${kind || "another kind of PC"}, not ${process.arch}`); // then the same window as an app of its own: what a packager puts in a folder, without the packager
    fs.cpSync(path.dirname(exe), packaged, {recursive: true}); fs.renameSync(path.join(packaged, path.basename(exe)), app); fs.rmSync(path.join(packaged, "resources", "default_app.asar"), {force: true});
    const to = path.join(packaged, "resources", "app"); fs.mkdirSync(to, {recursive: true}); for (const f of ["main.js", "package.json"]) fs.copyFileSync(path.join(win0, f), path.join(to, f)); return `Electron for ${kind}`;
  });
  claude = await step("Install Claude Code and find it", async () => {
    const before = fs.existsSync(usual);
    if (!before){ if (!win) skip("not on Windows"); say("  Anthropic's installer is running. This can take a few minutes."); const r = await run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"], {env: cleanEnv()}); if (!fs.existsSync(usual)) must({...r, code: 1}, "claude.exe isn't in the usual folder"); }
    own ||= ownStatus(); // Claude Code was missing, but an earlier sign-in can still be there
    version = ((await run(usual, ["--version"], {ms: 6e4})).out.match(/\d+\.\d+\.\d+/) || [""])[0]; if (!version) throw new Error("it doesn't start");
    const older = version.localeCompare(TESTED, "en", {numeric: true}) < 0; return `version ${version}${kindOf(usual) ? " for " + kindOf(usual) : ""}${before ? ", it was already here" : ""}${older ? `, older than the tested ${TESTED}` : ""}`;
  });
  if (alone){
    await step("The packaged window starts", async () => {
      const dir = path.join(work, "check"); fs.mkdirSync(dir); const ran = await run(app, [], {env: {...testEnv(), PROOF_DIR: dir, PROOF_CHECK: "1"}, ms: 18e4}), r = load(path.join(dir, "check.json"));
      if (!r) must({...ran, code: 1}, "it never finished its check"); if (!r.packaged) throw new Error("it doesn't count as packaged"); if (!r.exe) throw new Error("it didn't find Claude Code"); if (!/^https:\/\/claude\.(ai|com)\//.test(r.signin)) throw new Error("it didn't reach the sign-in page"); return "it finds Claude Code and reaches the sign-in page";
    }, !win ? "not on Windows" : parts && claude || "the parts are missing");
    await step("Everything that needs a person", () => skip("nobody is here"));
    if (win){ spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", path.join(work, "left-behind")], {detached: true, stdio: "ignore", cwd: os.homedir()}).unref(); await nap(1000); } // the clean-up has to find and stop this
  } else {
    signed = await step("Sign in without a terminal", async () => {
      state.signing = true; keep(state); fs.mkdirSync(conf, {recursive: true});
      await ask("  A Claude page will open in your browser. Press Authorize on it.\n  If it shows a code, ignore it. Press Enter here when you're ready: ");
      for (let i = 0; ; i++){
        const r = await signIn({configDir: conf, onUrl: () => say("  The page is open. Waiting for you, 5 minutes at most.")}); if (r.signedIn) return r.plan ? "" : "no paid plan seen"; if (stopped) throw new Stop();
        if (i || await ask("  That didn't work. Press Enter to try once more, or type S and Enter to skip: ") === "s") throw new Error("not signed in");
      }
    }, claude || "Claude Code is missing");
    const need = signed || "needs the sign-in";
    const drive = await step("Google Drive is connected", async () => { for (let i = 0; i < 3 && !stopped; i++){ if (driveConnected({configDir: conf})) return ""; await nap(3000); } throw new Error("not connected for this sign-in"); }, need);
    await step("Reach the daily routines", async () => { const r = await countRoutines(testEnv()); return `status ${r.status}, ${r.count} found`; }, need);
    const files = need !== true ? need : drive || "needs Drive";
    await step("Read 30 files from Drive", async () => { say("  This takes a few minutes."); const r = must(await test("read-test.mjs", [], 20 * 6e4), "the read test stopped"), t = /together: (\d+) ms/.exec(r.out); return t ? `all 30 at once in ${(t[1] / 1000).toFixed(1)} s` : ""; }, files);
    await step("Save test files to Drive", async () => { say("  This takes about 10 minutes. You can do something else."); state.saving = true; keep(state); const r = must(await test("save-test.mjs", [], 45 * 6e4), "the save test stopped"); return `${(r.out.match(/^\s*ok\b/gm) || []).length} checks`; }, files);
    const reach = need !== true ? need : parts || "the window's parts are missing", noChrome = r => r.code !== 0 && /no_browser|not connected|no browsers? (is|are) connected/i.test(r.out);
    const form = args => { say("  Leave the mouse and Chrome alone until this step ends, 6 minutes at most."); return test("form-test.mjs", args, 8 * 6e4); }, took = r => { const t = /seconds: (\d+)/.exec(r.out); return `all fields right, not submitted${t ? `, Claude took ${t[1]} s` : ""}`; };
    await step("Fill in the practice form", async () => {
      if (await ask("  This needs Claude's extension in Chrome:\n  1. Open Chrome. If you don't have the extension, get it at https://claude.ai/chrome\n  2. Click the puzzle piece, then Claude, and sign in with the same Claude account.\n  Press Enter when it's done, or type S and Enter to skip: ") === "s") skip("you skipped it");
      let r = await form([]);
      if (!stopped && noChrome(r) && await ask("  Claude couldn't reach Chrome. Close Chrome, open it again, and check that the\n  extension is signed in with the same account. Press Enter to try once more,\n  or type S and Enter to skip: ") !== "s") r = await form([]);
      chrome = !noChrome(r); must(r, chrome ? "the form isn't right" : "Claude couldn't reach Chrome"); return took(r);
    }, reach);
    const go = reach !== true ? reach : chrome || "needs Chrome";
    await step("The same from a packaged app", async () => took(must(await form([app]), "the form isn't right")), go);
    await step("Close the app while Claude works", async () => { const r = must(await test("close-test.mjs", [], 5 * 6e4), "the test stopped"); return /1\.5 s later: true/.test(r.out) ? "Claude kept going after the app closed" : "Claude stopped with the app"; }, go);
  }
} catch (e){ if (!stopped){ details.push(["The test itself", [safe(e.message).slice(0, 150)]]); rows.push({name: "The test itself", result: "FAIL", s: 0, note: "it stopped early"}); } }
say("\nCleaning up."); const t0 = Date.now(); let problems = [];
try { problems = await clean(work, state); } catch (e){ problems = ["the clean-up stopped: " + safe(e.message).slice(0, 80)]; }
const now = ownStatus(); own ||= now; if (now.loggedIn !== own.loggedIn || now.authMethod !== own.authMethod) problems.push("the sign-in this PC already had has changed");
empty(); rows.push({name: "Clean up", result: problems.length ? "FAIL" : "pass", s: Math.round((Date.now() - t0) / 1000), note: problems.length ? "see below" : own.loggedIn ? "the PC's own sign-in is unchanged" : ""});

const pad = (s, k) => String(s).padEnd(k), wide = 34;
say("\n" + "=".repeat(78) + "\n" + pad("TEST", wide) + pad("RESULT", 9) + pad("SECONDS", 9) + "NOTE\n" + "-".repeat(78));
for (const r of rows){
  const lines = [""]; for (const w of r.note.split(" ")){ const l = lines[lines.length - 1]; if (l && (l + " " + w).length > 78 - wide - 18) lines.push(w); else lines[lines.length - 1] = l ? l + " " + w : w; }
  say(pad(r.name, wide) + pad(r.result, 9) + pad(r.result === "skipped" ? "-" : r.s, 9) + lines[0]); for (const l of lines.slice(1)) say(" ".repeat(wide + 18) + l);
}
say("=".repeat(78) + `\n${win ? "Windows" : process.platform} ${os.release()}, tested as ${process.arch}, Claude Code ${version || "not found"}`);
for (const [name, lines] of details){ say(`\n${name}:`); for (const l of lines) say("  " + l); }
for (const p of problems) say("  ! " + p);
process.exit(stopped ? 2 : rows.some(r => r.result === "FAIL") ? 1 : 0);
