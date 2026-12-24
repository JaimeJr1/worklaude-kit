// Updates: asks electron-updater now and then whether a newer Workamigo exists, downloads it quietly, and installs it
// when the person presses the button (or when the app is closed). The page gets {status, version, waiting} and nothing
// else: release notes, names, addresses and error texts come from outside and never go further than here. Errors only
// reach the log as a short code. `updater` is electron-updater's autoUpdater, passed in so tests use a stand-in.

const VERSION = /^\d{1,4}(\.\d{1,4}){2}$/;
const parts = v => String(v).split("-")[0].split(".").map(n => Number(n) || 0);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
// What went wrong, as a word. Only a damaged file or a file that can't be saved counts towards "failed"; no network never does.
const kindOf = e => {
  const t = String(e && (e.code || "")) + " " + String(e && e.message || "");
  if (/sha512|sha256|checksum|mismatch|corrupt|signature/i.test(t)) return "damaged";
  if (/ENOSPC|EDQUOT|EACCES|EPERM|EROFS|EBUSY|EMFILE|ENOTDIR|ENAMETOOLONG|no space|disk/i.test(t)) return "save";
  return "network";
};

export function createUpdates({updater, version, canInstall, busy, openDownload, log = () => {}, now = Date.now,
  firstMs = 20000, everyMs = 6 * 36e5, retryMs = 30 * 6e4, tickMs = 60000, quietMs = 60000, pollMs = 5000}){
  let status = "none", ver = null, running = null, strikes = 0, last = null, asked = false, going = false, quietSince = null, nextAt = 0;
  let first = null, tick = null, wait = null;
  const say = code => { try { log({updates: code}); } catch {} };
  const isBusy = () => { try { return !!busy(); } catch { return true; } }; // when in doubt, Claude is busy
  const set = (s, v = null) => { status = s; ver = s === "none" ? null : v; };

  updater.autoDownload = false; // after the version is checked here, not before
  updater.autoInstallOnAppQuit = true;
  updater.allowDowngrade = false; updater.allowPrerelease = false;

  // An error from the updater's event or from its promise: the same one is counted once.
  function bad(e){
    if (e === last && e !== null && e !== undefined) return;
    last = e;
    const kind = kindOf(e), was = status;
    say(kind);
    if (was === "downloading"){
      strikes = kind === "network" ? 0 : strikes + 1;
      if (strikes >= 2) set("failed", ver); else set("none");
    }
  }
  updater.on("error", e => { try { bad(e); } catch {} });
  updater.on("update-downloaded", ev => { try { if (status === "downloading" && ev && ev.version === ver) set("ready", ver); } catch {} });

  async function run(){
    last = null; // the same error is counted once per look, not once ever
    nextAt = now() + everyMs;
    try {
      const r = await updater.checkForUpdates();
      const v = r && r.isUpdateAvailable && r.updateInfo ? r.updateInfo.version : null;
      if (status === "ready") return; // one is waiting already; the next one comes after it
      if (!v){ if (status !== "none") set("none"); strikes = 0; return; }
      if (typeof v !== "string" || !VERSION.test(v) || !newer(v, version)){ say("ignored"); if (status !== "none") set("none"); return; }
      if (!canInstall){ set("manual", v); return; } // an app that can't replace itself only says so
      set("downloading", v);
      await updater.downloadUpdate();
      if (status === "downloading"){ set("ready", v); strikes = 0; }
    } catch (e){
      bad(e);
      if (status === "downloading") set("none");
      nextAt = now() + retryMs;
    }
  }
  const check = () => running ||= run().finally(() => { running = null; });

  function go(){
    if (going) return {ok: true};
    clearInterval(wait); wait = null; asked = false;
    if (isBusy()) return {waiting: true};
    going = true;
    try { updater.quitAndInstall(true, true); } catch { going = false; say("install"); return {ok: false}; }
    return {ok: true};
  }
  function installNow(){
    if (status === "manual"){ try { openDownload(); } catch { say("open"); } return {ok: true}; }
    if (status !== "ready") return {ok: false};
    if (going) return {ok: true};
    if (!isBusy()) return go();
    if (!asked){ // only because the person asked: it goes on by itself when Claude has been idle for a minute
      asked = true; quietSince = null;
      wait = setInterval(() => {
        if (isBusy()) quietSince = null;
        else { quietSince ??= now(); if (now() - quietSince >= quietMs) go(); }
      }, pollMs);
      if (wait.unref) wait.unref();
    }
    return {waiting: true};
  }

  return {
    state: () => ({status, version: ver, waiting: asked && status === "ready"}),
    check, installNow,
    // To call when the app is about to close: an update installed on quit would end a form Claude is still filling in.
    closing(){ updater.autoInstallOnAppQuit = !isBusy(); },
    start(){
      if (tick) return;
      nextAt = now() + firstMs;
      const due = () => { if (now() >= nextAt) check(); };
      first = setTimeout(() => check(), firstMs);
      tick = setInterval(due, tickMs); // a computer that slept comes back here with the clock far ahead
      for (const t of [first, tick]) if (t.unref) t.unref();
    },
    stop(){ clearTimeout(first); clearInterval(tick); clearInterval(wait); first = tick = wait = null; asked = false; },
  };
}
