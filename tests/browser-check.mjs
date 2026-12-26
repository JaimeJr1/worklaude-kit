// Opens the built page in a real Chrome (headless) and uses it the way a person does: goes through the whole setup,
// opens every tab in a wide and a narrow window, light and dark, edits a routine, and meets a broken Google Drive.
// Any script error on the page fails the check. The other checks run pieces of the page; this one runs all of it.
// Claude, the connectors and this computer's files are stand-ins inside the page: nothing real is read or changed, and
// the browser can't reach the internet.
//   node tests/browser-check.mjs [page]     (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>)
import cp from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { readPage } from "./piece.mjs";

const html = readPage(process.argv[2]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- the browser ------------------------------------------------------------------------------------------------------
const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")),
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && fs.existsSync(p));
if (!CHROME){ console.log("FAIL Google Chrome was not found. Install it, or set CHROME to its path."); process.exit(1); }
if (typeof WebSocket === "undefined"){ console.log("FAIL this check needs Node 22 or newer"); process.exit(1); }

const server = http.createServer((q, s) => { s.writeHead(q.url === "/" ? 200 : 404, {"content-type": "text/html; charset=utf-8"}); s.end(q.url === "/" ? html : ""); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "workamigo-browser-"));
const chrome = cp.spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-gpu", "--no-sandbox", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "about:blank"], {stdio: "ignore"});
async function finish(code){
  const gone = new Promise(r => chrome.once("exit", r));
  chrome.kill(); await Promise.race([gone, sleep(5000)]);
  server.closeAllConnections?.(); server.close();
  try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch {} // Windows may hold a file a little longer
  process.exit(code);
}
const portFile = path.join(profile, "DevToolsActivePort");
let port = "";
for (let i = 0; i < 300 && !port; i++){ await sleep(100); try { port = fs.readFileSync(portFile, "utf8").split("\n")[0]; } catch {} }
if (!port){ console.log("FAIL Chrome didn't start"); await finish(1); }

async function open(world, {width = 1300, height = 900} = {}){ // a page of its own, with nothing saved from the one before
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("no connection to Chrome")); });
  let id = 0, session; const wait = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, {ok, no, method}); ws.send(JSON.stringify({id: n, method, params, ...(session ? {sessionId: session} : {})})); });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id){ const w = wait.get(d.id); wait.delete(d.id); return d.error ? w.no(new Error(w.method + ": " + d.error.message)) : w.ok(d.result); }
    if (d.method === "Runtime.exceptionThrown"){ const e = d.params.exceptionDetails; errors.push(String(e.exception && e.exception.description || e.text).slice(0, 400)); }
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map(a => a.value || a.description).join(" ").slice(0, 300));
  };
  const {browserContextId} = await send("Target.createBrowserContext");
  const {targetId} = await send("Target.createTarget", {url: "about:blank", browserContextId});
  session = (await send("Target.attachToTarget", {targetId, flatten: true})).sessionId;
  await send("Runtime.enable"); await send("Page.enable");
  const size = (w, h) => send("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: 1, mobile: false});
  await size(width, height);
  await send("Page.addScriptToEvaluateOnNewDocument", {source: `(${standIn})(${JSON.stringify(world)});`});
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
  // a real mouse press in the middle of the element: a button that is covered or off the page fails here
  const press = async sel => {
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
  const close = async () => { await send("Target.closeTarget", {targetId}).catch(() => {}); ws.close(); };
  const shot = async f => fs.writeFileSync(f, Buffer.from((await send("Page.captureScreenshot", {format: "png"})).data, "base64")); // WL_SHOTS: a picture of what a check shows
  return {run, until, press, type, size, errors, close, shot};
}

// --- the stand-in, run inside the page before its own script --------------------------------------------------------------
function standIn(world){
  const T = window.__t = {triggers: world.triggers || [], drive: world.drive || [], calls: [], files: new Map(Object.entries(world.files || {})), commands: [], broken: !!world.broken, refuse: ""};
  if (world.noClaude) return;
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
  const mcp = {
    async callTool(server, tool, a){
      T.calls.push([server, tool, a]);
      await later();
      if (T.broken) return fail("upstream_error", "Drive is down");
      if (tool === "list_labels" || tool === "list_calendars") return {payload: {}};
      if (tool === "search_files" && a.orderBy && !/^(modifiedTime|viewedByMeTime)( (asc|desc))?$/.test(a.orderBy)) return fail("tool_error", "unsupported orderBy"); // as the real Drive connector
      if (tool === "search_files") return {payload: {files: search(a.query).map(listed)}, cache: {storedAt: Date.now()}};
      if (tool === "read_file_content"){ const f = T.drive.find(x => x.id === a.fileId); return f ? {payload: {fileContent: f.text || ""}} : fail("tool_error", "not found"); }
      if (tool === "create_file"){ const f = {id: "f" + ++n, title: a.title, parentId: a.parentId, mimeType: a.contentMimeType, text: a.textContent || "", createdTime: new Date().toISOString()}; T.drive.push(f); return {payload: listed(f)}; }
      if (tool === "trash_file"){ const f = T.drive.find(x => x.id === a.fileId); if (f) f.trashed = true; return {payload: {}}; }
      throw new Error("the stand-in has no " + server + " " + tool);
    },
    watchTool(server, tool, a, cb){ mcp.callTool(server, tool, a).then(result => cb({type: "data", result}), error => cb({type: "error", error})); return () => {}; },
  };
  const routines = a => {
    if (T.refuse && a.action === "update") return {status: 500, json: JSON.stringify({error: {message: T.refuse}})};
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
  const spawn = (bin, args = []) => {
    T.commands.push(args.join(" ").slice(0, 200));
    const on = {out: [], close: [], exit: []}, say = s => setTimeout(() => on.out.forEach(f => f(s)), 1);
    const end = () => setTimeout(() => { on.exit.forEach(f => f(0, null)); on.close.forEach(f => f(0, null)); }, 5);
    if (args[0] !== "mcp"){ say(args[0] === "auth" ? JSON.stringify({loggedIn: true, authMethod: "claude.ai"}) : JSON.stringify({result: "", session_id: "x"})); end(); }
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
  const desk = {
    permissions: {state: async () => world.access || "granted", request: async () => {}, manage: async () => {}},
    os: {platform: async () => "darwin", homedir: async () => "/Users/test", tmpdir: async () => "/tmp"},
    fs: {exists: async p => p === "/opt/homebrew/bin/claude" || T.files.has(p), readFile: async p => T.files.has(p) ? T.files.get(p) : missing(p), writeFile: async (p, d) => { T.files.set(p, d); },
      mkdir: async () => {}, rm: async p => { T.files.delete(p); }, readdir: async () => [], copyFile: async (a, b) => { T.files.set(b, T.files.get(a)); }},
    childProcess: {spawn, exec: async c => { T.commands.push(c.slice(0, 200)); return {stdout: "", stderr: "", code: 1, signal: null, truncated: false}; }},
    app: {dock: {setIcon: async () => {}, setBadge: async () => {}}}, install: {state: async () => "installed", request: async () => "installed", open: async () => {}}, window: {place: async () => {}},
  };
  window.claude = {use: async name => name === "mcp" ? mcp : name === "desktop" ? desk : name === "permissions" ? {state: async () => "granted", request: async () => {}, manage: async () => {}} : null};
}

// --- the checks -------------------------------------------------------------------------------------------------------
let bad = 0;
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
async function check(name, world, fn, size){
  let p;
  try {
    p = await open(world, size);
    await fn(p);
    await sleep(300); // anything still on its way
    must(!p.errors.length, "script errors: " + [...new Set(p.errors)].join(" | "));
    console.log("ok   " + name);
  } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e && e.message || e).slice(0, 1200) + (p && p.errors.length ? "\n     script errors: " + [...new Set(p.errors)].join(" | ") : "")); }
  if (p) await p.close().catch(() => {});
}

const ALL = ["job-shortlist", "inbox-watch", "morning-brief", "weekly-review"];
async function setup(p, picks){ // the setup screens, from the first to the last
  await p.press('[data-wiz="next"]');
  await p.press('[data-wiz="cc"]');
  await p.until("Claude Code is ready", `/Claude Code is ready/.test(document.querySelector("#setup").innerText)`);
  await p.press('[data-wiz="next"]');
  for (const id of ALL){ // the first one may be ticked already
    const on = await p.run(`document.getElementById("w-pick-${id}").checked`);
    if (on !== picks.includes(id)) await p.press(`label.pick:has(#w-pick-${id})`);
  }
  await p.press('[data-wiz="next"]');
  await p.until("the form", `document.querySelector('[data-wiz="about"]')`);
  if (picks.includes("job-shortlist")){
    await p.press('label:has(input[data-f="cvMode"][value="none"])');
    await p.type("#w-roles", "software engineering internship"); await p.type("#w-locations", "Berlin or remote");
  }
  if (picks.includes("inbox-watch")) await p.type("#w-matters", "replies from companies");
  if (picks.includes("morning-brief")) await p.type("#w-topics", "robotics");
  await p.type("#w-tz", "Europe/Berlin");
  await p.press('[data-wiz="about"]');
  await sleep(100);
  const err = await p.run(`[...document.querySelectorAll("#setup .werr")].map(e => e.innerText).join(" ")`);
  must(!err, "the form stopped with: " + err);
  if (await p.run(`!!document.querySelector('[data-wiz="conn"]')`)) await p.press('[data-wiz="conn"]');
  await p.press('[data-wiz="next"]');
  await p.press('[data-wiz="create"]');
  await p.until("the routines to be ready", `/Your routines are ready/.test(document.querySelector("#setup").innerText)`);
  await p.press('[data-wiz="next"]');
  if (picks.includes("job-shortlist")){ // its first search waits until job sites are allowed
    await p.until("the steps for job sites", `document.querySelector("#setup .sites a.btn.primary")`);
    const h = await p.run(`({link: document.querySelector("#setup .sites a.btn.primary").href, run: !!document.querySelector('#setup [data-act="runnow"][data-key="job-shortlist"]')})`);
    must(h.link.startsWith("https://claude.ai/code?environment=env_test01&prompt=") && !h.run, "the first search can start before job sites are allowed: " + JSON.stringify(h).slice(0, 200));
  }
  await p.press('[data-wiz="finish"]');
}
const ENV = [{id: "trig_Other", name: "Another routine", enabled: true, cron_expression: "0 1 * * *", created_at: "2026-01-01T00:00:00Z", mcp_connections: [], job_config: {ccr: {environment_id: "env_test01"}}}];
const CRONS = {"job-shortlist": "0 12 * * *", "inbox-watch": "0 9,18 * * *", "morning-brief": "0 8 * * *", "weekly-review": "0 19 * * 0"};

for (const picks of [ALL, ...ALL.map(id => [id])]){
  await check("setup from start to finish: " + (picks.length > 1 ? "all four routines" : picks[0]), {triggers: ENV}, async p => {
    await setup(p, picks);
    const made = await p.run(`__t.triggers.slice(1).map(t => ({on: t.enabled, cron: t.cron_expression, env: t.job_config.ccr.environment_id, prompt: t.job_config.ccr.events[0].data.message.content, conns: t.mcp_connections.map(c => c.name).sort(), no: t.job_config.ccr.session_context.disallowed_tools || []}))`);
    const configs = await p.run(`__t.drive.filter(f => f.title.startsWith("config__") && !f.trashed).map(f => JSON.parse(f.text))`);
    must(made.length === picks.length, `made ${made.length} routines, not ${picks.length}`);
    picks.forEach((id, i) => {
      must(made[i].on, id + " was left switched off");
      must(made[i].cron === "CRON_TZ=Europe/Berlin " + CRONS[id], id + " runs at " + made[i].cron);
      const want = {"job-shortlist": ["Google_Drive"], "inbox-watch": ["Gmail", "Google_Drive"], "morning-brief": ["Google_Drive"], "weekly-review": ["Google_Drive"]}[id], cal = made[i].conns.filter(c => c !== "Google_Calendar"); must(JSON.stringify(cal.filter(c => want.includes(c))) === JSON.stringify(want) && !made[i].conns.includes("Slack"), id + " has the connectors " + made[i].conns);
      must(made[i].no.includes("mcp__Google_Drive__share_file") && made[i].no.includes("Bash") === (id !== "job-shortlist"), id + " isn't limited: " + made[i].no);
      must(made[i].env === "env_test01", id + " runs in " + made[i].env);
      must(made[i].prompt.includes(`"routine":"${id}"`) && !/\{\{|\}\}/.test(made[i].prompt), id + ": the feed step isn't filled in");
      const left = made[i].prompt.match(/<<[^>]*>>/); must(!left, id + ": not filled in: " + left);
      const c = configs.find(x => x.key === id); must(c && c.feed_block === true, id + ": no config, or without the feed block");
    });
    await p.until("the feed", `document.querySelector("#setup").hidden || !document.querySelector("#setup .wdots")`);
  });
}

// Someone who has used it for a while
const at = h => new Date(Date.now() - h * 36e5).toISOString();
const config = (key, name, icon, days, times, more = {}) => ({id: "c-" + key, parentId: "folder", title: `config__${key}__1.json`, createdTime: at(500), text: JSON.stringify({key, name, icon, tint: "blue", tz: "America/New_York", days, times, routine_url: "https://claude.ai/code/routines/trig_" + key.replace(/-/g, ""), feed_block: true, ...more})});
const result = (key, h, body) => ({id: "r-" + key + h, parentId: "folder", title: `${key}__${at(h).replace(/[:.]/g, "-")}.json`, createdTime: at(h), text: JSON.stringify({routine: key, status: "worked", finished_at: at(h), ...body})});
const HOSTILE = `<img src=x onerror="window.__hacked=1">`;
const JOBS = [1, 2, 3, 4, 5, 6, 7].map(n => ({n, company: n === 7 ? HOSTILE : "Company " + n, role: "Software Intern " + n, location: "Berlin", note: "Posted 2 days ago", fit: "Python and C++", url: `https://job-boards.greenhouse.io/company${n}/jobs/${1000 + n}`}));
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const used = () => ({
  drive: [{id: "folder", title: "Workamigo", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)},
    config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), config("inbox-watch", "Inbox watch", "mail", EVERY, [[9, 0], [18, 0]]),
    config("morning-brief", "Morning brief", "calendar", EVERY, [[8, 0]]), config("weekly-review", "Weekly review", "chart", [0], [[19, 0]]),
    result("job-shortlist", 1, {headline: "7 new jobs to look at", chips: ["7 jobs"], details: "Found 7.", items: JOBS}),
    result("inbox-watch", 2, {headline: "2 emails need you", chips: ["2 replies"], details: "Replies: Acme wants a call. Skipped: 4 newsletters.", links: [{label: "Acme", url: "https://mail.google.com/x"}, {label: "bad", url: "javascript:window.__hacked=1"}]}),
    result("morning-brief", 3, {headline: HOSTILE, chips: [HOSTILE], details: "Calendar: free from 10:30. News: " + HOSTILE + ". Weather: sunny."}),
    result("morning-brief", 27, {headline: "Yesterday", details: "Calendar: busy."}),
    result("weekly-review", 40, {status: "failed", headline: "Could not finish", details: "Failed: calendar was not connected."}),
    {id: "ans", parentId: "folder", title: "answers__1.json", createdTime: at(100), text: JSON.stringify({answers: [{q: "Phone", a: "+1 555 0100"}]})}],
  triggers: ["job-shortlist", "inbox-watch", "morning-brief", "weekly-review"].map(k => ({id: "trig_" + k.replace(/-/g, ""), name: k, enabled: true, cron_expression: "old", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_test01", events: [{data: {message: {content: "my own prompt"}}}]}}})),
});
const TABS = `[...new Set([...document.querySelectorAll("#nav [data-act=page]")].map(b => b.dataset.key))]`;
const loaded = p => p.until("the menu with the results", `${TABS}.length >= 4 && !/Loading/.test(document.querySelector("#summary").textContent)`);

for (const [name, size] of [["a wide window", {width: 1300, height: 900}], ["a narrow window", {width: 420, height: 800}]]){
  await check("every tab opens in " + name + ", light and dark", used(), async p => {
    await loaded(p); await sleep(300);
    for (let round = 0; round < 2; round++){
      for (const key of await p.run(TABS)){
        await p.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === ${JSON.stringify(key)}).click()`);
        await sleep(120);
        must((await p.run(`document.querySelector("main").innerText.trim().length`)) > 60, "nothing on the page: " + key);
        const over = await p.run(`document.documentElement.scrollWidth - innerWidth`);
        must(over <= 1, `the page "${key}" is ${over} pixels too wide`);
      }
      const was = await p.run(`getComputedStyle(document.body).backgroundColor`);
      await p.run(`[...document.querySelectorAll('[data-act="theme"]')].find(b => b.getClientRects().length).click()`); await sleep(400);
      must((await p.run(`getComputedStyle(document.body).backgroundColor`)) !== was, "the light and dark button changed nothing");
    }
    must(!(await p.run(`window.__hacked`)), "text from a result ran as code");
    must(!(await p.run(`document.querySelectorAll('a[href^="javascript:"]').length`)), "a javascript: link got onto the page");
  }, size);
}

await check("the heading's line under Settings never makes the narrow window wider, whatever it says", used(), async p => {
  await loaded(p);
  await p.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === "manage").click()`); await sleep(150);
  for (const s of ["12 routines done today, 12 need a look. 12 more later today.", "One routine with a very long name is done today, nothing failed. 3 more later today.", "Thisisonelongwordwithnospacesinitatallsothatitcannotbreakanywhere123456"]){
    await p.run(`document.querySelector("#summary").textContent = ${JSON.stringify(s)}`); await sleep(50);
    const over = await p.run(`document.documentElement.scrollWidth - innerWidth`);
    must(over <= 1, `the heading is ${over} pixels too wide with: ${s}`);
  }
}, {width: 420, height: 800});

// A run that found job sites blocked stops and saves a result without jobs. It never hides the jobs from before.
const stopped = (h, n = 0) => ({...result("job-shortlist", h, {status: "nothing_new", blocked: true, headline: "Job sites are blocked", details: "Nothing was searched, so this run used very little.", items: []}), id: "r-stopped" + n});
const behind = (h, more = [], keep = f => f) => { const u = used(); return {...u, drive: u.drive.filter(f => f.id !== "r-job-shortlist1").concat(more, keep(result("job-shortlist", h, {headline: "7 new jobs to look at", chips: ["7 jobs"], details: "Found 7.", items: JOBS})))}; };
const seeJobs = async p => { await p.until("the jobs from before", `document.querySelector("#detail").innerText.includes("Company 1")`); await p.run(`refresh()`); await sleep(400); return p.run(`document.querySelector("main").innerText`); };
await check("a blocked run that stopped leaves the list from before on screen, and it can be used", behind(26, [stopped(1)]), async p => {
  const t = await seeJobs(p); must(/7 jobs for you/.test(t) && !/No new jobs|Job sites are blocked|newer list is waiting/.test(t), "the page says: " + t.slice(0, 500));
  must(/The last search couldn't open job sites\. Allow them for the next one/.test(t), "it doesn't say that the last search was blocked");
  must(await p.run(`document.querySelectorAll("#detail .joblist .job").length`) === 7 && await p.run(`!!document.querySelector('#detail .applybar button:not([disabled])')`), "the list can't be used");
  must(await p.run(`!!document.querySelector('[data-act="sitesdone"]') && document.querySelector('[data-act="runnow"][data-key="job-shortlist"]').disabled && runLock(routines.find(r => r.key === "job-shortlist")).why === "sites"`), "the next search isn't held back");
  must(await p.run(`!document.querySelector("#update .sites details").open && document.querySelector("#update .sites").getBoundingClientRect().height < 190`), "the card is still tall: " + await p.run(`document.querySelector("#update .sites").getBoundingClientRect().height`));
  await p.press("#update .sites summary"); await p.run(`render(); render()`); must(await p.run(`document.querySelector("#update .sites details").open && /accept it/.test(document.querySelector("#update .sites").innerText)`), "the steps don't stay open");
  must(await p.run(`lastStatus && lastStatus.ready === true`), "the line on top says: " + await p.run(`lastStatus && lastStatus.text`)); must(await p.run(`[...document.querySelectorAll("#nav [data-act=page]")].some(b => /^Jobs/.test(b.innerText) && /7/.test(b.innerText))`), "the menu doesn't count them");
});
await check("the same after nine stopped runs in a row, and with its jobs held open here", behind(160, Array.from({length: 9}, (_, i) => stopped(1 + i * 16, i))), async p => {
  must(/7 jobs for you/.test(await seeJobs(p)), "the list is gone");
  await p.run(`(id => lsSet("fill:" + id, JSON.stringify({2: {status: "signin", at: Date.now()}})))(latestFor("job-shortlist") && files.find(f => f.id === "r-job-shortlist160").id); render()`);
  const o = await p.run(`(o => o && {id: o.id, newer: !!o.newer})(openList("job-shortlist"))`); must(o && o.id === "r-job-shortlist160" && !o.newer, "held: " + JSON.stringify(o)); must(!/newer list is waiting/.test(await p.run(`document.querySelector("main").innerText`)), "a stopped run counts as a new list");
});
await check("a run that brought jobs in several files keeps them all behind stopped runs", behind(26, [...Array.from({length: 8}, (_, i) => stopped(1 + i, i)), result("job-shortlist", 25, {links: [{label: "Run", url: "https://claude.ai/code/session_Abc"}], items: [{n: 8, company: "Company 8", role: "Extra", url: "https://job-boards.greenhouse.io/company8/jobs/8"}]})],
  f => ({...f, text: JSON.stringify({...JSON.parse(f.text), links: [{label: "Run", url: "https://claude.ai/code/session_Abc"}]})})), async p => { must(/8 jobs for you/.test(await seeJobs(p)), "jobs are missing: " + (await p.run(`document.querySelector("#detail").innerText`)).slice(0, 200)); });
await check("the list from before is finished: the page says so and points at job sites", behind(26, [stopped(1)]), async p => {
  await seeJobs(p); await p.run(`saveNums("applied", "r-job-shortlist26", new Set([1, 2, 3, 4, 5, 6, 7])); render()`); let t = await p.run(`document.querySelector("main").innerText`);
  must(await p.run(`!!document.querySelector("#update .sites > ol.steps")`), "no jobs left: the steps should be in view"); must(/No new jobs right now/.test(t) && /Applied \(7\)|All 7 marked applied/.test(t) && !/Press Find more jobs/.test(t), "all applied: " + t.slice(0, 900));
  await p.run(`saveNums("applied", "r-job-shortlist26", new Set([1])); for (const it of entries.get("r-job-shortlist26").items) linksMap()[it.url] = {s: "dead", t: Date.now()}; render()`); t = await p.run(`document.querySelector("main").innerText`);
  must(/No new jobs right now/.test(t) && /The rest have closed\. Let Claude open job sites first/.test(t) && !/Press Find more jobs/.test(t), "all closed: " + t.slice(0, 900));
});
await check("blocked and nothing from before: it says that job sites are blocked", behind(26, [stopped(1)], f => ({...f, trashed: true})), async p => {
  await p.until("the reason", `/Job sites are blocked/.test(document.querySelector("#detail").innerText)`); must(await p.run(`!!document.querySelector('[data-act="sitesdone"]')`), "no steps");
});

// The suggestion for job sites that this person's own jobs were on (the result's "sites"): one small note in the place of the card
const withSites = sites => { const u = used(); return {...u, drive: u.drive.map(f => f.id === "r-job-shortlist1" ? {...f, text: JSON.stringify({...JSON.parse(f.text), sites})} : f)}; };
const SITES3 = {"nvidia.wd5.myworkdayjobs.com": 7, "www.amazon.jobs": 4, "jobs.apple.com": 1};
for (const [name, size] of [["a wide window", {width: 1300, height: 900}], ["a narrow window", {width: 380, height: 800}]]){
  await check("job sites that its jobs are on: a small note with the numbers, Not now is kept, and nothing is started, in " + name, withSites({...SITES3, "evil.com": 9, "greenhouse.io.evil.com": 3}), async p => {
    await p.until("the note", `document.querySelector("#update .sites.more")`);
    const t = await p.run(`document.querySelector("#update .sites.more").innerText`); must(/12 jobs that fit you are on 3 sites Claude can't open yet/.test(t) && !/evil/.test(t.split("\n").slice(0, 4).join(" ")), "the note says: " + t.slice(0, 300));
    must(await p.run(`(n => !n.querySelector("details").open && n.getBoundingClientRect().height < 230 && n.scrollWidth <= n.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth)(document.querySelector("#update .sites.more"))`), "the note is tall, open by itself, or wider than the window");
    must(await p.run(`!document.querySelector('#update [data-act="sitesdone"]') && !document.querySelector('#update .sites:not(.more)')`), "the card for blocked sites is beside it");
    await p.until("the link", `document.querySelector('#update a[data-act="sitesmore"][href*="environment=env_test01"]')`); must(await p.run(`decodeURIComponent(document.querySelector('#update a[data-act="sitesmore"]').href).includes("nvidia.wd5.myworkdayjobs.com, www.amazon.jobs, jobs.apple.com") && !decodeURIComponent(document.querySelector('#update a[data-act="sitesmore"]').href).includes("evil")`), "the message lists other hosts");
    if (process.env.WL_SHOTS) for (const th of ["light", "dark"]){ await p.run(`(w => { if ((isDark() ? "dark" : "light") !== w) switchTheme(); })(${JSON.stringify(th)})`); await sleep(200); await p.shot(path.join(process.env.WL_SHOTS, `note-${size.width}-${th}.png`)); await p.press("#update .sites.more summary"); await sleep(150); await p.shot(path.join(process.env.WL_SHOTS, `note-${size.width}-${th}-open.png`)); await p.press("#update .sites.more summary"); }
    await p.press('#update [data-act="sitesnot"]'); await p.until("the note gone", `!document.querySelector("#update .sites")`); await p.run(`render(); render()`); must(await p.run(`!document.querySelector("#update .sites")`), "it came back");
    must(await p.run(`!__t.calls.some(c => c[0] === "routine" && c[1] === "run")`), "a search was started");
  }, size);
}
await check("job sites that its jobs are on: Allow these opens Claude with those hosts, then the note rests", withSites(SITES3), async p => {
  await p.until("the link", `document.querySelector('#update a[data-act="sitesmore"][href*="environment=env_test01"]')`); await p.run(`document.addEventListener("click", e => { if (e.target.closest("a[data-act=sitesmore]")){ window.__opened = e.target.closest("a").href; e.preventDefault(); } }, true)`);
  await p.press('#update a[data-act="sitesmore"]'); await p.until("the note gone", `!document.querySelector("#update .sites")`); must(await p.run(`window.__opened.startsWith("https://claude.ai/code?environment=env_test01&prompt=")`), "no page for Claude");
  await p.run(`render(); render()`); must(await p.run(`!document.querySelector("#update .sites")`), "it nags after Allow"); must(await p.run(`!__t.calls.some(c => c[0] === "routine" && c[1] === "run")`), "a search was started");
});
await check("job sites that its jobs are on: a result without a believable host shows nothing", withSites({"evil.com": 4, "__proto__": 3, "jobs.lever.co": 100000}), async p => {
  await loaded(p); await sleep(500); must(await p.run(`!document.querySelector("#update .sites")`), "a note from nothing: " + await p.run(`document.querySelector("#update").innerText`));
});


// The card on Jobs: what waits for you, and a job that stopped. The fill state is what Apply writes; the page is told to draw it.
const LIST = "r-job-shortlist1", SHOTS = process.env.WL_SHOTS;
const setFill = (p, o) => p.run(`lsSet("fill:${LIST}", ${JSON.stringify(JSON.stringify(o))}); render(); 1`);
const CARD = `[...document.querySelectorAll("#detail .needs")].map(e => { const c = e.cloneNode(true); c.querySelectorAll(".logo").forEach(l => l.remove()); c.querySelectorAll("b,p,button").forEach(x => x.append(" ")); return c.textContent.replace(/\\s+/g, " ").trim(); })`;
const shot = async (p, name) => { if (!SHOTS) return; for (const th of ["light", "dark"]){ await p.run(`(w => { if ((isDark() ? "dark" : "light") !== w) switchTheme(); })(${JSON.stringify(th)})`); await p.run(`(e => e && e.scrollIntoView({block: "center"}))(document.querySelector("#detail .needs"))`); await sleep(250); await p.shot(path.join(SHOTS, `${name}-${th}.png`)); } };
const qs4 = ["Reference 1: name and phone?", "Reference 2: name and phone?", "Reference 3: name and phone?", "Do you agree to a background check? (Yes/No)", "Can you start in May? (Yes/No)", "Which team do you prefer?"].map(q => ({q, file: false})); // the three references are one question
for (const [name, size] of [["a wide window", {width: 1300, height: 900}], ["a narrow window", {width: 420, height: 800}]]){
  await check("the card on Jobs, in " + name + ": one job, several, a failed one, and nothing on Check and submit", used(), async p => {
    await loaded(p); await sleep(300);
    const w = size.width;
    must(await p.run(`(l => !!l && l.getAttribute("role") === "status" && l.getAttribute("aria-live") === "polite" && l.textContent === "")(document.getElementById("live"))`), "no polite status region before anything waits");
    await setFill(p, {2: {status: "review", at: Date.now()}});
    must(JSON.stringify(await p.run(CARD)) === JSON.stringify(["1 job needs you Company 2: the form is filled in. Check it and press Submit See it"]), "the card says: " + JSON.stringify(await p.run(CARD)));
    must(await p.run(`document.getElementById("live").textContent`) === "1 job needs you. Company 2: the form is filled in. Check it and press Submit", "the spoken line: " + await p.run(`document.getElementById("live").textContent`));
    must(await p.run(`!document.querySelector("#detail .status.you")`), "the line under it says the same");
    must(await p.run(`document.activeElement === document.body`), "something took focus");
    await shot(p, `card-one-${w}`);
    await p.run(`filling.set(${JSON.stringify(LIST)}, [3]); fillPhase = "fill"; render(); 1`);
    must((await p.run(CARD)).length === 1 && await p.run(`!!document.querySelector("#detail .status.busy.quiet") && !/Waiting for you/.test(document.querySelector("#detail").innerText)`), "while Claude is on the next job: " + JSON.stringify(await p.run(CARD)));
    await shot(p, `card-busy-${w}`);
    await p.run(`filling.clear(); fillPhase = ""; render(); 1`);
    await setFill(p, {2: {status: "review", at: Date.now()}, 3: {status: "question", questions: qs4, question: "q", at: Date.now()}, 4: {status: "signin", wait: "check", site: "Acme", rel: "packets/x", at: Date.now()}});
    const several = (await p.run(CARD))[0]; must(/^3 jobs need you 1 form to check and submit, 4 questions to answer, 1 bot check to do yourself See them$/.test(several), "several: " + several);
    await shot(p, `card-several-${w}`);
    await p.press('#detail [data-act="seeneeds"]'); await p.until("Check and submit", `document.querySelector("main").dataset.page === "check"`);
    must(await p.run(`document.querySelectorAll("#detail .joblist .job").length === 3 && !document.querySelector("#detail .needs")`), "Check and submit lists them all and has no card");
    await setFill(p, {2: {status: "failed", note: "Its form wouldn't open.", at: Date.now() - 1000}});
    await p.run(`openPage("jobs:job-shortlist")`); await sleep(150);
    must((await p.run(CARD)).length === 1 && /^Claude couldn't finish Company 2 Its form wouldn't open\. See why OK$/.test((await p.run(CARD))[0]), "failed: " + JSON.stringify(await p.run(CARD)));
    must(await p.run(`[...document.querySelectorAll("#detail .job")].some(r => /Company 2/.test(r.innerText) && /Not done/.test(r.innerText))`), "no Not done tag");
    await shot(p, `card-failed-${w}`);
    await p.press('#detail [data-act="seewhy"]'); await sleep(150);
    must(await p.run(`document.querySelector("main").dataset.page === "jobs" && /Claude couldn't finish this one/.test(document.querySelector("main").innerText) && /Its form wouldn't open/.test(document.querySelector("main").innerText)`), "the reason isn't in the pane");
    must(await p.run(`[...document.querySelectorAll("#detail .joblist .job")].some(r => /Company 2/.test(r.innerText))`), "the failed job left the list");
    await p.press('#detail [data-act="failok"]'); await sleep(100);
    must(!(await p.run(CARD)).length && await p.run(`!/Not done/.test(document.querySelector("#detail").innerText) && JSON.parse(localStorage.getItem("failok:${LIST}"))[2] > 0`), "OK didn't remove it, or didn't keep it");
    await setFill(p, {2: {status: "failed", note: "x", at: Date.now() - 4 * 864e5}});
    must(!(await p.run(CARD)).length, "a failure older than 3 days shows");
    must(await p.run(`document.getElementById("live").textContent`) === "", "the spoken line is not cleared");
  }, size);
}
await check("the card never runs a company's name as code, and a redraw keeps an answer being typed", used(), async p => {
  await loaded(p); await sleep(300);
  await setFill(p, {7: {status: "review", at: Date.now()}});
  must(await p.run(`!document.querySelector("#detail .needs img") && !window.__hacked && /onerror/.test(document.querySelector("#detail .needs").innerText)`), "the name is not shown as text: " + JSON.stringify(await p.run(CARD)));
  await setFill(p, {7: {status: "review", at: Date.now()}, 6: {status: "question", questions: [{q: "Your phone number?", file: false}], question: "Your phone number?", at: Date.now()}});
  await p.press('#detail [data-act="seeneeds"]'); await p.until("Check", `document.querySelector("main").dataset.page === "check"`);
  await p.run(`sel = {id: ${JSON.stringify(LIST)}, n: 6}; render(); 1`);
  await p.until("the box", `document.querySelector('textarea[data-draft^="ans:"]')`);
  await p.type('textarea[data-draft^="ans:"]', "+1 555 0100"); await p.run(`(t => { t.setSelectionRange(3, 5); })(document.querySelector('textarea[data-draft^="ans:"]'))`);
  await setFill(p, {7: {status: "review", at: Date.now()}, 6: {status: "question", questions: [{q: "Your phone number?", file: false}], question: "Your phone number?", at: Date.now()}, 5: {status: "review", at: Date.now()}});
  const k = await p.run(`(t => ({same: document.activeElement === t, v: t.value, a: t.selectionStart, b: t.selectionEnd, live: document.getElementById("live").textContent}))(document.querySelector('textarea[data-draft^="ans:"]'))`);
  must(k.same && k.v === "+1 555 0100" && k.a === 3 && k.b === 5 && /^3 jobs need you/.test(k.live), "the answer was disturbed: " + JSON.stringify(k));
});
for (const [name, size] of [["a wide window", {width: 1300, height: 900}], ["a narrow window", {width: 390, height: 800}]]){
  await check("three references are one box, and Yes and No are buttons that keep the focus and what is typed, in " + name, used(), async p => {
    await loaded(p); await sleep(300);
    await setFill(p, {2: {status: "question", question: "q", at: Date.now(), questions: [{q: "References: name, phone and email?", file: false, count: 3}, {q: "Do you agree to a background check? (Yes/No)", file: false}, {q: "Can you start in May? (Yes/No)", file: false}]}});
    await p.run(`openPage("check"); sel = {id: ${JSON.stringify(LIST)}, n: 2}; render(); 1`); await p.until("the box", `document.querySelector(".ask .yn")`);
    await p.type(".ask textarea", "Ada Example, 555-010-2001"); const b = (i, w) => `.ask [data-key="ans:${LIST}:2:${i}"][data-v="${w}"]`;
    await p.press(b(1, "No")); await p.press(b(1, "Yes")); await p.press(b(2, "No")); await p.run(`render(); 1`);
    const k = await p.run(`({on: [...document.querySelectorAll('.ask [aria-pressed="true"]')].map(x => x.dataset.key.slice(-1) + x.dataset.v).join(), text: document.querySelector(".ask textarea").value, at: document.activeElement.dataset.draft, h: document.querySelector(".yn button").getBoundingClientRect().height, over: document.documentElement.scrollWidth - innerWidth, busy: filling.size, saved: __t.drive.filter(f => /^answers__/.test(f.title)).length})`);
    must(k.on === "1Yes,2No" && k.text === "Ada Example, 555-010-2001" && k.at === `ans:${LIST}:2:2:No` && k.h >= 44 && k.over <= 1 && !k.busy && k.saved === 1, JSON.stringify(k));
    if (SHOTS) await p.shot(path.join(SHOTS, `yesno-${size.width}.png`));
  }, size);
}
for (const [name, size] of [["a wide window", {width: 1300, height: 900}], ["a narrow window", {width: 390, height: 800}]]){
  await check("a form that still needs the resume says so everywhere, and never that it is filled in, in " + name, used(), async p => {
    await loaded(p); await sleep(300);
    await setFill(p, {2: {status: "signin", wait: "file", attach: ["resume"], rel: "packets/x", site: "", resume: "/h/packets/x/Resume.pdf", cover: "", note: HOSTILE, written: [], at: Date.now()}});
    must(JSON.stringify(await p.run(CARD)) === JSON.stringify(["1 job needs you Company 2: add your resume to the form See it"]), "the card says: " + JSON.stringify(await p.run(CARD)));
    await shot(p, `resume-card-${size.width}`);
    await p.press('#detail [data-act="seeneeds"]'); await p.until("Check and submit", `document.querySelector("main").dataset.page === "check"`);
    await p.run(`sel = {id: ${JSON.stringify(LIST)}, n: 2}; render(); 1`); await p.until("the pane", `document.querySelector(".ask.file")`);
    const k = await p.run(`({t: document.querySelector(".ask.file").innerText, all: document.querySelector("#detail").innerText, img: document.querySelectorAll(".ask.file img").length, over: document.documentElement.scrollWidth - innerWidth, go: document.querySelector('.ask.file [data-act="signedin"]')?.textContent, open: !!document.querySelector('.ask.file [data-act="openfile"][data-what="resume"]'), chip: !!document.querySelector(".filechip")})`);
    must(/1 thing left: add your resume/i.test(k.t) && !/sign in|sign-in|filled in/i.test(k.all.replace(/Claude fills? .*/g, "")) && !k.img && k.over <= 1 && k.open && !k.chip, JSON.stringify(k)); // no chip here: only the app can start a drag
    await shot(p, `resume-pane-${size.width}`);
  }, size);
}
await check("with no app around (no HOST) nothing is sent anywhere and nothing is wrong", used(), async p => {
  await loaded(p); await setFill(p, {2: {status: "review", at: Date.now()}, 3: {status: "failed", note: "n", at: Date.now()}}); await sleep(1800);
  must(await p.run(`typeof HOST !== "undefined" && HOST === null && typeof alertNew === "function" && (alertNew({listId: "x", r: {key: "k"}}, {n: 1}, "review"), alertSet.size === 0)`), "an alert was queued without an app");
});

const openEdit = async (p, key) => { // Settings, then Edit next to the routine
  await loaded(p);
  await p.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === "manage").click()`);
  await p.press(`#manage [data-act="edit"][data-key="${key}"]`);
};
const newest = key => `(f => JSON.parse(f.text))(__t.drive.filter(f => !f.trashed && f.title.startsWith("config__${key}__")).pop())`;
await check("a new time for a routine reaches the routine and the page", used(), async p => {
  await openEdit(p, "job-shortlist");
  await p.type("#f-times", "07:30"); await p.press("#savebtn");
  await p.until("the form to close", `!document.querySelector("#rform")`);
  const t = await p.run(`__t.triggers[0]`), c = await p.run(newest("job-shortlist"));
  must(t.cron_expression === "CRON_TZ=America/New_York 30 7 * * *", "the routine runs at " + t.cron_expression);
  must(t.enabled && t.job_config.ccr.events[0].data.message.content === "my own prompt", "something else about the routine changed");
  must(String(c.times) === "7,30" && c.feed_block === true && c.action === "fill", "the page saved " + JSON.stringify(c));
});
await check("a refused time saves nothing and says so", used(), async p => {
  await openEdit(p, "morning-brief");
  await p.run(`__t.refuse = "try later"`);
  await p.type("#f-times", "07:30"); await p.press("#savebtn");
  await p.until("the message", `/was not changed/.test(document.querySelector("#formerr").innerText)`);
  must(String((await p.run(newest("morning-brief"))).times) === "8,0", "the page saved the new time");
});
await check("opened outside claude.ai it says where to open it", {noClaude: true}, async p => {
  await p.until("the message", `/Open this page in the Claude desktop app/.test(document.querySelector("main").innerText)`);
});
await check("Google Drive not answering gives a message, not a broken page", {...used(), broken: true}, async p => {
  await p.until("a message", `document.querySelector("#notice").innerText.trim().length > 20 || !document.querySelector("#setup").hidden`);
});

console.log(bad ? `\n${bad} failed` : "\nall passed");
await finish(bad ? 1 : 0);
