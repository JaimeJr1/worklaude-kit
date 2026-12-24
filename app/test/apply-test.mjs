// Apply's first press in the real app (Electron): the checklist, the kept press, a resume copy that is used again. Claude Code, Google
// Drive and the routines are a stand-in (fake-claude.mjs, wrapped to also play the resume / prepare / fill runs); Chrome is a JSON
// file (WL_CHROME). The home and temporary folders are new and deleted at the end, so nothing real is touched.
//   node app/test/apply-test.mjs [part of a name]     (WL_SHOW=1 shows the window)
import cp from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {createRequire} from "node:module"; import {fileURLToPath, pathToFileURL} from "node:url";
const FAKE2 = "// wraps fake-claude: also plays the resume / prepare / fill runs. Never touches anything real.\nimport fs from \"node:fs\"; import path from \"node:path\";\nconst dir = process.env.WL_FAKE_DIR, argv = process.argv.slice(2), last = argv.at(-1) || \"\", m = /^Read (resume|prepare|fill|linkedin)\\.md in/.exec(last);\nif (argv[0] !== \"-p\" || !m) await import(%FAKE%);\nelse {\n  const mode = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, \"mode.json\"), \"utf8\")); } catch { return {}; } })();\n  const log = o => fs.appendFileSync(path.join(dir, \"runs.log\"), JSON.stringify({t: Date.now(), pid: process.pid, ...o}) + \"\\n\");\n  const kind = m[1], text = fs.readFileSync(kind + \".md\", \"utf8\"), nap = ms => new Promise(r => setTimeout(r, ms));\n  const jobs = [...text.matchAll(/^\\{\"n\":\\d+,.*\\}$/gm)].map(x => JSON.parse(x[0])).map(x => ({n: x.n, who: x.company}));\n  const say = o => { process.stdout.write(JSON.stringify({type: \"result\", session_id: \"s1\", result: \"RESULT: \" + JSON.stringify(o)})); process.exit(0); };\n  const id = Math.random().toString(36).slice(2, 7); log({kind, id, ev: \"start\", cwd: path.basename(process.cwd()), sess: argv.includes(\"--resume\"), jobs: jobs.map(j => j.n), who: jobs.map(j => j.who)});\n  if (kind === \"resume\"){\n    const cv = /Read the file \"(.+?)\"/.exec(text)[1], body = fs.readFileSync(cv, \"utf8\").split(\"\\n\")[1] || cv; // what is in that CV\n    await nap(mode.resumeMs || 200); if (mode.resumeNothing){ log({kind, id, ev: \"end\"}); say({error: \"unreadable\"}); }\n    fs.writeFileSync(\"base-resume.html\", `<html><head><style>.b{color:red}</style></head><body><section><p class=\"b\">${body}</p></section></body></html>`); await nap(mode.resumeAfter || 0); log({kind, id, ev: \"end\"}); say({ok: true});\n  }\n  await nap(mode.runMs || 300); log({kind, id, ev: \"end\"});\n  if (mode.nolink) say({error: \"no_browser\"});\n  if (kind === \"prepare\") say({jobs: jobs.map(j => ({n: j.n, status: mode.prep || \"ready\", questions: mode.prep === \"question\" ? [{q: \"Your start date?\"}] : [], note: \"\", form_url: \"\"}))});\n  say({jobs: jobs.map(j => ({n: j.n, status: mode.fill || \"review\", note: \"\", written: []}))});\n}\n";
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.dirname(here), require = createRequire(import.meta.url), win = process.platform === "win32";
const electron = require("electron"), sleep = ms => new Promise(r => setTimeout(r, ms)), only = process.argv[2] || "";
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const lines = f => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const readJson = f => { for (let i = 0; ; i++) try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e){ if (i > 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); } }; // it may be being written

function place({drive = [], triggers = [], home = {}, mode = {}, answers = {}} = {}){ // a new, empty computer
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wl-app-test-"))), p = (...a) => path.join(dir, ...a);
  for (const d of ["home/.worklaude", "tmp", "data", "fake"]) fs.mkdirSync(p(d), {recursive: true});
  const put = (f, v) => { fs.mkdirSync(path.dirname(p(f)), {recursive: true}); fs.writeFileSync(p(f), typeof v === "string" ? v : JSON.stringify(v)); };
  put("fake/drive.json", drive); put("fake/routines.json", {triggers}); put("fake/mode.json", mode); put("answers.json", answers); put("curl.mjs", `process.stdout.write("<title>Software Intern</title>\\n200 " + process.argv.at(-1) + "\\n");`); // every job is still open
  for (const [f, v] of Object.entries(home)) put("home/" + f, v);
  let cs = {chrome: false, ext: false}; const seen = o => { cs = {...cs, ...o}; put("chrome.json", cs); }; seen({});
  put("fake2.mjs", FAKE2.replace("%FAKE%", JSON.stringify(pathToFileURL(path.join(here, "fake-claude.mjs")).href)));
  const chrome = on => seen({chrome: !!on}), ext = on => seen({ext: !!on});
  return {dir, p, put, chrome, ext, mode: m => put("fake/mode.json", m), runs: () => lines(p("fake/runs.log")), wl: f => { try { return fs.readFileSync(p("home/.worklaude/" + f), "utf8"); } catch { return null; } }, drive: () => readJson(p("fake/drive.json")), triggers: () => readJson(p("fake/routines.json")).triggers, calls: () => lines(p("fake/calls.log")), log: () => lines(p("app.log")), gone: () => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 20, retryDelay: 200})};
}
async function start(pc, extra = {}){
  fs.rmSync(pc.p("data/DevToolsActivePort"), {force: true});
  const env = {...process.env, WL_HOME: pc.p("home"), WL_TMP: pc.p("tmp"), WL_DATA: pc.p("data"), WL_NODE: process.execPath, WL_CLAUDE: pc.p("fake2.mjs"), WL_CHROME: pc.p("chrome.json"), WL_FAKE_DIR: pc.p("fake"), WL_LOG: pc.p("app.log"), WL_ANSWERS: pc.p("answers.json"), WL_CURL: pc.p("curl.mjs"), ...extra};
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
  drive: [{id: "folder", title: "Worklaude", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)},
    config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), config("morning-brief", "Morning brief", "calendar", EVERY, [[8, 0]]),
    result("job-shortlist", 1, {headline: "3 new jobs to look at", chips: ["3 jobs"], details: "Found 3.", items: JOBS}), result("morning-brief", 3, {headline: HOSTILE, details: "Weather: sunny."})],
  triggers: ["job-shortlist", "morning-brief"].map(k => ({id: "trig_" + k.replace(/-/g, ""), name: k, enabled: true, cron_expression: "old", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_test", events: [{data: {message: {content: "my own prompt"}}}]}}})),
});
const TABS = `[...new Set([...document.querySelectorAll("#nav [data-act=page]")].map(b => b.dataset.key))]`;
const loaded = a => a.until("the results", `${TABS}.length >= 3 && !/Loading/.test(document.querySelector("#summary").textContent) && document.body.innerText.includes("Company 1")`, 30000);
const go = (a, key) => a.run(`[...document.querySelectorAll('#nav [data-act="page"]')].find(b => b.dataset.key === ${JSON.stringify(key)}).click()`);


// --- the checks -------------------------------------------------------------------------------------------------------------
import crypto from "node:crypto";
const sha = s => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const CV = "%PDF-1.4\nSam Lee, resume A\n/Type /Pages /Count 1\n", CVB = "%PDF-1.4\nBob Ray, resume B\n/Type /Pages /Count 1\n";
const ls = (a, o) => a.run(`(() => { for (const [k, v] of Object.entries(${JSON.stringify(o)})) localStorage.setItem(k, v); })()`);
const st = a => a.run(`({chromeHere, card: document.querySelector("#access").innerText, applyPress: localStorage.applyPress, filling: [...filling.keys()], err: [...chatError.values()], resumeMaking})`);
const apply = async a => { await go(a, "jobs:job-shortlist"); await a.press('[data-act="sendplan"]'); };
const W = (over = {}) => ({...used(), home: {".worklaude/cv.pdf": CV}, ...over});
const BASE = {cvHere: "cv.pdf", cvSha: sha(CV)}, ASIS = {...BASE, resumeMode: sha(CV) + ":asis"};
const ends = pc => pc.runs().filter(r => r.ev === "end").length, fired = a => a.run(`JSON.parse(localStorage.applyPress || "{}").fired`);
const GOOD = `<!DOCTYPE html>\n<html><head><style>.b { color: #222;  margin: 0 } * { box-sizing: border-box }</style></head><body><section><h2>Experience</h2><p class="b">Built search_tools for a*b</p></section></body></html>`;
const base = (title, text) => ({id: "f" + sha(title).slice(0, 8), title, parentId: "folder", mimeType: "text/html", createdTime: at(50), text});

await check("1. Drive's approved copy comes back whole, not with backslashes", W({drive: [...used().drive, base(`base-resume__${BASE.cvSha}.html`, GOOD)]}), async (a, pc) => {
  pc.chrome(1); pc.ext(1); await loaded(a); await ls(a, BASE); await apply(a); await a.until("a fill", async () => pc.runs().some(r => r.kind === "fill" && r.ev === "end"), 30000);
  const html = pc.wl("base-resume.html"); must(!/\\[<>*_`~]/.test(html) && html.startsWith("<!DOCTYPE html>") && html.includes("search_tools for a*b"), "saved as: " + JSON.stringify(html)); must(!pc.runs().some(r => r.kind === "resume"), "a copy was made anyway"); await a.until("idle", "filling.size === 0", 40000); });
await check("1. a copy from another computer doesn't replace the CV with escaped text", W({drive: [...used().drive, base("my-resume__2099-01-01T00-00-00-000Z.html", GOOD)]}), async (a, pc) => {
  pc.chrome(1); pc.ext(1); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("a fill", async () => pc.runs().some(r => r.kind === "fill" && r.ev === "end"), 30000); await sleep(500);
  must(!/\\</.test(pc.wl("base-resume.html") || ""), "escaped copy saved"); await a.until("idle", "filling.size === 0", 40000); });
await check("3. added but not signed in: the press waits for Check again, no loop, then goes on", W(), async (a, pc) => {
  pc.chrome(1); pc.ext(1); pc.mode({nolink: true}); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("a run", async () => ends(pc) >= 1, 20000); await sleep(1500);
  const n = ends(pc), s = await st(a); must(/Before the first form/.test(s.card) && s.applyPress && JSON.parse(s.applyPress).fired === 0, "the press isn't kept: " + JSON.stringify(s));
  await sleep(7000); must(ends(pc) === n, "it started again by itself (a loop)"); pc.mode({}); await a.press('[data-wiz="chromehere"]');
  await a.until("it goes on", async () => ends(pc) >= n + 2, 25000); must(!(await st(a)).err.some(e => /isn't connected/.test(e)), "the old error stays: " + JSON.stringify((await st(a)).err)); await a.until("idle", "filling.size === 0", 40000); });
await check("5. a newer list while the press waits: the old list stays, and the press starts", W(), async (a, pc) => {
  pc.chrome(0); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("card", `/Before the first form/.test(document.querySelector("#access").innerText)`);
  pc.put("fake/drive.json", pc.drive().concat(result("job-shortlist", 0, {headline: "2 new jobs", details: "Found 2.", items: [{n: 1, company: "Newco 1", role: "Intern", url: "https://jobs.example.com/n1"}, {n: 2, company: "Newco 2", role: "Intern", url: "https://jobs.example.com/n2"}]})));
  await a.run("refresh()"); await sleep(1500); pc.chrome(1); pc.ext(1); await a.until("it starts", async () => pc.runs().some(r => r.kind === "prepare"), 25000);
  must(JSON.stringify(pc.runs().find(r => r.kind === "prepare").who).includes("Company"), "it didn't apply to the jobs pressed on: " + JSON.stringify(pc.runs()[0])); await a.until("idle", "filling.size === 0", 40000); });
await check("5. going on to the newer list ends the press that waited on the old one", W(), async (a, pc) => {
  pc.chrome(0); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("card", `/Before the first form/.test(document.querySelector("#access").innerText)`);
  pc.put("fake/drive.json", pc.drive().concat(result("job-shortlist", 0, {headline: "1 new job", details: "Found 1.", items: [{n: 1, company: "Newco 1", role: "Intern", url: "https://jobs.example.com/n1"}]})));
  await a.run("refresh()"); await a.press('[data-act="skipopen"]'); await a.until("the new list", `/Newco/.test(document.body.innerText)`); pc.chrome(1); pc.ext(1); await sleep(8000);
  must(!pc.runs().length && await a.run("pressGet() === null"), "the old press started"); });
await check("7. the list can't be read for a moment: the press waits, then starts", W(), async (a, pc) => {
  pc.chrome(0); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("card", `/Before the first form/.test(document.querySelector("#access").innerText)`);
  await a.run(`window.kept = lastView.listId; window.was = entries.get(kept); entries.set(kept, {error: "x"}); render(); 1`); pc.chrome(1); pc.ext(1); await a.press('[data-wiz="chromehere"]').catch(() => {}); await sleep(3000);
  must(!pc.runs().length && await a.run("!!pressGet()"), "the press is used up"); await a.run("entries.set(kept, was); render(); 1"); await a.until("it starts", async () => pc.runs().some(r => r.kind === "prepare"), 25000); await a.until("idle", "filling.size === 0", 40000); });
await check("6. Drive's copy can't be read: the copy is made, and the card says what is going on", W({drive: [...used().drive, base(`base-resume__${BASE.cvSha}.html`, GOOD)]}), async (a, pc) => {
  pc.chrome(1); pc.ext(1); pc.mode({resumeMs: 2500}); await loaded(a); await ls(a, BASE); pc.mode({errors: {read_file_content: "File is too large to export"}, resumeMs: 2500}); await apply(a);
  await a.until("the copy is being made", async () => pc.runs().some(r => r.kind === "resume"), 20000); await a.until("the card says so", `/Before the first form/.test(document.querySelector("#access").innerText)`); });
await check("2. another CV chosen while a copy is made: one maker at a time, the new CV gets its own copy", W(), async (a, pc) => {
  pc.chrome(1); pc.ext(1); pc.mode({resumeMs: 4000}); await loaded(a); await ls(a, BASE); await apply(a); await a.until("making", async () => pc.runs().some(r => r.kind === "resume")); await sleep(500);
  await a.run(`cvPicked(new File([${JSON.stringify(CVB)}], "B.pdf", {type: "application/pdf"}))`); pc.mode({resumeMs: 300});
  await a.until("B's copy to check", `chromeHere && chromeHere.made`, 30000);
  const rs = pc.runs().filter(r => r.kind === "resume"); const open = []; for (const r of rs){ if (r.ev === "start") open.push(r.id); else open.splice(open.indexOf(r.id), 1); must(open.length <= 1, "two makers at once"); }
  must(/Bob/.test(pc.wl("base-resume.html")) && JSON.parse(pc.wl("base-resume.json")).cv === sha(CVB), "the copy on disk isn't B's: " + pc.wl("base-resume.html") + pc.wl("base-resume.json")); });
await check("9. a copy today's Worklaude left is shown for approval, not deleted and made again", W({home: {".worklaude/cv.pdf": CV, ".worklaude/base-resume.html": "<html><body><p>APPROVED TODAY</p></body></html>", ".worklaude/base-resume.pdf": CV}}), async (a, pc) => {
  pc.chrome(1); pc.ext(1); await loaded(a); await ls(a, BASE); await apply(a); await a.until("the question", `/Is this your resume/.test(document.querySelector("#access").innerText)`, 20000);
  must(!pc.runs().some(r => r.kind === "resume") && /APPROVED TODAY/.test(pc.wl("base-resume.html")), "it was made again"); await a.press('[data-wiz="resumeok"]');
  await a.until("a fill", async () => pc.runs().some(r => r.kind === "prepare"), 25000); must(JSON.parse(pc.wl("base-resume.json")).ok === true, "not noted"); await a.until("idle", "filling.size === 0", 40000); });
await check("a form that failed says why, and a missing tailored resume isn't called too long", W(), async (a, pc) => {
  const said = () => a.run(`(t => t.slice(t.indexOf("Updates")))(document.querySelector("main").innerText)`);
  pc.chrome(1); pc.ext(1); pc.mode({fill: "failed"}); pc.put("home/.worklaude/base-resume.html", GOOD); await loaded(a); await ls(a, {...BASE, resumeMode: BASE.cvSha + ":tailor", resumeFor: BASE.cvSha}); await apply(a); await a.until("done", async () => /Not done/.test(await said()), 40000);
  let t = await said(); must(/Claude didn't say why\. Press Apply/.test(t) && !/tailored resume/.test(t), "what it says: " + t.slice(0, 500)); await a.until("idle", "filling.size === 0", 40000);
  pc.mode({}); await apply(a); await a.until("filled", async () => /Ready for you to submit/.test(await said()), 40000); await a.until("idle", "filling.size === 0", 40000);
  t = await a.run("JSON.stringify(Object.values(fillState(lastView.listId)).map(s => s.note))"); must(/couldn't be made, so it got your CV as it is/.test(t) && !/longer than a page/.test(t), "the note: " + t); });
await check("three jobs: one run each, in three folders, and what a hostile posting calls itself changes nothing", W(), async (a, pc) => {
  pc.chrome(1); pc.ext(1); await loaded(a); await ls(a, ASIS); await a.run(`(async () => { await fillHere(lastView, lastView.items); })()`); const rs = pc.runs().filter(r => r.ev === "start");
  must(rs.length === 6 && rs.every(r => r.jobs.length === 1) && new Set(rs.map(r => r.cwd)).size === 3, "runs: " + JSON.stringify(rs)); must(rs.every(r => r.sess === (r.kind === "fill")), "sessions: " + JSON.stringify(rs));
  for (const n of [1, 2, 3]) must(await a.run(`fillState(lastView.listId)[${n}].status`) === "review", "job " + n); must(!(await a.run("window.__hacked")), "the posting's name ran as code");
  const left = fs.readdirSync(pc.p("home/.worklaude/packets"), {recursive: true}).map(String).filter(f => /(prepare|fill)\.md$/.test(f)); must(!left.length, "instructions left behind: " + left); });
await check("9. no Chrome: the Resume tab says that Chrome is needed and Claude isn't started", W(), async (a, pc) => {
  pc.chrome(0); await loaded(a); await ls(a, BASE); await go(a, "resume"); await a.until("the words", `/Chrome/.test(document.querySelector("main").innerText) && !/making a copy/.test(document.querySelector("main").innerText)`, 15000);
  must(!pc.runs().some(r => r.kind === "resume") && !/Claude Code isn't set up/.test(await a.text()), "Claude was started, or the wrong thing was said: " + (await a.text()).slice(0, 300)); });
await check("10. a job closed while the press waited is left out", W(), async (a, pc) => {
  pc.chrome(0); await loaded(a); await ls(a, ASIS); await apply(a); await a.until("card", `/Before the first form/.test(document.querySelector("#access").innerText)`);
  pc.put("curl.mjs", `process.stdout.write("gone\\n404 " + process.argv.at(-1) + "\\n");`); pc.chrome(1); pc.ext(1); await sleep(7000);
  must(!pc.runs().some(r => r.kind === "prepare" && r.jobs.length), "a closed job was sent: " + JSON.stringify(pc.runs().map(r => r.jobs))); });

console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
