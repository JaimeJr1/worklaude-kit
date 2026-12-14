// Answers right away: a press while Apply is busy (an answer to what Claude asked, I signed in) is taken in at once and
// waits its turn. The pieces are cut out of worklaude.html, so this checks the code people actually get; Claude, Chrome
// and the app's storage are stand-ins.
//   node tests/answers-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = fs.readFileSync(path.join(here, "..", "worklaude.html"), "utf8").replace(/\r\n/g, "\n");

// A one-line const ends with its line; a top-level function ends at the first line that is just "}".
function piece(start){
  const i = page.indexOf("\n" + start);
  if (i < 0) throw new Error("not in the page: " + start);
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  if (/^(const|let) /.test(line) && /;\s*(\/\/.*)?$/.test(line)) return line; // a comment may follow the ;
  if (/^(async )?function /.test(line) && line.split("{").length === line.split("}").length) return line;
  const end = page.indexOf("\n}\n", i + 1);
  return page.slice(i + 1, end + 2);
}

let failed = 0;
const check = (name, ok, more) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== undefined ? " — " + JSON.stringify(more) : ""}`); if (!ok) failed++; };
const tick = () => new Promise(r => setTimeout(r, 5));

const store = new Map();
const localStorage = {getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)};

const prelude = `
const filling = new Map(), chatError = new Map(), drafts = new Map(), pendingDocs = new Map(), askNote = new Map();
let fillingKey = null, fillPhase = "", chromeHere = null, lastView = null, folderId = "";
const log = {render: 0, runs: [], signins: [], errors: [], msgs: [], remembered: []};
let onRun = async () => { throw new Error("no run set"); };
let applyAgain = (v, it, extra) => fillHere(v, [it], extra);
const render = () => { log.render++; }, syncPause = () => {}, checkAccess = () => {}, checkChromeHere = () => {};
const canChat = () => true, fillsHere = () => true, hasChrome = async () => true, resumeMode = () => "asis";
const cvHere = async () => ({name: "cv.pdf", path: "/w/cv.pdf"}), workDir = async () => ({dir: "/w", sep: "/"});
const loadProfile = async () => "", docsHere = async () => [], inLog = () => false, claimJobs = async () => null, claimWhere = () => "";
const packetSlug = it => "job" + it.n, ownSess = () => "", inSignin = () => false, laneSess = () => "", laneSave = () => {};
const prepBrief = () => "prep", fillBrief = () => "fill", clip = (s, n) => String(s || "").slice(0, n), safeUrl = u => u || null;
const questionsOf = x => (Array.isArray(x && x.questions) ? x.questions : []).filter(q => q && q.q).map(q => ({q: q.q, file: q.file === true}));
const desk = {fs: {exists: async () => false}}, toPdf = async () => {}, pdfPages = async () => 1;
const logApp = () => {}, packetToDrive = () => {}, settleClaims = () => {};
const fillLine = (it, s) => it.n + ": " + s.status, addFillMsg = (k, t) => { log.msgs.push(t); }, fillError = e => { log.errors.push(String(e && e.message || e)); };
const claudeRun = async (file, text, o) => { log.runs.push(file); return onRun(file, text, o); };
const continueSignin = async (v, n) => { log.signins.push(n); };
const rememberAnswer = (q, a) => { log.remembered.push([q, a]); return Promise.resolve(); }, saveDoc = async f => f.name;
`;
const cut = ["function lsGet(", "function lsSet(", "function loadChat(", "function saveChat(", "function numsIn(", "const saveNums = ", "function fillState(", "const fillKey = ",
  "const upNext = ", "const linedUp = ", "const heard = ", "const hearing = ", "const answerSent = ", "function pressContinue(", "function nextUp(", "function heardAnswer(",
  "async function useAnswer(", "async function answerAll(", "async function fillHere("].map(piece).join("\n");
const T = new Function("localStorage", "setTimeout", `${prelude}\n${cut}\nreturn {filling, drafts, log, upNext, numsIn, fillState, lsSet, loadChat, linedUp, heard, answerSent, pressContinue, nextUp, heardAnswer, answerAll, fillHere,
  setApply: f => { applyAgain = f; }, setRun: f => { onRun = f; }, setView: v => { lastView = v; }};`)(localStorage, setTimeout);

const job = (n, company, extra) => ({n, company, role: "Intern", url: "https://example.com/job" + n, ...extra});
const L = "list1", r = {key: "job-shortlist"};
const items = [job(1, "Example Robotics"), job(2, "Made-up Cloud", {questions: [{q: "Your expected graduation date", file: false}]}), job(3, "Sample Motors"), job(4, "Fake Fintech")];
const v = {listId: L, sid: "", items, r};
T.setView(v);
const answered = () => [...T.numsIn("answered", L)];
const bubbles = () => T.loadChat(L).map(m => m.text);

// --- 1. the line: an answer and a sign-in pressed while Apply is busy ---------------------------------------------
{
  const calls = [];
  // like the real one: busy while it runs, then the next press in line starts
  T.setApply(async (v2, it, extra) => { calls.push({n: it.n, extra}); T.filling.set(v2.listId, [it.n]); await tick(); T.filling.delete(v2.listId); T.nextUp(); return true; });
  T.filling.set(L, [1]); // Apply is filling job 1
  const got = T.heardAnswer(v, items[1], {n: 2, a: "Your expected graduation date: May 2028"}, "2. Made-up Cloud: May 2028");
  check("an answer given while Apply is busy is taken at once", got === true && calls.length === 0, {got, calls});
  check("it is marked on its job and waits in line", answered().includes(2) && T.linedUp(L, 2) && T.upNext.length === 1 && T.upNext[0].kind === "answer");
  check("its box says so (answerSent)", T.answerSent(r, L, 2) === true);
  check("Updates shows the answer right away", bubbles().join("|") === "2. Made-up Cloud: May 2028", bubbles());
  check("a second press for the same job adds nothing", T.heardAnswer(v, items[1], {n: 2, a: "x"}, "again") === false && T.upNext.length === 1 && bubbles().length === 1);
  T.pressContinue(L, 3);
  check("I signed in pressed meanwhile lines up behind it", T.upNext.length === 2 && T.upNext[1].kind === "signin" && T.upNext[1].n === 3 && T.log.signins.length === 0);
  T.filling.delete(L); T.nextUp(); // job 1 ends
  await tick(); await tick(); await tick(); await tick();
  check("when the job ends, the answer is used first", calls.length === 1 && calls[0].n === 2 && calls[0].extra.a === "Your expected graduation date: May 2028", calls);
  check("then the sign-in press", T.log.signins.join() === "3" && T.upNext.length === 0, T.log.signins);
  check("the answered mark stays while nothing went wrong", answered().includes(2));
}
// --- 2. an answer that could not be used -------------------------------------------------------------------------
{
  store.clear(); T.upNext.length = 0; T.filling.clear();
  T.setApply(async () => false);
  const ok = await T.heardAnswer(v, items[1], {n: 2, a: "a"}, "2. Made-up Cloud: a");
  check("an answer Claude could not use: its box comes back", ok === false && !answered().includes(2) && T.answerSent(r, L, 2) === false);
  check("and its line leaves Updates", bubbles().length === 0, bubbles());
}
// --- 3. nothing running: used at once -----------------------------------------------------------------------------
{
  store.clear(); T.upNext.length = 0; T.filling.clear();
  let started = 0;
  T.setApply(async () => { started++; await tick(); return true; });
  T.drafts.set(`ans:${L}:2:0`, "May 2028"); T.drafts.set(`ans:${L}:21:0`, "another job's draft");
  const p = T.heardAnswer(v, items[1], {n: 2, a: "a"}, "2. Made-up Cloud: a");
  check("with nothing running the answer is used at once", started === 1 && T.upNext.length === 0);
  await p;
  check("its typed draft is cleared afterwards, another job's is kept", !T.drafts.has(`ans:${L}:2:0`) && T.drafts.has(`ans:${L}:21:0`));
  T.drafts.clear();
}
// --- 4. a mark left over from before the app was closed -----------------------------------------------------------
{
  store.clear(); T.upNext.length = 0; T.filling.clear();
  T.lsSet("answered:" + L, "[2]");
  check("an old answered mark with nothing running shows the box again", T.answerSent(r, L, 2) === false);
  check("the source keeps Sent for a list that applies in the cloud", /const answerSent = \(r, id, n\) => numsIn\("answered", id\)\.has\(n\) && \(!fillsHere\(r\) \|\| heard\(id, n\)\);/.test(page));
}
// --- 5. the box's button pressed twice --------------------------------------------------------------------------
{
  store.clear(); T.upNext.length = 0; T.filling.clear(); T.log.remembered.length = 0;
  T.filling.set(L, [1]);
  T.setApply(async () => true);
  T.drafts.set(`ans:${L}:2:0`, "May 2028");
  const a = T.answerAll(v, items[1]), b = T.answerAll(v, items[1]);
  await Promise.all([a, b]);
  check("pressing the box's button twice lines the job up once", T.upNext.length === 1 && bubbles().length === 1 && T.log.remembered.length === 1, {line: T.upNext.length, bubbles: bubbles(), saved: T.log.remembered.length});
  check("the answer is saved for next time", T.log.remembered[0] && T.log.remembered[0][1] === "May 2028");
  check("Claude gets the question with the answer", T.upNext[0].extra.a === "Your expected graduation date: May 2028", T.upNext[0].extra);
  T.drafts.clear();
}
// --- 6. the real Apply: buttons pressed while it runs are kept ----------------------------------------------------
{
  store.clear(); T.upNext.length = 0; T.filling.clear(); T.log.runs.length = 0; T.log.errors.length = 0; T.log.msgs.length = 0;
  T.setApply((v2, it, extra) => T.fillHere(v2, [it], extra));
  T.lsSet("fill:" + L, JSON.stringify({4: {status: "review", at: Date.now() - 6e4}})); // job 4 was filled earlier and waits for Submit
  let round = 0, pressedDuringFill = false;
  T.setRun(async (file) => {
    await tick();
    if (file === "prepare.md"){
      round++;
      return round === 1
        ? {sid: "s1", res: {jobs: [{n: 1, status: "ready", form_url: "https://example.com/apply/1"}, {n: 2, status: "question", questions: [{q: "Your expected graduation date", file: false}]}]}}
        : {sid: "s3", res: {jobs: [{n: 2, status: "ready", form_url: "https://example.com/apply/2"}]}};
    }
    if (round === 1 && !pressedDuringFill){ // while job 1 is being filled, the person presses I submitted it on job 4 and answers job 2
      pressedDuringFill = true;
      const st = T.fillState(L); st[4] = {...st[4], status: "submitted", at: Date.now()}; T.lsSet("fill:" + L, JSON.stringify(st));
      check("the question shows while Apply is still running", T.fillState(L)[2] && T.fillState(L)[2].status === "question");
      check("Updates already says what the first step found", T.log.msgs.length === 1 && T.log.msgs[0] === "2: question", T.log.msgs);
      check("and can be answered then", T.heardAnswer(v, items[1], {n: 2, a: "Your expected graduation date: May 2028"}, "2. Made-up Cloud: May 2028") === true && T.linedUp(L, 2));
      return {sid: "s2", res: {jobs: [{n: 1, status: "review", written: []}]}};
    }
    return {sid: "s4", res: {jobs: [{n: 2, status: "review", written: []}]}};
  });
  const ok = await T.fillHere(v, [items[0], items[1]]);
  const mid = T.fillState(L);
  check("Apply finished", ok === true && T.log.errors.length === 0, T.log.errors);
  check("I submitted it pressed during Apply is kept", mid[4] && mid[4].status === "submitted", mid[4]);
  check("the job Apply filled is saved", mid[1] && mid[1].status === "review", mid[1]);
  check("and reported in a second update", T.log.msgs.length === 2 && T.log.msgs[1] === "1: review", T.log.msgs);
  check("the answer given during Apply is still marked", answered().includes(2), answered());
  await tick(); await tick(); await tick(); await tick(); await tick(); await tick();
  const end = T.fillState(L);
  check("the answered job is filled next, without another press", end[2] && end[2].status === "review" && T.log.runs.join() === "prepare.md,fill.md,prepare.md,fill.md", {job2: end[2] && end[2].status, runs: T.log.runs});
  check("nothing is left in line and nothing is running", T.upNext.length === 0 && T.filling.size === 0);
}
// --- 7. what the page shows ----------------------------------------------------------------------------------------
check("no button says Wait any more where Apply fills here", !page.includes(`"Wait…" : "Apply with "`) && !/busy = filling\.size > 0/.test(page));
check("a job in line is tagged Next in line", page.includes(`linedUp(id, it.n) ? \` <span class="asked">Next in line</span>\``));
check("the box says Got it while the answer waits its turn", page.includes("Got it ✓ Claude uses"));
check("an Apply press shows in Updates at once", page.includes("saveChat(key, loadChat(key).concat({t:t0, text:goShow}));\n    if (!(await fillHere(v, plan.go))) saveChat(key, loadChat(key).filter(m => m.t !== t0));"));
check("Updates says what is next in line", page.includes("Next in line: the ${upNext.length === 1"));
check("a job in line has no tick box or thumbs down (askedFor)", /upNext\.forEach\(q => \{ if \(q\.id === id\) set\.add\(q\.n\); \}\);/.test(page));

console.log(failed ? `\n${failed} check${failed === 1 ? "" : "s"} failed` : "\nAll answers-right-away checks passed");
process.exit(failed ? 1 : 0);
