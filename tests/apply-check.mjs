// Checks Apply's first press in the app ("Before the first form"): nothing about Chrome or the resume copy before the first press,
// the one card with three rows, the press that is kept and goes on once, the looking again, a resume copy that is used again,
// and the clock while a copy is made. With no app (HOST null) the drawn text must be what it was.
// The pieces are cut out of the built pages, so BUILD FIRST:  node build.mjs   (it writes workamigo.html and app/page/page.js)
//   node tests/apply-check.mjs         run the checks (exit code 1 if one fails)
//   node tests/apply-check.mjs --gold  print the fingerprints of the drawn text (for a build of the code before this change)
// Chrome, Claude, Drive, the disk and the clock are stand-ins; nothing real is opened or run. Paths in them use "/" because the
// page gets its separator from workDir(), which is a stand-in here too.
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { readPage, piece as pieceOf } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..");
const GOLDMODE = process.argv.includes("--gold");
const PAGE_NULL = readPage(process.env.APPLY_PAGE_NULL), PAGE_APP = GOLDMODE ? PAGE_NULL : readPage(path.join(root, "app", "page", "page.js"));

const PIECES = [
  "const CLAUDE_EXT = ", "const CLAUDE_EXT_URL", "const fillsHere = ", "let chromeHere", "let chromeChecking", "async function hasChrome(){", "async function hasClaudeExt(){", "const cvName = ", "async function cvHere(){", "const shaOf = ", "async function cvSha(cv){",
  "let resumeMaking", "function resumeMode(){", "async function driveResume(h){", "const DRIVE_MARK", "const driveHtml = ", "const htmlSha = ", "async function resumeNote(", "async function noteState(", "async function adoptCopy(", "async function resumeReady(", "const resumeMade = ", "let resumeStart", "const makeTime = ", "const makingHtml = ",
  "function makingTick(){", "function makingStart(){", "async function makeResume(){", "async function approveResume(){", "function useCvAsIs(){", "async function checkChromeHere(){",
  "const APPLY_ROWS", "function applySetup(){", "function applyOpen(", "function applyCardHtml(){", "let applyCard", "function applyWatch(", "function applyTick(){",
  "const SIGN_IN_EXT", "const CV_PICK", "function chromeSteps(kind){", "function renderAccess(){", "function newerCardHtml(){", "let resumeNewer", "let answersNewer", "function resumeHtml(){", "async function loadResume(){", "const noAccess", "const NO_ACCESS",
  "const PRESS_AGE", "let applyPress", "function pressGet(){", "function pressSet(", "const pressSave = ", "async function applyGate(", "async function goApply(){", "function numsIn(kind, id){", "const saveNums = ",
  "const HOLD_FOR", "function openJobs(id, items){", "function wrow(", "const plural = ", "const esc = ", "const calm = ",
];
const oneLine = (page, start) => { const i = page.indexOf("\n" + start); if (i < 0) throw new Error("not in the page: " + start); return page.slice(i + 1, page.indexOf("\n", i + 1)); }; // a line with a backtick inside a regex, which piece() would take for a template
const cut = (page, list, soft) => list.map(s => { try { return s === "const DRIVE_MARK" ? oneLine(page, s) : pieceOf(page, s); } catch (e){ if (soft) return ""; throw e; } }).join("\n");
const fillSource = page => pieceOf(page, "async function fillHere(v, jobs, extra){");

// What every page piece sees: storage, files, the stand-ins, and a record of what happened (all in the world w).
const PREAMBLE = `const {store, disk, HOST} = w, APP_NAME = HOST ? HOST.name : "Workamigo", CHROME_KEY = "k", dataDir = ".workamigo", WIN_HAS_CHROME = "x", OS = "darwin", isWin = () => false;
const CHECK_ICON = "<ok/>", DOT_ICON = "<dot/>", WARN_ICON = "<warn/>", BUSY_ICON = "<busy/>", PERMS_BTN = "";
let access = "granted", ccHere = null, cvErr = "", lastView = null, resumeSaved = null, resumeWork = "", resumeErr = "", jobPaneHtml = "";
const lsGet = k => k in store ? store[k] : null, lsSet = (k, v) => { if (v == null) delete store[k]; else store[k] = String(v); };
const canChat = () => true, canRead = () => true, setupMode = () => null, routines = [{key: "job-shortlist"}], isShortlist = () => true, PICKS_OPEN = false, DRIVE = "Drive", folderId = "F", mcp = w.mcp;
const filling = w.filling, fillKey = v => v.listId, saveChat = (k, l) => { w.chat[k] = l; }, loadChat = k => w.chat[k] || [], inLog = it => w.logged.has(it.n), planOf = v => ({go: v.items.filter(it => !w.notGo.has(it.n))});
const prechecking = new Set(), recheckPicked = async items => { w.rechecked.push(items.map(it => it.n)); w.closed.forEach(n => w.notGo.add(n)); };
const render = () => { w.renders++; renderAccess(); }, setHtml = (el, html) => { el.html = html; }, $ = id => w.boxes[id], document = w.document, window = {matchMedia: () => ({matches: w.calm})};
const setInterval = (f, ms) => { w.timers.push({f, ms, on: true}); return w.timers.length; }, clearInterval = id => { if (w.timers[id - 1]) w.timers[id - 1].on = false; }, setTimeout = (f, ms) => ms ? globalThis.setTimeout(f, ms) : (w.later.push(f), 0);
const resumeDraft = () => ({steps: [], chat: []}), resumeTalkHtml = () => "", fitCopy = async () => ({html: "", pages: 1}), newerResume = async () => false, toPdf = async (h, p) => { if (w.nopdf) throw new Error("Chrome isn't installed"); disk[p] = "PDF"; };
const workDir = async () => ({dir: "/w", sep: "/"}), resumeBrief = cv => "brief " + cv.name;
const fillState = () => w.fstate || {}, DONE_STATUS = ["submitted"];
const claudeRun = async () => { w.claudeCalls++; if (w.hold) await w.hold; disk["/w/base-resume.html"] = w.made; return {res: {ok: true}}; };
const desk = {fs: {exists: async p => p in disk, readFile: async (p, enc) => { if (!(p in disk)) throw new Error("ENOENT"); return enc === "base64" ? Buffer.from(String(disk[p]), "latin1").toString("base64") : disk[p]; },
  writeFile: async (p, d) => { disk[p] = typeof d === "string" ? d : Buffer.from(d).toString("latin1"); }, rm: async p => { delete disk[p]; }, mkdir: async () => {}}, os: {homedir: async () => "/h"}};
const crypto = globalThis.crypto;`;
function build(page, w, soft){
  return new Function("w", `${PREAMBLE}
const fillHere = async (v, jobs) => { w.fills.push({list: v.listId, jobs: jobs.map(j => j.n)}); return w.fillOk; };
${cut(page, PIECES, soft)}
return {get chromeHere(){ return chromeHere; }, set chromeHere(v){ chromeHere = v; }, get resumeMaking(){ return resumeMaking; }, set resumeMaking(v){ resumeMaking = v; }, set lastView(v){ lastView = v; },
  checkChromeHere, openJobs: typeof openJobs === "function" ? openJobs : null, applySetup: typeof applySetup === "function" ? applySetup : null, applyTick: typeof applyTick === "function" ? applyTick : null, applyGate: typeof applyGate === "function" ? applyGate : null, goApply: typeof goApply === "function" ? goApply : null, pressGet: typeof pressGet === "function" ? pressGet : null,
  renderAccess, chromeSteps, resumeHtml, loadResume, resumeReady, resumeMade, approveResume, makeResume, makingTick: typeof makingTick === "function" ? makingTick : null, makeTime: typeof makeTime === "function" ? makeTime : null, makingHtml: typeof makingHtml === "function" ? makingHtml : null,
  get applyCard(){ return typeof applyCard === "undefined" ? false : applyCard; }};`)(w);
}
// fillHere itself, only as far as the checklist: the stand-ins here fail loudly if it goes on to fill anything.
function buildFill(page, w){
  const pieces = ["const PRESS_AGE", "let applyPress", "function pressGet(){", "function pressSet(", "const pressSave = ", "async function applyGate(", "async function fillHere(v, jobs, extra){"];
  return new Function("w", `const HOST = w.HOST, filling = w.filling, lsGet = k => k in w.store ? w.store[k] : null, lsSet = (k, v) => { if (v == null) delete w.store[k]; else w.store[k] = String(v); };
const canChat = () => true, fillKey = v => v.listId, render = () => { w.renders++; }, checkChromeHere = async () => { chromeHere = w.missing ? {err: "noext"} : "ok"; }, applySetup = () => chromeHere === "ok" ? null : {rows: []};
let chromeHere = null, chromeChecking = false; const goApply = () => {}, nope = () => { throw new Error("it went on to fill"); }; const fillState = nope, chatError = {delete: nope}, syncPause = nope;
${cut(page, pieces)}
return {fillHere, pressGet, get chromeHere(){ return chromeHere; }};`)(w);
}
function world(HOST, over = {}){
  const w = {store: {cvHere: "cv.pdf", cvSha: "aaaa"}, disk: {"/w/cv.pdf": "CVBYTES"}, HOST, drive: [], chat: {}, logged: new Set(), notGo: new Set(), filling: new Map(), fills: [], rechecked: [], closed: [], fillOk: true, renders: 0, claudeCalls: 0, timers: [], later: [], calm: false,
    boxes: {access: {html: "", hidden: true}}, made: "<html><body><p>Sam Lee</p></body></html>", chromeOn: true, extOn: true, ...over};
  if (HOST){ HOST.has = async () => { if (w.slow) await w.slow; return w.chromeOn; }; HOST.hasClaudeExt = async () => w.extOn; }
  w.mcp = {callTool: async (s, tool, a) => { if (w.driveDown) throw new Error("down");
    if (tool === "search_files") return {payload: {files: w.drive.filter(f => a.query.includes(f.title))}};
    if (tool === "read_file_content") return {payload: {fileContent: w.drive.find(f => f.id === a.fileId).body}};
    if (tool === "create_file"){ w.drive.push({id: String(w.drive.length + 1), title: a.title, body: a.textContent}); return {payload: {id: String(w.drive.length)}}; } return {}; }};
  w.els = {"[data-mk-time]": [], "[data-mk-bar]": []}; w.document = {querySelectorAll: sel => w.els[sel] || []};
  return w;
}
const mk = (HOST, over) => { const w = world(HOST, over); return [build(HOST ? PAGE_APP : PAGE_NULL, w, GOLDMODE), w]; };
const APP = () => ({name: "Workamigo"});

let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got).slice(0, 300))); if (!yes) bad++; };
const fp = s => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 12);
const tick = () => new Promise(r => setTimeout(r, 120)); // real time: fingerprints are made on another thread, slower on a busy computer
const count = (s, re) => (String(s).match(re) || []).length;

// ---- 0. HOST null: the drawn text is what it was --------------------------------------------------------------------------------
const SCENES = {};
for (const err of ["nochrome", "noext", "nocv", "nolink", "resume-busy", "resume-made", "resume-failed"]){
  const [P, w] = mk(null), resume = err.startsWith("resume");
  P.chromeHere = resume ? {err: "resume", made: err === "resume-made"} : {err};
  P.resumeMaking = err === "resume-busy" ? "busy" : err === "resume-failed" ? "Not made: it broke." : null;
  P.renderAccess();
  SCENES["access:" + err] = w.boxes.access.html + "|" + w.boxes.access.hidden;
  SCENES["steps:" + err] = P.chromeSteps(resume ? "resume" : err);
}
{ const [P] = mk(null); P.resumeMaking = "busy"; SCENES["tab:busy"] = P.resumeHtml(); }
{ const [P] = mk(null); P.resumeMaking = null; SCENES["tab:opening"] = P.resumeHtml(); }
const GOLD = { // fingerprints of the drawn text, taken from the build before this change
  "access:nochrome": "81b0cdd450e6", "steps:nochrome": "3725461047c0", "access:noext": "32581e79d88d", "steps:noext": "c72ccd7ef18c", "access:nocv": "596ef20a1520", "steps:nocv": "b5076110f00f",
  "access:nolink": "968eada93a9b", "steps:nolink": "8925885715ec", "access:resume-busy": "a8c8ae266d31", "steps:resume-busy": "4b5fcd6daac5", "access:resume-made": "cf9027f68572", "steps:resume-made": "8d55f5a64ad1",
  "access:resume-failed": "c8689080b712", "steps:resume-failed": "c81fee9994e4", "tab:busy": "3ac64f3633a8", "tab:opening": "712364394776",
};
if (GOLDMODE){ console.log(JSON.stringify(Object.fromEntries(Object.entries(SCENES).map(([k, v]) => [k, fp(v)])), null, 1)); process.exit(0); }
for (const [k, v] of Object.entries(SCENES)) is("HOST null, drawn text unchanged: " + k, fp(v), GOLD[k]);
{ const [P] = mk(null); P.chromeHere = null; await P.checkChromeHere(); is("HOST null: it still checks without any press", P.chromeHere !== null, true); }
{ const [P, w] = mk(null); w.disk["/w/base-resume.html"] = w.made; w.disk["/w/base-resume.pdf"] = "PDF";
  w.disk["/w/base-resume.json"] = JSON.stringify({v: 1, cv: "aaaa", html: fp("x"), ok: true}); is("HOST null: a note file is not looked at", await P.resumeReady({path: "/w/cv.pdf"}), false); }

// ---- 1. nothing before the first press ------------------------------------------------------------------------------------------
{ const [P, w] = mk(APP()); P.chromeHere = {err: "nochrome"}; P.renderAccess();
  is("before the first press: nothing about Chrome is drawn", [w.boxes.access.hidden, w.boxes.access.html], [true, ""]);
  P.chromeHere = null; await P.checkChromeHere();
  is("before the first press: Chrome isn't looked at and no copy is made", [P.chromeHere, w.claudeCalls, w.store.applyAsked], [null, 0, undefined]); }
{ const [P, w] = mk(APP()); w.store.resumeFor = "zzzz"; await P.loadResume(); await tick();
  is("the Resume tab may make the copy before any press", [w.claudeCalls, w.store.applyAsked], [1, undefined]); }
{ const src = fillSource(PAGE_APP);
  is("fillHere asks the checklist first, and an answer is never kept as a press", /if \(typeof HOST !== "undefined" && HOST\)\{ applyStarting = true; try \{ if \(!\(await applyGate\(v, jobs, !extra\)\) \|\| filling\.size\) return false; \}/.test(src), true);
  is("a finished fill looks for a press that waits", /if \(typeof HOST !== "undefined" && HOST\) setTimeout\(goApply, 0\)/.test(src), true);
  is("the window's focus looks again while the card is on", /if \(HOST\) window\.addEventListener\("focus", \(\) => \{ if \(applyCard\) applyTick\(\); \}\);/.test(PAGE_APP), true); }
{ const w = world(APP(), {missing: true}), F = buildFill(PAGE_APP, w), v = {listId: "L1", items: [{n: 1}, {n: 2}]};
  is("the first press with something missing: it doesn't fill, the press is kept", [await F.fillHere(v, v.items), w.store.applyAsked, F.pressGet().nums, w.filling.size], [false, "1", [1, 2], 0]);
  is("an answer given then is not kept", [await F.fillHere({listId: "L2", items: [{n: 5}]}, [{n: 5}], "my answer"), F.pressGet().list], [false, "L1"]);
  const w2 = world(null, {missing: true}), G = buildFill(PAGE_NULL, w2); let went = false;
  try { await G.fillHere({listId: "L1", items: []}, [{n: 1}]); } catch { went = true; }
  is("HOST null: no checklist, fillHere is as it was (it goes on)", [went, w2.store.applyAsked, w2.store.applyPress], [false || went, undefined, undefined]); }

// ---- 2. the card ----------------------------------------------------------------------------------------------------------------
const rowStates = html => [...html.matchAll(/<b>([^<]+) <span class="sm">\((done|now|later)\)<\/span><\/b>/g)].map(m => m[1] + ":" + m[2]);
async function card(state, over = {}){ const [P, w] = mk(APP(), over); w.store.applyAsked = "1"; P.chromeHere = state; P.resumeMaking = over.making || null; P.renderAccess(); return [P, w, w.boxes.access.html]; }
{ const [P, w, html] = await card({err: "nochrome"});
  is("Chrome missing: three rows at once, with their states", rowStates(html), ["Google Chrome:now", "Claude&#39;s Chrome extension:later", "Your resume copy:later"]);
  is("one card titled Before the first form", [count(html, /Before the first form/g), w.boxes.access.hidden], [1, false]);
  is("the open row has its steps and ONE main button; the other rows are one line", [count(html, /<ol class="steps">/g), count(html, /<ol/g), count(html, /btn primary/g), /Get Chrome/.test(html)], [1, 1, 1, true]); }
{ const [, , html] = await card({err: "noext"});
  is("extension missing: Chrome is done", rowStates(html), ["Google Chrome:done", "Claude&#39;s Chrome extension:now", "Your resume copy:later"]);
  is("its one main button adds the extension", [count(html, /btn primary/g), /btn primary" data-wiz="chromeext"/.test(html)], [1, true]); }
{ const [, , html] = await card({err: "nolink"});
  is("not signed in: shown in row 2, today's way", [rowStates(html)[1], /btn primary" data-wiz="chromeopen"/.test(html), /data-wiz="chromehere"/.test(html), count(html, /btn primary/g)], ["Claude&#39;s Chrome extension:now", true, true, 1]); }
{ const [, , html] = await card({err: "nocv"});
  is("no CV yet: the third row asks for it", [rowStates(html), /data-cvhere="1"/.test(html), count(html, /btn primary/g)], [["Google Chrome:done", "Claude&#39;s Chrome extension:done", "Your resume copy:now"], true, 1]); }
{ const [, , html] = await card({err: "resume", made: false}, {making: "busy"});
  is("copy being made: the row shows the clock and no button", [/data-mk=/.test(html), /usually 2 to 3 minutes/.test(html), /keep using Workamigo/.test(html), count(html, /<button/g), rowStates(html)[2]], [true, true, true, 0, "Your resume copy:now"]); }
{ const [, , html] = await card({err: "resume", made: true});
  is("copy made: Open it, Looks right (the main one), and my CV as it is", [/data-wiz="resumeopen"/.test(html), /btn primary" data-wiz="resumeok"/.test(html), /data-wiz="resumeasis"/.test(html), count(html, /btn primary/g)], [true, true, true, 1]); }
{ const [, , html] = await card({err: "resume", made: false}, {making: "Not made: <b>x</b>."});
  is("a failed copy: the words of the error are escaped", [/&lt;b&gt;x&lt;\/b&gt;/.test(html), /<b>x<\/b>/.test(html), /data-wiz="resumemake"/.test(html)], [true, false, true]); }
{ const [P, w, html] = await card("ok"); is("everything there and no press waiting: no card", [html, w.boxes.access.hidden, P.applyCard], ["", true, false]); }
{ const [P, w] = mk(APP()); w.store.applyAsked = "1"; P.chromeHere = null; P.renderAccess(); is("not looked at yet: no card", w.boxes.access.html, ""); }
{ const [P, w] = mk(APP()); P.chromeHere = {err: "nochrome"};
  is("applySetup for the flow: the rows with their state", P.applySetup().rows.map(r => r.key + ":" + r.st), ["chrome:now", "ext:later", "resume:later"]);
  P.chromeHere = "ok"; is("applySetup is null when Apply can go", P.applySetup(), null); }

// ---- 3. the press: kept, and goes on once ----------------------------------------------------------------------------------------
const LIST = "L1", view = (ns = [1, 2, 3, 4]) => ({listId: LIST, ok: true, items: ns.map(n => ({n, company: "Co" + n}))});
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view();
  const ok = await P.applyGate(v, v.items, true), saved = JSON.parse(w.store.applyPress);
  is("first press with Chrome missing: asked is set, the press is kept in memory and in storage", [ok, w.store.applyAsked, saved.list, saved.nums, P.pressGet().nums, P.chromeHere], [false, "1", LIST, [1, 2, 3, 4], [1, 2, 3, 4], {err: "nochrome"}]);
  is("the card shows the press", /for the 4 jobs you picked/.test(w.boxes.access.html), true);
  w.chromeOn = true; w.extOn = false; P.lastView = v; await P.checkChromeHere(); await tick();
  is("Chrome is there but the extension isn't: it waits", [w.fills.length, P.chromeHere], [0, {err: "noext"}]);
  w.extOn = true; w.store.resumeMode = "aaaa:asis"; await P.checkChromeHere(); await tick();
  is("when all three are done it goes on by itself, once, for those jobs", [w.fills, P.chromeHere, w.chat[LIST].map(m => m.text)], [[{list: LIST, jobs: [1, 2, 3, 4]}], "ok", ["Apply to 1, 2, 3, 4."]]);
  await P.checkChromeHere(); await P.goApply(); await P.goApply(); await tick(); is("never a second start for the same press", w.fills.length, 1);
  is("the press is used up", [P.pressGet(), JSON.parse(w.store.applyPress).fired], [null, 1]);
  const [Q, x] = mk(APP(), {store: w.store, disk: w.disk}); Q.chromeHere = "ok"; Q.lastView = v; await Q.goApply(); is("also after a reload", x.fills.length, 0); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); w.chromeOn = true; w.extOn = true; w.store.resumeMode = "aaaa:asis";
  const [Q, x] = mk(APP(), {store: w.store, disk: w.disk}); Q.lastView = v; await Q.checkChromeHere(); await tick(); await Q.checkChromeHere(); await tick();
  is("closing the app doesn't lose the press: the new one goes on with it, once", [x.fills, JSON.parse(x.store.applyPress).fired], [[{list: LIST, jobs: [1, 2, 3, 4]}], 1]); }
for (const [hours, fills] of [[25, 0], [23, 1]]){
  const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true);
  w.store.applyPress = JSON.stringify({...JSON.parse(w.store.applyPress), t: Date.now() - hours * 36e5});
  const [Q, x] = mk(APP(), {store: w.store, disk: w.disk}); Q.chromeHere = "ok"; Q.lastView = v; await Q.goApply();
  is(`a press ${hours} hours old ${fills ? "still goes on" : "is dropped"}`, [x.fills.length, Q.pressGet() === null], [fills, true]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; P.lastView = view();
  w.notGo = new Set([2]); w.logged = new Set([3]); w.store["removed:" + LIST] = "[4]"; await P.goApply();
  is("a job pressed on meanwhile, one already applied to, one removed: left out", w.fills, [{list: LIST, jobs: [1]}]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; P.lastView = view(); w.notGo = new Set([1, 2, 3, 4]);
  await P.goApply(); is("nothing left: nothing starts, and the press is used up", [w.fills.length, P.pressGet()], [0, null]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; w.filling.set("x", [9]); P.lastView = v;
  is("not while another fill runs", await P.goApply(), false); w.filling.clear(); P.lastView = {listId: "other", items: []};
  is("nor while another list is on screen", await P.goApply(), false); P.lastView = v; await P.goApply(); is("then it goes", w.fills.length, 1); }
{ const [P, w] = mk(APP(), {chromeOn: false, fillOk: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; P.lastView = v; await P.goApply();
  is("a fill that doesn't start takes its line back from Updates", w.chat[LIST], []); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); await P.applyGate(v, [v.items[0]], true); is("a new press replaces the old one", P.pressGet().nums, [1]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, false); is("an answer to a question is never kept as a press", [P.pressGet(), w.store.applyPress], [null, undefined]); }
{ const [P, w] = mk(APP()), v = view(); w.store.resumeMode = "aaaa:asis"; is("everything there: Apply goes at once, nothing is kept", [await P.applyGate(v, v.items, true), w.store.applyPress, w.store.applyAsked], [true, undefined, "1"]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; P.renderAccess();
  is("All set only promises what can happen: the list has to be on screen first", [/All set/.test(w.boxes.access.html), /as soon as you open the list/.test(w.boxes.access.html)], [true, true]);
  P.lastView = v; P.renderAccess(); is("with the list on screen it says now", /goes on by itself now/.test(w.boxes.access.html), true);
  w.filling.set("x", [9]); P.renderAccess(); is("with another fill running it says when", /when the one that is running now is done/.test(w.boxes.access.html), true); }

// ---- 4. looking again ----------------------------------------------------------------------------------------------------------
{ const [P, w] = mk(APP(), {chromeOn: false, extOn: false}), v = view(); await P.applyGate(v, v.items, true);
  is("the clock runs while the card is on screen", [P.applyCard, w.timers.filter(t => t.on).map(t => t.ms)], [true, [5000]]);
  w.chromeOn = true; P.applyTick(); await tick(); is("Chrome appeared: seen by itself", P.chromeHere, {err: "noext"});
  w.extOn = true; P.applyTick(); await tick(); is("the extension's folder appeared: seen by itself", rowStates(w.boxes.access.html).slice(0, 2), ["Google Chrome:done", "Claude&#39;s Chrome extension:done"]);
  P.chromeHere = "ok"; P.lastView = v; await P.goApply(); await tick(); P.renderAccess();
  is("the card is gone, and the clock stops", [P.applyCard, w.timers.filter(t => t.on).length, w.fills.length], [false, 0, 1]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = {err: "nolink"}; P.applyTick(); await tick();
  is("not signed in is never looked at by itself: only a real fill can tell", [P.chromeHere, w.claudeCalls], [{err: "nolink"}, 0]); }
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = {err: "resume", made: false}; P.resumeMaking = "busy"; await P.checkChromeHere();
  is("while the copy is made, nothing is looked at again", [P.chromeHere, w.drive.length], [{err: "resume", made: false}, 0]); }

// ---- 5. a resume copy that is already approved is used again ----------------------------------------------------------------------
const HTML = "<html><body><p>Sam Lee</p></body></html>", fresh = (w, extra = {}) => ({store: {cvHere: "cv.pdf", cvSha: "aaaa", applyAsked: "1"}, disk: {...w.disk, ...extra}});
{ const [P, w] = mk(APP(), {made: HTML}); w.store.applyAsked = "1"; await P.makeResume(); await tick(); await P.approveResume();
  const note = JSON.parse(w.disk["/w/base-resume.json"]);
  is("approving also writes a small note: the CV's fingerprint and the html's, no text", [Object.keys(note).sort(), note.cv, note.ok, /Sam/.test(w.disk["/w/base-resume.json"])], [["cv", "html", "ok", "v"], "aaaa", true, false]);
  const [Q, x] = mk(APP(), fresh(w));
  is("a new app with none of its own notes takes that copy, and makes none", [await Q.resumeReady({path: "/w/cv.pdf"}), x.claudeCalls, x.store.resumeMode, x.store.resumeFor], [true, 0, "aaaa:tailor", "aaaa"]);
  const [R, y] = mk(APP(), fresh(w, {"/w/base-resume.html": HTML + "<p>Edited</p>"}));
  is("the html changed since: not trusted", [await R.resumeReady({path: "/w/cv.pdf"}), y.store.resumeMode], [false, undefined]);
  const [S] = mk(APP(), {...fresh(w), store: {cvHere: "cv.pdf", cvSha: "bbbb", applyAsked: "1"}}); is("another CV: not trusted", await S.resumeReady({path: "/w/cv.pdf"}), false);
  const [T] = mk(APP(), fresh(w, {"/w/base-resume.json": JSON.stringify({v: 1, cv: "aaaa", html: "0000", ok: true})})); is("a note that doesn't match the html: not trusted", await T.resumeReady({path: "/w/cv.pdf"}), false);
  const [U] = mk(APP(), fresh(w, {"/w/base-resume.json": "{not json"})); is("a broken note: not trusted, and nothing breaks", await U.resumeReady({path: "/w/cv.pdf"}), false);
  const [V, v2] = mk(APP(), fresh(w)); delete v2.disk["/w/base-resume.json"]; is("the same html with no note at all: not trusted", await V.resumeReady({path: "/w/cv.pdf"}), false);
  const [X, x2] = mk(APP(), fresh(w)); delete x2.disk["/w/base-resume.pdf"]; await X.resumeReady({path: "/w/cv.pdf"}); is("its PDF is made again when it's gone", "/w/base-resume.pdf" in x2.disk, true); }
{ const [P, w] = mk(APP()); w.store.applyAsked = "1"; await P.makeResume(); const made = JSON.parse(w.disk["/w/base-resume.json"]);
  is("a copy that was made is noted, not approved yet", [w.claudeCalls, made.ok, made.cv], [1, false, "aaaa"]);
  const [Q, x] = mk(APP(), fresh(w));
  is("not approved: not used, but there to be shown for approval", [await Q.resumeReady({path: "/w/cv.pdf"}), await Q.resumeMade()], [false, true]);
  await Q.checkChromeHere(); await tick(); is("and not made again: the row asks to check it", [x.claudeCalls, Q.chromeHere], [0, {err: "resume", made: true}]);
  const [R, y] = mk(APP(), {...fresh(w), store: {cvHere: "cv.pdf", cvSha: "bbbb", applyAsked: "1"}}); await R.checkChromeHere(); await tick();
  is("a different CV: made again", y.claudeCalls, 1); }
{ const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: HTML}]}); w.store.applyAsked = "1";
  is("Drive's copy is used before a new one is made, and noted", [await P.resumeReady({path: "/w/cv.pdf"}), w.claudeCalls, w.disk["/w/base-resume.html"], JSON.parse(w.disk["/w/base-resume.json"]).ok], [true, 0, HTML, true]); }
{ const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: HTML}]}); w.store.resumeFor = "zzzz"; await P.loadResume(); await tick();
  is("the Resume tab uses Drive's copy too, before making one", [w.claudeCalls, w.store.resumeFor], [0, "aaaa"]); }
{ const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: HTML}], driveDown: true}); w.store.applyAsked = "1"; await P.checkChromeHere(); await tick();
  is("Drive not answering: the copy is made, nothing breaks", w.claudeCalls, 1); }

// ---- 6. the clock while a copy is made --------------------------------------------------------------------------------------------
{ const [P] = mk(APP()); is("time so far", [0, 5e3, 59e3, 60e3, 80e3, 120e3, 200e3].map(ms => P.makeTime(ms)), ["0 s", "5 s", "59 s", "1 min", "1 min 20 s", "2 min", "3 min 20 s"]);
  const html = P.makingHtml();
  is("it says what's happening, the usual time, and that they can go on", [/usually 2 to 3 minutes/.test(html), /You can keep using Workamigo meanwhile/.test(html), /<script|\son\w+=/.test(html)], [true, true, false]); }
{ const [P, w] = mk(APP()); w.store.applyAsked = "1"; const time = {textContent: ""}, bar = {style: {}}; w.els["[data-mk-time]"].push(time); w.els["[data-mk-bar]"].push(bar);
  const real = Date.now; Date.now = () => 1e12; const p = P.makeResume();
  is("the copy starts a clock that ticks every second", w.timers.filter(t => t.on).map(t => t.ms), [1000]);
  Date.now = () => 1e12 + 80e3; P.makingTick();
  is("a moving bar and the time so far, set in place", [time.textContent, bar.style.width, bar.style.transition, bar.style.opacity], ["1 min 20 s", "44.4%", "width 1s linear", "1"]);
  w.calm = true; P.makingTick(); is("with reduced motion nothing moves: no transition, a full pale bar", [bar.style.transition, bar.style.width, bar.style.opacity], ["none", "100%", ".3"]);
  const was = w.renders; Date.now = real; await p; await tick(); P.makingTick();
  is("the clock stops by itself when the copy is done", [P.resumeMaking, w.timers.filter(t => t.on && t.ms === 1000).length], [null, 0]); }
{ const [P, w] = mk(APP()); P.resumeMaking = "busy"; const html = P.resumeHtml(); w.later.length = 0;
  is("the Resume tab shows it too", [/data-mk=/.test(html), /usually 2 to 3 minutes/.test(html), /Claude is making a copy of your CV/.test(html)], [true, true, true]); }

// ---- 7. what a fresh pair of eyes broke -------------------------------------------------------------------------------------------
const drived = h => h.replace(/\\/g, "\\\\").replace(/([<>*_`~])/g, "\\$1").replace(/ {2,}/g, " "); // what Drive's text reader does to a page
const PAGE = '<!DOCTYPE html>\n<html><head><style>.b { color: #222;  margin: 0 } * { box-sizing: border-box }</style></head><body><section><h2>Experience</h2><p class="b">Built search_tools for a*b</p></section></body></html>';
for (const [name, HOSTV] of [["the app", APP], ["today's page", () => null]]){
  const [P, w] = mk(HOSTV(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: drived(PAGE)}]}); w.store.applyAsked = "1";
  await P.resumeReady({path: "/w/cv.pdf"});
  is(`1. Drive's escaped page is saved as it was (${name}): no backslashes, whole page`, [/\\[<>*_`~]/.test(w.disk["/w/base-resume.html"]), w.disk["/w/base-resume.html"].startsWith("<!DOCTYPE html>") || w.disk["/w/base-resume.html"].startsWith("<html"), w.disk["/w/base-resume.html"].includes("search_tools for a*b")], [false, true, true]); }
{ const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: PAGE}]}); await P.resumeReady({path: "/w/cv.pdf"}); is("1. a page that wasn't escaped is used as it is (a backslash in its css stays)", w.disk["/w/base-resume.html"], PAGE);
  const css = PAGE.replace("margin: 0", 'content: "\\201C"'), [Q, x] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: css}]}); await Q.resumeReady({path: "/w/cv.pdf"}); is("1. same with a real backslash in it", x.disk["/w/base-resume.html"], css); }
for (const bad of ["Sorry, I could not read that file.", "<p>no page here</p>", ""]){
  const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: bad}]}); w.disk["/w/base-resume.html"] = "MINE"; const ok = await P.resumeReady({path: "/w/cv.pdf"});
  is("1. not a whole page: not used, nothing here is overwritten: " + JSON.stringify(bad.slice(0, 16)), [ok, w.disk["/w/base-resume.html"] === "MINE" || w.disk["/w/base-resume.html"] === undefined, w.store.resumeMode], [false, true, undefined]); }
{ const [P, w] = mk(APP(), {drive: [{id: "9", title: "base-resume__aaaa.html", body: PAGE}], driveDown: true}); w.store.applyAsked = "1";
  is("6. Drive's copy can't be read: go on as if there was none, and make one", [await P.resumeReady({path: "/w/cv.pdf"}), await (async () => { await P.checkChromeHere(); await tick(); return w.claudeCalls; })()], [false, 1]); }
{ const [P, w] = mk(null, {drive: [{id: "9", title: "base-resume__aaaa.html", body: PAGE}]}); w.mcp.callTool = async () => { throw new Error("down"); }; let threw = false; try { await P.resumeReady({path: "/w/cv.pdf"}); } catch { threw = true; }
  is("6. today's page: as it was (the error goes up)", threw, true); }

// 2. another CV chosen while a copy is made
{ const [P, w] = mk(APP(), {made: "<html><body><p>Sam</p></body></html>"}); w.store.applyAsked = "1"; let go; w.hold = new Promise(r => { go = r; });
  const first = P.makeResume(); await tick(); P.makeResume(); await tick(); is("2. never two makers at once", w.claudeCalls, 1);
  w.store.cvSha = "bbbb"; w.made = "<html><body><p>Bob</p></body></html>"; w.hold = null; go(); await first; await tick(); await tick();
  const note = JSON.parse(w.disk["/w/base-resume.json"]);
  is("2. when the run ends for another CV, its copy is thrown away and made again for the new one", [w.claudeCalls, note.cv, /Bob/.test(w.disk["/w/base-resume.html"]), w.store.resumeFor], [2, "bbbb", true, "bbbb"]);
  const done = JSON.stringify(P.chromeHere); is("2. and it ends up asking for that copy to be checked", /"made":true/.test(done), true); }
{ const [P, w] = mk(APP(), {made: "<html><body><p>Sam</p></body></html>"}); w.store.applyAsked = "1"; await P.makeResume(); await tick();
  w.disk["/w/base-resume.html"] = "<html><body><p>Someone else</p></body></html>"; await P.approveResume(); await tick();
  is("2. Looks right on a copy that isn't the one that was made: it says so and makes it again, nothing approved", [w.claudeCalls, w.store.resumeMode, /Sam/.test(w.disk["/w/base-resume.html"])], [2, undefined, true]);
  w.store.cvSha = "cccc"; await P.approveResume(); await tick(); is("2. Looks right for another CV than the copy: made again", [w.claudeCalls, w.store.resumeMode], [3, undefined]); }
{ const [P, w] = mk(APP(), {made: "<html><body><p>Sam</p></body></html>"}); w.store.applyAsked = "1"; await P.makeResume(); await tick(); await P.approveResume();
  is("2. Looks right on the copy that was made: approved", [w.claudeCalls, w.store.resumeMode], [1, "aaaa:tailor"]); }

// 3. not signed in: the press waits for Check again
{ const src = fillSource(PAGE_APP); is("3. a fill that finds Chrome isn't connected keeps the press for the jobs that didn't start", /String\(e && e\.message\) === "NOLINK"\)\{[^}]*pressSet\(id, left\.map\(it => it\.n\)\)/.test(src.replace(/\n\s*/g, " ")) && /const left = jobs\.filter\(it => !final\.has\(it\.n\)\)/.test(src), true);
  const [P, w] = mk(APP()), v = view(); P.pressSet = null; w.store.applyAsked = "1"; w.store.resumeMode = "aaaa:asis";
  w.store.applyPress = JSON.stringify({id: "k", list: LIST, nums: [3, 4], t: Date.now(), fired: 0}); P.chromeHere = {err: "nolink"}; P.lastView = v; await P.goApply();
  is("3. while it isn't connected nothing starts again", w.fills.length, 0); P.chromeHere = "ok"; await P.goApply(); is("3. after Check again it goes on, once, for those jobs", w.fills, [{list: LIST, jobs: [3, 4]}]); await P.goApply(); is("3. no loop", w.fills.length, 1); }

// 5. a newer list while a press waits
{ const [P, w] = mk(APP()); w.store.applyPress = JSON.stringify({id: "k", list: LIST, nums: [1, 2], t: Date.now(), fired: 0});
  is("5. the list of a waiting press stays open, so it stays on screen", [[...P.openJobs(LIST)], [...P.openJobs("L2")]], [[1, 2], []]);
  w.store["removed:" + LIST] = "[2]"; is("5. not a job taken off the list", [...P.openJobs(LIST)], [1]);
  w.store.applyPress = JSON.stringify({id: "k", list: LIST, nums: [1, 2], t: Date.now() - 25 * 36e5, fired: 0}); delete w.store["removed:" + LIST];
  const [Q] = mk(APP(), {store: w.store}); is("5. a press older than a day holds nothing", [...Q.openJobs(LIST)], []);
  const [R, x] = mk(null); x.store.applyPress = JSON.stringify({id: "k", list: LIST, nums: [1], t: Date.now(), fired: 0}); is("5. today's page: as it was", [...R.openJobs(LIST)], []); }

// 6. Apply does something at once, and answers aren't refused
{ const [P, w] = mk(APP(), {chromeOn: false}); let open; w.slow = new Promise(r => { open = r; }); const v = view(); w.store.resumeMode = "aaaa:asis";
  const gate = P.applyGate(v, v.items, true); await tick();
  is("6. slow check: the card says Checking… at once", [/Before the first form/.test(w.boxes.access.html), /Checking…/.test(w.boxes.access.html), w.boxes.access.hidden], [true, true, false]);
  open(); await gate; is("6. then it shows what is missing", /Claude&#39;s Chrome extension <span class="sm">\(now\)|\(now\)/.test(w.boxes.access.html) && !/Checking…/.test(w.boxes.access.html), true); }
{ const [P, w] = mk(APP()); let open; w.slow = new Promise(r => { open = r; }); const v = view(); w.store.resumeMode = "aaaa:asis";
  const press = P.applyGate(v, v.items, true); await tick(); const answer = P.applyGate(v, [v.items[0]], false); await tick(); w.slow = null; open();
  is("6. an answer given while a check runs waits for it, it isn't refused", [await press, await answer], [true, true]); }

// 7. a list that can't be read for a moment
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok";
  P.lastView = {listId: LIST, ok: false, items: []}; is("7. list not read: nothing starts", await P.goApply(), false); is("7. and the press is not used up", P.pressGet() !== null, true);
  P.lastView = {...v, ok: true, items: []}; await P.goApply(); is("7. an empty list is not a reading either", P.pressGet() !== null, true);
  P.lastView = v; await P.goApply(); is("7. when the list is there it goes on", w.fills, [{list: LIST, jobs: [1, 2, 3, 4]}]); }

// 9. a copy today's Workamigo left, and no Chrome
{ const [P, w] = mk(APP()); w.store.applyAsked = "1"; w.disk["/w/base-resume.html"] = HTML; w.disk["/w/base-resume.pdf"] = "PDF";
  is("9. a copy with no note and none in Drive isn't deleted or made again: it's shown for approval", [await P.resumeReady({path: "/w/cv.pdf"}), w.disk["/w/base-resume.html"], w.claudeCalls], [false, HTML, 0]);
  await P.checkChromeHere(); await tick(); P.renderAccess(); is("9. it asks 'Is this your resume?'", [/Is this your resume\?/.test(w.boxes.access.html), /data-wiz="resumeok"/.test(w.boxes.access.html), w.claudeCalls], [true, true, 0]);
  await P.approveResume(); is("9. Yes, it is: approved and noted", [w.store.resumeMode, JSON.parse(w.disk["/w/base-resume.json"]).ok, w.claudeCalls], ["aaaa:tailor", true, 0]); }
{ const [P, w] = mk(APP()); w.disk["/w/base-resume.html"] = HTML; w.disk["/w/base-resume.json"] = JSON.stringify({v: 1, cv: "other", html: "0", ok: true}); await P.resumeReady({path: "/w/cv.pdf"});
  is("9. a copy known to be of another CV is not shown as this one's", await P.resumeMade(), false); }
{ const [P, w] = mk(APP(), {chromeOn: false}); w.store.applyAsked = "1"; await P.makeResume();
  is("9. no Chrome: Claude isn't started, and it says that Chrome is needed", [w.claudeCalls, P.resumeMaking], [0, "Google Chrome isn't installed yet. Install it, then press Try again."]);
  const [Q, x] = mk(APP(), {nopdf: true}); x.store.applyAsked = "1"; await Q.makeResume(); is("9. Chrome that can't print isn't blamed on Claude Code", /Chrome/.test(Q.resumeMaking) && !/Claude Code/.test(Q.resumeMaking), true);
  const [R, y] = mk(null, {chromeOn: false}); R.chromeHere = null; await R.makeResume(); is("9. today's page: as it was (Claude starts)", y.claudeCalls, 1); }

// 10. a normal press, and the recheck of closed jobs
{ const [P, w] = mk(APP(), {chromeOn: false}), v = view(); await P.applyGate(v, v.items, true); w.chromeOn = true; w.store.resumeMode = "aaaa:asis"; P.chromeHere = null;
  is("10. a normal press that passes uses up the jobs of the kept one", [await P.applyGate(v, [v.items[0], v.items[1]], true), P.pressGet().nums], [true, [3, 4]]);
  is("10. all its jobs: the kept press is used up", [await P.applyGate(v, v.items, true), P.pressGet()], [true, null]);
  const [Q, x] = mk(APP(), {chromeOn: false}); await Q.applyGate(v, v.items, true); Q.chromeHere = "ok"; Q.lastView = v; is("10. a press of another list leaves the kept one alone", [(await Q.applyGate({listId: "L9"}, [{n: 1}], true), Q.pressGet().nums)], [[1, 2, 3, 4]]); }
{ const [P, w] = mk(APP(), {chromeOn: false, closed: [2]}), v = view(); await P.applyGate(v, v.items, true); P.chromeHere = "ok"; P.lastView = v; await P.goApply();
  is("10. the kept press looks again at closed jobs first, as a press does, and leaves them out", [w.rechecked, w.fills], [[[1, 2, 3, 4]], [{list: LIST, jobs: [1, 3, 4]}]]); }

process.exit(bad ? 1 : 0);
