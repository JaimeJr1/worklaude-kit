// Checks the open list and the status line: which jobs hold a list on screen, that the routine is never switched off
// in Claude any more (and one an older version switched off is switched back on), that "Show the new list now" waits
// for Claude and says so, and what the one status line says in each situation.
// The pieces are cut out of workamigo.html, so this checks the code people actually get. Everything around them is a
// small stand-in: storage in memory, made-up result files, and a Claude that only records what it was asked.
//   node tests/status-check.mjs     run the checks (exit code 1 if one fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPage, piece as pieceOf } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = readPage();
const piece = start => pieceOf(page, start);


const results = [];
async function check(name, fn){
  let st = "PASS", detail = "";
  try { detail = (await fn()) || ""; } catch (e){ st = "FAIL"; detail = String(e && e.message || e).slice(0, 300); }
  results.push(st);
  console.log(`${st.padEnd(4)} ${name}${detail ? ": " + detail : ""}`);
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

const PIECES = ["const DONE_STATUS = ", "function numsIn(kind, id){", "const saveNums = ", "function fillState(id){", "const doneFor = ",
  "const stoppedRun = ", "const resultsOf = ", "const HOLD_FOR = ", "function openJobs(id, items){", "function openList(key){", "const pausedHere = ", "let pauseBusy = ", "async function syncPause(){",
  "const skipWait = ", "function busyOn(id){", "function skipOpen(key){", "function skipDue(){", "function openNoteHtml(x){",
  "const calmStatus = ", "const needsYou = ", "const attachOf = ", "const fileDone = ", "const fileWait = ", "const FAIL_AGE = ", "const failOk = ", "const failedNow = ", "const questionsOf = ", "function needsModel(lists){", "function needsLine(m){", "const needsTitle = ", "function needCardHtml(m){",
  "let lastStatus = ", "const plural = ", "const listed = ", "function waitingOn(today){", "function statusOf(today, coming, mine = 0){", "function statusHtml(st, here){",
  "function runLock(r, now = Date.now()){", "const lockNote = "];
const LOGIC = ["const HOST = null; let fillPhase = '', access = 'granted', ccHere = 'ok', lastView = null; const APP_NAME = 'Workamigo';", ...PIECES.map(piece),
  "return {calmStatus, needsModel, needsLine, needsTitle, needCardHtml, openJobs, openList, syncPause, skipOpen, skipDue, openNoteHtml, statusOf, statusHtml, runLock, lockNote, skipWait, set: o => { if ('fillPhase' in o) fillPhase = o.fillPhase; if ('access' in o) access = o.access; if ('ccHere' in o) ccHere = o.ccHere; if ('lastView' in o) lastView = o.lastView; }};"].join("\n");

const R = {key: "job-shortlist", name: "Daily job shortlist", action: "fill"}, NEWS = {key: "news", name: "Morning news"};
const DAY = 864e5, t0 = Date.now();
const file = (id, ago) => ({id, title: R.key, createdTime: new Date(t0 - ago).toISOString()});
const jobs = (n, st = {}) => Array.from({length: n}, (_, i) => ({n: i + 1, company: "Company " + (i + 1), status: st[i + 1] || "new"}));
// One computer: lists is newest first, each {id, items, sid}. fill: what Apply noted, by list id.
function world({lists = [{id: "f1", items: jobs(6)}], fill = {}, applied = {}, removed = {}, marks = {}, fail = false} = {}){
  const store = new Map(), filling = new Map(), upNext = [], calls = [], draws = {n: 0}, applying = new Map(), prechecking = new Set();
  const lsGet = k => store.has(k) ? store.get(k) : null;
  const lsSet = (k, v) => { v === null ? store.delete(k) : store.set(k, String(v)); };
  for (const [id, st] of Object.entries(fill)) store.set("fill:" + id, JSON.stringify(st));
  for (const [id, a] of Object.entries(applied)) store.set("applied:" + id, JSON.stringify(a));
  for (const [id, a] of Object.entries(removed)) store.set("removed:" + id, JSON.stringify(a));
  for (const [k, v] of Object.entries(marks)) store.set("paused:" + k, v);
  const files = lists.map((l, i) => file(l.id, i * DAY)), entries = new Map(lists.map(l => [l.id, {status: "worked", items: l.items, sid: l.sid || "", ...(l.blocked ? {status: "nothing_new", blocked: true} : {})}]));
  const runSidOf = e => e.sid || "";
  const stand = {
    lsGet, lsSet, filling, upNext, applying, prechecking, files, entries, keyOf: t => t, runSidOf, latestFor: key => files.find(f => f.title === key) || null,
    jobsFor: (key, f, e) => e.status === "worked" ? e.items.map(it => ({...it})) : [],
    inLog: () => false, routines: [R, NEWS], isShortlist: r => !!r && r.action === "fill", canChat: () => true, findClaude: async () => "claude",
    remoteTrigger: async (bin, req) => { calls.push(req); if (fail) throw new Error("no answer"); return {}; },
    render: () => { draws.n++; }, esc: s => String(s).replace(/[&<>"]/g, c => "&#" + c.charCodeAt(0) + ";"), fmtWhen: t => "at " + t, fmtTime: t => "at " + t,
    viewOf: x => ({r: x.r, listId: x.id || "", sid: "", items: x.items || []}), answerSent: () => false, jobGone: () => false, logoHtml: c => `<span class="logo">${String(c).replace(/[<>]/g, "")[0]}</span>`, clip: (t, n) => String(t || "").slice(0, n),
    planOf: v => ({go: v.items.filter(it => it.status === "new" && !new Set(JSON.parse(lsGet("applied:" + v.listId) || "[]")).has(it.n)), swap: []}),
    RUN_GAP: 30*6e4, fileTime: f => Date.parse(f.createdTime),
  };
  const P = new Function(...Object.keys(stand), LOGIC)(...Object.values(stand));
  return {P, store, lsGet, lsSet, filling, upNext, applying, prechecking, calls, draws, files, entries};
}
const review = (ago = 1000) => ({status: "review", at: t0 - ago});
const row = (items, more = {}) => ({r: R, id: "f1", f: {id: "f1"}, status: "worked", items, ...more});

// --- which jobs hold a list on screen --------------------------------------------------------------------------------
await check("A filled form you haven't submitted holds its list", () => {
  const w = world({fill: {f1: {2: review()}}});
  same([...w.P.openJobs("f1", jobs(6))], [2], "open jobs");
  must(w.P.openList(R.key).id === "f1", "the list is not kept");
});
await check("A job you marked applied stops holding its list (51 of 51 applied, 4 open jobs)", () => {
  const w = world({fill: {f1: {1: review(), 2: review(), 3: review(), 4: review()}}, applied: {f1: [1, 2, 3, 4, 5, 6]}});
  same([...w.P.openJobs("f1", jobs(6))], [], "open jobs");
  must(w.P.openList(R.key) === null, "the list is still held");
});
await check("A job its run reports as applied stops holding its list", () => {
  const items = jobs(6, {2: "applied", 3: "submitted"}), w = world({lists: [{id: "f1", items}], fill: {f1: {2: review(), 3: review()}}});
  must(w.P.openList(R.key) === null, "the list is still held");
});
await check("A job taken off the list, or gone from it, stops holding it", () => {
  const w = world({fill: {f1: {2: review(), 9: {status: "question", at: t0}}}, removed: {f1: [2]}});
  must(w.P.openList(R.key) === null, "the list is still held");
});
await check("A job Claude is on always holds its list, and a job untouched for 3 days doesn't", () => {
  const w = world({fill: {f1: {2: review(4 * DAY)}}});
  must(w.P.openList(R.key) === null, "a 4-day-old form holds the list");
  w.filling.set("f1", [5]);
  same([...w.P.openJobs("f1", jobs(6))], [5], "open jobs");
});
await check("The older list with open jobs stays; the newer one waits behind it", () => {
  const w = world({lists: [{id: "f2", items: jobs(3)}, {id: "f1", items: jobs(6)}], fill: {f1: {1: review(), 4: {status: "signin", at: t0}}}});
  const o = w.P.openList(R.key);
  must(o && o.id === "f1" && o.n === 2 && o.newer && o.newer.id === "f2", "got " + JSON.stringify(o && {id: o.id, n: o.n, newer: o.newer && o.newer.id}));
});

await check("A run that stopped because job sites are blocked is not a newer list, however many there are", () => {
  const stop = Array.from({length: 8}, (_, i) => ({id: "s" + i, items: [], blocked: true})), fill = {f1: {1: {status: "signin", at: t0}}};
  let o = world({lists: [...stop, {id: "f1", items: jobs(6)}], fill}).P.openList(R.key); same(o && [o.id, o.newer], ["f1", null], "only stopped runs came after it");
  o = world({lists: [stop[0], {id: "f2", items: jobs(3)}, {id: "f1", items: jobs(6)}], fill}).P.openList(R.key); same(o && [o.id, o.newer && o.newer.id], ["f1", "f2"], "a list and then a stopped run");
  o = world({lists: [{id: "f2", items: jobs(3), blocked: true}, {id: "f1", items: jobs(6)}], fill}).P.openList(R.key); same(o && o.newer && o.newer.id, "f2", "a blocked run that did bring jobs");
});

// --- the routine in Claude -------------------------------------------------------------------------------------------
await check("Nothing is switched off in Claude while a list is open", async () => {
  const w = world({fill: {f1: {2: review()}}});
  w.filling.set("f1", [3]);
  await w.P.syncPause();
  same(w.calls, [], "asked of Claude");
  must(w.lsGet("paused:" + R.key) === null, "a mark was left");
  must(!piece("async function syncPause(){").includes("enabled:false"), "the page can still switch a routine off");
});
await check("A routine an older version switched off is switched back on, open list or not", async () => {
  const w = world({fill: {f1: {2: review()}}, marks: {[R.key]: "trig_abc"}});
  await w.P.syncPause();
  same(w.calls, [{action: "update", trigger_id: "trig_abc", body: {enabled: true}}], "asked of Claude");
  must(w.lsGet("paused:" + R.key) === null, "the mark stayed");
});
await check("Without full access it waits, and a failed try keeps the mark for the next one", async () => {
  const w = world({marks: {[R.key]: "trig_abc"}});
  w.P.set({access: "prompt"}); await w.P.syncPause();
  same(w.calls, [], "asked of Claude without access");
  const f = world({marks: {[R.key]: "trig_abc"}, fail: true});
  await f.P.syncPause();
  must(f.calls.length === 1 && f.lsGet("paused:" + R.key) === "trig_abc", "the mark was dropped after a failed try");
});
await check("A leftover mark that names no routine is cleared without asking Claude", async () => {
  const w = world({marks: {[R.key]: "no"}});
  await w.P.syncPause();
  must(!w.calls.length && w.lsGet("paused:" + R.key) === null, "calls " + w.calls.length);
});

// --- Show the new list now -------------------------------------------------------------------------------------------
const two = fill => world({lists: [{id: "f2", items: jobs(3)}, {id: "f1", items: jobs(6)}], fill});
const openOf = w => { const o = w.P.openList(R.key); return o && {r: R, open: {id: o.id, n: o.n, waits: w.P.skipWait.has(o.id) ? (w.filling.get(o.id) || []).length + w.upNext.filter(q => q.id === o.id).length : 0, newer: {at: 5, jobs: 3}}}; };
await check("Pressed while nothing runs: the new list shows at once", () => {
  const w = two({f1: {1: review()}});
  must(/Show the new list now/.test(w.P.openNoteHtml(openOf(w))), "no link");
  w.P.skipOpen(R.key);
  must(w.P.openList(R.key) === null && w.draws.n === 1, "the old list is still held");
});
await check("Pressed while Claude fills a job: the list stays and the screen says why", () => {
  const w = two({f1: {1: review()}});
  w.filling.set("f1", [2, 3]);
  w.P.skipOpen(R.key);
  must(w.lsGet("openskip:f1") === null, "the press went through in the middle of a job");
  must(w.P.openList(R.key).id === "f1", "the list left the screen");
  const html = w.P.openNoteHtml(openOf(w));
  must(/Got it\. The new list opens when Claude finishes the 2 jobs it is working on\./.test(html), html);
  must(!/<button/.test(html), "a button is still shown while it waits");
  w.P.skipDue();
  must(w.P.openList(R.key).id === "f1", "it switched while Claude was still on it");
});
await check("When Claude is done the press happens, and the forms it just filled don't hold the list", () => {
  const w = two({f1: {1: review()}});
  w.filling.set("f1", [2]); w.P.skipOpen(R.key);
  w.store.set("fill:f1", JSON.stringify({1: review(), 2: {status: "review", at: Date.now()}})); w.filling.delete("f1");
  w.P.skipDue();
  must(w.P.openList(R.key) === null && !w.P.skipWait.has("f1"), "the old list is still held");
});
await check("Pressed right after Apply, while the picked jobs are checked once more: it waits too", () => {
  const w = two({f1: {1: review()}});
  w.applying.set("f1", 1); w.P.set({lastView: {listId: "f1", items: jobs(6, {1: "review"})}});
  w.P.skipOpen(R.key);
  must(w.lsGet("openskip:f1") === null && w.P.openList(R.key).id === "f1", "the list left the screen, which drops the Apply that was just pressed");
  must(/finishes the 5 jobs it is working on/.test(w.P.openNoteHtml({r: R, open: {id: "f1", n: 1, waits: w.P.runLock(R).waits, newer: {at: 5, jobs: 3}}})), "it does not say how many");
  w.P.set({lastView: {listId: "f1", items: jobs(6, {1: "review", 2: "review"})}}); w.P.skipDue(); // the check ended and the forms are not started yet
  must(w.P.openList(R.key).id === "f1", "it switched when the check ended, before the forms were filled");
  w.filling.set("f1", [3, 4, 5, 6]);
  must(w.P.runLock(R).waits === 4, "jobs being filled are counted twice");
  w.filling.delete("f1"); w.P.skipDue();
  must(w.P.openList(R.key).id === "f1", "it switched before Apply had wrapped up");
  w.applying.delete("f1"); w.P.skipDue();
  must(w.P.openList(R.key) === null, "the old list is still held");
  const send = piece("async function sendPlan(id){");
  must(send.includes("applying.set(id") && send.includes("finally") && send.includes("applying.delete(id)") && page.includes("\nasync function sendPlanNow(id){"), "Apply does not mark its list busy from the press on");
});
await check("A press that waits its turn keeps the list too", () => {
  const w = two({f1: {1: {status: "signin", at: t0}}});
  w.upNext.push({id: "f1", n: 1, kind: "signin"}); w.P.skipOpen(R.key);
  w.P.skipDue();
  must(w.P.openList(R.key).id === "f1", "it switched before the queued job ran");
  w.upNext.length = 0; w.P.skipDue();
  must(w.P.openList(R.key) === null, "the old list is still held");
});
await check("The note shows only when a newer list waits, and never says paused", () => {
  const w = world({fill: {f1: {1: review()}}}), o = w.P.openList(R.key);
  same(w.P.openNoteHtml({r: R, open: {id: o.id, n: o.n, waits: 0, newer: null}}), "", "note with no newer list");
  same(w.P.openNoteHtml({r: R}), "", "note with no open list");
  const html = w.P.openNoteHtml({r: R, open: {id: "f1", n: 4, waits: 0, newer: {at: 5, jobs: 3}}});
  must(/A newer list is waiting \(3 jobs, at 5\)\./.test(html) && /finish the 4 open jobs below/.test(html) && !/paused/i.test(html), html);
});
await check("Find more jobs is off while a list is open, with a way out", () => {
  const w = world({fill: {f1: {1: review(), 2: review()}}});
  const l = w.P.runLock(R);
  must(l && l.why === "open" && l.n === 2 && !l.newer && !l.waits, JSON.stringify(l));
  same(w.P.lockNote(l), "Finish the 2 open jobs first. A new search starts a new list.", "its line");
  w.filling.set("f1", [3]); w.P.skipOpen(R.key);
  same(w.P.lockNote(w.P.runLock(R)), "Got it. You can search again when Claude finishes the 1 job it is working on.", "its line while Claude works");
  const bar = piece("function runBarHtml(v){");
  must(bar.includes(`data-act="skipopen"`) && bar.includes("Don't wait for these jobs"), "no way out under Find more jobs");
});

// --- the status line -------------------------------------------------------------------------------------------------
const NEXT = [{r: NEWS, next: 9}, {r: R, next: 7}];
await check("Status: Claude is preparing, then filling, with what waits for you meanwhile", () => {
  const w = world(), items = jobs(6, {1: "review"}); items[1].question = "When do you graduate?";
  w.filling.set("f1", [3, 4, 5]); w.P.set({fillPhase: "prep"});
  let st = w.P.statusOf([row(items)], NEXT);
  same([st.tone, st.key], ["busy", R.key], "tone and routine");
  must(st.text.startsWith("Claude is preparing 3 applications. It fills them in Chrome next."), st.text);
  w.P.set({fillPhase: "fill"}); w.upNext.push({id: "f1", n: 2});
  st = w.P.statusOf([row(items)], NEXT);
  same(st.text, "Claude is filling 3 applications in Chrome. 1 more job next in line. Waiting for you meanwhile: 1 filled form to check and submit in Chrome and 1 question to answer.", "text");
});
await check("Status: right after Apply, while the picked jobs are checked once more", () => {
  const w = world(); w.prechecking.add("f1");
  const st = w.P.statusOf([row(jobs(6, {1: "review"}))], NEXT);
  same([st.tone, st.key, st.text], ["busy", R.key, "Checking that the jobs you picked are still open. Claude starts on them right after."], "status");
});
await check("Status: what waits for you, counted by kind", () => {
  const w = world(), items = jobs(6, {1: "review", 2: "review", 3: "signin"}); items[3].questions = [{q: "Visa?"}];
  const st = w.P.statusOf([row(items)], NEXT);
  same([st.tone, st.key, st.text], ["you", R.key, "Waiting for you: 2 filled forms to check and submit in Chrome, 1 question to answer and 1 sign-in to do."], "status");
});
await check("Status: a job that waits for its resume is not counted as a sign-in", () => {
  const w = world({fill: {f1: {1: {status: "signin", wait: "file", attach: ["resume"], rel: "packets/a", at: t0}}}}), items = jobs(6, {1: "signin", 3: "signin"});
  same(w.P.statusOf([row(items)], NEXT).text, "Waiting for you: 1 sign-in to do and 1 form needs a file from you.", "status");
  const two = world({fill: {f1: {1: {status: "signin", wait: "file", attach: ["resume"], at: t0}, 2: {status: "signin", wait: "file", attach: ["cover"], at: t0}}}});
  same(two.P.statusOf([row(jobs(6, {1: "signin", 2: "signin"}))], NEXT).text, "Waiting for you: 2 forms need a file from you.", "two");
});
await check("Status: a job you marked applied does not wait for you", () => {
  const w = world({applied: {f1: [1, 2, 3, 4, 5, 6]}}), st = w.P.statusOf([row(jobs(6, {1: "review", 2: "review"}))], NEXT);
  same([st.tone, st.text], ["idle", "Nothing is running and nothing waits for you. Next: Daily job shortlist, at 7."], "status");
});
await check("Status: a failed or missed routine, then one that is running", () => {
  const w = world({applied: {f1: [1, 2, 3, 4, 5, 6]}});
  same(w.P.statusOf([row(jobs(6)), {r: NEWS, status: "failed"}], []).text, "Morning news failed today. Open it to see what happened.", "failed");
  same(w.P.statusOf([row(jobs(6)), {r: NEWS, status: "missed"}], []).text, "Morning news hasn't reported today.", "missed");
  same(w.P.statusOf([row(jobs(6)), {r: NEWS, status: "failed", older: true}], []).tone, "idle", "an old failure");
  const st = w.P.statusOf([row(jobs(6), {status: "running"})], []);
  same([st.tone, st.text], ["busy", "Daily job shortlist is running now. Its result shows up here in 15 to 30 minutes."], "running");
});
await check("Status: jobs ready to apply to, and nothing going on", () => {
  const w = world();
  same(w.P.statusOf([row(jobs(6))], NEXT).text, "6 jobs are ready for you to apply to.", "ready");
  same(w.P.statusOf([row(jobs(1))], NEXT).text, "1 job is ready for you to apply to.", "one ready");
  same(w.P.statusOf([{r: NEWS, status: "worked"}], []).text, "Nothing is running and nothing waits for you.", "idle with no run coming");
  same(w.P.statusOf([{r: NEWS, status: "worked"}], [], 1).text, "Nothing is running. 1 thing is under Waiting on you.", "it agrees with the Waiting on you card");
});
await check("Status: a routine still switched off by an older version says so", () => {
  const w = world({applied: {f1: [1, 2, 3, 4, 5, 6]}, marks: {[R.key]: "trig_abc"}});
  same(w.P.statusOf([row(jobs(6))], NEXT).text, "Daily job shortlist is switched off in Claude. Workamigo is switching it back on.", "with access");
  w.P.set({access: "prompt"});
  same(w.P.statusOf([row(jobs(6))], NEXT).text, "Daily job shortlist is switched off in Claude. Turn on full access and Workamigo switches it back on.", "without access");
});
await check("The line opens the routine it is about, except on that routine's own screen", () => {
  const w = world(), st = {tone: "you", key: R.key, text: "Waiting for you: 1 <b>form</b>."};
  const home = w.P.statusHtml(st, ""), own = w.P.statusHtml(st, R.key);
  must(home.startsWith(`<button type="button" class="status you" data-open="job-shortlist">`) && !home.includes("<b>form"), home);
  must(own.startsWith(`<p class="status you">`) && !own.includes("data-open"), own);
  must(w.P.statusHtml({tone: "busy", key: "", text: "x"}, "").includes(`class="spin"`) && !w.P.statusHtml(st, "").includes(`class="spin"`), "the spinner is for work in progress only");
  same(w.P.statusHtml(null, ""), "", "no status");
});
await check("The page draws the line on Today and on an open routine, from one place", () => {
  must(page.includes(`<div id="status" hidden></div>`), "no place for it on Today");
  const render = piece("function render(){");
  must(render.includes("skipDue();") && render.includes(`lastStatus = lastFetch && today.length ? statusOf(today, nexts, (w => w ? w.items.length + (w.ready ? 1 : 0) : 0)(waitingItems())) : null;`) && render.includes(`setHtml($("status"), statusHtml(lastStatus, ""));`), "render does not draw it");
  must(piece("function detailHtml(x){").includes("statusHtml(jobs && (needsNow.need.length || needsNow.fail.length) ? calmStatus(lastStatus) : lastStatus, r.key)"), "an open routine does not show it");
  must(page.includes(`ev.target.closest(".row,.status")`), "pressing the line opens nothing");
  must(page.includes(`if (act === "skipopen") return skipOpen(key);`), "the link does not use skipOpen");
  must(/\n\.status\{/.test(page) && /\n\.status \.sdot\{[^}]*border-radius:50%/.test(page), "no look for it");
  must(!/\.sdot\{[^}]*border:/.test(page), "the mark is an open circle");
});
// --- what waits for you, and the card on Jobs ----------------------------------------------------------------------------
const need = (n, more) => ({n, company: "Toshiba", status: "new", ...more});
const model = (items, fill = {}, more = {}) => { const w = world({fill: {f1: fill}, ...more}); return {w, m: w.P.needsModel([row(items)])}; };
const said = ({w, m}) => [w.P.needsTitle(m), w.P.needsLine(m)];
await check("The card says what each kind of status waits for, and names the job", () => {
  same(said(model([need(1, {status: "review"})])), ["1 job needs you", "Toshiba: the form is filled in. Check it and press Submit"], "review");
  same(said(model([need(1, {status: "signin"})], {1: {status: "signin", wait: "", at: t0}})), ["1 job needs you", "Toshiba: sign in on its site"], "sign-in");
  same(said(model([need(1, {status: "signin"})], {1: {status: "signin", wait: "check", at: t0}})), ["1 job needs you", "Toshiba: stopped at a bot check"], "bot check");
  same(said(model([need(1, {status: "signin"})], {1: {status: "signin", wait: "failed", at: t0}})), ["1 job needs you", "Toshiba: stopped. Open it and press Try again"], "stopped");
  same(said(model([need(1, {questions: [1, 2, 3, 4].map(i => ({q: "Q" + i}))})])), ["1 job needs you", "Toshiba: 4 questions to answer"], "four questions");
  same(said(model([need(1, {questions: [1, 2, 3].map(i => ({q: `Reference #${i} for Toshiba: name, phone and email?`})).concat({q: "Do you agree to a background check? (Yes/No)"})})])), ["1 job needs you", "Toshiba: 2 questions to answer"], "three references are one question, as in the box");
  same(said(model([need(1, {question: "Your phone number"})])), ["1 job needs you", "Toshiba: 1 question to answer"], "one question");
});
await check("Several jobs: a count of each kind, in the order forms, questions, sign-ins", () => {
  const items = [need(1, {status: "review"}), need(2, {status: "review"}), need(3, {question: "Phone"}), need(4, {status: "signin"}), need(5)];
  same(said(model(items, {4: {status: "signin", wait: "check", at: t0}})), ["4 jobs need you", "2 forms to check and submit, 1 question to answer, 1 bot check to do yourself"], "four jobs");
  same(said(model(items.slice(0, 3)))[0], "3 jobs need you", "title");
  const one = model([need(1, {status: "review"}), need(2, {status: "review"})]);
  same(said(one), ["2 jobs need you", "2 forms to check and submit"], "two forms");
  must(one.w.P.needCardHtml(one.m).includes(">See them<") && model([need(1, {status: "review"})]).w.P.needCardHtml(model([need(1, {status: "review"})]).m).includes(">See it<"), "the button says See it for one and See them for several");
});
await check("A job Claude is on, one marked applied and one not for me wait for nothing; another job being filled doesn't hide the card", () => {
  const items = [need(1, {status: "review"}), need(2, {status: "review"}), need(3, {status: "review"}), need(4)], w = world({applied: {f1: [2]}});
  w.lsSet("nope:f1", "[3]"); w.filling.set("f1", [4]);
  same(w.P.needsModel([row(items)]).need.map(x => x.n), [1], "who waits");
});
await check("A failed job within 3 days that isn't dismissed gets its own line: See why and OK", () => {
  const items = [need(1, {failed: t0 - 1000}), need(2, {failed: t0 - 4 * DAY}), need(3, {failed: t0 - 5000}), need(4, {failed: 0})], w = world();
  w.lsSet("failok:f1", JSON.stringify({3: t0 - 5000}));
  const m = w.P.needsModel([row(items)]);
  same(m.fail.map(x => x.n), [1], "which failed jobs show");
  const html = w.P.needCardHtml(m);
  must(html.includes("Claude couldn&#39;t finish Toshiba") || html.includes("Claude couldn't finish Toshiba"), "its words: " + html);
  must(html.includes(">See why<") && html.includes(">OK<") && html.includes(`data-act="seewhy"`) && html.includes(`data-act="failok"`) && !html.includes(">See it<"), "buttons: " + html);
  same(w.P.needsTitle(m), "", "a failed job alone is not a job that needs you");
  const dismissedAgain = items[0]; w.lsSet("failok:f1", JSON.stringify({1: dismissedAgain.failed, 3: t0 - 5000}));
  same(w.P.needsModel([row(items)]).fail.length, 0, "dismissed");
  dismissedAgain.failed = t0 - 500; same(w.P.needsModel([row(items)]).fail.map(x => x.n), [1], "a newer failure of the same job shows again");
});
await check("A needs card and a failed line together; nothing at all draws nothing", () => {
  const {w, m} = model([need(1, {status: "review"}), need(2, {failed: t0 - 100})]);
  const html = w.P.needCardHtml(m);
  must(html.includes(">See it<") && html.includes(">See why<"), html);
  same(w.P.needCardHtml(w.P.needsModel([row([need(1)])])), "", "an empty card");
});
await check("A company's name is text, never markup, in the card", () => {
  const bad = `<img src=x onerror="window.__hacked=1">`, {w, m} = model([need(1, {status: "review", company: bad}), need(2, {company: bad, failed: t0 - 1})]);
  const html = w.P.needCardHtml(m);
  must(!html.includes("<img") && html.includes("&#60;img"), "the card holds markup: " + html);
});
await check("While the card shows, the busy line is the small one and no longer repeats what waits", () => {
  const w = world(), busy = {tone: "busy", key: "", text: "Claude is filling 2 applications in Chrome. Waiting for you meanwhile: 1 question to answer."};
  const calm = w.P.calmStatus(busy), html = w.P.statusHtml(calm, "");
  same(calm.text, "Claude is filling 2 applications in Chrome.", "the text");
  must(html.includes('class="status busy quiet"') && !html.includes("Waiting for you"), html);
  same(w.P.calmStatus({tone: "you", text: "x"}).quiet, undefined, "other lines stay as they are");
  same(w.P.calmStatus(null), null, "no line");
});
await check("No em dashes in the new text", () => {
  const src = PIECES.slice(5).filter(x => !x.includes("questionsOf")).map(piece).join("\n") + piece("function runBarHtml(v){");
  must(!/[—–]/.test(src), "a dash that is not a plain one");
});

const failed = results.filter(st => st === "FAIL").length;
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
