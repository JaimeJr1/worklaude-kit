// Opens the app's copy of the page (app/page/index.html) in a real Chrome (headless), the way tests/browser-check.mjs
// opens workamigo.html, but with the app's content policy and a stand-in for bridge.js (window.claude and window.wlHost
// in the shapes of the plan). Nothing real is touched: no Claude Code, Drive, routines or ~/.workamigo, and the browser
// can't reach the internet. The page without wlHost (workamigo.html) is checked by tests/browser-check.mjs.
//   node app/test/page-test.mjs     (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>)
import cp from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pageDir = path.join(root, "app", "page");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";

// --- the browser ------------------------------------------------------------------------------------------------------
const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")),
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && fs.existsSync(p));
if (!CHROME){ console.log("FAIL Google Chrome was not found. Install it, or set CHROME to its path."); process.exit(1); }
if (typeof WebSocket === "undefined"){ console.log("FAIL this test needs Node 22 or newer"); process.exit(1); }

let world = {}; // what the stand-in answers in the page opened next (the page asks for bridge.js, which carries it)
const TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"};
const server = http.createServer((q, s) => {
  const name = decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/^\/+/, "") || "index.html", file = path.join(pageDir, name);
  const head = type => ({"content-type": type, "content-security-policy": CSP, "cache-control": "no-store"});
  if (name === "bridge.js"){ s.writeHead(200, head(TYPES[".js"])); return s.end(`(${bridgeStandIn})(${JSON.stringify(world)});`); } // the app's own is never used here
  if (name === "favicon.ico"){ s.writeHead(204, head("image/x-icon")); return s.end(); }
  if (!file.startsWith(pageDir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()){ s.writeHead(404, head("text/plain")); return s.end(""); }
  s.writeHead(200, head(TYPES[path.extname(file)] || "application/octet-stream")); s.end(fs.readFileSync(file));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wl-page-test-"));
const chrome = cp.spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-gpu", "--no-sandbox", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "about:blank"], {stdio: "ignore"});
async function finish(code){
  const gone = new Promise(r => chrome.once("exit", r));
  chrome.kill(); await Promise.race([gone, sleep(5000)]);
  server.closeAllConnections?.(); server.close();
  try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch {}
  process.exit(code);
}
const portFile = path.join(profile, "DevToolsActivePort");
let port = "";
for (let i = 0; i < 300 && !port; i++){ await sleep(100); try { port = fs.readFileSync(portFile, "utf8").split("\n")[0]; } catch {} }
if (!port){ console.log("FAIL Chrome didn't start"); await finish(1); }

// One page of its own. Everything the console says as an error, every script error and every content policy violation is kept in errors.
async function open(w, {width = 1300, height = 900} = {}){
  world = w;
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("no connection to Chrome")); });
  let id = 0, session; const wait = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, {ok, no, method}); ws.send(JSON.stringify({id: n, method, params, ...(session ? {sessionId: session} : {})})); });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id){ const x = wait.get(d.id); wait.delete(d.id); return d.error ? x.no(new Error(x.method + ": " + d.error.message)) : x.ok(d.result); }
    if (d.method === "Runtime.exceptionThrown"){ const e = d.params.exceptionDetails; errors.push(String(e.exception && e.exception.description || e.text).slice(0, 400)); }
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map(a => a.value || a.description).join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(`${d.params.entry.source}: ${d.params.entry.text} ${d.params.entry.url || ""}`.slice(0, 300));
  };
  const {browserContextId} = await send("Target.createBrowserContext");
  const {targetId} = await send("Target.createTarget", {url: "about:blank", browserContextId});
  session = (await send("Target.attachToTarget", {targetId, flatten: true})).sessionId;
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
  await send("Runtime.addBinding", {name: "__violation"});
  await send("Page.addScriptToEvaluateOnNewDocument", {source: `document.addEventListener("securitypolicyviolation", e => console.error("content policy: " + e.violatedDirective + " " + e.blockedURI));`});
  const run = async expression => {
    const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 300));
    return r.result.value;
  };
  await send("Page.navigate", {url: URL_});
  const until = async (what, expression, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await run(`!!(${expression})`).catch(() => false)) return;
    throw new Error(`waited ${ms / 1000} s for: ${what}. On the page: ` + (await run(`document.querySelector("main").innerText`).catch(() => "")).replace(/\s+/g, " ").slice(0, 500));
  };
  const press = async sel => { // a real mouse press in the middle of the element
    await until(sel, `(e => e && !e.disabled && e.getClientRects().length)(document.querySelector(${JSON.stringify(sel)}))`);
    const p = await run(`(async () => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block: "center", inline: "center", behavior: "instant"});
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const b = document.querySelector(${JSON.stringify(sel)}), q = b.getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2, at = document.elementFromPoint(x, y);
      return {x, y, hit: !!at && (b.contains(at) || at.contains(b)), over: at ? at.outerHTML.slice(0, 120) : "nothing"}; })()`);
    if (!p.hit) throw new Error(`${sel} can't be pressed: covered by ${p.over}`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", {type, x: p.x, y: p.y, button: "left", clickCount: 1});
    await sleep(60);
  };
  const type = async (sel, text) => {
    await until(sel, `document.querySelector(${JSON.stringify(sel)})`);
    await run(`(e => { e.focus(); e.select && e.select(); })(document.querySelector(${JSON.stringify(sel)}))`);
    await send("Input.insertText", {text});
  };
  const reload = async w2 => { world = w2 || world; errors.length = 0; await send("Page.reload", {ignoreCache: true}); await sleep(150); };
  const close = async () => { await send("Target.closeTarget", {targetId}).catch(() => {}); ws.close(); };
  const drag = async sel => { // the mouse goes down on it and moves away, held
    const p = await run(`(q => ({x: q.x + q.width / 2, y: q.y + q.height / 2}))(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`);
    await send("Input.dispatchMouseEvent", {type: "mousePressed", x: p.x, y: p.y, button: "left", buttons: 1, clickCount: 1});
    for (const d of [4, 12, 40, 80]) await send("Input.dispatchMouseEvent", {type: "mouseMoved", x: p.x + d, y: p.y + d, button: "left", buttons: 1});
    await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: p.x + 80, y: p.y + 80, button: "left", clickCount: 1});
  };
  const shot = async f => fs.writeFileSync(f, Buffer.from((await send("Page.captureScreenshot", {format: "png"})).data, "base64"));
  return {run, until, press, type, errors, reload, close, drag, shot};
}

// --- the stand-in for bridge.js, run in the page before page.js -----------------------------------------------------------
// window.claude with today's shapes, and window.wlHost as in the plan. desk.childProcess.exec and desk.install don't exist
// in the app: the stand-in throws, and keeps a note, if the page reaches for either.
function bridgeStandIn(w){
  const T = window.__t = {triggers: w.triggers || [], drive: w.drive || [], calls: [], files: new Map(Object.entries(w.files || {})), reads: [], spawns: [], host: [], bad: [], hung: 0, refuse: ""};
  const later = v => new Promise(r => setTimeout(() => r(v), 1)), fail = (code, message) => Promise.reject(Object.assign(new Error(message || code), {code}));
  let n = 100;
  const search = q => { // the few forms of query the page uses; anything else is an error, so a new one gets noticed
    const parts = q.split(" and ").map(p => p.trim());
    return T.drive.filter(f => parts.every(p => {
      let m;
      if (p === "trashed = false") return !f.trashed;
      if (p === "owner = 'me'") return true;
      if ((m = /^title = '(.*)'$/.exec(p))) return f.title === m[1];
      if ((m = /^title contains '(.*)'$/.exec(p))) return f.title.includes(m[1]);
      if ((m = /^parentId = '(.*)'$/.exec(p))) return f.parentId === m[1];
      if ((m = /^mimeType (!?=) '(.*)'$/.exec(p))) return (f.mimeType === m[2]) === (m[1] === "=");
      throw new Error("the stand-in for Drive doesn't know: " + p);
    }));
  };
  const listed = f => ({id: f.id, title: f.title, createdTime: f.createdTime, mimeType: f.mimeType});
  const offline = () => !!w.offline;
  const mcp = {
    async callTool(server, tool, a, opts){
      T.calls.push([server, tool, a]);
      if (w.hangFolder && tool === "search_files" && /^title = /.test(a.query)){ T.hung++; return new Promise(() => {}); } // Drive is slow to answer
      await later();
      if (offline() && tool === "search_files" && opts && opts.cache === false) return fail("server_unavailable", "no internet");
      if (tool === "list_labels" || tool === "list_calendars") return {payload: {}};
      if (tool === "search_files" && a.orderBy && !/^(modifiedTime|viewedByMeTime)( (asc|desc))?$/.test(a.orderBy)) return fail("tool_error", "unsupported orderBy"); // as the real Drive connector
      if (tool === "search_files") return {payload: {files: search(a.query).map(listed)}, cache: {storedAt: w.storedAt || Date.now(), ...(w.copyOffline ? {offline: true} : {})}};
      if (tool === "read_file_content"){ const f = T.drive.find(x => x.id === a.fileId); return f ? {payload: {fileContent: f.text || ""}} : fail("tool_error", "not found"); }
      if (offline()) return fail("server_unavailable", "no internet");
      if (tool === "create_file"){ const f = {id: "f" + ++n, title: a.title, parentId: a.parentId, mimeType: a.contentMimeType, text: a.textContent || "", createdTime: new Date().toISOString()}; T.drive.push(f); return {payload: listed(f)}; }
      if (tool === "trash_file"){ const f = T.drive.find(x => x.id === a.fileId); if (f) f.trashed = true; return {payload: {}}; }
      throw new Error("the stand-in has no " + server + " " + tool);
    },
    watchTool(server, tool, a, cb){ // the kept copy at once, then what Drive says (or that there is no internet)
      T.calls.push(["watch", tool, a]);
      if (w.keptList) later().then(() => cb({type: "data", result: {payload: {files: search(a.query).map(listed)}, cache: {storedAt: w.storedAt || Date.now()}}}));
      if (offline()) later().then(() => later()).then(() => cb({type: "error", error: Object.assign(new Error("no internet"), {code: "server_unavailable"})}));
      else if (!w.keptList) mcp.callTool(server, tool, a).then(result => cb({type: "data", result}), error => cb({type: "error", error}));
      return () => {};
    },
  };
  const routines = a => {
    let t = T.triggers.find(x => x.id === a.trigger_id);
    if (a.action === "list") return {status: 200, json: JSON.stringify({data: T.triggers})};
    if (a.action === "create"){
      if (a.body.enabled) throw new Error("a routine must be created switched off");
      T.triggers.push(t = {id: "trig_New" + ++n, created_at: new Date().toISOString(), mcp_connections: ["Google_Drive", "Gmail", "Google_Calendar", "Slack"].map(name => ({name, connector_uuid: "00000000-0000-4000-8000-" + name.length.toString().padStart(12, "0"), url: "https://example.com/mcp/" + name.toLowerCase(), permitted_tools: []})), ...a.body});
    }
    if (!t) return {status: 404, json: JSON.stringify({error: {message: "not found"}})};
    if (a.action === "update") Object.assign(t, a.body);
    return {status: 200, json: JSON.stringify({trigger: t})};
  };
  const spawn = (name, args = []) => {
    T.spawns.push({name, args: args.map(String).map(s => s.slice(0, 120))});
    if (!["claude", "chrome", "curl"].includes(name)) T.bad.push("spawn " + name);
    const on = {out: [], close: [], exit: []}, say = s => setTimeout(() => on.out.forEach(f => f(s)), 1);
    const end = () => setTimeout(() => { on.exit.forEach(f => f(0, null)); on.close.forEach(f => f(0, null)); }, 5);
    if (name !== "claude" || args[0] !== "mcp"){ say(args[0] === "auth" ? JSON.stringify({loggedIn: true, authMethod: "claude.ai"}) : JSON.stringify({result: "", session_id: "x"})); end(); }
    return {pid: Promise.resolve(1), kill: () => Promise.resolve(true), stderr: {on(){}},
      stdout: {on: (_, f) => on.out.push(f)}, on: (e, f) => (on[e] || (on[e] = [])).push(f),
      stdin: {end: () => Promise.resolve(), async write(s){
        for (const line of s.split("\n").filter(Boolean)){
          const m = JSON.parse(line);
          if (m.id === 1) say(JSON.stringify({jsonrpc: "2.0", id: 1, result: {}}) + "\n");
          if (m.id === 2){ T.calls.push(["routine", m.params.arguments.action, m.params.arguments]); say(JSON.stringify({jsonrpc: "2.0", id: 2, result: {content: [{type: "text", text: JSON.stringify(routines(m.params.arguments))}]}}) + "\n"); }
        }
      }}};
  };
  const missing = p => Promise.reject(new Error("ENOENT: no such file: " + p));
  const never = what => () => { T.bad.push(what); throw new Error(what + " doesn't exist in the app"); };
  const hostCall = (name, answer) => (...a) => { T.host.push([name, ...a]); return Promise.resolve(typeof answer === "function" ? answer(...a) : answer); };
  const settings = w.settings || {applicationsCsv: "~/.workamigo/applications.csv", notesFile: "", openChromeOnPicks: false};
  const desk = {
    permissions: {state: async () => w.permission || "granted", request: async () => {}, manage: async () => {}},
    os: {platform: async () => "darwin", homedir: async () => "/Users/test", tmpdir: async () => "/tmp"},
    fs: {exists: async p => p === "/Users/test/.workamigo" || T.files.has(p), readFile: async p => { T.reads.push(p); return T.files.has(p) ? T.files.get(p) : missing(p); },
      writeFile: async (p, d) => { T.files.set(p, d); }, mkdir: async () => {}, rm: async p => { T.files.delete(p); }, readdir: async () => [], copyFile: async (a, b) => { T.files.set(b, T.files.get(a)); }},
    childProcess: {spawn, get exec(){ return never("desk.childProcess.exec"); }},
    app: {dock: {setBadge: async () => {}}}, window: {place: async () => {}},
    get install(){ return never("desk.install")(); },
  };
  const has = hostCall("has", name => w.missing ? !w.missing.includes(name) : true);
  const wlHost = window.wlHost = {name: w.name || "Workamigo", platform: "darwin", settings: {...settings},
    has, hasClaudeExt: hostCall("hasClaudeExt", () => !(w.missing || []).includes("claudeExt")),
    openInChrome: hostCall("openInChrome", true), openFile: hostCall("openFile", true), dragFile: hostCall("dragFile", () => w.refuseDrag ? Promise.reject(new Error("refused")) : true), openLink: hostCall("openLink", true),
    logo: hostCall("logo", () => "iVBORw0KGgo" + "A".repeat(200)), quote: hostCall("quote", () => [{q: "Small steps count.", a: "Somebody Wise"}]),
    ...(w.noNotify ? {} : {notify: hostCall("notify", () => w.refuseNotify ? Promise.reject(new Error("refused")) : true)}), ...(w.noOpen ? {} : {onOpenNeeds: cb => { window.__openNeeds = cb; }}),
    chooseFile: hostCall("chooseFile", ""), clearFile: hostCall("clearFile", undefined), setOpenChrome: hostCall("setOpenChrome", undefined)};
  desk.host = wlHost;
  window.claude = {use: async name => name === "mcp" ? mcp : name === "desktop" ? desk : name === "permissions" ? {state: async () => "granted", request: async () => {}, manage: async () => {}} : null};
}

// --- the checks -------------------------------------------------------------------------------------------------------
let bad = 0;
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
async function check(name, w, fn, size){
  let p;
  try {
    p = await open(w, size);
    await fn(p);
    await sleep(300);
    must(!p.errors.length, "errors in the console: " + [...new Set(p.errors)].join(" | "));
    const used = await p.run(`__t.bad`); must(!used.length, "the page used what the app doesn't have: " + used.join(", "));
    console.log("ok   " + name);
  } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e && e.message || e).slice(0, 1200) + (p && p.errors.length ? "\n     errors: " + [...new Set(p.errors)].join(" | ") : "")); }
  if (p) await p.close().catch(() => {});
}
const at = h => new Date(Date.now() - h * 36e5).toISOString();
const config = (key, name, icon, days, times, more = {}) => ({id: "c-" + key, parentId: "folder", title: `config__${key}__1.json`, createdTime: at(500), text: JSON.stringify({key, name, icon, tint: "blue", tz: "America/New_York", days, times, routine_url: "https://claude.ai/code/routines/trig_" + key.replace(/-/g, ""), feed_block: true, ...more})});
const result = (key, h, body) => ({id: "r-" + key + h, parentId: "folder", title: `${key}__${at(h).replace(/[:.]/g, "-")}.json`, createdTime: at(h), text: JSON.stringify({routine: key, status: "worked", finished_at: at(h), ...body})});
const JOBS = [1, 2, 3].map(n => ({n, company: "Company " + n, role: "Software Intern " + n, location: "Berlin", note: "Posted 2 days ago", fit: "Python", url: `https://job-boards.greenhouse.io/company${n}/jobs/${1000 + n}`}));
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const used = (more = {}) => ({
  drive: [{id: "folder", title: "Workamigo", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)},
    config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), config("inbox-watch", "Inbox watch", "mail", EVERY, [[9, 0], [18, 0]]),
    config("morning-brief", "Morning brief", "calendar", EVERY, [[8, 0]]), config("weekly-review", "Weekly review", "chart", [0], [[19, 0]]),
    result("job-shortlist", 1, {headline: "3 new jobs to look at", chips: ["3 jobs"], details: "Found 3.", items: JOBS}),
    result("inbox-watch", 2, {headline: "2 emails need you", chips: ["2 replies"], details: "Replies: Acme wants a call."}),
    result("morning-brief", 3, {headline: "Good morning", details: "Calendar: free from 10:30. Weather: sunny."}),
    {id: "ans", parentId: "folder", title: "answers__1.json", createdTime: at(100), text: JSON.stringify({answers: [{q: "Phone", a: "+1 555 0100"}]})}],
  triggers: ["job-shortlist", "inbox-watch", "morning-brief", "weekly-review"].map(k => ({id: "trig_" + k.replace(/-/g, ""), name: k, enabled: true, cron_expression: "old", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_test", events: [{data: {message: {content: "my own prompt"}}}]}}})),
  ...more,
});
const TABS = `[...new Set([...document.querySelectorAll("#nav [data-act=page]")].map(b => b.dataset.key))]`;
const loaded = p => p.until("the menu with the results", `${TABS}.length >= 3 && !/Loading/.test(document.querySelector("#summary").textContent)`);
const goTo = (p, key) => p.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === ${JSON.stringify(key)}).click()`);
const BODY = `document.body.innerText`;
const OLD = "Work" + "laude"; // the app's first name, in two parts so this file doesn't hold it (tests/name-check.mjs)
// What a person reads never says the first name. A "${" is a name that wasn't filled in.
const oldName = text => { const s = text, i = s.indexOf(OLD); return i >= 0 ? s.slice(Math.max(0, i - 40), i + 40) : /\$\{/.test(s) ? "a ${...} that wasn't filled in" : ""; };

// 1. The files
{
  const files = ["index.html", "page.js", "theme.js", "font/font.css"].map(f => [f, fs.existsSync(path.join(pageDir, f)) ? fs.readFileSync(path.join(pageDir, f), "utf8") : null]);
  const [html, js, theme, css] = files.map(f => f[1]);
  try {
    must(files.every(f => f[1] !== null), "missing in app/page: " + files.filter(f => f[1] === null).map(f => f[0]).join(", ") + ". Run: node build.mjs");
    const inline = [...html.matchAll(/<script\b([^>]*)>/g)].filter(m => !/\bsrc="[^"]+"/.test(m[1]));
    must(!inline.length, "the HTML has an inline script: " + (inline[0] && inline[0][0]));
    must(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(html), "the HTML has an on...= attribute: " + (/<[a-z][^>]*\son[a-z]+\s*=[^>]{0,40}/i.exec(html) || [])[0]);
    must(!/googleapis|gstatic/i.test(html + js + theme + css), "an address of Google Fonts is still in the app's page");
    const order = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
    must(order.join() === "theme.js,bridge.js,page.js", "the scripts load in this order: " + order.join(", "));
    must(!/claude-artifacts-manifest/.test(html), "claude.ai's permission list is still in the app's page");
    for (const f of ["font/OFL.txt", "font/schibsted-grotesk-latin.woff2", "font/schibsted-grotesk-latin-ext.woff2"]) must(fs.existsSync(path.join(pageDir, f)), "missing: app/page/" + f);
    must(/SIL Open Font License/.test(fs.readFileSync(path.join(pageDir, "font/OFL.txt"), "utf8")), "the font's licence text is not next to it");
    const r = cp.spawnSync(process.execPath, [path.join(root, "build.mjs"), "--check"], {encoding: "utf8"});
    must(r.status === 0, (r.stderr || r.stdout || "").trim());
    console.log("ok   app/page has no inline script, no on...= attribute, no Google Fonts, and matches src/");
  } catch (e){ bad++; console.log("FAIL the files in app/page: " + e.message); }
}

// 2. Under the content policy
await check("opens under the content policy: results, tabs, light and dark, the packaged font, no console errors", used(), async p => {
  await loaded(p); await sleep(300);
  must(await p.run(`document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes("Schibsted") && f.status === "loaded"))`), "the packaged font didn't load");
  for (const key of await p.run(TABS)){
    await goTo(p, key); await sleep(100);
    must((await p.run(`document.querySelector("main").innerText.trim().length`)) > 60, "nothing on the page: " + key);
    must(!oldName(await p.run(BODY)), `the name on "${key}": ` + oldName(await p.run(BODY)));
  }
  const was = await p.run(`getComputedStyle(document.body).backgroundColor`);
  await p.run(`[...document.querySelectorAll('[data-act="theme"]')].find(b => b.getClientRects().length).click()`); await sleep(400);
  must((await p.run(`getComputedStyle(document.body).backgroundColor`)) !== was, "the light and dark button changed nothing");
  must(await p.run(`/^(dark|light)$/.test(document.documentElement.dataset.theme)`) && await p.run(`localStorage.getItem("theme")`), "the chosen look wasn't kept");
  must(await p.run(`document.querySelector('link[href*="googleapis"]') === null`), "a Google Fonts link is on the page");
});

// 3. The name
await check("the name shown is wlHost.name; the Drive folder, the routines' prompts and older routines' text stay", {triggers: [{id: "trig_Other", name: "Another routine", enabled: true, cron_expression: "0 1 * * *", created_at: "2026-01-01T00:00:00Z", mcp_connections: [], job_config: {ccr: {environment_id: "env_test"}}}]}, async p => {
  await p.until("the first screen", `document.querySelector('[data-six="next"]')`);
  const seen = await p.run(`({title: document.title, brand: (document.querySelector(".brand") || {}).innerText, nav: document.querySelector("#nav").getAttribute("aria-label"), host: wlHost.name})`);
  must(seen.title === "Workamigo" && seen.nav === "Workamigo" && /Workamigo/.test(seen.brand || ""), "the name is " + JSON.stringify(seen));
  must(!(await p.run(`document.querySelector("main").innerText`)).includes(OLD), "the first screen says the first name");
  await p.run(`newWiz(2); wiz.manual = true; saveWiz(); render(); 1`); // the screens that Add a routine uses
  if (!(await p.run(`document.getElementById("w-pick-job-shortlist").checked`))) await p.press("label.pick:has(#w-pick-job-shortlist)");
  for (const id of ["inbox-watch", "morning-brief", "weekly-review"]){ if (await p.run(`document.getElementById("w-pick-${id}").checked`)) await p.press(`label.pick:has(#w-pick-${id})`); }
  await p.press('[data-wiz="next"]');
  await p.until("the form", `document.querySelector('[data-wiz="about"]')`);
  await p.press('label:has(input[data-f="cvMode"][value="none"])');
  await p.type("#w-roles", "software engineering internship"); await p.type("#w-locations", "Berlin or remote"); await p.type("#w-tz", "Europe/Berlin");
  await p.press('[data-wiz="about"]');
  await sleep(100);
  if (await p.run(`!!document.querySelector('[data-wiz="conn"]')`)) await p.press('[data-wiz="conn"]');
  await p.press('[data-wiz="next"]');
  await p.press('[data-wiz="create"]');
  await p.until("the routines to be ready", `/Your routines are ready/.test(document.querySelector("#setup").innerText)`);
  const made = await p.run(`__t.triggers.slice(1).map(t => t.job_config.ccr.events[0].data.message.content)`);
  const folder = await p.run(`__t.drive.filter(f => f.mimeType === "application/vnd.google-apps.folder").map(f => f.title)`);
  must(made.length === 1 && made[0].includes('(the "Workamigo" folder)') && /Workamigo/.test(made[0]), "the routine's prompt changed");
  must(!new RegExp(OLD, "i").test(made[0]), "the first name got into a routine's prompt");
  must(folder.join() === "Workamigo", "the Drive folder is called " + folder.join());
  const id = await p.run(`findClaude().then(() => 1)`); must(id === 1, "findClaude");
  const old = await p.run(`FOLDER_NAMES.join("|")`); must(old === `Workamigo|${OLD}|Routine feed`, "the folder names changed: " + old);
});

// Which folder in Drive is used: every mix of the three names, and an empty one next to one that is in use
{
  const F = "application/vnd.google-apps.folder", N = ["Workamigo", OLD, "Routine feed"], conf = parent => ({...config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), id: "c-" + parent, parentId: parent});
  const mixes = [...Array(8).keys()].map(m => N.filter((_, i) => m & 1 << i)).map(on => ({on, full: on, want: on[0] || null})).concat([{on: N, full: [OLD], want: OLD}, {on: N, full: ["Routine feed"], want: "Routine feed"}, {on: N.slice(0, 2), full: [], want: "Workamigo"}]);
  for (const x of mixes) await check(`folders in Drive: ${x.on.join(" + ") || "none"}${x.full === x.on ? "" : ", in use: " + (x.full.join() || "none")}`, {drive: x.on.flatMap((n, i) => [{id: "f-" + n, title: n, mimeType: F, createdTime: at(900 - i)}, ...(x.full.includes(n) ? [conf("f-" + n)] : [])])}, async p => {
    await p.until("Drive to answer", `folderState === "ready" || folderState === "missing"`);
    const got = await p.run(`({id: folderId || null, name: folderName, made: __t.drive.filter(f => f.mimeType === ${JSON.stringify(F)}).length})`);
    must(got.id === (x.want && "f-" + x.want) && got.name === (x.want || "Workamigo") && got.made === x.on.length, JSON.stringify(got));
  });
}

// Before removing the app: its routines run in the cloud, so they are switched off first
await check("Settings: Stop my routines switches off this feed's routines only, says so, and starts the same ones again", used({triggers: [...used().triggers, {id: "trig_mine", name: "My own", enabled: true, cron_expression: "x", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "e", events: []}}}, {id: "trig_off", name: "Off before", enabled: false, cron_expression: "x", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "e", events: []}}}]}), async p => {
  const on = () => p.run(`__t.triggers.filter(t => t.enabled).map(t => t.id).sort().join()`), all = "trig_inboxwatch,trig_jobshortlist,trig_mine,trig_morningbrief,trig_weeklyreview";
  await loaded(p); await goTo(p, "manage"); must(await on() === all, "to start with: " + await on());
  await p.press('[data-stop="stop"]'); await p.until("stopped", `document.querySelector('[data-stop="start"]:not([disabled])')`); must(await on() === "trig_mine", "still on: " + await on());
  must(/Your routines are stopped/.test(await p.run(BODY)) && /Workamigo folder in your Google Drive/.test(await p.run(BODY)), "it doesn't say what stays");
  await p.press('[data-stop="start"]'); await p.until("started", `document.querySelector('[data-stop="stop"]:not([disabled])')`); must(await on() === all, "after starting again: " + await on());
  // what is on is what Claude says, not what this computer remembers
  const seen = async want => { await goTo(p, "manage"); await p.run(`tidyRoutines(true)`); await p.until("the button " + want, `document.querySelector('[data-stop="${want}"]:not([disabled])')`); };
  await p.press('[data-stop="stop"]'); await seen("start"); await p.run(`__t.triggers.find(t => t.id === "trig_inboxwatch").enabled = true; 1`); await seen("stop"); // on again, somewhere else
  await p.press('[data-stop="stop"]'); await seen("start"); await p.run(`__t.triggers.splice(__t.triggers.findIndex(t => t.id === "trig_inboxwatch"), 1); 1`); // deleted on claude.ai
  await p.press('[data-stop="start"]'); await seen("stop"); must(await on() === all.replace("trig_inboxwatch,", ""), "with one deleted: " + await on()); must(!/Claude didn't/.test(await p.run(BODY)), "it complains about a deleted one");
  await p.press('[data-stop="stop"]'); await seen("start"); await p.run(`lsSet("stopped", null); render(); 1`); await seen("start"); // another computer
  await p.press('[data-stop="start"]'); await seen("stop"); must(await on() === all.replace("trig_inboxwatch,", ""), "from another computer: " + await on());
});

// The alert for a job that needs you: the app is told only where a status is written; a redraw, a reload and settleJob never tell it
const LISTID = "r-job-shortlist1", fillIt = (p, o) => p.run(`lsSet("fill:${LISTID}", ${JSON.stringify(JSON.stringify(o))}); render(); 1`);
const told = p => p.run(`__t.host.filter(h => h[0] === "notify")`);
await check("needs alert: a redraw, a reload and Don't submit tell the app nothing; a status written does, once for two jobs; a press on it opens Check and submit", used(), async p => {
  await loaded(p); await sleep(300);
  must(await p.run(`typeof __openNeeds === "function"`), "the page didn't ask for onOpenNeeds");
  await fillIt(p, {2: {status: "review", at: Date.now()}}); await p.run(`render(); render(); 1`); await sleep(1800);
  must((await told(p)).length === 0, "a redraw told the app: " + JSON.stringify(await told(p)));
  await p.reload(); await loaded(p); await sleep(1800);
  must(await p.run(`!!document.querySelector("#detail .needs")`), "after a reload the card is gone");
  must((await told(p)).length === 0, "a reload told the app");
  await p.run(`settleJob(${JSON.stringify(LISTID)}, 2, "skipped"); 1`);
  await sleep(1800); must((await told(p)).length === 0, "Don't submit told the app");
  await p.run(`(v => { alertNew(v, {n: 1}, "question"); alertNew(v, {n: 3}, "review"); })({listId: ${JSON.stringify(LISTID)}, r: {key: "job-shortlist"}})`);
  await sleep(300); must((await told(p)).length === 0, "sent before the 1.5 s");
  await sleep(1500); const t = await told(p); must(t.length === 1 && t[0][1] === "needs" && t[0][2] === 2, "told: " + JSON.stringify(t));
  await p.run(`__openNeeds()`); await sleep(150);
  must(await p.run(`document.querySelector("main").dataset.page === "check"`), "the press on the alert didn't open Check and submit");
});
await check("needs alert: when only a failed job is new, the press opens Jobs with that job picked", used(), async p => {
  await loaded(p); await sleep(300);
  await fillIt(p, {3: {status: "failed", note: "It broke.", at: Date.now()}});
  await p.run(`alertNew({listId: ${JSON.stringify(LISTID)}, r: {key: "job-shortlist"}}, {n: 3}, "failed")`); await sleep(1800);
  await goTo(p, "manage"); await p.run(`__openNeeds()`); await sleep(200);
  must(await p.run(`document.querySelector("main").dataset.page === "jobs" && !!sel && sel.n === 3 && /Claude couldn't finish this one/.test(document.querySelector("main").innerText)`), "it opened: " + await p.run(`document.querySelector("main").dataset.page`));
});
await check("needs alert: an app that refuses it, or has no onOpenNeeds, gives no error", used({refuseNotify: true, noOpen: true}), async p => {
  await loaded(p); await p.run(`alertNew({listId: "x", r: {key: "k"}}, {n: 1}, "review")`); await sleep(1800);
  must((await told(p)).length === 1, "not asked"); must(await p.run(`typeof __openNeeds === "undefined"`), "stand-in has it");
});
await check("needs alert: an older app without notify gives no error", used({noNotify: true}), async p => {
  await loaded(p); await p.run(`alertNew({listId: "x", r: {key: "k"}}, {n: 1}, "review")`); await sleep(1800);
  must(await p.run(`alertSet.size === 0 && alertTimer === null`), "queued without notify");
});

// 4. The app's own functions, and no exec, no install, only the plain names
for (const refuseDrag of [false, true]) await check("the resume a form still needs is dragged out of the window" + (refuseDrag ? "; when the app refuses, it says so" : ", with its path from the saved job"), used({refuseDrag}), async p => {
  const path = "/Users/test/.workamigo/packets/x/Resume.pdf";
  await loaded(p);
  await fillIt(p, {2: {status: "signin", wait: "file", attach: ["resume"], rel: "packets/x", resume: path, cover: "", note: "", written: [], at: Date.now()}});
  await p.run(`openPage("check"); sel = {id: "${LISTID}", n: 2}; render(); 1`); await p.until("the file", `document.querySelector(".filechip")`);
  if (process.env.WL_SHOTS && !refuseDrag) await p.shot(process.env.WL_SHOTS + "/resume-app.png");
  await p.drag(".filechip"); await p.until("the app is asked", `__t.host.some(h => h[0] === "dragFile")`, 4000);
  must(JSON.stringify(await p.run(`__t.host.filter(h => h[0] === "dragFile")`)) === JSON.stringify([["dragFile", path]]), JSON.stringify(await p.run(`__t.host.filter(h => h[0] === "dragFile")`)));
  await sleep(100); const said = await p.run(`document.querySelector(".dragerr").textContent`); must(said === (refuseDrag ? "It didn't work. Open the resume instead" : ""), "it says: " + said);
});
await check("Claude Code, Chrome and curl start by their plain names; logo, quote, PDF, Chrome and links go through wlHost", used(), async p => {
  await loaded(p);
  await p.until("the quote", `/Small steps count/.test(document.querySelector("#welcome").textContent)`);
  const names = await p.run(`(async () => ({claude: await findClaude(), chrome: await chromeBin(), curl: CURL(), hasChrome: await hasChrome(), ext: await hasClaudeExt()}))()`);
  must(names.claude === "claude" && names.chrome === "chrome" && names.curl === "curl" && names.hasChrome && names.ext, "names: " + JSON.stringify(names));
  await p.run(`desk.fs.writeFile("/Users/test/.workamigo/x.html", "<p>x</p>", "utf8")`);
  await p.run(`toPdf("/Users/test/.workamigo/x.html", "/Users/test/.workamigo/x.pdf").catch(() => 0)`);
  await p.run(`curlGet("https://boards-api.greenhouse.io/v1/boards/x/jobs")`);
  await p.run(`runClaude("claude", ["auth", "status"])`);
  await p.run(`fetchLogo("example.com")`); await sleep(100);
  await p.run(`openPath("/Users/test/.workamigo/x.pdf")`);
  await p.run(`openInChrome("https://example.com/")`);
  const t = await p.run(`({spawns: __t.spawns.map(s => s.name), host: __t.host.map(h => h[0] + (h[1] && typeof h[1] === "string" ? ":" + h[1] : "")), logo: localStorage.getItem("logo:example.com") || ""})`);
  for (const n of t.spawns) must(["claude", "chrome", "curl"].includes(n), "started " + n);
  must(t.spawns.includes("chrome") && t.spawns.includes("curl") && t.spawns.includes("claude"), "started: " + t.spawns.join(", "));
  for (const h of ["logo:example.com", "quote", "openFile:/Users/test/.workamigo/x.pdf", "openInChrome:https://example.com/", "hasClaudeExt"]) must(t.host.includes(h), "wlHost never got " + h + ": " + t.host.join(", "));
  must(t.logo.length > 100, "the logo wasn't kept");
  const args = await p.run(`__t.spawns.filter(s => s.name === "curl").map(s => s.args.join(" ")).join("\\n")`);
  must(!/zenquotes|favicons|version\\.json|raw\\.githubusercontent/.test(args), "curl went to a place the app gets through wlHost: " + args);
});

const blocked = used();
blocked.drive.find(f => f.id === "r-job-shortlist1").text = JSON.stringify({routine: "job-shortlist", status: "worked", finished_at: at(1), headline: "3 new jobs to look at", details: "Found 3.", items: JOBS, blocked: true});
await check("a link to claude:// and an ordinary link open through openLink, and the window doesn't navigate", blocked, async p => {
  await loaded(p);
  await goTo(p, "jobs:job-shortlist"); await sleep(200);
  await p.until("the run button", `document.querySelector("button[data-app]")`);
  const want = await p.run(`document.querySelector("button[data-app]").dataset.app`);
  must(/^claude:\/\/claude\.ai\/code\//.test(want), "the button holds " + want);
  await p.press("button[data-app]");
  await p.until("openLink", `__t.host.some(h => h[0] === "openLink")`);
  const got = await p.run(`__t.host.filter(h => h[0] === "openLink").map(h => h[1])`);
  must(got[0] === "https://claude.ai/" + want.slice("claude://claude.ai/".length), "openLink got " + got[0]);
  const url = await p.run(`location.href`);
  await p.run(`(() => { const a = document.createElement("a"); a.href = "https://example.com/x"; a.target = "_blank"; a.textContent = "x"; a.id = "probe"; document.body.append(a); a.click(); })()`);
  await p.until("a second openLink", `__t.host.filter(h => h[0] === "openLink").length >= 2`);
  must((await p.run(`__t.host.filter(h => h[0] === "openLink")[1][1]`)) === "https://example.com/x", "an ordinary link wasn't passed on");
  must((await p.run(`location.href`)) === url, "the window navigated");
  await p.run(`(() => { const a = document.createElement("a"); a.href = "claude://claude.ai/code/session_x"; a.click(); })()`);
  await sleep(300);
  p.errors.splice(0, p.errors.length, ...p.errors.filter(e => !e.includes("Failed to launch 'claude:'"))); // Chrome on a computer without the Claude app says so; in the app the window refuses it
  must((await p.run(`__t.host.filter(h => h[0] === "openLink").length`)) === 2, "a claude:// address got to openLink as it is");
});

// 5. What isn't in the app
await check("no full access, install or update notes, even if the stand-in says access is off", used({permission: "denied"}), async p => {
  await loaded(p); await sleep(300);
  for (const key of await p.run(TABS)){ await goTo(p, key); await sleep(120); must(!/full access|Install as app|new version of|Open this page (on|in)|menu bar/i.test(await p.run(BODY)), "a note that isn't for the app is on: " + key); }
  await goTo(p, "manage"); await sleep(150);
  must(!/full access|Install as app|new version of|Open this page (on|in)/i.test(await p.run(BODY)), "a note that isn't for the app is on Settings");
  must(await p.run(`document.getElementById("installbtn").hidden`), "Install as app shows");
  must(!(await p.run(`__t.spawns.some(s => s.args.join(" ").includes("version.json"))`)), "curl was started to look for a new version");
});

// 6. Settings
const mine = {applicationsCsv: "/Users/test/my-log.csv", notesFile: "/Users/test/about-me.md", openChromeOnPicks: true};
const CSV = "company,role,status,applied_date,role_type,job_url\nAcme,Intern,applied,2026-12-01,internship,https://acme.example/jobs/1\n";
await check("Settings: the application log, the notes and the switch call the right functions", used({settings: {applicationsCsv: "~/.workamigo/applications.csv", notesFile: "", openChromeOnPicks: false}}), async p => {
  await loaded(p); await goTo(p, "manage");
  await p.until("the files", `/Your application log/.test(document.body.innerText) && /Notes about you/.test(document.body.innerText)`);
  must(/The normal one: ~\/\.workamigo\/applications\.csv/.test(await p.run(BODY)) && /None chosen/.test(await p.run(BODY)), "what is used now isn't shown");
  await p.press('[data-host="choose:log"]'); await p.press('[data-host="choose:notes"]');
  await p.press("#s-picks"); await sleep(100);
  const h = await p.run(`__t.host.filter(h => /^(chooseFile|clearFile|setOpenChrome)$/.test(h[0])).map(h => h.join(":"))`);
  must(h.join() === "chooseFile:log,chooseFile:notes,setOpenChrome:true", "the calls were " + h.join());
});
await check("Settings: with files chosen, Use the normal one clears them, and the page reads them from the first line", used({settings: mine, files: {"/Users/test/my-log.csv": CSV, "/Users/test/about-me.md": "I like robots."}}), async p => {
  await loaded(p);
  const c = await p.run(`({log: LOG_FILE, notes: NOTES_PATH, picks: PICKS_OPEN, out: OUTREACH_CSV})`);
  must(c.log === mine.applicationsCsv && c.notes === mine.notesFile && c.picks === true && c.out === "/Users/test/outreach.csv", "the constants are " + JSON.stringify(c));
  await p.until("the log read", `__t.reads.includes("/Users/test/my-log.csv")`);
  await goTo(p, "manage");
  await p.until("the files", `document.querySelector('[data-host="clear:log"]')`);
  must((await p.run(BODY)).includes("/Users/test/my-log.csv") && (await p.run(BODY)).includes("/Users/test/about-me.md"), "the chosen files aren't shown");
  await p.press('[data-host="clear:log"]'); await p.press('[data-host="clear:notes"]'); await p.press("#s-picks"); await sleep(100);
  const h = await p.run(`__t.host.filter(h => /^(chooseFile|clearFile|setOpenChrome)$/.test(h[0])).map(h => h.join(":"))`);
  must(h.join() === "clearFile:log,clearFile:notes,setOpenChrome:false", "the calls were " + h.join());
});

// 7. Opening
await check("opening with a remembered folder shows the kept list before Drive answers", used({keptList: true}), async p => {
  await loaded(p);
  must(await p.run(`localStorage.getItem("folderId")`) === "folder", "the folder wasn't remembered");
  await p.reload({...used({keptList: true}), hangFolder: true});
  await loaded(p);
  must((await p.run(`__t.hung`)) >= 1, "Drive's answer to the folder search wasn't held back, so this proves nothing");
  must((await p.run(TABS)).includes("jobs:job-shortlist"), "the kept list isn't shown: " + (await p.run(TABS)).join());
  await goTo(p, "jobs:job-shortlist"); await p.until("the jobs", `/Company 1/.test(document.body.innerText)`);
});
await check("a refresh that fails gives the kept copy with offline: true, and the offline line shows", used({copyOffline: true, storedAt: Date.now() - 36e5}), async p => {
  await p.until("the offline line", `/Offline\\. Showing what was here at/.test(document.querySelector("#notice").innerText)`);
  await loaded(p);
});
await check("without internet the offline line shows and the jobs stay", used({keptList: true}), async p => {
  await loaded(p);
  const stored = Date.now() - 3 * 36e5;
  await p.reload({...used({keptList: true}), offline: true, storedAt: stored});
  await p.until("the offline line", `/Offline\\. Showing what was here at/.test(document.querySelector("#notice").innerText)`);
  await loaded(p);
  must(!/Google Drive isn't answering/.test(await p.run(BODY)), "the plain 'isn't answering' line shows");
  must((await p.run(TABS)).includes("jobs:job-shortlist"), "the jobs went away: " + (await p.run(TABS)).join());
  await goTo(p, "jobs:job-shortlist"); await p.until("the jobs", `/Company 1/.test(document.body.innerText)`);
  const time = new Date(stored).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
  must((await p.run(`document.querySelector("#notice").innerText`)).includes(time), "the line doesn't give the time: " + (await p.run(`document.querySelector("#notice").innerText`)));
});

console.log(bad ? `\n${bad} failed` : "\nall passed");
await finish(bad ? 1 : 0);
