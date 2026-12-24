// Claude Code with --chrome writes a small file that tells Chrome which program to talk to, and on Windows a registry
// entry that points at it. Started from a test sign-in, both would point into the test's own folder. So: note them
// before, put them back after. node native-host.mjs test   checks that, on GitHub's Windows computer only.
import {spawnSync} from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {cleanEnv} from "../drive.mjs";
const NAME = "com.anthropic.claude_code_browser_extension";
const KEYS = ["Google\\Chrome", "Microsoft\\Edge", "BraveSoftware\\Brave-Browser", "Chromium", "Vivaldi", "ArcBrowser\\Arc", "Opera Software\\Opera Stable"].map(k => `HKCU\\Software\\${k}\\NativeMessagingHosts\\${NAME}`);
const full = k => k.replace(/^HKCU/, "HKEY_CURRENT_USER"), dirOf = () => path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Claude Code", "ChromeNativeHost");
export function ps(command, more = {}){ // Windows PowerShell, no window, plain UTF-8 back. Null when it failed
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; " + command], {env: {...cleanEnv(), ...more}, encoding: "utf8", windowsHide: true, timeout: 60000});
  return r.status === 0 ? String(r.stdout || "").trim() : null;
}
function entries(){ // registry key -> the file it points at, "" when there is none. Null when the registry couldn't be read
  const out = ps("$o = @{}; foreach ($k in ($env:WL_KEYS -split '\\|')) { $i = Get-Item -LiteralPath ('Registry::' + $k) -ErrorAction SilentlyContinue; if ($i) { $o[$k] = [string]$i.GetValue('') } }; ConvertTo-Json $o -Compress; exit 0", {WL_KEYS: KEYS.map(full).join("|")});
  if (out === null) return null; let o = {}; try { o = JSON.parse(out || "{}"); } catch { return null; }
  return Object.fromEntries(KEYS.map(k => [k, o[full(k)] || ""]));
}
const files = keys => { let own = []; try { own = fs.readdirSync(dirOf()).filter(f => /\.json$/i.test(f)).map(f => path.join(dirOf(), f)); } catch {} return [...new Set([...own, ...Object.values(keys)].filter(Boolean))]; };
const read = f => { try { return fs.readFileSync(f).toString("base64"); } catch { return null; } };
export function snapshot(){ const keys = entries(); return keys && {keys, files: Object.fromEntries(files(keys).map(f => [f, read(f)]))}; }
export function restore(was, work){ // true when everything is as it was
  if (!was) return false; const now = entries(); if (!now) return false;
  const ours = JSON.stringify(work).slice(1, -1).toLowerCase(); // new, and pointing into the test's folder
  for (const f of files(now)) if (was.files[f] == null && Buffer.from(read(f) || "", "base64").toString().toLowerCase().includes(ours)) fs.rmSync(f, {force: true});
  for (const [f, b] of Object.entries(was.files)) if (b !== null && read(f) !== b){ fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, Buffer.from(b, "base64")); }
  for (const k of KEYS) if (now[k] !== was.keys[k]) spawnSync("reg.exe", was.keys[k] ? ["add", k, "/ve", "/t", "REG_SZ", "/d", was.keys[k], "/f"] : ["delete", k, "/f"], {windowsHide: true});
  for (const d of [dirOf(), path.dirname(dirOf())]) try { fs.rmdirSync(d); } catch {} // only goes when it's empty
  const end = entries(); return !!end && KEYS.every(k => end[k] === was.keys[k]) && Object.entries(was.files).every(([f, b]) => read(f) === b);
}
if (process.argv[1] && path.basename(process.argv[1]) === "native-host.mjs" && process.argv[2] === "test" && process.env.GITHUB_ACTIONS && process.platform === "win32"){
  const {default: assert} = await import("node:assert/strict"), work = path.join(os.homedir(), "workamigo-test-00000000"), file = path.join(dirOf(), NAME + ".json"), bat = path.join(work, "claude", "chrome", "chrome-native-host.bat");
  const set = (k, v) => assert.equal(spawnSync("reg.exe", ["add", k, "/ve", "/t", "REG_SZ", "/d", v, "/f"]).status, 0), put = p => { fs.mkdirSync(dirOf(), {recursive: true}); fs.writeFileSync(file, JSON.stringify({name: NAME, path: p})); };
  const none = snapshot(); assert.ok(none, "the registry couldn't be read"); assert.equal(Object.values(none.keys).filter(Boolean).length, 0);
  put(bat); set(KEYS[0], file); set(KEYS[1], file); assert.equal(entries()[KEYS[0]], file);
  assert.equal(restore(none, work), true); assert.equal(fs.existsSync(file), false); assert.equal(entries()[KEYS[0]], ""); // nothing was there: nothing is left
  put("C:\\Users\\Ñandú\\.claude\\chrome\\chrome-native-host.bat"); set(KEYS[0], file); const some = snapshot(), was = read(file);
  put(bat); set(KEYS[0], path.join(work, "x.json")); set(KEYS[1], file);
  assert.equal(restore(some, work), true); assert.equal(read(file), was); assert.equal(entries()[KEYS[0]], file); assert.equal(entries()[KEYS[1]], ""); // somebody's own one is back, byte for byte
  spawnSync("reg.exe", ["delete", KEYS[0], "/f"]); fs.rmSync(file); console.log("native-host test passed");
}
