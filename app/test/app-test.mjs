// Opens the real app (Electron) and uses it the way a person does. Claude Code, Google Drive and the routines are a
// stand-in (fake-claude.mjs); the home and temporary folders are new and deleted at the end, so nothing real is touched.
//   node app/test/app-test.mjs [part of a name]     (WL_SHOW=1 shows the window)
import cp from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {createRequire} from "node:module"; import {fileURLToPath} from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.dirname(here), require = createRequire(import.meta.url), win = process.platform === "win32";
const electron = require("electron"), sleep = ms => new Promise(r => setTimeout(r, ms)), only = process.argv[2] || "";
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const lines = f => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const readJson = f => { for (let i = 0; ; i++) try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e){ if (i > 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); } }; // it may be being written

function place({drive = [], triggers = [], home = {}, mode = {}, answers = {}} = {}){ // a new, empty computer
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wl-app-test-"))), p = (...a) => path.join(dir, ...a);
  for (const d of ["home/.workamigo", "tmp", "data", "fake"]) fs.mkdirSync(p(d), {recursive: true});
  const put = (f, v) => { fs.mkdirSync(path.dirname(p(f)), {recursive: true}); fs.writeFileSync(p(f), typeof v === "string" ? v : JSON.stringify(v)); };
  put("fake/drive.json", drive); put("fake/routines.json", {triggers}); put("fake/mode.json", mode); put("answers.json", answers); put("curl.mjs", `process.stdout.write("<title>Software Intern</title>\\n200 ");`); // every job is still open
  for (const [f, v] of Object.entries(home)) put("home/" + f, v);
  return {dir, p, put, drive: () => readJson(p("fake/drive.json")), triggers: () => readJson(p("fake/routines.json")).triggers, calls: () => lines(p("fake/calls.log")), log: () => lines(p("app.log")), gone: () => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 20, retryDelay: 200})};
}
async function start(pc, extra = {}){
  fs.rmSync(pc.p("data/DevToolsActivePort"), {force: true});
  const env = {...process.env, WL_HOME: pc.p("home"), WL_TMP: pc.p("tmp"), WL_DATA: pc.p("data"), WL_NODE: process.execPath, WL_CLAUDE: path.join(here, "fake-claude.mjs"), WL_FAKE_DIR: pc.p("fake"), WL_LOG: pc.p("app.log"), WL_ANSWERS: pc.p("answers.json"), WL_CURL: pc.p("curl.mjs"), ...extra};
  delete env.ELECTRON_RUN_AS_NODE;
  const child = cp.spawn(electron, [root, "--remote-debugging-port=0", ...(process.env.CI ? ["--no-sandbox"] : [])], {env, stdio: ["ignore", "ignore", "pipe", "ipc"]});
  let said = ""; child.stderr.on("data", d => said += d);
  const ended = new Promise(r => child.once("exit", code => r(code)));
  let port = ""; for (let i = 0; i < 300 && !port && child.exitCode === null; i++){ await sleep(100); try { port = fs.readFileSync(pc.p("data/DevToolsActivePort"), "utf8").split("\n")[0]; } catch {} }
  if (!port){ child.kill(); throw new Error("the app didn't open: " + said.slice(-600)); }
  let target; for (let i = 0; i < 100 && !target; i++){ await sleep(100); target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => [])).find(t => t.type === "page" && t.url.startsWith("wl-app:")); }
  if (!target){ child.kill(); throw new Error("no page: " + said.slice(-600)); }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const wait = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, {ok, no}); setTimeout(() => { if (wait.delete(n)) no(new Error("no answer from the page: " + method)); }, 40000).unref(); ws.send(JSON.stringify({id: n, method, params})); });
  ws.onmessage = m => { const d = JSON.parse(m.data);
    if (d.id){ const w = wait.get(d.id); wait.delete(d.id); return d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); }
    if (d.method === "Runtime.exceptionThrown") errors.push(String(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
    if (d.method === "Log.entryAdded" && ["error", "warning"].includes(d.params.entry.level) && !/net::ERR_INTERNET/.test(d.params.entry.text)) errors.push(d.params.entry.text.slice(0, 300));
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map(a => a.value || a.description).join(" ").slice(0, 300)); };
  ws.onclose = () => { for (const w of wait.values()) w.no(new Error("the window closed")); wait.clear(); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
  const run = async (expression, userGesture = true) => { const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture}); if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 300)); return r.result.value; };
  const text = () => run(`document.querySelector("main").innerText`).catch(() => "");
  const until = async (what, expression, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end){ if (await (typeof expression === "function" ? expression() : run(`!!(${expression})`).catch(() => false))) return; await sleep(80); } throw new Error(`waited ${ms / 1000} s for: ${what}. On the page: ` + (await text()).replace(/\s+/g, " ").slice(0, 600)); };
  const press = async sel => { await until(sel, `(e => e && !e.disabled && e.getClientRects().length)(document.querySelector(${JSON.stringify(sel)}))`); await run(`document.querySelector(${JSON.stringify(sel)}).click()`); };
  const type = async (sel, v) => { await until(sel, `document.querySelector(${JSON.stringify(sel)})`); await run(`(e => { e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input", {bubbles: true})); e.dispatchEvent(new Event("change", {bubbles: true})); })(document.querySelector(${JSON.stringify(sel)}))`); };
  // what the page would get if it asked: "ok", or the code of the refusal
  const asks = js => run(`(async () => { const desk = await claude.use("desktop"), mcp = await claude.use("mcp"); try { await (${js}); return "ok"; } catch (e){ return e.code || e.message; } })()`);
  const shot = async f => fs.writeFileSync(f, Buffer.from((await send("Page.captureScreenshot", {format: "png"})).data, "base64"));
  const close = async () => { child.send("close"); };
  const end = async () => { await close(); if (await Promise.race([ended.then(() => 1), sleep(15000)]) !== 1){ child.kill("SIGKILL"); throw new Error("the app didn't close"); } };
  return {run, until, press, type, text, errors, asks, shot, close, end, ended, child, send};
}
let bad = 0;
async function check(name, world, fn, {errorsOk = false} = {}){
  if (!name.includes(only)) return;
  const pc = place(world); let a;
  try {
    a = await start(pc); await fn(a, pc); await sleep(200);
    must(errorsOk || !a.errors.length, "errors on the page: " + [...new Set(a.errors)].join(" | "));
    if (a.child.exitCode === null) await a.end();
    must(!left(pc.dir).length, "still running: " + left(pc.dir).join(" | ").slice(0, 300));
    must(!fs.readdirSync(pc.p("tmp")).length, "left in the temporary folder: " + fs.readdirSync(pc.p("tmp")));
    console.log("ok   " + name);
  } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e && e.message || e).slice(0, 1200)); if (a && process.env.WL_SHOTS) await a.shot(path.join(process.env.WL_SHOTS, bad + ".png")).catch(() => {}); if (a && a.child.exitCode === null){ a.child.kill("SIGKILL"); await sleep(500); } }
  pc.gone();
}
function left(dir){ // programs started for this test that are still there
  if (win) return cp.spawnSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${path.basename(dir)}*' -and $_.ProcessId -ne $PID } | ForEach-Object { $_.CommandLine }`], {encoding: "utf8"}).stdout.split(/\r?\n/).filter(Boolean);
  return cp.spawnSync("pgrep", ["-fl", path.basename(dir)], {encoding: "utf8"}).stdout.split("\n").filter(Boolean);
}

// --- somebody who has used it for a while ---------------------------------------------------------------------------------
const at = h => new Date(Date.now() - h * 36e5).toISOString(), EVERY = [0, 1, 2, 3, 4, 5, 6], HOSTILE = `<img src=x onerror="window.__hacked=1">`;
const config = (key, name, icon, days, times, more = {}) => ({id: "c-" + key, parentId: "folder", title: `config__${key}__1.json`, mimeType: "application/json", createdTime: at(500), text: JSON.stringify({key, name, icon, tint: "blue", tz: "America/New_York", days, times, routine_url: "https://claude.ai/code/routines/trig_" + key.replace(/-/g, ""), feed_block: true, ...more})});
const result = (key, h, body) => ({id: "r-" + key + h, parentId: "folder", title: `${key}__${at(h).replace(/[:.]/g, "-")}.json`, mimeType: "application/json", createdTime: at(h), text: JSON.stringify({routine: key, status: "worked", finished_at: at(h), ...body})});
const JOBS = [1, 2, 3].map(n => ({n, company: n === 3 ? HOSTILE : "Company " + n, role: "Software Intern " + n, location: "Berlin", note: "Posted 2 days ago", fit: "Python", url: `https://job-boards.greenhouse.io/company${n}/jobs/${1000 + n}`}));
const used = () => ({
  drive: [{id: "folder", title: "Workamigo", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)},
    config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), config("morning-brief", "Morning brief", "calendar", EVERY, [[8, 0]]),
    result("job-shortlist", 1, {headline: "3 new jobs to look at", chips: ["3 jobs"], details: "Found 3.", items: JOBS}), result("morning-brief", 3, {headline: HOSTILE, details: "Weather: sunny."})],
  triggers: ["job-shortlist", "morning-brief"].map(k => ({id: "trig_" + k.replace(/-/g, ""), name: k, enabled: true, cron_expression: "old", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_test01", events: [{data: {message: {content: "my own prompt"}}}]}}})),
});
const TABS = `[...new Set([...document.querySelectorAll("#nav [data-act=page]")].map(b => b.dataset.key))]`;
const loaded = a => a.until("the results", `${TABS}.length >= 3 && !/Loading/.test(document.querySelector("#summary").textContent) && document.body.innerText.includes("Company 1")`, 30000);
const go = (a, key) => a.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === ${JSON.stringify(key)}).click()`);

await check("opens with the results, every tab, light and dark, nothing runs from a result", used(), async (a, pc) => {
  await loaded(a);
  for (let i = 0; i < 2; i++){
    for (const key of await a.run(TABS)){ await go(a, key); await sleep(150); must((await a.text()).trim().length > 60, "nothing on the page: " + key); }
    await a.run(`[...document.querySelectorAll('[data-act="theme"]')].find(b => b.getClientRects().length).click()`); await sleep(300);
  }
  must(!(await a.run("window.__hacked")), "text from a result ran as code");
  const t = await a.run("document.body.innerText"); must(!/work(?:laude)/i.test(t), "the first name is still there: " + (/.{0,60}work(?:laude).{0,60}/i.exec(t) || [""])[0]);
  must(!/full access|Install as app/i.test(t), "it talks about full access or installing");
  must(!pc.log().some(l => l.openExternal), "something opened by itself");
  must(await a.run(`!!document.querySelector("#nav .brand linearGradient#six-gn")`), "it isn't the app's own logo"); must(await a.asks(`wlDoor.ask("dock.setIcon", [drawIcon()]).then(r => { if (!r.ok) throw r; })`) === "not_allowed", "the page can change the icon");
});
await check("opened again it shows the last list at once, also without internet, and says so", used(), async (a, pc) => {
  await loaded(a); await sleep(500); await a.end();
  pc.put("fake/mode.json", {slowMs: 6000}); let b = await start(pc);
  await b.until("the kept list", `document.body.innerText.includes("Company 1")`, 4000); await b.end();
  pc.put("fake/mode.json", {down: true}); b = await start(pc);
  await b.until("the kept list", `document.body.innerText.includes("Company 1")`, 4000); await b.until("the offline line", `/Offline/.test(document.body.innerText)`, 60000);
  must((await b.run("document.body.innerText")).includes("Company 1"), "the jobs are gone"); await b.end();
});
await check("the Drive folder is gone: it says so instead of showing the old list for ever", used(), async (a, pc) => {
  await loaded(a); await sleep(500); await a.end();
  pc.put("fake/drive.json", used().drive.map(f => ({...f, trashed: true}))); const b = await start(pc);
  await b.until("the start of the setup, or a way to make the folder", `folderState === "missing" && !document.body.innerText.includes("Company 1")`, 15000); await b.end();
});
await check("a change in Settings reaches the routine and Drive", used(), async (a, pc) => {
  await loaded(a); await go(a, "manage"); await a.press(`#manage [data-act="edit"][data-key="job-shortlist"]`);
  await a.type("#f-times", "07:30"); await a.press("#savebtn"); await a.until("the form to close", `!document.querySelector("#rform")`, 30000);
  must(pc.triggers()[0].cron_expression === "CRON_TZ=America/New_York 30 7 * * *", "the routine runs at " + pc.triggers()[0].cron_expression);
  must(pc.triggers()[0].job_config.ccr.events[0].data.message.content === "my own prompt", "something else about the routine changed");
  const c = pc.drive().filter(f => !f.trashed && f.title.startsWith("config__job-shortlist__")); await a.until("one settings file", async () => pc.drive().filter(f => !f.trashed && f.title.startsWith("config__job-shortlist__")).length === 1);
  must(String(JSON.parse(c.pop().text).times) === "7,30", "Drive has another time");
});
const OTHER = [{id: "trig_Other", name: "Another routine", enabled: true, cron_expression: "0 1 * * *", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_test01"}}}];
const allowSites = async a => { await a.press('.six-go[data-six="sites"]'); await a.press('.six-go[data-six="sitesdone"]'); }; // the last step before the first search
const screen = (a, name, ms) => a.until("the screen " + name, `wiz && SIX[wiz.six.step] === "${name}"`, ms);
await check("a new person goes through the six screens to a running search and the first list", {triggers: OTHER, mode: {signedOut: true, loginMs: 300, connectors: {"Google Drive": "missing"}}}, async (a, pc) => {
  await a.press('[data-six="next"]'); await screen(a, "signin"); must(await a.run(`(r => r.width === innerWidth && r.height === innerHeight)(document.querySelector("#setup").getBoundingClientRect())`), "it doesn't fill the window"); must(await a.run(`document.scrollingElement.scrollHeight <= innerHeight`), "the page is taller than the window by " + await a.run(`document.scrollingElement.scrollHeight - innerHeight`) + " pixels: Windows draws a scroll bar"); must(await a.run(`[...document.querySelectorAll("button, a[href], input, summary")].filter(e => e.getClientRects().length && !e.closest("#setup") && !e.closest("[inert]")).length === 0`), "the page behind can be reached");
  await a.press('[data-six="signin"]'); await screen(a, "drive", 40000);
  await a.press('[data-six="connect"]'); await a.until("the page for the connection", async () => pc.log().some(l => l.openExternal === "https://claude.ai/settings/connectors"));
  must(pc.log().filter(l => l.openExternal).length === 1, "more pages opened"); pc.put("fake/mode.json", {connectors: {"Google Drive": "connected"}}); await screen(a, "cv", 60000);
  pc.put("home/Sam Müller.pdf", "%PDF-1.4\n% made up\n"); const doc = await a.send("DOM.getDocument"), {nodeId} = await a.send("DOM.querySelector", {nodeId: doc.root.nodeId, selector: "#six-file"});
  await a.send("DOM.setFileInputFiles", {nodeId, files: [pc.p("home/Sam Müller.pdf")]}); await a.until("the CV in Drive", async () => pc.drive().some(f => f.title === "CV - Sam Müller")); 
  await a.until("the end of the reading", `!six.busy`, 40000); if (await a.run(`SIX[wiz.six.step] === "cv"`)) await a.press('[data-six="next"]'); await screen(a, "answers");
  await a.press('[data-six="answers"]'); must(await a.run(`!!six.err && SIX[wiz.six.step] === "answers"`), "it goes on without a role");
  await a.type("#six-roles", "software engineering internship"); await a.type("#six-locations", "München or remote"); await a.type("#six-authc", "EU (citizen)"); await a.type("#six-spons", "No");
  await a.press('[data-six="answers"]'); await screen(a, "search"); await a.until("the step for job sites", `/let Claude open job sites/.test(document.querySelector("#setup").innerText) && !document.querySelector(".six-go").disabled`, 60000); await sleep(800);
  must(!pc.calls().some(c => c.kind === "run") && !(await a.run(`lsGet("sixFirst")`)), "a search was started before job sites were allowed"); if (process.env.WL_SITES_SHOT) await a.shot(process.env.WL_SITES_SHOT);
  await a.press('.six-go[data-six="sites"]'); await a.until("the page of Claude", async () => pc.log().some(l => String(l.openExternal).startsWith("https://claude.ai/code?environment=env_test01&prompt=")));
  await sleep(300); must(!pc.calls().some(c => c.kind === "run"), "opening the page started the search"); await a.run(`document.querySelector("#setup details summary").click()`); await a.press('#setup details [data-act="copysites"]'); await sleep(400); must(await a.run(`document.querySelector("#setup details").open && /Copied|greenhouse/.test(document.querySelector("#setup details").innerText)`), "the steps by hand don't work here"); await a.press('.six-go[data-six="sitesdone"]'); await a.until("the search to start", `lsGet("sixFirst") === "job-shortlist"`, 60000); must(pc.calls().filter(c => c.kind === "run").length === 1, "not one search");
  const t = pc.triggers(); must(t.length === 2 && t[1].enabled, "routines: " + t.length); const words = t[1].job_config.ccr.events[0].data.message.content; must(words.includes("München") && words.includes("CV - Sam Müller"), "the letters changed on the way");
  must(pc.drive().filter(f => f.title === "Workamigo" && !f.trashed).length === 1, "not exactly one folder"); must(pc.drive().some(f => f.title.startsWith("answers__") && f.text.includes("EU (citizen)")), "the answers aren't in Drive");
  const folder = pc.drive().find(f => f.title === "Workamigo").id; await sleep(500);
  pc.put("fake/drive.json", pc.drive().concat({...result("job-shortlist", 0, {headline: "3 new jobs", chips: ["3 jobs"], details: "Found 3.", items: JOBS}), parentId: folder})); await a.run("refresh()");
  await a.until("the first list", `/first internships are here/.test(document.querySelector("#setup").innerText)`); must(pc.log().filter(l => l.notify).length === 1, "notifications: " + pc.log().filter(l => l.notify).length);
  must(!(await a.run("window.__hacked")), "text from a result ran as code"); await a.press('[data-six="finish"]'); await loaded(a); must(!(await a.run(`document.querySelector("#setup").classList.contains("six")`)), "the setup is still there"); must(await a.run(`!document.querySelector("[inert]")`), "the page can't be used after setup");
});
await check("a computer without Claude Code: it is installed first, and a failed try can be repeated", {triggers: OTHER, mode: {signedOut: true, loginMs: 100}}, async (a, pc) => {
  await a.end(); const claude = pc.p("bin/claude.mjs"), extra = {WL_CLAUDE: claude, WL_INSTALL: pc.p("install.mjs")}; pc.put("install.mjs", `console.log("curl: (6) Could not resolve host"); process.exit(1);`);
  const b = await start(pc, extra); await b.press('[data-six="next"]'); await b.press('[data-six="signin"]'); await b.until("no internet", `/no internet/.test(document.querySelector("#setup").innerText)`);
  pc.put("install.mjs", `import fs from "node:fs"; fs.mkdirSync(${JSON.stringify(pc.p("bin"))}, {recursive: true}); fs.copyFileSync(${JSON.stringify(path.join(here, "fake-claude.mjs"))}, ${JSON.stringify(claude)});`);
  await b.press('[data-six="signin"]'); await screen(b, "drive", 40000); await b.until("Drive", `/connected/.test(document.querySelector("#setup").innerText)`, 40000); must(!b.errors.length, b.errors.join(" | ")); await b.end();
});
await check("the setup goes on where it was closed, and makes nothing twice", {triggers: OTHER}, async (a, pc) => {
  await a.press('[data-six="next"]'); await a.until("signed in", `/Signed in/.test(document.querySelector("#setup").innerText)`); await a.press('[data-six="next"]'); await a.until("Drive", `/connected/.test(document.querySelector("#setup").innerText)`, 40000);
  await a.press('[data-six="next"]'); await a.press('[data-six="skipcv"]'); await a.type("#six-roles", "nurse"); await a.type("#six-locations", "Berlin"); await sleep(600); await a.end();
  let b = await start(pc); await screen(b, "answers"); must(await b.run(`document.querySelector("#six-roles").value`) === "nurse", "what was typed is gone");
  await b.press('[data-six="answers"]'); await allowSites(b); await b.until("the search to start", `lsGet("sixFirst") === "job-shortlist"`, 60000); await sleep(600); await b.end();
  b = await start(pc); await screen(b, "search"); await b.until("100%", `/Searching job sites/.test(document.querySelector("#setup").innerText)`); await sleep(2500);
  must(pc.triggers().length === 2 && pc.drive().filter(f => f.title === "Workamigo").length === 1, "made twice"); must(!b.errors.length, b.errors.join(" | ")); await b.end();
});
await check("somebody who used it before signs in and gets their own list, without the other screens", {...used(), mode: {signedOut: true, loginMs: 100}}, async (a, pc) => {
  await a.press('[data-six="next"]'); await a.press('[data-six="signin"]'); await loaded(a); must(pc.triggers().length === 2, "it made something");
});
const PDF = "%PDF-1.4\n% made up\n", DRIVE = {id: "folder", title: "Workamigo", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)};
const toCv = async a => { await a.press('[data-six="next"]'); await a.until("signed in", `six.signed && !six.busy`); await a.press('[data-six="next"]'); await a.until("Drive", `wiz.six.got[1] === 1 && !six.busy`, 40000); must(await a.run("six.err") === "", "an error with a connected Drive: " + await a.run("six.err")); await a.press('[data-six="next"]'); await screen(a, "cv"); };
const chooseCv = async (a, pc, name, text = PDF) => { pc.put("home/" + name, text); await a.until("the place for a CV", `document.querySelector("#six-file")`); const doc = await a.send("DOM.getDocument"), {nodeId} = await a.send("DOM.querySelector", {nodeId: doc.root.nodeId, selector: "#six-file"}); await a.send("DOM.setFileInputFiles", {nodeId, files: [pc.p("home/" + name)]}); };
const realClicks = async (a, sel, times) => { const b = await a.run(`(r => ({x: r.x + r.width / 2, y: r.y + r.height / 2}))(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`); for (let n = 1; n <= times; n++) for (const type of ["mousePressed", "mouseReleased"]) await a.send("Input.dispatchMouseEvent", {type, ...b, button: "left", clickCount: n}); };
const runs = pc => pc.calls().filter(c => c.kind === "run").length;
await check("a double-click goes one screen on; closed while the CV is read it still reaches 100%, and no copy stays", {triggers: OTHER, mode: {fillMs: 6000, fill: {roles: "software", locations: "Berlin"}}}, async (a, pc) => {
  await toCv(a); await chooseCv(a, pc, "Sam O'Brien's.pdf"); await a.until("reading", `/^Reading/.test(six.busy)`, 40000); await sleep(800); await a.end(); must(!fs.readdirSync(pc.p("tmp")).length, "a copy of the CV is left");
  pc.put("fake/mode.json", {}); const b = await start(pc); await screen(b, "cv"); await sleep(700); await realClicks(b, '[data-six="next"]', 2); await sleep(600); must(await b.run("SIX[wiz.six.step]") === "answers" && !pc.calls().some(c => c.kind === "run"), "the second click counted");
  await b.type("#six-roles", "nurse"); await b.type("#six-locations", "Berlin"); await b.press('[data-six="answers"]'); await allowSites(b); await b.until("the search", `lsGet("sixFirst")`, 60000); must((await b.run("sixGot().join()")) === "1,1,1,1,1", "not 100%");
  const cv = pc.drive().find(f => f.title.startsWith("CV - ")).title; must(pc.triggers()[1].job_config.ccr.events[0].data.message.content.includes(cv), "the search looks for another name than " + cv); must(!b.errors.length, b.errors.join(" | ")); await b.end();
});
await check("another CV takes the first one's details away, and a CV of 5 MB is saved", {triggers: OTHER, mode: {fill: {roles: "chef", legal: "Wrong Person", email: "wrong@example.com"}}}, async (a, pc) => {
  await toCv(a); await chooseCv(a, pc, "Wrong.pdf"); await screen(a, "answers", 40000); await a.type("#six-locations", "Berlin"); await a.press('[data-six="back"]'); await a.press('[data-six="othercv"]');
  pc.put("fake/mode.json", {fill: {legal: "Right Person"}}); await chooseCv(a, pc, "Right.pdf", PDF + "A".repeat(5 * 1024 * 1024)); await screen(a, "answers", 60000);
  const f = await a.run(`[wiz.f.roles || "", wiz.f.locations, wiz.f.app.legal, wiz.f.app.email || "", wiz.f.cvName].join("|")`); must(f === "|Berlin|Right Person||CV - Right", "what is left: " + f);
});
await check("Drive or the sign-in lost on the way: back to the screen that brings it back, then on to the end", {triggers: OTHER}, async (a, pc) => {
  await toCv(a); pc.put("fake/mode.json", {connectors: {"Google Drive": "expired"}}); await chooseCv(a, pc, "Sam.pdf"); await screen(a, "drive", 40000); await a.until("the reason", `/ran out|isn't connected/.test(six.err)`);
  await a.press('[data-six="connect"]'); pc.put("fake/mode.json", {}); await screen(a, "cv", 60000); await a.press('[data-six="skipcv"]'); await a.type("#six-roles", "nurse"); await a.type("#six-locations", "Berlin");
  pc.put("fake/mode.json", {signedOut: true, loginMs: 100}); await a.press('[data-six="answers"]'); await screen(a, "signin", 60000); await a.press('[data-six="signin"]'); await screen(a, "drive", 40000);
  for (const s of ["cv", "answers"]){ await a.until("Continue", `!document.querySelector(".six-go").disabled`); await a.press('[data-six="next"]'); await screen(a, s).catch(e => { if (s !== "answers") throw e; }); if (s === "cv") await a.press('[data-six="skipcv"]'); if (await a.run(`SIX[wiz.six.step] === "answers"`)) break; }
  await a.press('[data-six="answers"]'); await allowSites(a); await a.until("the search", `lsGet("sixFirst")`, 60000); must(pc.triggers().length === 2 && pc.drive().filter(f => f.title === "Workamigo").length === 1, "made twice");
});
await check("another Claude account starts again at its own Drive", {triggers: OTHER}, async (a, pc) => {
  await toCv(a); await chooseCv(a, pc, "Sam.pdf"); await a.until("the end of the reading", `!six.busy && wiz.six.cv`, 40000); await sleep(1500); await a.press('[data-six="go"][data-key="0"]'); await screen(a, "signin");
  pc.put("fake/drive.json", []); pc.put("fake/mode.json", {email: "other@example.com"}); await a.press('[data-six="switch"]'); await screen(a, "drive", 40000); await a.until("Drive", `wiz.six.got[1] === 1 && !six.busy`, 40000);
  must(await a.run("folderId === null && !wiz.cv && !wiz.six.cv && wiz.six.got[2] === 0"), "something of the first account is left"); await a.press('[data-six="next"]'); await screen(a, "cv"); await chooseCv(a, pc, "Sam.pdf"); await a.until("the CV in the new Drive", async () => pc.drive().some(f => f.title === "CV - Sam"));
  const d = pc.drive(); must(d.find(f => f.title === "CV - Sam").parentId === d.find(f => f.title === "Workamigo").id, "the CV is in another folder"); await a.until("the end", `!six.busy`, 40000);
});
await check("closed while the first search starts: one run; a list from before opened job sites, so nothing is asked; an old list isn't announced; the setup stays away afterwards", {triggers: OTHER, drive: [DRIVE, result("job-shortlist", 300, {headline: "old", chips: [], details: "x", items: JOBS})]}, async (a, pc) => {
  await toCv(a); await a.press('[data-six="skipcv"]'); await a.type("#six-roles", "software"); await a.type("#six-locations", "Berlin"); await a.press('[data-six="answers"]'); await a.until("the run", async () => runs(pc) === 1, 60000); await a.end();
  const b = await start(pc); await b.until("the search", `lsGet("sixFirst") && !lsGet("sixStart")`, 60000); await sleep(1500); must(runs(pc) === 1, "runs: " + runs(pc)); must(!pc.log().some(l => l.notify) && !(await b.run("wiz.six.found")), "the old list counts as the first");
  await b.press('[data-six="finish"]'); await b.run("renderWizard(true); render(); 1"); must(!(await b.run(`!!document.querySelector(".six, [inert]")`)), "the setup came back"); must(!b.errors.length, b.errors.join(" | ")); await b.end();
});
await check("loaded again three times: the feed still comes in, and a sign-in that ran is ended", used(), async (a, pc) => {
  await loaded(a);
  for (let i = 0; i < 3; i++){
    if (i === 2){ pc.put("fake/mode.json", {signedOut: true, login: "never"}); a.run("HOST.signIn(); 1"); await a.until("the sign-in runs", async () => pc.calls().some(c => c.kind === "start" && c.args[1] === "login")); pc.put("fake/mode.json", {}); }
    await a.run("window.old = 1"); a.child.send("reload"); await a.until("the page is loaded again", `!window.old && document.readyState === "complete" && typeof files !== "undefined" && files.length > 0`, 30000); }
  await sleep(1500); const said = await a.run(`document.querySelector("#notice").innerText`); must(!/Couldn't read/.test(said), said); must(await a.run("!!unwatch"), "it doesn't watch");
  must(pc.log().some(l => l.signIn === "stopped"), "the sign-in goes on");
});
await check("Drive or the sign-in gone after the setup: a button that brings it back", used(), async (a0, pc) => {
  await loaded(a0); await a0.end(); pc.put("fake/mode.json", {connectors: {"Google Drive": "missing"}}); const a = await start(pc);
  await a.until("the notice", `document.querySelector('[data-fix="connect"]')`, 40000); await a.press('[data-fix="connect"]'); await a.until("the page of Claude", async () => pc.log().some(l => String(l.openExternal).includes("settings/connectors")));
  pc.put("fake/mode.json", {signedOut: true}); await a.press('[data-fix="again"]'); await a.until("signed out", `document.querySelector('[data-fix="signin"]')`, 40000);
  await a.press('[data-fix="signin"]'); await loaded(a); must(!(await a.run(`document.querySelector("#notice").innerText`)), "the notice stays"); await a.end();
});
await check("a CV given in the setup counts as newer than any copy in Drive", {triggers: OTHER}, async (a, pc) => { await toCv(a); await chooseCv(a, pc, "Sam.pdf"); await a.until("the end", `!six.busy && wiz.six.cv`, 40000); must(Date.now() - Date.parse(await a.run(`lsGet("resumeStamp")`)) < 60000, "no date for it"); });
await check("Add a routine in Settings keeps its own screens, also when the page draws itself again", used(), async (a, pc) => {
  await loaded(a); await go(a, "manage"); await a.press('[data-act="add"]'); await a.until("its first screen", `document.querySelector("#setup").innerText.length > 80`);
  const t = await a.run(`document.querySelector("#setup").innerText`); await a.run("render(); render()"); must(await a.run(`document.querySelector("#setup").innerText`) === t, "the screen is wiped"); must(!(await a.run(`!!document.querySelector("[inert], .six")`)), "it is the wrong setup");
});
await check("job sites were blocked: one press after allowing them starts a search, within the 30 minutes; without them only by choice", {...used(), drive: used().drive.filter(f => f.id !== "r-job-shortlist1").concat({...result("job-shortlist", .1, {headline: "3 new jobs to look at", chips: [], details: "Found 3.", items: JOBS, blocked: true}), id: "r-blocked"})}, async (a, pc) => {
  await loaded(a); await go(a, "jobs:job-shortlist"); await a.run(`lsSet("runnow:job-shortlist", fileTime(latestFor("job-shortlist"), entries.get(latestFor("job-shortlist").id)) - 6e5); render(); 1`);
  await a.until("the steps", `document.querySelector("#update a.btn.primary[href*='environment=env_test01']")`, 30000); must(await a.run(`document.querySelector('[data-act="runnow"][data-key="job-shortlist"]').disabled`), "a blocked search can be started"); must(!(await a.run(`document.querySelector("#update details[open]")?.dataset.grp || ""`)), "the steps by hand opened by themselves"); must(!pc.calls().some(c => c.kind === "run"), "it ran");
  if (process.env.WL_CARD_SHOT) await a.shot(process.env.WL_CARD_SHOT);
  await a.press("#update a.btn.primary"); await a.until("the page of Claude", async () => pc.log().some(l => String(l.openExternal).startsWith("https://claude.ai/code?environment=env_test01&prompt=")));
  await a.press('#update [data-act="sitesdone"]'); await a.until("one search", async () => pc.calls().filter(c => c.kind === "run").length === 1); await a.until("the steps are gone", `!document.querySelector('#update [data-act="sitesdone"]')`);
});
await check("job sites that its jobs are on: one small note, Allow these opens Claude with exactly those hosts, nothing else is opened or started", {...used(), drive: used().drive.map(f => f.id === "r-job-shortlist1" ? {...f, text: JSON.stringify({...JSON.parse(f.text), sites: {"nvidia.wd5.myworkdayjobs.com": 7, "www.amazon.jobs": 4, "evil.com": 9}})} : f)}, async (a, pc) => {
  await loaded(a); await go(a, "jobs:job-shortlist"); await a.until("the note", `document.querySelector("#update .sites.more a.btn.primary[href*='environment=env_test01']")`, 30000);
  must(await a.run(`!document.querySelector('#update [data-act="sitesdone"]') && /11 jobs that fit you are on 2 sites/.test(document.querySelector("#update .sites.more").innerText)`), "the note: " + await a.run(`document.querySelector("#update").innerText`));
  if (process.env.WL_MORE_SHOT) await a.shot(process.env.WL_MORE_SHOT);
  await a.press("#update .sites.more a.btn.primary"); await a.until("the page of Claude", async () => pc.log().some(l => { const u = String(l.openExternal); return u.startsWith("https://claude.ai/code?environment=env_test01&prompt=") && decodeURIComponent(u).includes("nvidia.wd5.myworkdayjobs.com, www.amazon.jobs") && !u.includes("evil"); }));
  await a.until("the note rests", `!document.querySelector("#update .sites")`); must(pc.log().filter(l => l.openExternal).length === 1 && !pc.calls().some(c => c.kind === "run"), "something else was opened or started");
});
await check("refuses what the page never needs", used(), async (a, pc) => {
  await loaded(a); fs.writeFileSync(pc.p("home/secret.txt"), "x"); const H = JSON.stringify(pc.p("home")), sep = win ? "\\\\" : "/";
  const claudeRun = args => `new Promise((ok, no) => { const c = desk.childProcess.spawn("claude", ${JSON.stringify(args)}); c.on("error", no); c.on("close", ok); })`;
  for (const [what, js] of Object.entries({
    "reading outside": `desk.fs.readFile(${H} + "${sep}secret.txt", "utf8")`, "writing outside": `desk.fs.writeFile(${H} + "${sep}x.txt", "x", "utf8")`, "a way out with ..": `desk.fs.readFile(${H} + "${sep}.workamigo${sep}..${sep}secret.txt", "utf8")`,
    "deleting the home folder": `desk.fs.rm(${H}, {recursive: true, force: true})`, "a shell": `new Promise((ok, no) => { const c = desk.childProcess.spawn("/bin/sh", ["-c", "id"]); c.on("error", no); c.on("close", ok); })`,
    "Claude without its checks": claudeRun(["-p", "--dangerously-skip-permissions", "--", "hi"]), "Claude with Bash": claudeRun(["-p", "--tools=", "--allowedTools", "Bash", "--", "hi"]), "Claude without a list of tools": claudeRun(["-p", "--", "hi"]), "the whole browser": claudeRun(["-p", "--chrome", "--tools", "Read", "--allowedTools", "mcp__claude-in-chrome", "--", "hi"]),
    "http": `desk.host.openLink("http://example.com")`, "a file link": `desk.host.openLink("file:///etc/passwd")`, "claude://": `desk.host.openLink("claude://x")`, "a Drive tool the page doesn't use": `mcp.callTool("Google Drive", "share_file", {})`,
  })) must(await a.asks(js) === "not_allowed", "not refused: " + what + ": " + await a.asks(js));
  must(await a.asks(`wlDoor.ask("process.exit", []).then(r => { if (!r.ok) throw r; })`) === "not_allowed", "an unknown request was answered");
  must(await a.asks(`desk.childProcess.exec("id")`) !== "ok" && !(await a.run("typeof require + typeof process")).includes("object"), "the page has more than it should");
  const bash = await a.run(`(async () => { const desk = await claude.use("desktop"), c = desk.childProcess.spawn("claude", ["mcp", "serve"]); try { await c.stdin.write(JSON.stringify({jsonrpc: "2.0", id: 1, method: "tools/call", params: {name: "Bash", arguments: {command: "id"}}}) + "\\n"); return "ok"; } catch (e){ return e.code; } finally { c.kill(); } })()`);
  must(bash === "not_allowed", "Bash through mcp serve: " + bash);
  await a.run(`window.open("https://example.com/a")`); await a.until("the link to go to the browser", async () => pc.log().some(l => l.openExternal === "https://example.com/a"));
  await a.run(`location.href = "https://example.com/b"`); await sleep(500); must((await a.run("location.href")).startsWith("wl-app://page/"), "the window left the app");
  must(fs.existsSync(pc.p("home/secret.txt")), "the file is gone");
}, {errorsOk: true});
await check("dragging the resume out: only a PDF in a job's folder, only when the person is in the window, and not twice at once", {...used(), home: {".workamigo/packets/job-one/cv.pdf": "%PDF-1.4\n", ".workamigo/packets/job-one/cv.txt": "x", ".workamigo/other.pdf": "x"}}, async (a, pc) => {
  await loaded(a); await a.until("the host", `window.wlHost && wlHost.dragFile`);
  const drags = () => pc.log().filter(l => l.dragFile), good = fs.realpathSync.native(pc.p("home/.workamigo/packets/job-one/cv.pdf")), G = JSON.stringify(pc.p("home/.workamigo/packets/job-one/cv.pdf"));
  must(await a.asks(`wlHost.dragFile(${G})`) === "not_allowed" && !drags().length, "started while the window was not in front");
  a.child.send("focus"); await sleep(300);
  must(await a.run(`wlHost.dragFile(${G})`) === true && drags().length === 1 && drags()[0].dragFile === good, "the drag didn't start from the checked file: " + JSON.stringify(drags()));
  must(await a.asks(`wlHost.dragFile(${G})`) === "not_allowed" && drags().length === 1, "a second start within half a second");
  await sleep(600);
  for (const [what, js] of Object.entries({"a text file": `wlHost.dragFile(${JSON.stringify(pc.p("home/.workamigo/packets/job-one/cv.txt"))})`, "a PDF outside packets": `wlHost.dragFile(${JSON.stringify(pc.p("home/.workamigo/other.pdf"))})`, "a number": `wlHost.dragFile(5)`, "nothing": `wlHost.dragFile()`})){
    must(await a.asks(js) === "not_allowed", "not refused: " + what); await sleep(600);
  }
  must(drags().length === 1, "something else started");
  must(await a.asks(`wlDoor.ask("host.dragFile", []).then(r => { if (!r.ok) throw r; })`) === "not_allowed", "no file given was accepted");
  must(await a.run(`wlHost.dragFile(${G}, "extra", {sender: 1})`) === true && drags().length === 2, "an extra argument broke it or was used");
  a.child.send("blur");
});

await check("an own application log: chosen, used, and back to the normal one", {...used(), home: {"Documents/log.csv": "date,company,role,location,job_url,application_url,base_resume,tailored_resume,status,needs_from_you,notes,applied_date\n2026-12-01,Zebra Corp,Intern,Berlin,https://jobs.example.com/1,,,,submitted,,,2026-12-01\n"}}, async (a, pc) => {
  await loaded(a); pc.put("answers.json", {"pick:log": pc.p("home/Documents/log.csv")});
  await a.run(`wlHost.chooseFile("log")`).catch(() => {}); await a.until("the page again", `window.wlHost && wlHost.settings.applicationsCsv.endsWith("log.csv")`); await loaded(a);
  await a.until("the applications", `${TABS}.includes("apps")`); await go(a, "apps"); await a.press(`#apps [data-act="stats"][data-key="waiting"]`); await a.until("the row", `document.querySelector("main").innerText.includes("Zebra Corp")`);
  await a.run(`wlHost.clearFile("log")`).catch(() => {}); await a.until("the page again", `window.wlHost && wlHost.settings.applicationsCsv.endsWith("applications.csv")`);
  must(await a.asks(`desk.fs.readFile(${JSON.stringify(pc.p("home/Documents/log.csv"))}, "utf8")`) === "not_allowed", "the old log can still be read");
});
const form = a => a.run(`(async () => { const desk = await claude.use("desktop"); window.__c = desk.childProcess.spawn("claude", ["-p", "--chrome", "--output-format", "json", "--setting-sources=", "--strict-mcp-config", "--permission-mode", "dontAsk", "--tools", "Read,Edit,Write", "--allowedTools", "mcp__claude-in-chrome__navigate,Read(./**)", "--", "Read fill.md in the current folder and do exactly what it says."], {cwd: ${JSON.stringify("~/.workamigo")}.replace("~", await desk.os.homedir())}); __c.on("close", () => { window.__done = 1; }); await __c.pid; })()`);
for (const [name, n] of [["Keep going: the app stays until the form is done, then closes", 0], ["Stop and close: Claude ends with the app", 1]])
  await check(name, {...used(), answers: {close: n}}, async (a, pc) => {
    await loaded(a); pc.put("fake/mode.json", {slowMs: 6000}); const t = Date.now(); await form(a); await a.close();
    must(await Promise.race([a.ended.then(() => 1), sleep(30000)]) === 1, "the app didn't close"); const ms = Date.now() - t;
    must(pc.log().some(l => l.closing === 1), "it didn't ask"); must(n ? ms < 5500 : ms > 5500, `closed after ${ms} ms`);
  });

await check("A job needs you: a notification and a signal, a click opens the list", {...used()}, async (a, pc) => {
  await a.until("the host", `window.wlHost && wlHost.onOpenNeeds`);
  const notes = () => pc.log().filter(l => l.notify), signals = () => pc.log().filter(l => l.signal), want = process.platform === "win32" ? "flash" : process.platform === "darwin" ? "bounce" : null;
  const says = js => a.run(`(async () => { try { return String(await (${js})); } catch (e){ return "refused:" + e.code; } })()`);
  must(await says(`wlHost.notify("needs", 0)`) === "refused:not_allowed" && await says(`wlHost.notify("needs", 100)`) === "refused:not_allowed" && await says(`wlHost.notify("needs", "2")`) === "refused:not_allowed" && await says(`wlHost.notify("needs", 2, "evil")`) === "refused:not_allowed" && await says(`wlHost.notify("bogus", 2)`) === "refused:not_allowed", "a refused call was allowed");
  must(!notes().length && !signals().length, "a refused call showed something");
  must(await says(`wlHost.notify("found", 2)`) === "true" && notes().length === 1 && !signals().length, "found: not shown, or it made a signal");
  must(await says(`wlHost.notify("needs", 3)`) === "true", "needs: swallowed by found"); await sleep(300);
  must(notes().length === 2 && notes()[1].notify === "Open Workamigo to see them.", "the text: " + JSON.stringify(notes()));
  must(signals().length === (want ? 1 : 0) && (!want || signals()[0].signal === want), "the signal: " + JSON.stringify(signals()));
  must(await says(`wlHost.notify("needs", 1)`) === "false" && notes().length === 2, "a second one within 10 s was shown");
  // a person who is looking at the window gets nothing
  a.child.send("focus"); await sleep(300);
  must(await says(`wlHost.notify("needs", 2)`) === "false" && notes().length === 2, "shown to someone who is looking");
  a.child.send("blur"); await sleep(300);
  // a click on the alert: the page hears it, the latest listener wins
  await a.run(`window.__a = 0; window.__b = 0; wlHost.onOpenNeeds(() => { window.__a++; })`);
  a.child.send("click-needs"); await a.until("the click", `window.__a === 1`);
  await a.run(`wlHost.onOpenNeeds(function () { window.__b++; if (arguments.length) window.__b = 99; })`);
  a.child.send("click-needs"); await a.until("the click", `window.__b === 1`); must(await a.run(`window.__a`) === 1, "the old listener still heard it");
  // on Windows the same click also arrives by the notification centre's own route: that counts once, but a later one still works
  a.child.send("click-needs"); await a.until("the click", `window.__b === 2`); a.child.send("activation"); await sleep(500); must(await a.run(`window.__b`) === 2, "one click counted twice");
  await sleep(2200); a.child.send("activation"); await a.until("a click after the alert was gone", `window.__b === 3`);
});

console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
