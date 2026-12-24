// Tests for app/lib/updates.mjs (finding, downloading and installing a newer Workamigo) with a stand-in for
// electron-updater and a clock that is moved by hand. Nothing touches the internet.   node app/test/update-test.mjs
import {EventEmitter} from "node:events"; import crypto from "node:crypto"; import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path"; import {createRequire} from "node:module";
import {createUpdates} from "../lib/updates.mjs";

let failed = 0;
const ok = (cond, what) => { if (!cond) failed++; console.log(cond ? "ok  " : "FAIL", what); };
const nap = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 2000) => { for (let t = 0; t < ms; t += 5){ if (f()) return true; await nap(5); } return false; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What the real updater looks like from here: events, checkForUpdates() → {isUpdateAvailable, updateInfo}, downloadUpdate(), quitAndInstall().
function fakeUpdater(){
  const u = new EventEmitter();
  Object.assign(u, {autoDownload: true, autoInstallOnAppQuit: false, allowDowngrade: true, allowPrerelease: true, checks: 0, downloads: 0, installs: [], answer: {isUpdateAvailable: false, updateInfo: {version: "1.0.0"}}, fail: null, hold: null, dlFail: null});
  u.checkForUpdates = async () => { u.checks++; if (u.hold) await u.hold; if (u.fail) throw u.fail; return u.answer; };
  u.downloadUpdate = async () => { u.downloads++; if (u.dlFail){ const e = u.dlFail; u.emit("error", e); throw e; } u.emit("update-downloaded", {version: u.answer.updateInfo.version}); return ["x"]; };
  u.quitAndInstall = (...a) => u.installs.push(a);
  return u;
}
const offer = (u, version) => { u.answer = {isUpdateAvailable: true, updateInfo: {version, releaseNotes: "<script>x</script>", files: [{url: "https://evil.example/x"}]}}; };
function build(over = {}){
  const w = {u: fakeUpdater(), t: 1e9, busy: false, logs: [], opened: 0};
  w.up = createUpdates({updater: w.u, version: "1.0.0", canInstall: true, busy: () => w.busy, openDownload: () => { w.opened++; }, log: o => w.logs.push(o), now: () => w.t,
    firstMs: 40, everyMs: 6 * 36e5, retryMs: 30 * 6e4, tickMs: 5, quietMs: 60000, pollMs: 5, ...over});
  return w;
}
const live = [];
const mk = over => { const w = build(over); live.push(w.up); return w; };

// ---- settings, and what gets in
{
  const w = mk();
  ok(w.u.autoDownload === false && w.u.autoInstallOnAppQuit === true && w.u.allowDowngrade === false && w.u.allowPrerelease === false, "sets autoInstallOnAppQuit, and never allows downgrades or pre-releases");
  ok(same(w.up.state(), {status: "none", version: null, waiting: false}), "starts with nothing to do");
}
for (const bad of ["1.2.3-beta.1", "1.2", "01234.0.0", "1.2.3 ", "1.2.3\n<b>", "latest", "", null, 7, "1.2.3.4", "1.2.-3"]){
  const w = mk(); offer(w.u, bad); await w.up.check();
  ok(w.up.state().status === "none" && w.u.downloads === 0, "ignores the version " + JSON.stringify(bad));
}
for (const old of ["1.0.0", "0.9.9", "0.99.99"]){
  const w = mk(); offer(w.u, old); await w.up.check();
  ok(w.up.state().status === "none" && w.u.downloads === 0, "never goes back to " + old);
}
{
  const w = mk({version: "1.0.0-rc1"}); offer(w.u, "1.0.1"); await w.up.check();
  ok(w.up.state().status === "ready", "a pre-release copy may move to the plain next version");
}

// ---- a normal update
{
  const w = mk(); offer(w.u, "1.2.3");
  const p = w.up.check();
  await nap(0);
  const s = w.up.state(); await p;
  ok(w.up.state().status === "ready" && w.up.state().version === "1.2.3" && w.u.downloads === 1, "finds 1.2.3, downloads it, says ready");
  ok(["downloading", "ready"].includes(s.status), "says downloading while it downloads");
  ok(JSON.stringify(w.up.state()).indexOf("evil") < 0 && JSON.stringify(w.up.state()).indexOf("script") < 0 && Object.keys(w.up.state()).sort().join() === "status,version,waiting", "nothing from the release reaches the page but the version");
  await w.up.check(); ok(w.u.downloads === 1, "a second look doesn't download it again");
}
{ // the update-downloaded event with a made-up version doesn't make a ready state of it
  const w = mk(); w.u.emit("update-downloaded", {version: "<img onerror=x>"});
  ok(w.up.state().status === "none", "an event with a bad version is ignored");
  w.u.emit("update-downloaded", {version: "1.5.0"}); ok(w.up.state().status === "none", "a download nobody asked for isn't ready");
}

// ---- not signed: only look
{
  const w = mk({canInstall: false}); offer(w.u, "2.0.0"); await w.up.check();
  ok(w.up.state().status === "manual" && w.up.state().version === "2.0.0" && w.u.downloads === 0 && w.u.autoDownload === false, "unsigned: says manual and never downloads");
  const r = w.up.installNow();
  ok(w.opened === 1 && w.u.installs.length === 0, "unsigned: the button opens the download address, installs nothing");
  w.busy = true; w.up.installNow(); ok(w.opened === 2, "unsigned: opening the page is fine while Claude fills in a form");
}

// ---- offline, server errors, and the full disk
{
  const w = mk();
  for (const e of [Object.assign(new Error("getaddrinfo ENOTFOUND github.com /Users/me/x"), {code: "ENOTFOUND"}), new Error("HTTP 503 https://x.example/y"), Object.assign(new Error("net::ERR_INTERNET_DISCONNECTED"), {code: "ERR_INTERNET_DISCONNECTED"})]){
    w.u.fail = e; w.u.emit("error", e); await w.up.check();
    ok(w.up.state().status === "none", "offline or server error stays silent: " + String(e.code || e.message).slice(0, 20));
  }
  ok(w.logs.length > 0 && w.logs.every(l => JSON.stringify(l).length < 60 && !/Users|github|example|ENOTFOUND/.test(JSON.stringify(l))), "the log gets short codes, never a path, an address or a name: " + JSON.stringify(w.logs[0]));
  w.u.fail = null; offer(w.u, "1.1.0"); await w.up.check(); ok(w.up.state().status === "ready", "and it works again when the network is back");
}
{
  const w = mk(); offer(w.u, "1.1.0"); w.u.dlFail = new Error("sha512 checksum mismatch, expected a, got b");
  await w.up.check(); ok(w.up.state().status === "downloading" || w.up.state().status === "none", "one damaged download is not yet 'failed'");
  ok(w.up.state().status !== "failed", "one damaged download: no message yet");
  await w.up.check(); ok(w.up.state().status === "failed" && w.up.state().version === "1.1.0", "two damaged downloads in a row: failed");
  ok(!JSON.stringify(w.logs).includes("sha512"), "the log has a code, not the error text");
  w.u.dlFail = null; await w.up.check(); ok(w.up.state().status === "ready", "failed is not forever: the next look downloads it");
}
{
  const w = mk(); offer(w.u, "1.1.0"); w.u.dlFail = Object.assign(new Error("ENOSPC: no space left on device, write '/Users/me/AppData/x'"), {code: "ENOSPC"});
  await w.up.check(); await w.up.check();
  ok(w.up.state().status === "failed", "a disk that is full twice: failed");
  ok(!JSON.stringify(w.logs).includes("/Users"), "and no path in the log");
  ok(w.up.installNow().ok === false && w.u.installs.length === 0, "failed: the button does nothing");
}
{ // a failure, then a network error, then a failure: only two in a row count
  const w = mk(); offer(w.u, "1.1.0"); w.u.dlFail = new Error("sha512 checksum mismatch"); await w.up.check();
  w.u.dlFail = Object.assign(new Error("ECONNRESET"), {code: "ECONNRESET"}); await w.up.check();
  w.u.dlFail = new Error("sha512 checksum mismatch"); await w.up.check();
  ok(w.up.state().status !== "failed", "a dropped connection in between starts the count again");
}
{ // checkForUpdates itself throws something odd, or a listener-less error
  const w = mk(); w.u.fail = "just a string"; let threw = false;
  try { await w.up.check(); } catch { threw = true; }
  ok(!threw && w.up.state().status === "none", "an odd thing thrown is no problem");
  let t2 = false; try { w.u.emit("error", null); w.u.emit("update-downloaded", null); w.u.emit("update-downloaded"); } catch { t2 = true; }
  ok(!t2, "no listener throws on odd input");
}
{ // an update that was already ready stays ready when the server goes away
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.u.fail = new Error("offline"); await w.up.check();
  ok(w.up.state().status === "ready", "ready stays ready when a later look fails");
  w.u.fail = null; w.u.answer = {isUpdateAvailable: false, updateInfo: {version: "1.0.0"}}; await w.up.check();
  ok(w.up.state().status === "ready", "and when a later look finds nothing");
}

// ---- never two looks at once
{
  const w = mk(); let go; w.u.hold = new Promise(r => { go = r; });
  const a = w.up.check(), b = w.up.check();
  await nap(10); ok(w.u.checks === 1, "two looks at the same time make one");
  go(); await Promise.all([a, b]); await w.up.check(); ok(w.u.checks === 2, "and the next one is allowed once it's over");
}

// ---- the clock
{
  const w = mk(); w.up.start(); w.up.start();
  await nap(15); ok(w.u.checks === 0, "no look before the first delay");
  ok(await until(() => w.u.checks === 1), "first look after the first delay");
  await nap(40); ok(w.u.checks === 1, "start() twice is the same as once");
  w.t += 5 * 36e5; await nap(30); ok(w.u.checks === 1, "no look after 5 hours");
  w.t += 36e5; ok(await until(() => w.u.checks === 2), "a look after 6 hours");
  w.t += 40 * 36e5; ok(await until(() => w.u.checks === 3), "a computer that slept for 40 hours looks once, at once");
  await nap(40); ok(w.u.checks === 3, "and not once for every missed 6 hours");
  w.up.stop();
  w.t += 99 * 36e5; await nap(40); ok(w.u.checks === 3, "stop() ends the clock");
}
{
  const w = mk(); w.u.fail = new Error("offline"); w.up.start();
  ok(await until(() => w.u.checks === 1), "offline: looks");
  w.t += 20 * 6e4; await nap(30); ok(w.u.checks === 1, "offline: not again after 20 minutes");
  w.t += 15 * 6e4; ok(await until(() => w.u.checks === 2), "offline: tries again after the shorter wait");
  w.up.stop();
}

// ---- pressing the button
{
  const w = mk(); offer(w.u, "1.1.0");
  ok(w.up.installNow().ok === false && w.u.installs.length === 0, "not ready: the button does nothing");
  await w.up.check();
  const r = w.up.installNow(); const r2 = w.up.installNow();
  ok(r.ok === true && w.u.installs.length === 1, "ready and idle: installs now");
  ok(w.u.installs.length === 1 && r2.ok === true, "two presses are one");
}
{
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.busy = true;
  const r = w.up.installNow(), r2 = w.up.installNow();
  ok(r.waiting === true && r2.waiting === true && w.u.installs.length === 0, "while a form is filled: waiting, nothing installed");
  ok(w.up.state().status === "ready" && w.up.state().waiting === true, "and the state says it is waiting");
  w.t += 5 * 6e4; await nap(40); ok(w.u.installs.length === 0, "it keeps waiting as long as Claude is busy");
  w.busy = false; await nap(40); ok(w.u.installs.length === 0, "idle for a moment is not enough");
  w.t += 30000; await nap(40); ok(w.u.installs.length === 0, "idle for 30 seconds is not enough");
  w.busy = true; await nap(30); w.busy = false; await nap(30); w.t += 59000; await nap(30);
  ok(w.u.installs.length === 0, "a new form starts the minute again");
  w.t += 2000; ok(await until(() => w.u.installs.length === 1), "idle for a minute: installs by itself");
  await nap(40); ok(w.u.installs.length === 1, "and only once");
}
{
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.busy = true; w.up.installNow(); w.up.stop(); w.busy = false; w.t += 9e6; await nap(40);
  ok(w.u.installs.length === 0, "stop() ends the waiting too");
}
{ // nobody asked: it never installs by itself
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.t += 9e6; await nap(40);
  ok(w.u.installs.length === 0 && w.u.autoInstallOnAppQuit === true, "ready but not pressed: only on closing the app");
}
{ // the window is closed while the update waits for a form: it goes in when the app ends, and nothing opens by itself
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.busy = true; w.up.installNow(); w.up.forget(); w.busy = false; w.t += 9e6; await nap(40);
  ok(w.u.installs.length === 0 && w.up.state().status === "ready" && !w.up.state().waiting && w.u.autoInstallOnAppQuit === true, "closed instead: no restart, and still installed when the app ends");
}
{ // servers that stop answering
  const w = mk({answerMs: 30, stallMs: 30}); let forgot = 0; w.u.forget = () => { forgot++; w.u.hold = null; }; w.u.hold = new Promise(() => {});
  await w.up.check(); ok(forgot === 1 && w.up.state().status === "none", "no answer to the question: given up, and the updater forgets it");
  offer(w.u, "1.1.0"); let canceled = 0; const w2 = mk({answerMs: 30, stallMs: 60, token: () => ({cancel(){ canceled++; }})}); offer(w2.u, "1.1.0"); const good = w2.u.downloadUpdate; w2.u.downloadUpdate = () => new Promise(() => {});
  await w2.up.check(); ok(canceled === 1 && w2.up.state().status === "none", "a download that stops halfway is cancelled");
  w2.u.downloadUpdate = async () => { for (let i = 0; i < 8; i++){ await nap(30); w2.u.emit("download-progress", {percent: i}); } return good(); };
  await w2.up.check(); ok(w2.up.state().status === "ready", "a slow one that goes on arriving isn't");
}
{ // how often a failing one is tried in ten days
  const w = mk({tickMs: 1}); offer(w.u, "1.1.0"); w.u.dlFail = Object.assign(new Error("sha512 checksum mismatch"), {code: "ERR_CHECKSUM_MISMATCH"}); w.up.start(); await until(() => w.u.downloads === 1);
  for (let h = 0; h < 480; h++){ w.t += 18e5; await nap(3); } ok(w.u.downloads >= 8 && w.u.downloads <= 15, "a damaged file is fetched about once a day, not every half hour: " + w.u.downloads + " times in ten days"); w.up.stop();
}
{ // the clock is set back a month
  const w = mk(); w.t = 5e9; w.up.start(); await until(() => w.u.checks === 1); await nap(20); w.t -= 30 * 864e5; await until(() => w.u.checks > 1, 300); await nap(30); ok(w.u.checks === 2, "a clock set back: one look, not none for a month: " + w.u.checks); w.up.stop();
}
{ // a Mac says it late: the file arrived, but it can't be put in place
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.u.emit("error", new Error("Could not get code signature")); ok(w.up.state().status === "none", "ready, and then an error: the button goes away");
  await w.up.check(); ok(w.up.state().status === "ready", "and it is fetched again");
}
{ // a busy() that breaks counts as busy
  const w = mk({busy: () => { throw new Error("x"); }}); offer(w.u, "1.1.0"); await w.up.check();
  ok(w.up.installNow().waiting === true && w.u.installs.length === 0, "a busy() that fails counts as busy");
}
{ // quitAndInstall throws
  const w = mk(); offer(w.u, "1.1.0"); await w.up.check(); w.u.quitAndInstall = () => { throw new Error("/Users/me/x"); };
  let threw = false; try { w.up.installNow(); } catch { threw = true; }
  ok(!threw && w.up.state().status === "none" && !JSON.stringify(w.logs).includes("/Users"), "an install that fails leaves the app working and fetches it again, and a short code in the log");
}

// ---- the REAL electron-updater (its Linux .deb updater: the same check, download, size and sha512 checks, saving to its cache folder) against a
// local server. Outside a packaged app only its last step can't be tried: swapping the program files (quitAndInstall), which needs a real install.
// Its own http client belongs to Electron, so a small one made of Node's http takes its place here.
let real = null; try { const R = createRequire(new URL("../package.json", import.meta.url)); const {DebUpdater} = R("electron-updater"), B = R("builder-util-runtime"); real = {DebUpdater, HttpExecutor: B.HttpExecutor, configureRequestUrl: B.configureRequestUrl, configureRequestOptions: B.configureRequestOptions}; } catch {} // not spread: its autoUpdater getter needs Electron
if (!real) console.log("SKIP the real electron-updater isn't installed (npm ci --prefix app)");
else {
  class Exec extends real.HttpExecutor {
    createRequest(o, cb){ return http.request({...o, agent: false}, cb); }
    download(url, destination, options){ return options.cancellationToken.createPromise((resolve, reject, onCancel) => {
      const ro = {headers: options.headers || undefined, redirect: "manual"}; real.configureRequestUrl(url, ro); real.configureRequestOptions(ro);
      this.doDownload(ro, {destination, options, onCancel, callback: e => e == null ? resolve(destination) : reject(e), responseHandler: null}, 0); }); }
  }
  const body = Buffer.from("not a real installer ".repeat(400)), sha = b => crypto.createHash("sha512").update(b).digest("base64");
  let site = {version: "1.2.3", sum: sha(body), file: body, status: 200}, hits = [];
  const srv = http.createServer((q, s) => {
    hits.push(q.url); if (site.status !== 200){ s.statusCode = site.status; return s.end("nope"); }
    if (/^\/latest[-\w]*\.yml/.test(q.url)) return s.end(`version: ${site.version}\nfiles:\n  - url: Workamigo-${site.version}.deb\n    sha512: ${site.sum}\n    size: ${body.length}\npath: Workamigo-${site.version}.deb\nsha512: ${site.sum}\nreleaseDate: '2026-01-01T00:00:00.000Z'\n`);
    if (q.url.endsWith(".deb")) return s.end(site.file);
    s.statusCode = 404; s.end();
  }).listen(0, "127.0.0.1");
  await new Promise(r => srv.on("listening", r)); const port = srv.address().port;
  const dirs = [];
  const realOne = (cache, over = {}) => {
    const dir = cache || fs.mkdtempSync(path.join(os.tmpdir(), "wl-update-real-")); if (!cache) dirs.push(dir);
    const cfg = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wl-update-cfg-")), "app-update.yml"); dirs.push(path.dirname(cfg));
    fs.writeFileSync(cfg, "provider: generic\nurl: http://127.0.0.1:1\nupdaterCacheDirName: workamigo-updater\n");
    const app = {version: "1.0.0", name: "Workamigo", isPackaged: false, appUpdateConfigPath: cfg, userDataPath: dir, baseCachePath: dir, whenReady: async () => {}, relaunch(){}, quit(){}, onQuit(){}};
    const u = new real.DebUpdater(undefined, app); // the feed is set after the http client, or the updater keeps the one it had at the start
    u.httpExecutor = new Exec(); u.forceDevUpdateConfig = true; u.logger = null; u.setFeedURL({provider: "generic", url: "http://127.0.0.1:" + port});
    const logs = [], up = createUpdates({updater: u, version: "1.0.0", canInstall: true, busy: () => false, openDownload(){}, log: o => logs.push(o), firstMs: 1e9, ...over});
    return {u, up, logs, dir};
  };
  let w = realOne(); await w.up.check();
  ok(w.up.state().status === "ready" && w.up.state().version === "1.2.3", "real updater: finds 1.2.3 on the server, downloads it, checks it: ready");
  ok(w.u.autoDownload === false && w.u.allowDowngrade === false && w.u.allowPrerelease === false && w.u.autoInstallOnAppQuit === true, "real updater: our settings are on it");
  const saved = fs.readdirSync(w.dir, {recursive: true}).filter(f => /\.deb$/.test(f)); ok(saved.length === 1 && fs.readFileSync(path.join(w.dir, saved[0])).equals(body), "real updater: the file in its cache is the whole file");

  site.version = "0.9.0"; w = realOne(); await w.up.check(); ok(w.up.state().status === "none", "real updater: an older version on the server is ignored");
  site.version = "1.2.3-beta.1"; w = realOne(); await w.up.check(); ok(w.up.state().status === "none", "real updater: a pre-release on the server is ignored");
  site.version = "1.2.3"; site.file = Buffer.from("x".repeat(body.length)); w = realOne();
  await w.up.check(); ok(w.up.state().status === "none", "real updater: a damaged file is not installed (one try)");
  await w.up.check(); ok(w.up.state().status === "failed" && /damaged/.test(JSON.stringify(w.logs)), "real updater: damaged twice in a row: failed, logged as a code");
  ok(!fs.readdirSync(w.dir, {recursive: true}).some(f => /pending[\\/]Workamigo.*\.deb$/.test(f)), "real updater: and the damaged file is not kept");
  site.file = body; await w.up.check(); ok(w.up.state().status === "ready", "real updater: the fixed file is taken at the next look");
  site.status = 503; w = realOne(); await w.up.check(); ok(w.up.state().status === "none" && !JSON.stringify(w.logs).includes("127.0.0.1"), "real updater: a server error is silent");
  site.status = 200; srv.close(); srv.closeAllConnections(); w = realOne(); await w.up.check(); ok(w.up.state().status === "none", "real updater: no server at all is silent");
  if (process.platform !== "win32" && process.getuid && process.getuid() !== 0){ // a folder it may not write to
    const ro = fs.mkdtempSync(path.join(os.tmpdir(), "wl-update-ro-")); dirs.push(ro);
    const http2 = http.createServer((q, s) => /^\/latest/.test(q.url) ? s.end(`version: 1.2.3\nfiles:\n  - url: Workamigo-1.2.3.deb\n    sha512: ${sha(body)}\n    size: ${body.length}\npath: Workamigo-1.2.3.deb\nsha512: ${sha(body)}\n`) : s.end(body)).listen(0, "127.0.0.1");
    await new Promise(r => http2.on("listening", r));
    fs.chmodSync(ro, 0o500); w = realOne(ro); w.u.setFeedURL({provider: "generic", url: "http://127.0.0.1:" + http2.address().port});
    await w.up.check(); await w.up.check();
    ok(w.up.state().status === "failed" && /save/.test(JSON.stringify(w.logs)) && !JSON.stringify(w.logs).includes(ro), "real updater: a folder it can't write to, twice: failed, and no path in the log");
    fs.chmodSync(ro, 0o700); http2.close(); http2.closeAllConnections();
  }
  for (const d of dirs) fs.rmSync(d, {recursive: true, force: true});
}

for (const u of live) u.stop();
console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
