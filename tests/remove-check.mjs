// Checks Remove (the garbage can) in a job's details: it takes the job off its list and does nothing else, and Put back returns it.
// The pieces are cut out of workamigo.html, so this checks the code people actually get. Everything around them is a
// small stand-in: storage in memory, a render and a syncPause that count their calls, and stand-ins for the parts that
// message Claude or write files, which fail the check if anything calls them.
//   node tests/remove-check.mjs     run the checks (exit code 1 if one fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPage, piece as pieceOf } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = readPage();
const piece = start => pieceOf(page, start);


const results = [];
function check(name, fn){
  let st = "PASS", detail = "";
  try { detail = fn() || ""; } catch (e){ st = "FAIL"; detail = String(e && e.message || e).slice(0, 300); }
  results.push(st);
  console.log(`${st.padEnd(4)} ${name}${detail ? ": " + detail : ""}`);
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

// --- the page's code for pressing the button, with stand-ins around it -----------------------------------------------
const NO_CALL = ["sendToRun", "logDislikes", "addDislikes", "sendLogEdit", "logApp", "fixForm", "toggleNope", "sendPlan", "fillHere"]; // none of these may run
const LOGIC = [
  "let lastView = null;",
  piece("function numsIn(kind, id){"), piece("const saveNums = "), piece("function fillState(id){"), piece("function swapWait(id){"),
  piece("function keptItems(id, items){"), piece("function removeJob(id, n){"), piece("function putBack(id){"),
  "return {numsIn, saveNums, fillState, swapWait, keptItems, removeJob, putBack, setView: v => { lastView = v; }};",
].join("\n");
const LIST = "list-1";
const jobs = () => [1, 2, 3, 4, 5].map(n => ({n, company: "Company " + n, role: "Intern", url: "https://jobs.example/" + n, key: "https://jobs.example/" + n, status: "new"}));
// One screen: its storage, the list it shows, and what was called. open: false leaves no routine screen drawn.
function world({open = true, fill = null, wait = null, line = []} = {}){
  const store = new Map(), raw = jobs(), calls = {render: 0, syncPause: 0, released: [], bad: []};
  const lsGet = k => store.has(k) ? store.get(k) : null;
  const lsSet = (k, v) => { v === null ? store.delete(k) : store.set(k, String(v)); };
  if (fill) store.set("fill:" + LIST, JSON.stringify(fill));
  if (wait) store.set("swapwait:" + LIST, JSON.stringify(wait));
  let P = null;
  const draw = () => { if (open) P.setView({listId: LIST, items: P.keptItems(LIST, raw)}); }; // what the page's render does for the routine on screen
  const names = ["lsGet", "lsSet", "render", "syncPause", "releaseClaim", "upNext", ...NO_CALL];
  P = new Function(...names, LOGIC)(lsGet, lsSet, () => { calls.render++; draw(); }, () => { calls.syncPause++; }, it => { calls.released.push(it.n); }, line,
    ...NO_CALL.map(name => () => { calls.bad.push(name); }));
  draw();
  const shown = () => P.keptItems(LIST, raw).map(it => it.n);
  return {P, store, raw, calls, line, shown, json: k => JSON.parse(lsGet(k) || "null")};
}

check("Removing a job puts it in the removed set and the list leaves it out", () => {
  const w = world();
  w.P.removeJob(LIST, 2);
  same([...w.P.numsIn("removed", LIST)], [2], "removed set");
  same(w.shown(), [1, 3, 4, 5], "jobs left on the list");
  w.P.removeJob(LIST, 5);
  same(w.shown(), [1, 3, 4], "jobs left after a second one");
  same([w.calls.render, w.calls.syncPause], [2, 2], "render and syncPause calls");
  return "2 and 5 off, 1 3 4 stay";
});
check("A list nothing was removed from is passed through as it is", () => {
  const w = world();
  must(w.P.keptItems(LIST, w.raw) === w.raw, "keptItems made a new list although nothing is removed");
  must(w.P.keptItems("another-list", w.raw).length === 5, "another list's jobs were left out");
});
check("Removing is kept per list: the same number on another list stays", () => {
  const w = world();
  w.P.removeJob(LIST, 2);
  same(w.P.keptItems("another-list", w.raw).map(it => it.n), [1, 2, 3, 4, 5], "the other list");
});
for (const status of ["question", "signin"]){
  check(`A job waiting for you (${status}) lets go of its list and its claim`, () => {
    const w = world({fill: {2: {status, at: Date.now(), rel: "packets/x"}, 3: {status: "review", at: Date.now()}}});
    w.P.removeJob(LIST, 2);
    const st = w.json("fill:" + LIST);
    must(!("2" in st), "its fill entry is still there");
    must(st["3"] && st["3"].status === "review", "another job's fill entry changed");
    same(w.calls.released, [2], "claims released");
    return "entry deleted, claim released";
  });
}
for (const status of ["skipped", "review", "submitted", "failed"]){
  check(`A job whose fill state is ${status} keeps it`, () => {
    const fill = {2: {status, at: 5, note: "kept"}};
    const w = world({fill});
    w.P.removeJob(LIST, 2);
    same(w.json("fill:" + LIST), fill, "fill state");
    same(w.calls.released, [], "claims released");
    same(w.shown(), [1, 3, 4, 5], "jobs left on the list");
  });
}
check("A job with no fill state: nothing is written for it and no claim is touched", () => {
  const w = world();
  w.P.removeJob(LIST, 2);
  must(!w.store.has("fill:" + LIST), "a fill state was written");
  same(w.calls.released, [], "claims released");
});
check("A job lined up behind I signed in leaves the line", () => {
  const line = [{id: LIST, n: 2}, {id: LIST, n: 4}, {id: "another-list", n: 2}];
  const w = world({fill: {2: {status: "signin", at: Date.now()}, 4: {status: "signin", at: Date.now()}}, line});
  w.P.removeJob(LIST, 2);
  same(line, [{id: LIST, n: 4}, {id: "another-list", n: 2}], "the line");
});
check("While new jobs are being found: removing a job that was already there leaves the count", () => {
  const known = jobs().slice(0, 3).map(it => it.key), wait = {t: 1000, k: 2, known};
  const w = world({wait});
  w.P.removeJob(LIST, 2);
  same(w.json("swapwait:" + LIST), wait, "what is waited for");
});
check("While new jobs are being found: removing one that just came in lowers the count by one", () => {
  const known = jobs().slice(0, 3).map(it => it.key); // 4 and 5 are new ones that came in; a third is still being found
  const w = world({wait: {t: 1000, k: 3, known}});
  const left = () => { const x = w.P.swapWait(LIST); return Math.max(0, x.k - w.P.keptItems(LIST, w.raw).filter(it => !x.known.includes(it.key)).length); }; // as jobsHtml counts its "Finding a new job…" rows
  same(left(), 1, "Finding a new job rows at the start");
  w.P.removeJob(LIST, 4);
  const got = w.json("swapwait:" + LIST);
  same([got.t, got.k], [1000, 2], "time asked and count");
  same(left(), 1, "Finding a new job rows after removing one that came in");
  w.P.putBack(LIST);
  same(left(), 1, "Finding a new job rows after Put back");
  w.P.removeJob(LIST, 4); // removed, put back, removed again: counted once
  same(w.json("swapwait:" + LIST).k, 2, "count after the same job is removed again");
  same(left(), 1, "Finding a new job rows after it is removed again");
  return "3, then 2, and 1 row stays";
});
check("The count of new jobs being found never goes below 0", () => {
  const w = world({wait: {t: 1000, k: 0, known: jobs().slice(0, 3).map(it => it.key)}}); // more came in than were asked for
  w.P.removeJob(LIST, 4);
  same(w.json("swapwait:" + LIST).k, 0, "count");
});
check("No new jobs being found: nothing is written about a wait", () => {
  const w = world();
  w.P.removeJob(LIST, 4);
  must(!w.store.has("swapwait:" + LIST), "a wait was written");
});
check("Put back returns every removed job", () => {
  const w = world();
  w.P.removeJob(LIST, 1); w.P.removeJob(LIST, 3);
  const before = {...w.calls};
  w.P.putBack(LIST);
  same([...w.P.numsIn("removed", LIST)], [], "removed set");
  same(w.shown(), [1, 2, 3, 4, 5], "jobs on the list");
  same([w.calls.render - before.render, w.calls.syncPause - before.syncPause], [1, 1], "render and syncPause calls");
  return "5 jobs again";
});
check("Put back: a job removed before new jobs were asked for does not count as one of the new ones", () => {
  const w = world();
  w.P.removeJob(LIST, 2);
  const known = w.P.keptItems(LIST, w.raw).slice(0, 3).map(it => it.key); // 1, 3, 4 were on screen when asked; 5 came in since
  w.store.set("swapwait:" + LIST, JSON.stringify({t: 1000, k: 2, known}));
  w.P.putBack(LIST);
  const got = w.json("swapwait:" + LIST);
  must(got.known.includes(w.raw[1].key), "job 2 would be tagged New");
  must(!got.known.includes(w.raw[4].key), "job 5 lost its New tag");
  same([got.t, got.k], [1000, 2], "time asked and count");
});
check("With no routine screen drawn, removing still works and nothing breaks", () => {
  const w = world({open: false, fill: {2: {status: "question", at: Date.now()}}, wait: {t: 1000, k: 1, known: []}});
  w.P.removeJob(LIST, 2);
  same([...w.P.numsIn("removed", LIST)], [2], "removed set");
  must(!("2" in w.json("fill:" + LIST)), "its fill entry is still there");
  same(w.calls.released, [], "claims released");
  same(w.json("swapwait:" + LIST).k, 1, "count");
  w.P.putBack(LIST);
  same([...w.P.numsIn("removed", LIST)], [], "removed set after Put back");
});
check("Nothing is sent to Claude, no file is written, the thumbs down is left alone", () => {
  const w = world({fill: {2: {status: "question", at: Date.now()}, 3: {status: "skipped", at: 5}}, wait: {t: 1000, k: 1, known: []}});
  w.store.set("nope:" + LIST, "[3]"); w.store.set("nopetold:" + LIST, "[3]"); w.store.set("applied:" + LIST, "[1]"); w.store.set("untick:" + LIST, "[4]");
  for (const n of [1, 2, 3, 4, 5]) w.P.removeJob(LIST, n);
  w.P.putBack(LIST);
  same(w.calls.bad, [], "calls that must not happen");
  same([w.store.get("nope:" + LIST), w.store.get("nopetold:" + LIST), w.store.get("applied:" + LIST), w.store.get("untick:" + LIST)], ["[3]", "[3]", "[1]", "[4]"], "thumbs down, applied and unticked sets");
  same([...w.store.keys()].sort(), ["applied", "fill", "nope", "nopetold", "removed", "swapwait", "untick"].map(k => k + ":" + LIST), "what is in storage");
  const src = piece("function removeJob(id, n){") + piece("function putBack(id){") + piece("function keptItems(id, items){");
  const named = [...NO_CALL, "desk.", "mcp", "fetch(", "\"nope\"", "\"applied\""].filter(x => src.includes(x));
  same(named, [], "names in the code that should not be there");
});

// --- the page's code that draws the list, with stand-ins around it ---------------------------------------------------
const DRAW = [
  'let fillPhase = "", sel = null, jobPaneHtml = "";',
  piece("const esc = "), piece("const THUMB_DOWN = "), piece("const BIN_ICON = "), piece("const FILE_ICON = "), piece("const DONE_STATUS = "), piece("const doneFor = "), piece("const normQ = "), piece("function inLog(it){"), piece("const tickable = "),
  piece("function numsIn(kind, id){"), piece("function fillState(id){"), piece("function swapWait(id){"), piece("function keptItems(id, items){"),
  piece("function planOf(v){"), piece("function viewOf(x){"), piece("const needsYou = "), piece("const attachOf = "), piece("const fileDone = "), piece("const fileWait = "), piece("const FAIL_AGE = "), piece("const failOk = "), piece("const failedNow = "), piece("const selected = "),
  "const factsOf = () => ({});", piece("function daysAgo(d){"), piece("function noteBits(it, fx){"), piece("const sideBit = "),
  piece("function fileAsk("), piece("function drawRow(...a){"), piece("function jobRow(v, it, done, no, asked, w){"), piece("function drawPane(...a){"), piece("function jobPane(v, it, done, no, asked){"), piece("function openJob(rows){"), piece("function jobsHtml(v){"),
  "return {jobRow, jobPane, jobsHtml, viewOf, BIN_ICON, THUMB_DOWN, pane: (v, n) => jobPane(v, v.items.find(it => it.n === n), doneFor(v.listId, v.items), numsIn('nope', v.listId), askedFor(v.listId, v.sid, v.r)), beside: () => jobPaneHtml};",
].join("\n");
function screen({removed = [], applied = [], asked = [], nope = [], fill = null, apps = null} = {}){
  const store = new Map([["removed:" + LIST, JSON.stringify(removed)], ["applied:" + LIST, JSON.stringify(applied)], ["nope:" + LIST, JSON.stringify(nope)]]);
  if (fill) store.set("fill:" + LIST, JSON.stringify(fill));
  const raw = jobs(), no = () => false, none = () => null, text = () => "";
  const env = {apps,
    lsGet: k => store.has(k) ? store.get(k) : null, filling: new Map(), PHASE_TAG: {}, upNext: [], linedUp: () => false, heard: () => false, answerSent: () => false, pendingDocs: new Map(), drafts: new Map(), askNote: new Map(), sending: new Set(), linkBusy: new Set(),
    otherClaim: none, claimWhy: text, claimTag: text, jobGone: no, uncheckedHere: no, goneHere: no, signinSite: text, savedAnswer: none, unread: no, isFolded: no, foldBtn: text, queueLinks: () => {}, wide: () => true, logoHtml: text, linksMap: () => ({}), cvName: text,
    fillsHere: () => true, isShortlist: () => true, canChat: () => true, inSignin: it => it.status === "signin", askedFor: () => new Set(asked),
    runUrlOf: none, RUN_RE: /^$/, fileTime: () => 0, fmtWhen: text, fmtTime: text, jobsFor: () => raw,
    withFill: (id, items) => { const st = JSON.parse(store.get("fill:" + id) || "{}"); for (const it of items) if (st[it.n]) it.status = st[it.n].status; return items; },
  };
  const D = new Function(...Object.keys(env), DRAW)(...Object.values(env));
  const v = D.viewOf({r: {key: "job-shortlist", name: "Job shortlist", action: "fill"}, f: {id: LIST, createdTime: "2026-01-01T09:00:00Z"}, e: {headline: "5 jobs"}, status: "worked"});
  return {D, v, raw, html: () => D.jobsHtml(v), pane: n => D.pane(v, n)};
}
const count = (html, text) => html.split(text).length - 1;

check("The list on screen leaves removed jobs out and says how many", () => {
  const s = screen({removed: [2, 5]});
  same(s.v.items.map(it => it.n), [1, 3, 4], "jobs in the view");
  same(s.v.removed, 2, "removed count");
  same(screen().v.removed, 0, "removed count on a list nothing was removed from");
});
check("A job already in your application log is under Applied, not one to pick", () => {
  const row = (n, bucket, more = {}) => ({company: "Company " + n, role: "Intern", job_url: "https://jobs.example/" + n, application_url: "", bucket, ...more});
  const s = screen({apps: {rows: [row(2, "waiting"), row(3, "rejected", {job_url: "", company: "COMPANY 3"}), row(4, "ready"), row(5, "waiting", {role: "Another role", job_url: ""})]}}), html = s.html(), ticks = [...html.matchAll(/data-act="tick"[^>]*data-n="(\d)"/g)].map(m => +m[1]);
  same(s.v.headline, "2 of 5 applied", "headline"); same(ticks, [1, 4, 5], "jobs that can be ticked"); must(html.includes("Applied (2)"), "the Applied part of the list");
  same(screen({apps: {missing: true}}).v.headline, "5 jobs", "no log on this computer");
});
check("Counts ignore removed jobs: x of y applied and the waiting dot", () => {
  same(screen({removed: [2, 5], applied: [1]}).v.headline, "1 of 3 applied", "headline");
  same(screen({removed: [5], applied: [1], fill: {5: {status: "submitted", at: 5}}}).v.headline, "1 of 4 applied", "headline when a removed job's form was submitted");
  must(!screen({removed: [1, 2, 3, 4], applied: [5]}).v.needsYou, "the dot shows although every job left is applied");
  must(screen({removed: [1, 2, 3], applied: [5]}).v.needsYou === true, "the dot is missing although job 4 can be applied to");
  must(!screen({removed: [4], fill: {4: {status: "signin", at: 5}}, applied: [1, 2, 3, 5]}).v.needsYou, "the dot shows for a removed job that waited for a sign-in");
  must(!screen({removed: [1, 2, 3, 4, 5]}).v.needsYou, "the dot shows on a list with every job removed");
});
check("Every job you can still thumbs-down has Remove next to it, in its details", () => {
  const s = screen({nope: [3], fill: {4: {status: "signin", at: Date.now()}}});
  for (const n of [1, 2, 3, 4, 5]){
    const html = s.pane(n), bin = `<button type="button" class="bin" data-act="binjob" data-key="${LIST}" data-n="${n}" aria-label="Remove Company ${n} from the list">${s.D.BIN_ICON}Remove</button>`, at = html.indexOf(bin);
    same([count(html, 'data-act="nope"'), count(html, 'data-act="binjob"')], [1, 1], `job ${n}: thumbs downs and garbage cans`);
    must(at > 0, `job ${n}: no Remove button`);
    must(html.slice(0, at).endsWith((n === 3 ? "Undo not for me" : "Not for me") + "</button>"), `job ${n}: Remove is not right after the thumbs down`);
  }
  must(!s.html().includes("binjob"), "the garbage can is also in the list");
});
check("On a wide window the job beside the list is one that is on it", () => {
  const s = screen({removed: [1]});
  s.html();
  must(s.D.beside().includes('data-act="binjob" data-key="list-1" data-n="2"'), "the first job left on the list is not the one beside it");
});
check("A job waiting for you is under Check and submit, not in the list of jobs to pick", () => {
  const s = screen({fill: {2: {status: "signin", at: Date.now()}, 3: {status: "review", at: Date.now()}}}), html = s.html();
  must(!html.includes("Company 2") && !html.includes("Company 3"), "a waiting job is still among the jobs to pick");
  must(html.includes("Company 1") && html.includes("Company 4"), "a job to pick is missing");
});
check("No Remove on a job that is applied, being worked on, or filled and waiting for Submit", () => {
  const s = screen({applied: [1], asked: [2], fill: {3: {status: "review", at: Date.now()}}});
  const got = n => { const html = s.pane(n); return [html.includes('data-act="nope"'), html.includes('data-act="binjob"')]; };
  same([got(1), got(2), got(3), got(4), got(5)], [[false, false], [false, false], [false, false], [true, true], [true, true]], "thumbs down and garbage can, jobs 1 to 5");
});
check("Names and list ids are escaped in the button", () => {
  const s = screen(), v = {...s.v, listId: 'a"b', items: [{n: 1, company: 'A&B "Labs" <i>', role: "Intern", key: "k1", status: "new"}]}, html = s.D.pane(v, 1);
  must(html.includes('data-act="binjob" data-key="a&quot;b" data-n="1" aria-label="Remove A&amp;B &quot;Labs&quot; &lt;i&gt; from the list"'), "not escaped: " + html.slice(html.indexOf('class="bin"'), html.indexOf('class="bin"') + 160));
  must(!/<i>/.test(html + s.D.jobsHtml(v)), "a company name is drawn as HTML");
  must(s.D.jobsHtml({...v, removed: 1}).includes('data-act="putback" data-key="a&quot;b"'), "Put back's list id is not escaped");
});
check("Under the list: how many were removed, and Put back", () => {
  const line = (k, words) => `<p class="sm center">${words} removed · <button type="button" class="textbtn" data-act="putback" data-key="${LIST}">Put back</button></p>`;
  const one = screen({removed: [2]}).html(), three = screen({removed: [1, 2, 3]}).html(), none = screen().html();
  must(one.endsWith(line(1, "1 job")), "1 removed: " + one.slice(-200));
  must(three.endsWith(line(3, "3 jobs")), "3 removed: " + three.slice(-200));
  must(!none.includes("removed") && !none.includes("putback"), "the line shows although nothing was removed");
  same(count(one, 'data-act="pickjob"'), 4, "jobs left after one is removed");
  must(!one.includes("Company 2"), "the removed job is still drawn");
  return "1 job removed · Put back";
});
check("A list emptied with the garbage can still shows Put back", () => {
  const s = screen({removed: [1, 2, 3, 4, 5]});
  same(s.html(), `<p class="sm center">5 jobs removed · <button type="button" class="textbtn" data-act="putback" data-key="${LIST}">Put back</button></p>`, "what is drawn");
  same(s.D.jobsHtml({...s.v, removed: 0}), "", "an empty list nothing was removed from");
});

// --- the page's own text ----------------------------------------------------------------------------------------------
check("The click handler knows both buttons", () => {
  const nope = '    if (act === "nope") return toggleNope(key, Number(b.dataset.n));\n';
  must(page.includes(nope + '    if (act === "binjob") return removeJob(key, Number(b.dataset.n));\n    if (act === "putback") return putBack(key);\n'), "binjob and putback are not right after the thumbs down's line");
  same([count(page, 'act === "binjob"'), count(page, 'act === "putback"'), count(page, 'act === "nope"')], [1, 1, 1], "times each is handled");
});
check("The details show Remove under the same condition as the thumbs down", () => {
  const src = piece("function jobPane(v, it, done, no, asked){").split("\n");
  const i = src.findIndex(l => l.startsWith("  const nope = "));
  must(i > 0, "no line defines nope");
  must(src[i].startsWith('  const nope = done.has(it.n) || asked.has(it.n) || it.status === "review" ? "" : `<button'), "the thumbs down's condition changed: " + src[i].slice(0, 100));
  must(src[i + 1].startsWith("  const bin = nope ? `<button type=\"button\" class=\"bin\" data-act=\"binjob\""), "bin is not defined right after nope, from nope: " + src[i + 1].slice(0, 100));
  must(/\$\{BIN_ICON\}Remove<\/button>` : "";/.test(src[i + 1]), "bin has no icon and word, or no empty case");
  same(count(src.join("\n"), "${nope}${bin}</div>"), 1, "times the two buttons are drawn");
});
check("The thumbs down is as it was", () => {
  const src = piece("function toggleNope(id, n){");
  same(src, 'function toggleNope(id, n){\n  const no = numsIn("nope", id);\n  no.has(n) ? no.delete(n) : no.add(n);\n  saveNums("nope", id, no); render();\n  const b = document.querySelector(`.nope[data-n="${n}"]`); if (b && no.has(n)) pop(b);\n}', "toggleNope");
  must(piece("function jobPane(v, it, done, no, asked){").includes('class="nope${no.has(it.n) ? " on" : ""}" data-act="nope" data-key="${esc(id)}" data-n="${it.n}" aria-pressed="${no.has(it.n)}"'), "the thumbs-down button changed");
});
check("The garbage can's icon is drawn like the thumbs down's", () => {
  const head = s => /^const \w+ = `(<svg [^>]*>)/.exec(s)[1], bin = piece("const BIN_ICON = ");
  same(head(bin), head(piece("const THUMB_DOWN = ")), "the svg's own settings");
  same(head(bin), '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">', "the svg's own settings");
  must(/^const BIN_ICON = `<svg [^>]*>(<path d="[-\d\s.,a-zA-Z]+"\/>){5}<\/svg>`;$/.test(bin), "not five plain strokes (lid, handle, body, two lines)");
});
check("The CSS covers both buttons, and the pressed look stays the thumbs down's", () => {
  must(/\n\.acts>\*[^\n{]*\{min-height:44px;/.test(page), "the buttons are smaller than 44px");
  must(page.includes(".acts svg{width:18px;height:18px;flex:none}"), "icon size");
  must(page.includes("\n.jobcard .nope.on{background:var(--tint)"), "the thumbs down has no pressed look");
  must(!page.includes(".bin.on"), "the garbage can has a pressed look");
});
check("No em dashes in the new text", () => {
  const src = [piece("function keptItems(id, items){"), piece("function removeJob(id, n){"), piece("function putBack(id){"), piece("const BIN_ICON = ")].join("\n")
    + piece("function jobPane(v, it, done, no, asked){").split("\n").find(l => l.startsWith("  const bin = ")) + piece("function jobsHtml(v){").split("\n").find(l => l.startsWith("  const back = "));
  must(!/[—–]/.test(src), "a dash that is not a plain one");
});

const failed = results.filter(st => st === "FAIL").length;
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
