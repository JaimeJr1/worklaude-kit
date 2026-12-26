// Workamigo: one window with the page, and the few things the page may ask for. The page shows text from strangers (job
// ads, e-mails), so it runs shut off from the computer, and every request is checked here or in lib/, never only there.
import {app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, session, shell} from "electron";
import electronUpdater from "electron-updater"; import {EventEmitter} from "node:events";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {fileURLToPath} from "node:url";
import {cleanEnv, findClaude, WlError} from "./lib/common.mjs";
import {createComputer} from "./lib/computer.mjs"; import {createDrive} from "./lib/drive.mjs"; import {createSettings} from "./lib/settings.mjs"; import {createSetup, createAlerts} from "./lib/setup.mjs"; import {createUpdates} from "./lib/updates.mjs";

const NAME = "Workamigo", here = path.dirname(fileURLToPath(import.meta.url)), PAGE = "wl-app://page/", ICON = path.join(here, "icon", process.platform === "win32" ? "icon.ico" : "icon.png");
// Tests use another home folder, a stand-in for Claude Code and ready answers to questions. Never in the app people get.
const T = app.isPackaged ? {} : {home: process.env.WL_HOME, tmp: process.env.WL_TMP, data: process.env.WL_DATA, claude: process.env.WL_CLAUDE, log: process.env.WL_LOG, answers: process.env.WL_ANSWERS, curl: process.env.WL_CURL, install: process.env.WL_INSTALL, chrome: process.env.WL_CHROME};
const note = o => { if (T.log) fs.appendFileSync(T.log, JSON.stringify(o) + "\n"); };
const answer = kind => { try { return JSON.parse(fs.readFileSync(T.answers, "utf8"))[kind]; } catch { return undefined; } };
app.setName(NAME);
if (process.platform === "win32") app.setAppUserModelId("io.github.workamigo"); // the id of the Start menu shortcut (appId in builder.config.mjs): without it Windows may show no notifications
app.setPath("userData", T.data || path.join(app.getPath("appData"), "io.github.workamigo")); // stays the same if the name ever changes

const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"};
protocol.registerSchemesAsPrivileged([{scheme: "wl-app", privileges: {standard: true, secure: true}}]);

const DOWNLOAD = "https://workamigo.github.io/"; // where an app that can't replace itself sends the person
let win = null, pendingNeeds = false, fakeFocus = null, computer, drive, settings, setup, updates, leaving = false, waiting = null;
const watches = new Map(), runs = new Map();
const send = ev => { if (win && !win.isDestroyed()) win.webContents.send("wl:event", ev); };
const visible = () => !!win && !win.isDestroyed() && (win.isVisible() || !!T.data) && !win.isMinimized(); // a test's window is never shown
const home = T.home || os.homedir(), tmp = T.tmp || os.tmpdir();
const claude = () => T.claude ? fs.existsSync(T.claude) ? {cmd: process.env.WL_NODE, pre: [T.claude]} : null : findClaude(home);

async function pick(kind){
  if (T.answers) return answer("pick:" + kind) || "";
  const r = await dialog.showOpenDialog(win, {properties: ["openFile"], message: kind === "log" ? "Choose your application log" : "Choose your notes about yourself",
    filters: [kind === "log" ? {name: "Application log", extensions: ["csv"]} : {name: "Notes", extensions: ["md", "txt"]}]});
  return r.canceled ? "" : r.filePaths[0] || "";
}
const reload = v => { setImmediate(() => { stopPage(); win.reload(); }); return v; };
function stopPage(){ if (computer) computer.stopCurl().catch(() => {}); for (const stop of watches.values()) stop(); watches.clear(); if (setup) setup.stopSignIn().catch(() => {}); } // a sign-in belongs to the page that asked

// Everything the page can ask for. Nothing else has an answer.
const own = (map, id) => { if (!map.has(id)) throw new WlError("not_allowed", "that isn't running"); return map.get(id); };
const ASK = {
  "drive.callTool": (...a) => drive.callTool(...a),
  "drive.listTools": () => drive.listTools(),
  "drive.watch": (id, server, tool, input, opts) => { if (watches.has(id)) throw new WlError("not_allowed", "used already"); watches.set(id, drive.watch(server, tool, input, opts, ev => send({id, ev}))); },
  "drive.unwatch": id => { const stop = watches.get(id); watches.delete(id); if (stop) stop(); },
  "computer.spawn": async (id, name, args, opts) => {
    if (typeof id !== "number" || runs.has(id)) throw new WlError("not_allowed", "used already");
    const over = ev => { runs.delete(id); send({id, ...ev}); };
    const run = await computer.spawn(name, args, {cwd: opts && opts.cwd}, {onOut: text => send({id, type: "out", text}), onErr: text => send({id, type: "err", text}), onExit: (code, signal) => over({type: "exit", code, signal}), onError: message => over({type: "error", message})});
    runs.set(id, run); return run.pid;
  },
  "computer.write": (id, text) => own(runs, id).write(text),
  "computer.end": id => runs.has(id) ? runs.get(id).end() : undefined,
  "computer.kill": async id => { if (runs.has(id)) await runs.get(id).kill(); return true; },
  "host.chooseFile": async kind => { const p = await settings.choose(kind); return p ? reload(p) : ""; },
  "host.clearFile": async kind => reload(await settings.clear(kind)),
  "host.setOpenChrome": async on => reload(await settings.setOpenChrome(on === true)),
  "dock.setBadge": text => { if (app.dock) app.dock.setBadge(String(text || "").slice(0, 4)); },
};
// The setup calls take nothing from the page (notify takes a kind and a number, checked in rules.mjs): what the page passes is dropped.
for (const k of ["claudeState", "installClaude", "signIn", "stopSignIn", "signInOther", "driveState", "openConnectors"]) ASK["host." + k] = () => setup[k]();
ASK["host.updateState"] = () => updates.state(); ASK["host.updateNow"] = () => updates.installNow();
ASK["host.notify"] = (...a) => setup.notify(...a); // every argument goes on: an extra one is refused in rules.notifyArgs
for (const k of ["exists", "readFile", "writeFile", "rm", "mkdir", "readdir", "copyFile"]) ASK["fs." + k] = (...a) => computer.fs[k](...a);
for (const k of ["has", "hasClaudeExt", "openInChrome", "openFile", "openLink", "logo", "quote"]) ASK["host." + k] = (...a) => computer.host[k](...a);

// The resume dragged out of the window into Chrome: Electron needs the page that asked, so that one is passed first and the page's own arguments follow (an extra one is ignored).
const SENDER = new Set(["host.dragFile"]); ASK["host.dragFile"] = (sender, p) => computer.host.dragFile(p, sender);
const dragIcon = () => { const i = nativeImage.createFromPath(path.join(here, "icon", "icon.png")).resize({width: 48, height: 48}); if (i.isEmpty()) throw new WlError("not_allowed", "No picture to drag with."); return i; }; // a Mac refuses an empty one
const lookingAtIt = () => visible() && (fakeFocus !== null ? fakeFocus : win.isFocused());
const fromPage = e => !!win && e.senderFrame === win.webContents.mainFrame && e.senderFrame.url.startsWith(PAGE);
ipcMain.on("wl:start", e => { e.returnValue = fromPage(e) ? {name: NAME, platform: process.platform, home, tmp, settings: settings.get(), needs: takeNeeds()} : null; });
ipcMain.handle("wl:ask", async (e, what, args) => {
  try {
    if (!fromPage(e) || !Object.hasOwn(ASK, what) || !Array.isArray(args)) throw new WlError("not_allowed", "the app doesn't do that");
    return {ok: true, value: await ASK[what](...(SENDER.has(what) ? [e.sender] : []), ...args)};
  } catch (err){ return {ok: false, code: err && err.code || "failed", message: String(err && err.message || err).slice(0, 400)}; }
});

// electron-updater, but everything the app started ends before the new version takes over.
function updater(endAll){
  const {autoUpdater: u} = electronUpdater, install = u.quitAndInstall.bind(u); u.logger = null;
  u.forget = () => { u.checkForUpdatesPromise = u.downloadPromise = null; }; // after a server that never answered: without this every later look would wait for that same answer
  u.quitAndInstall = (...a) => { if (process.platform === "win32" && !fs.existsSync(u.installerPath || "")) throw new Error("the file is gone"); // before anything ends
    leaving = true; stopWaiting(); endAll().then(() => {
    install(...a); setTimeout(() => { note({update: "didn't take over"}); app.relaunch(); app.exit(0); }, process.platform === "darwin" ? 60000 : 20000); }); }; // still here: the same version opens again
  return u;
}

function openWindow(){
  win = new BrowserWindow({width: 1180, height: 880, icon: ICON, minWidth: 380, minHeight: 480, title: NAME, show: !T.data || process.env.WL_SHOW === "1", backgroundColor: "#14161a",
    webPreferences: {preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false}}); // a hidden window finishes its forms
  win.setMenuBarVisibility(false);
  const out = url => { Promise.resolve().then(() => computer.host.openLink(url)).catch(() => {}); };
  win.webContents.setWindowOpenHandler(({url}) => { out(url); return {action: "deny"}; });
  win.webContents.on("will-navigate", (e, url) => { if (url !== PAGE + "index.html"){ e.preventDefault(); out(url); } });
  win.webContents.on("did-start-navigation", e => { if (e.isMainFrame && !e.isSameDocument) stopPage(); }); // whoever asked for the reload: what the old page watched ends with it
  win.webContents.on("will-attach-webview", e => e.preventDefault());
  win.webContents.on("render-process-gone", () => { stopPage(); if (!leaving) win.reload(); });
  win.on("page-title-updated", e => e.preventDefault());
  win.on("show", () => { stopWaiting(); drive.wake(); }); win.on("restore", () => drive.wake()); win.on("focus", () => drive.wake());
  win.on("focus", () => { if (process.platform === "win32") win.flashFrame(false); });
  win.on("close", closing);
  win.on("closed", () => { stopPage(); win = null; });
  win.loadURL(PAGE + "index.html");
}
// Closing while Claude fills in a form. On Windows Claude Code would stop with the app, on a Mac it would go on alone, so
// the app asks and does the same on both: it stays, without a window, until Claude is done, or it ends Claude.
async function closing(e){
  if (leaving) return;
  const n = computer.busy();
  if (!n){ leaving = true; return; }
  e.preventDefault();
  const ask = {type: "question", message: "Claude is still filling in a form", detail: "Keep going: the window closes, and Claude finishes in Chrome. Stop and close: the form stays as it is now.", buttons: ["Keep going", "Stop and close", "Cancel"], defaultId: 0, cancelId: 2, noLink: true};
  const r = T.answers ? answer("close") ?? 2 : (await dialog.showMessageBox(win, ask)).response;
  note({closing: n, answer: r});
  if (r === 0){ updates.forget(); win.hide(); wait(); } else if (r === 1) quit();
}
const QUIET = T.data ? 1500 : 60000; // the page saves the result, and starts the next form, right after one ends
function wait(){ let since = Date.now(); clearInterval(waiting); waiting = setInterval(() => { if (computer.busy()) since = Date.now(); else if (Date.now() - since > QUIET) quit(); }, 500); }
let usedAt = 0; // when Claude last worked in Chrome. Between getting an application ready and filling it in, nothing runs for a moment
function inUse(){ if (computer.busy()) usedAt = Date.now(); return Date.now() - usedAt < QUIET; }
setInterval(() => { if (computer) inUse(); }, 1000).unref();
function stopWaiting(){ clearInterval(waiting); waiting = null; }
function quit(){ leaving = true; stopWaiting(); app.quit(); }
const takeNeeds = () => { const was = pendingNeeds; pendingNeeds = false; return was; }; // a click that came while there was no page: the next page hears it once
const back = () => { if (!win) openWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } };

// A job needs the person: a notification the person can click, and a signal that works without notifications.
const alerting = new Set(); // a notification is kept until it is clicked or closed, or it would be gone before the click
let lastKind = "found", lastClick = 0, lastRoute = null;
function activate(kind, fromCentre){
  if (fromCentre !== lastRoute && Date.now() - lastClick < 2000) return; // the same click, arriving by the other route
  lastClick = Date.now(); lastRoute = fromCentre;
  const live = !!win && !win.isDestroyed();
  back();
  if (kind === "needs"){ if (live) send({open: "needs"}); else pendingNeeds = true; } // the new window's page asks at start-up (takeNeeds)
}
function showAlert(m, needs){
  const kind = needs ? "needs" : "found"; lastKind = kind;
  if (T.data){ note({notify: m.body}); return; }
  if (!Notification.isSupported()) throw new Error("notifications aren't supported");
  const n = new Notification({title: m.title, body: m.body}), drop = () => alerting.delete(n);
  alerting.add(n);
  n.on("click", () => { drop(); activate(kind, false); });
  n.on("close", drop);
  n.on("failed", (_e, error) => { drop(); note({notifyFailed: String(error).slice(0, 200)}); }); // a Mac app without Apple's signature gets this
  n.show();
}
const alert = createAlerts({show: async (m, needs) => showAlert(m, needs), log: note,
  focused: () => fakeFocus !== null ? fakeFocus : !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused(),
  flash: () => { if (T.data) note({signal: "flash"}); else if (win && !win.isDestroyed()) win.flashFrame(true); },
  bounce: () => { if (T.data) note({signal: "bounce"}); else if (app.dock) app.dock.bounce("informational"); }});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", back); app.on("activate", back);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", e => { if (!leaving && win && computer.busy()){ e.preventDefault(); win.close(); } else leaving = true; });
  let ended = false;
  const endAll = () => { ended = true; updates.stop(); return Promise.race([Promise.all([computer.stopAll(), drive.close(), setup.stopAll()]), new Promise(ok => setTimeout(ok, 5000))]).catch(() => {}).then(() => { tidy(t => t < began); note({quit: true}); }); }; // nothing of ours stays running
  app.on("will-quit", e => {
    if (ended || !computer) return; e.preventDefault();
    endAll().then(() => app.exit(0)); // not quit(): asked for while it is quitting already, that did nothing
  });
  const began = Date.now(), tidy = keep => { try { for (const f of fs.readdirSync(tmp)){ const t = Number((/^workamigo-fill-(\d{13})$/.exec(f) || [])[1]); if (t && !keep(t)) fs.rmSync(path.join(tmp, f), {recursive: true, force: true}); } } catch {} }; // copies of a CV that a closed app left while Claude was reading them
  // The menu has no Reload: people don't need it, and Ctrl+R by accident would end what is on screen.
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === "darwin" ? [{role: "appMenu"}] : []), {role: "editMenu"}, {label: "View", submenu: [{role: "resetZoom"}, {role: "zoomIn"}, {role: "zoomOut"}, {type: "separator"}, {role: "togglefullscreen"}, ...(app.isPackaged ? [] : [{role: "toggleDevTools"}])]}, {role: "windowMenu"}]));
  app.whenReady().then(() => {
    tidy(t => t > began - 12e4); // a newer one may be the claude.ai version at work
    if (app.dock && !app.isPackaged) app.dock.setIcon(ICON); // started from the code, a Mac would show Electron's
    const data = app.getPath("userData"), env = cleanEnv(process.env, home);
    settings = createSettings({file: path.join(data, "settings.json"), pick, home});
    const chrome = () => { try { return JSON.parse(fs.readFileSync(T.chrome, "utf8")); } catch { return {}; } }; // {"chrome": true, "ext": false}: is Chrome there, and Claude's extension
    computer = createComputer({home, tmp, claude, env, settings, log: note, ...(T.chrome ? {chrome: () => chrome().chrome ? {cmd: process.env.WL_NODE, pre: [path.join(here, "test", "fake-chrome.mjs")]} : null, ext: () => !!chrome().ext, launch: async (_c, a) => note({openChrome: a})} : {}),
      ...(T.curl ? {curl: () => ({cmd: process.env.WL_NODE, pre: [T.curl]}), lookup: async () => ["93.184.216.34"]} : {}),
      fetch: T.data ? async () => new Response("", {status: 404}) : (url, o) => net.fetch(url, {...o, credentials: "omit"}),
      openExternal: T.data ? async url => note({openExternal: url}) : url => shell.openExternal(url),
      focused: lookingAtIt, drag: T.data ? r => note({dragFile: r}) : (r, sender) => sender.startDrag({file: r, icon: dragIcon()}),
      openPath: T.data ? async p => { note({openPath: p}); return ""; } : p => shell.openPath(p)});
    setup = createSetup({claude, env, home, tmp, log: note, openLink: url => computer.host.openLink(url),
      install: T.data ? () => T.install ? {cmd: process.env.WL_NODE, args: [T.install]} : null : undefined, // a test never runs the real installer
      ...(T.data ? {openTerminal: async s => note({openTerminal: !!(s.file || s.cmd)})} : {}), notify: alert});
    if (process.platform === "win32" && Notification.handleActivation) Notification.handleActivation(() => activate(lastKind, true)); // a click in the notification centre, after the object is gone
    // An app without Apple's signature can't replace itself on a Mac, and neither can one that was opened from the disk image: they only say that a new one is there.
    const signed = (() => { try { return JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8")).signed || {}; } catch { return {}; } })();
    updates = createUpdates({updater: app.isPackaged ? updater(endAll) : Object.assign(new EventEmitter(), {checkForUpdates: async () => null}), version: app.getVersion(), busy: inUse, token: () => new electronUpdater.CancellationToken(),
      canInstall: process.platform === "win32" || process.platform === "darwin" && !!signed.darwin && app.isInApplicationsFolder(), openDownload: () => computer.host.openLink(DOWNLOAD), log: note});
    if (app.isPackaged) updates.start();
    drive = createDrive({claude, env, tmp, visible, cacheDir: path.join(data, "drive-files"), log: note});
    const files = new Set(["", "font"].flatMap(d => fs.readdirSync(path.join(here, "page", d), {withFileTypes: true}).filter(f => f.isFile()).map(f => d ? d + "/" + f.name : f.name)));
    protocol.handle("wl-app", req => {
      const u = new URL(req.url), f = u.pathname.slice(1);
      if (u.host !== "page" || !files.has(f)) return new Response("", {status: 404});
      return new Response(fs.readFileSync(path.join(here, "page", f)), {headers: {"content-type": TYPES[path.extname(f)] || "application/octet-stream", "content-security-policy": POLICY, "x-content-type-options": "nosniff", "cache-control": "no-store"}});
    });
    const ok = p => p === "clipboard-sanitized-write", s = session.defaultSession;
    s.setPermissionRequestHandler((_w, p, cb) => cb(ok(p))); s.setPermissionCheckHandler((_w, p) => ok(p));
    s.on("will-download", e => e.preventDefault());
    openWindow();
    if (T.data) process.on("message", m => { if (m === "close" && win) win.close(); if (m === "reload" && win) win.webContents.reload();
      if (m === "click-needs") activate("needs", false); if (m === "activation") activate(lastKind, true); if (m === "focus") fakeFocus = true; if (m === "blur") fakeFocus = false; }); // the test presses the window's own button
  });
}
