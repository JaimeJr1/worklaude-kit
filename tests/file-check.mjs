// A form whose resume (or cover letter) box Claude's upload tool can't reach: the job waits for the person to drag the file
// in. Checks what the person sees (the job's details, its row, the cards, Updates), the draggable file, and that nothing
// about it talks about signing in. The pieces are cut out of workamigo.html; storage, the app and Claude are stand-ins.
//   node tests/file-check.mjs     run the checks (exit code 1 if one fails)
import { readPage, piece as pieceOf } from "./piece.mjs";

const page = readPage();
const piece = start => pieceOf(page, start);
let failed = 0;
function check(name, fn){
  try { const d = fn(); console.log(`PASS ${name}${d ? ": " + d : ""}`); } catch (e){ failed++; console.log(`FAIL ${name}: ${String(e && e.message || e).slice(0, 400)}`); }
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const text = html => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); // what a person reads

const LIST = "L1", EVIL = `/w/packets/a/CV "x" <img src=x onerror=alert(1)>.pdf`;
const DRAW = [
  'let fillPhase = "", sel = null, jobPaneHtml = "";',
  piece("const esc = "), piece("const THUMB_DOWN = "), piece("const BIN_ICON = "), piece("const FILE_ICON = "), piece("const DONE_STATUS = "), piece("const doneFor = "), piece("const normQ = "), piece("function inLog(it){"), piece("const tickable = "),
  piece("function numsIn(kind, id){"), piece("function fillState(id){"), piece("function swapWait(id){"), piece("function keptItems(id, items){"),
  piece("function planOf(v){"), piece("function viewOf(x){"), piece("const needsYou = "), piece("const attachOf = "), piece("const fileDone = "), piece("const fileWait = "), piece("const FAIL_AGE = "), piece("const failOk = "), piece("const failedNow = "), piece("const selected = "),
  piece("const plural = "), piece("const questionsOf = "), piece("function needsModel(lists){"), piece("function needsLine(m){"), piece("const needsTitle = "), piece("function needCardHtml(m){"),
  "const factsOf = () => ({});", piece("function daysAgo(d){"), piece("function noteBits(it, fx){"), piece("const sideBit = "),
  piece("function fileAsk("), piece("function drawRow(...a){"), piece("function jobRow(v, it, done, no, asked, w){"), piece("function drawPane(...a){"), piece("function jobPane(v, it, done, no, asked){"), piece("function openJob(rows){"), piece("function jobsHtml(v){"),
  "return {viewOf, needsModel, needsLine, needCardHtml, pane: (v, n) => jobPane(v, v.items.find(it => it.n === n), doneFor(v.listId, v.items), numsIn('nope', v.listId), askedFor(v.listId, v.sid, v.r)), row: (v, n) => jobRow(v, v.items.find(it => it.n === n), doneFor(v.listId, v.items), numsIn('nope', v.listId), askedFor(v.listId, v.sid, v.r), null)};",
].join("\n");
const mk = n => ({n, company: "Sample " + n, role: "Intern", location: "Remote", url: `https://jobs.example.com/${n}`});
function screen({fill, host = null, chat = true, items = [1, 2, 3]} = {}){
  const store = new Map([["fill:" + LIST, JSON.stringify(fill)]]), raw = items.map(mk), no = () => false, none = () => null, nothing = () => "";
  const env = {apps: null, HOST: host, APP_NAME: "Workamigo", lsGet: k => store.has(k) ? store.get(k) : null, filling: new Map(), PHASE_TAG: {}, upNext: [], linedUp: () => false, heard: () => false, answerSent: () => false, pendingDocs: new Map(), drafts: new Map(), askNote: new Map(), sending: new Set(), linkBusy: new Set(),
    otherClaim: none, claimWhy: nothing, claimTag: nothing, jobGone: no, uncheckedHere: no, goneHere: no, signinSite: it => it.n === 1 ? "Smart Recruiters" : "", savedAnswer: none, unread: no, isFolded: no, foldBtn: nothing, queueLinks: () => {}, wide: () => true, logoHtml: nothing, linksMap: () => ({}), cvName: nothing,
    fillsHere: () => true, isShortlist: () => true, canChat: () => chat, inSignin: it => it.status === "signin", askedFor: () => new Set(), clip: (t, n) => String(t || "").slice(0, n),
    runUrlOf: none, RUN_RE: /^$/, fileTime: () => 0, fmtWhen: nothing, fmtTime: nothing, jobsFor: () => raw,
    withFill: (id, list) => { const st = JSON.parse(store.get("fill:" + id) || "{}"); for (const it of list) if (st[it.n]) it.status = st[it.n].status; return list; }};
  const D = new Function(...Object.keys(env), DRAW)(...Object.values(env));
  const x = {r: {key: "job-shortlist", name: "Job shortlist", action: "fill"}, f: {id: LIST, createdTime: "2026-01-01T09:00:00Z"}, e: {headline: "3 jobs"}, status: "worked"};
  return {D, x, v: D.viewOf(x)};
}
const wait = (attach, more = {}) => ({status: "signin", wait: "file", attach, rel: "packets/a", site: "Smart Recruiters", resume: EVIL, cover: "/w/packets/a/Cover_Letter.pdf", at: 1, ...more});
const drag = {dragFile: async () => {}};

check("The details of a job that waits for its resume: what is left, where to drag it, the file, the button", () => {
  const s = screen({fill: {1: wait(["resume"])}, host: drag}), html = s.D.pane(s.v, 1), t = text(html);
  must(t.includes("1 thing left: add your resume"), t);
  must(t.includes("Drag it onto the form's resume box in the open Chrome tab."), t);
  must(/<span class="filechip" draggable="true" data-dragfile="resume"/.test(html) && html.includes("<svg"), "no draggable chip with an icon");
  must(/data-act="signedin"[^>]*>Resume added, continue</.test(html), "the button");
  must(/data-act="openfile"[^>]*data-what="resume">Open the resume it got</.test(html), "the open button");
  must(html.indexOf("filechip") < html.indexOf("Resume added, continue"), "the chip is under the line and above the button");
});
check("A cover letter alone, or both files", () => {
  const c = screen({fill: {1: wait(["cover"])}, host: drag}), t = text(c.D.pane(c.v, 1)), h = c.D.pane(c.v, 1);
  must(t.includes("1 thing left: add your cover letter") && /Cover letter added, continue</.test(h) && h.includes('data-dragfile="cover"') && !h.includes('data-dragfile="resume"'), t);
  const b = screen({fill: {1: wait(["resume", "cover"])}, host: drag}), hb = b.D.pane(b.v, 1);
  must(text(hb).includes("2 things left: add your resume and cover letter") && /Files added, continue</.test(hb) && hb.includes('data-dragfile="cover"') && hb.includes('data-dragfile="resume"'), text(hb));
});
check("Nothing about it talks about signing in, in the details, the row or the lines", () => {
  const s = screen({fill: {1: wait(["resume"], {note: "The resume box is hidden."})}, host: drag});
  for (const [what, h] of [["details", s.D.pane(s.v, 1)], ["row", s.D.row(s.v, 1)], ["card", s.D.needCardHtml(s.D.needsModel([s.x]))]]) must(!/sign/i.test(text(h)), `${what}: ${text(h)}`);
  must(!/sign in|sign-in/i.test(s.D.needsLine(s.D.needsModel([s.x]))), "needsLine");
  must(text(s.D.pane(s.v, 1)).includes("The resume box is hidden."), "its note is shown");
  must(!text(s.D.pane(s.v, 1)).includes("You sign in, Claude fills it in"), "the Form fact says you sign in");
});
check("A sign-in is as before: the same job on the same site, without a file", () => {
  const s = screen({fill: {1: {status: "signin", wait: "signin", rel: "packets/a", site: "Smart Recruiters", at: 1}, 2: {status: "signin", rel: "packets/b", at: 1}}, host: drag}), t = text(s.D.pane(s.v, 1));
  must(t.includes("Sign in to Sample 1 on Smart Recruiters there, then press I signed in") && !/dragfile|filechip/.test(s.D.pane(s.v, 1)), t);
  must(text(s.D.row(s.v, 2)).includes("Waiting for your sign-in"), text(s.D.row(s.v, 2)));
  must(text(s.D.pane(s.v, 2)).includes("press I signed in"), text(s.D.pane(s.v, 2)));
});
check("The file chip is drawn only where the app can drag a file; the open button is there everywhere", () => {
  for (const [name, host, chip] of [["claude.ai", null, false], ["an old app", {}, false], ["an app that says it can't", {dragFile: 1}, false], ["the app", drag, true]]){
    const s = screen({fill: {1: wait(["resume"])}, host}), h = s.D.pane(s.v, 1);
    same(h.includes("draggable=") && h.includes("filechip"), chip, name + ": chip");
    must(h.includes('data-act="openfile"') && h.includes('data-act="signedin"'), name + ": open button or continue button missing");
  }
});
check("The file name and everything around it is escaped", () => {
  const s = screen({fill: {1: wait(["resume"], {site: "<b>Evil</b>", note: "<script>x</script>"})}, host: drag}), h = s.D.pane(s.v, 1);
  must(!h.includes("<img src=x") && !h.includes("<script>") && !h.includes("<b>Evil"), "raw markup in the details");
  must(h.includes("&lt;img src=x onerror=alert(1)&gt;.pdf") && h.includes("CV &quot;x&quot;"), "the file name isn't shown, escaped: " + h.slice(h.indexOf("fname") - 5, h.indexOf("fname") + 200));
  must(!/[<>"]/.test(/class="fname">([^<]*)</.exec(h)[1]) && (h.match(/<[^>]*>/g) || []).every(t => !/onerror|<img/.test(t)), "the name or an attribute could be broken out of");
});
check("The row, and the card on Jobs: one job and several", () => {
  const one = screen({fill: {1: wait(["resume"]), 2: {status: "review", at: 1}}}), m = one.D.needsModel([one.x]);
  must(text(one.D.row(one.v, 1)).includes("Needs your resume") && text(one.D.row(one.v, 3)) === text(one.D.row(one.v, 3)), "row");
  same(m.need.filter(n => n.kind === "file").map(n => [n.n, n.what]), [[1, "resume"]], "the model");
  same(one.D.needsLine({need: [m.need.find(n => n.kind === "file")]}), "Sample 1: add your resume to the form", "one job");
  same(one.D.needsLine({need: [{company: "A", kind: "file", what: "cover letter", q: 1}]}), "A: add your cover letter to the form", "one job, cover letter");
  const many = screen({fill: {1: wait(["resume"]), 2: wait(["resume"])}}), mm = many.D.needsModel([many.x]);
  same(many.D.needsLine(mm), "2 forms need your resume", "several");
  const mix = screen({fill: {1: wait(["resume"]), 2: wait(["cover"])}});
  same(mix.D.needsLine(mix.D.needsModel([mix.x])), "2 forms need a file from you", "a resume and a cover letter");
  const both = screen({fill: {1: wait(["resume"]), 2: {status: "review", at: 1}}}), bm = both.D.needsModel([both.x]);
  same(both.D.needsLine(bm), "1 form to check and submit, 1 form needs your resume", "with a filled form");
  must(text(many.D.needCardHtml(mm)).includes("2 jobs need you") && text(many.D.needCardHtml(mm)).includes("2 forms need your resume"), text(many.D.needCardHtml(mm)));
});
check("A filled form shows what Claude noted, above the line that says to check it", () => {
  const s = screen({fill: {1: {status: "review", note: "The resume was NOT uploaded.", at: 1}, 2: {status: "review", at: 1}}}), h = s.D.pane(s.v, 1);
  must(h.includes("The resume was NOT uploaded.") && h.indexOf("The resume was NOT uploaded.") < h.indexOf("The form is open in a Chrome tab"), "the note is missing or below");
  must(!text(s.D.pane(s.v, 2)).includes("undefined") && !/<p class="sm"><\/p>/.test(s.D.pane(s.v, 2)), "an empty note line");
  const e = screen({fill: {1: {status: "review", note: "<img src=x onerror=1>", at: 1}}}); must(!e.D.pane(e.v, 1).includes("<img"), "the note is not escaped");
});

// --- dragging the chip ---------------------------------------------------------------------------------------------------
const hs = page.indexOf('document.addEventListener("dragstart"'), handlerSrc = page.slice(hs, page.indexOf("\n});\n", hs) + 4);
function dragWith(host, state, what = "resume"){
  let listener = null; const note = {textContent: ""}, calls = [], asked = {prevented: 0};
  const chip = {dataset: {dragfile: what, key: LIST, n: "1"}, parentElement: {querySelector: sel => sel === ".dragerr" ? note : null}};
  new Function("document", "HOST", "fillState", handlerSrc)({addEventListener: (t, f) => { if (t === "dragstart") listener = f; }}, host && {...host, dragFile: host.dragFile && (p => { calls.push(p); return host.dragFile(p); })}, () => state);
  const ev = {target: {closest: sel => sel === "[data-dragfile]" ? chip : null}, preventDefault: () => asked.prevented++};
  return {go: () => listener(ev), note, calls, asked, other: () => listener({target: {closest: () => null}, preventDefault: () => asked.prevented++})};
}
await (async () => {
  const names = [];
  const run = async (name, fn) => { try { await fn(); console.log("PASS " + name); } catch (e){ failed++; console.log(`FAIL ${name}: ${String(e && e.message || e).slice(0, 400)}`); } };
  await run("Dragging the chip: the page's own drag is stopped and the app is given the file's path", async () => {
    const d = dragWith({dragFile: async () => {}}, {1: wait(["resume"])}); d.go(); await new Promise(r => setTimeout(r, 5));
    same([d.asked.prevented, d.calls, d.note.textContent], [1, [EVIL], ""], "drag");
    const c = dragWith({dragFile: async () => {}}, {1: wait(["cover"])}, "cover"); c.go(); same(c.calls, ["/w/packets/a/Cover_Letter.pdf"], "the cover letter's path");
    const o = dragWith({dragFile: async () => {}}, {1: wait(["resume"])}); o.other(); same([o.asked.prevented, o.calls], [0, []], "something else dragged");
  });
  await run("Dragging the chip: a refusal is swallowed and says to open the file instead", async () => {
    for (const [name, h] of [["a rejected promise", {dragFile: () => Promise.reject(new Error("no"))}], ["a throw", {dragFile: () => { throw new Error("no"); }}]]){
      const d = dragWith(h, {1: wait(["resume"])}); d.go(); await new Promise(r => setTimeout(r, 5)); same(d.note.textContent, "It didn't work. Open the resume instead", name);
    }
    const c = dragWith({dragFile: () => Promise.reject(new Error("no"))}, {1: wait(["cover"])}, "cover"); c.go(); await new Promise(r => setTimeout(r, 5)); same(c.note.textContent, "It didn't work. Open the cover letter instead", "cover letter");
    const n = dragWith(null, {1: wait(["resume"])}); n.go(); same([n.asked.prevented, n.note.textContent], [1, "It didn't work. Open the resume instead"], "no app");
    const g = dragWith({dragFile: async () => {}}, {}); g.go(); same(g.note.textContent, "It didn't work. Open the resume instead", "a job with no saved file");
  });
})();
console.log(failed ? `\n${failed} failed` : "\nall passed"); process.exit(failed ? 1 : 0);
