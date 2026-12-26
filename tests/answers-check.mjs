// Answers right away: a press while Apply is busy (an answer to what Claude asked, I signed in) is taken in at once and
// waits its turn. The pieces are cut out of workamigo.html, so this checks the code people actually get; Claude, Chrome
// and the app's storage are stand-ins.
//   node tests/answers-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPage, piece as pieceOf } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = readPage();
const piece = start => pieceOf(page, start);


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
const loadProfile = async () => "", jobFolder = async (id, it, rel) => ({pdir: "/w/" + rel, sep: "/", docs: []}), copyTo = async () => {}, linkOk = () => true, CHROME_LOOK = [], CHROME_FILL = [], APP_NAME = "Workamigo", inLog = () => false, claimJobs = async () => null, claimWhere = () => "";
const packetSlug = it => "job" + it.n, ownSess = () => "", inSignin = () => false;
const prepBrief = () => "prep", fillBrief = () => "fill", clip = (s, n) => String(s || "").slice(0, n), safeUrl = u => u || null;
const questionsOf = x => (Array.isArray(x && x.questions) ? x.questions : []).filter(q => q && q.q).map(q => ({q: q.q, file: q.file === true}));
const desk = {fs: {exists: async () => false}}, toPdf = async () => {}, pdfPages = async () => 1;
const logApp = () => {}, packetToDrive = () => {}, settleClaims = () => {};
const fillLine = (it, s) => it.n + ": " + s.status, addFillMsg = (k, t) => { log.msgs.push(t); }, fillError = e => { log.errors.push(String(e && e.message || e)); };
const claudeRun = async (file, text, o) => { log.runs.push(file); return onRun(file, text, o); };
const continueSignin = async (v, n) => { log.signins.push(n); };
const rememberAnswers = pairs => { log.remembered.push(...pairs); return Promise.resolve(); }, saveDoc = async f => f.name, alertNew = () => {}, numbered = () => ({}), ownContact = () => false, OWN_NOTE = "";
`;
const cut = ["function oneLine(", "const joinLines = ", "function lsGet(", "function lsSet(", "function loadChat(", "function saveChat(", "function numsIn(", "const saveNums = ", "function fillState(", "const fillKey = ",
  "const upNext = ", "const linedUp = ", "const heard = ", "const hearing = ", "const answerSent = ", "function pressContinue(", "function nextUp(", "function heardAnswer(",
  "async function useAnswer(", "async function answerAll(", "const attachOf = ", "const missingOf = ", "const writtenOf = ", "const jobIn = ", "const REACH_BRIEF = ", "async function reachFile(", "async function addFiles(", "async function fillHere("].map(piece).join("\n");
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
    if (file === "prepare.md"){ // one job a run: job 2 first (it has a question), then job 1, then job 2 again with the answer
      round++;
      return round === 1 ? {sid: "s0", res: {jobs: [{n: 2, status: "question", questions: [{q: "Your expected graduation date", file: false}]}]}}
        : round === 2 ? {sid: "s1", res: {jobs: [{n: 1, status: "ready", form_url: "https://example.com/apply/1"}]}}
        : {sid: "s3", res: {jobs: [{n: 2, status: "ready", form_url: "https://example.com/apply/2"}]}};
    }
    if (round === 2 && !pressedDuringFill){ // while job 1 is being filled, the person presses I submitted it on job 4 and answers job 2
      pressedDuringFill = true;
      const st = T.fillState(L); st[4] = {...st[4], status: "submitted", at: Date.now()}; T.lsSet("fill:" + L, JSON.stringify(st));
      check("the question shows while Apply is still running", T.fillState(L)[2] && T.fillState(L)[2].status === "question");
      check("Updates already says what the first step found", T.log.msgs.length === 1 && T.log.msgs[0] === "2: question", T.log.msgs);
      check("and can be answered then", T.heardAnswer(v, items[1], {n: 2, a: "Your expected graduation date: May 2028"}, "2. Made-up Cloud: May 2028") === true && T.linedUp(L, 2));
      return {sid: "s2", res: {jobs: [{n: 1, status: "review", written: []}]}};
    }
    return {sid: "s4", res: {jobs: [{n: 2, status: "review", written: []}]}};
  });
  const ok = await T.fillHere(v, [items[1], items[0]]);
  const mid = T.fillState(L);
  check("Apply finished", ok === true && T.log.errors.length === 0, T.log.errors);
  check("I submitted it pressed during Apply is kept", mid[4] && mid[4].status === "submitted", mid[4]);
  check("the job Apply filled is saved", mid[1] && mid[1].status === "review", mid[1]);
  check("and reported in a second update", T.log.msgs.length === 2 && T.log.msgs[1] === "1: review", T.log.msgs);
  check("the answer given during Apply is still marked", answered().includes(2), answered());
  await tick(); await tick(); await tick(); await tick(); await tick(); await tick();
  const end = T.fillState(L);
  check("the answered job is filled next, without another press", end[2] && end[2].status === "review" && T.log.runs.join() === "prepare.md,prepare.md,fill.md,prepare.md,fill.md", {job2: end[2] && end[2].status, runs: T.log.runs});
  check("nothing is left in line and nothing is running", T.upNext.length === 0 && T.filling.size === 0);
}
// --- 7. what the page shows ----------------------------------------------------------------------------------------
check("no button says Wait any more where Apply fills here", !page.includes(`"Wait…" : "Apply with "`) && !/busy = filling\.size > 0/.test(page));
check("a job in line is tagged Next in line", page.includes(`linedUp(id, it.n) ? \` <span class="asked">Next in line</span>\``));
check("the box says Got it while the answer waits its turn", page.includes("Got it ✓ Claude uses"));
check("an Apply press shows in Updates at once", page.includes("saveChat(key, loadChat(key).concat({t:t0, text:goShow}));\n    if (!(await fillHere(v, plan.go))) saveChat(key, loadChat(key).filter(m => m.t !== t0));"));
check("Updates says what is next in line", page.includes("Next in line: the ${upNext.length === 1"));
check("a job in line has no tick box or thumbs down (askedFor)", /upNext\.forEach\(q => \{ if \(q\.id === id\) set\.add\(q\.n\); \}\);/.test(page));

// --- 8. what Claude is told about asking ---------------------------------------------------------------------------
const is = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), got);
{
  const B = new Function("it", ["const BROWSER_RULE = () => '', aboutPerson = () => '';", ...["const clip = ", "const jobData = ", "const WEB_RULE = ", "const filesLine = ", "const QUESTIONS_RULE = ", "const ATTACH_RULE = ", "const attachOf = ", "const ENTRIES_RULE = ", "const docsLine = ", "const TERMS_Q = ", "function prepBrief(", "function fillBrief(", "function signinBrief("].map(piece),
    "const g = {it, resume: 'cv.pdf', site: 'Workday'}; return [prepBrief(it, null, {name: 'cv.pdf'}, '', 'asis', []), fillBrief(g, [], '/'), signinBrief(g, [], '/', null, '')];"].join("\n"))(job(41, "Acme"));
  for (const [i, name] of ["prepare", "fill", "after a sign-in"].entries()){
    const t = B[i], line = t.split("\n").find(l => l.includes('"file": true')) || "";
    check(`${name}: never asks for what is known, asks for several of a kind once`, /Never ask for what the saved answers or the resume already answer/.test(line) && line.includes('"Mobile number" is their saved "Phone"') && /ONE question that says how many/.test(line), line);
    check(`${name}: a reference is someone else, the employer's name stays out, a yes-or-no question says so`, /a reference is another person who knows their work, never the person themself/.test(line) && /Leave the employer's name out/.test(line) && line.includes('"(Yes/No)"'), line);
    check(`${name}: fewer than the form wants is filled in and noted, never asked again`, /gave fewer of than the form wants, is never asked again/.test(line) && /never repeat one/.test(line) && /"note" what is still missing/.test(line) && /weren't asked for it yet/.test(line), line);
  }
  check("after a sign-in: a page that won't go on without it ends as review, not as the same question", /already asked for, stop there instead: leave the tab open and mark the job "review"/.test(B[2]));
}
// --- 9. one question instead of four, saved answers, one file a press ------------------------------------------------
const range = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); if (i < 0 || j < 0) throw new Error("not in the page: " + from); return page.slice(i, j); };
const block = range("const joinLines = ", "const FILL_OS = ");
function world({saved = [], files = [], own = [], slow = 0, fail = 0} = {}){
  const W = {store: new Map([["answers", JSON.stringify(saved)], ["ownfiles", JSON.stringify(own)], ...(saved.length ? [["answersAt", "1"]] : [])]), files: files.map(f => ({...f})), heard: [], sent: [], renders: 0, busy: 0, most: 0, drafts: new Map(), askNote: new Map(), pendingDocs: new Map(), docs: []};
  const callTool = async (server, name, a) => {
    await tick();
    if (name === "search_files") return {payload: {files: W.files.filter(f => !f.trashed && f.mine !== false)}};
    if (name === "read_file_content") return {payload: {fileContent: W.files.find(f => f.id === a.fileId).text}};
    if (name === "trash_file"){ const f = W.files.find(x => x.id === a.fileId); if (f) f.trashed = true; return {payload: {}}; }
    W.most = Math.max(W.most, ++W.busy); for (let i = 0; i <= slow; i++) await tick(); W.busy--;
    if (fail-- > 0) throw new Error("Drive is away");
    const id = "f" + (W.files.length + 1); W.files.push({id, title: a.title, createdTime: new Date().toISOString(), text: a.textContent}); return {payload: {id}};
  };
  const env = {mcp: {callTool}, DRIVE: "Drive", folderId: "F", lsGet: k => W.store.get(k) ?? null, lsSet: (k, x) => x === null ? W.store.delete(k) : W.store.set(k, String(x)), render: () => W.renders++, drafts: W.drafts, askNote: W.askNote, pendingDocs: W.pendingDocs,
    heard: () => false, hearing: new Set(), saveDoc: async f => { if (f.bad) throw new Error("disk full"); W.docs.push(f.name); return f.name; }, heardAnswer: (v, it, extra, show) => { W.heard.push({a: extra.a, show}); return true; }, fillsHere: () => true, lastView: null, sendToRun: async () => true, numsIn: () => new Set(), saveNums: () => {}};
  const P = new Function(...Object.keys(env), [piece("function oneLine("), "const parseJsonText = t => JSON.parse(t);", piece("const esc = "), piece("const clip = "), piece("async function loadAnswersNow("), block, range("const questionsOf = ", "async function loadProfile("),
    "return {loadAnswersNow, questionsOf, askFields, answerAll, savedAnswer, onAnswerFiles, saveAnswers, cleanAnswers, takeAnswers, get answers(){ return answers; }, get newer(){ return answersNewer; }, set answers(a){ answers = a; }, ask: typeof rememberAnswers === 'function' ? rememberAnswers : async ps => { for (const [q, a] of ps) await rememberAnswer(q, a); }};"].join("\n"))(...Object.values(env));
  W.live = () => W.files.filter(f => !f.trashed); W.wait = async () => { for (let i = 0; i < 40; i++) await tick(); }; W.P = P; W.ask = qs => P.questionsOf({questions: qs.map(q => typeof q === "string" ? {q, file: false} : q)});
  W.job = (qs, company = "Toshiba") => ({n: 7, company, questions: qs}); W.html = (qs, company) => P.askFields(W.job(qs, company), "L:7");
  W.type = (...a) => a.forEach((x, i) => typeof x === "string" ? W.drafts.set("ans:L:7:" + i, x) : W.pendingDocs.set("L:7:" + i, x)); W.press = async (qs, company) => { await P.answerAll({listId: "L", items: [], r: {}}, W.job(qs, company)); await W.wait(); };
  return W;
}
const CASE = ["Reference #1 for Toshiba: name, phone and email?", "Reference #2 for Toshiba: name, phone and email?", "Reference #3 for Toshiba: name, phone and email?", "Do you agree to a background check? (Yes/No)"];
const THREE = "Ada Example, 555-010-2001, ada@example.com\nBob Sample, 555-010-2002, bob@example.com\nCy Madeup, 555-010-2003, cy@example.com", FLAT = THREE.replace(/\n/g, "; ");
const ME = [{q: "Full legal name (as on your ID)", a: "Sam Lee"}, {q: "Phone", a: "+1 (555) 010-1234"}, {q: "Email for applications", a: "sam@example.com"}];
const W0 = world(), ask = W0.ask, qs = l => l.map(x => x.q + (x.count ? " x" + x.count : ""));
is("the real case: three references and a yes-or-no question are two questions", ask(CASE), [{q: "References: name, phone and email?", file: false, count: 3}, {q: "Do you agree to a background check? (Yes/No)", file: false}]);
{ const w = world(), old = CASE.map(q => ({q, file: false})); check("a list saved before this shows as two boxes too, and its answers go to the right question", (w.html(old).match(/<textarea|class="yn"/g) || []).length === 2); w.type(THREE, "Yes"); await w.press(old); is("  ... and Claude gets two answers", w.heard[0].a, `References: name, phone and email?: ${FLAT}; Do you agree to a background check? (Yes/No): Yes`); }
is("asked again of its own result, nothing changes", W0.P.questionsOf({questions: ask(CASE)}), ask(CASE));
for (const [what, list, want] of [
  ["1/2 and 2/2", ["Reference 1/2: name and email?", "Reference 2/2: name and email?"], ["References: name and email? x2"]],
  ["Reference 1 of 3", ["Reference 1 of 3: name and phone", "Reference 2 of 3: name and phone", "Reference 3 of 3: name and phone"], ["References: name and phone x3"]],
  ["first, second, third", ["First reference: name and email?", "Second reference: name and email?", "Third reference: name and email?"], ["References: name and email? x3"]],
  ["another", ["Reference: name and email?", "Another reference: name and email?", "Another reference: name and email?"], ["References: name and email? x3"]],
  ["professional ones", ["1st professional reference: name?", "2nd professional reference: name?"], ["Professional references: name? x2"]],
  ["a number inside", ["What is reference 1's phone number?", "What is reference 2's phone number?"], ["What is each reference's phone number? x2"]],
  ["two things about each", ["Reference 1: name?", "Reference 1: email?", "Reference 2: name?", "Reference 2: email?"], ["References: name? x2", "References: email? x2"]],
  ["employers", ["Employer #1: name and dates?", "Employer #2: name and dates?"], ["Employers: name and dates? x2"]],
  ["one question that says how many", ["Three professional references (not you): name, phone and email of each?"], ["Three professional references (not you): name, phone and email of each? x3"]],
  ["word for word the same", ["Phone?", "Phone?"], ["Phone?"]],
]) is(`merged: ${what}`, qs(ask(list)), want);
for (const [what, list] of [
  ["choices", ["Start date 1st choice?", "Start date 2nd choice?"]], ["choices with #", ["Location choice #1?", "Location choice #2?"]], ["years of experience", ["Do you have 2 years of experience?", "Do you have 3 years of experience?"]],
  ["years, typed", ["Your 2 years at a previous employer?", "Your 3 years at a previous employer?"]], ["versions", ["Years with Python 2?", "Years with Python 3?"]], ["names", ["First name?", "Second name?"]], ["languages", ["First language?", "Second language?"]],
  ["phones", ["Phone #1?", "Phone #2?"]], ["terms", ["GPA in your 1st year?", "GPA in your 2nd year?"]], ["dates", ["Free on 1/5?", "Free on 2/5?"]], ["yes or no", ["Do you agree to policy #1? (Yes/No)", "Do you agree to policy #2? (Yes/No)"]], ["yes or no per person", ["May we contact reference 1? (Yes/No)", "May we contact reference 2? (Yes/No)"]],
  ["different things about people", ["Reference 1: name?", "Reference 2: email?"]], ["one of a kind and its second", ["Employer: name?", "Employer #2: name?"]], ["other alphabets", ["Телефон?", "Город?", "電話番号?", "住所?"]], ["shifts", ["Can you work shift 1?", "Can you work shift 2?"]],
]) is(`kept apart: ${what}`, qs(ask(list)), list);
is("two files are two questions", ask([{q: "Reference letter #1", file: true}, {q: "Reference letter #2", file: true}]).length, 2);
is("a file and a typed question stay apart", ask([{q: "Reference #1: name?", file: true}, {q: "Reference #2: name?", file: false}]).length, 2);
is("the merge comes before the cut to six", qs(ask([...CASE, "City?", "GPA?", "Visa status?", "Start date?", "Notice?"])).slice(2), ["City?", "GPA?", "Visa status?", "Start date?"]);
is("20 questions: six", ask(Array.from({length: 20}, (_, i) => `Thing ${String.fromCharCode(97 + i)}?`)).length, 6);
is("20 numbered references: one", ask(Array.from({length: 20}, (_, i) => `Reference #${i + 1}: name?`)), [{q: "References: name?", file: false, count: 20}]);
is("nothing, blanks and junk", [W0.P.questionsOf(null), W0.P.questionsOf({}), W0.P.questionsOf({questions: "x"}), W0.P.questionsOf({questions: [null, {}, {q: ""}, {q: "  "}, {q: "City?"}]}), W0.P.questionsOf({question: "City?"})], [[], [], [], [{q: "City?", file: false}], [{q: "City?", file: false}]]);
{ const t0 = Date.now(), long = ask(["Reference #1 " + "for A ".repeat(900), "x".repeat(5000), "( ".repeat(2500), "1 of ".repeat(1000)]), w = world({saved: [{q: "Phone", a: "5 ".repeat(299)}]}); w.type("5".repeat(5000)); w.html(long); await w.press([{q: "x".repeat(5000), file: false}]); check("5000 characters: cut to 140, quickly", long.every(x => x.q.length <= 140) && Date.now() - t0 < 1500, Date.now() - t0); }
// the boxes
{
  const w = world({saved: ME}), h = w.html(ask(CASE));
  is("one box for the three references", (h.match(/<textarea/g) || []).length, 1);
  check("it says how many and how", h.includes("3 needed. Put each one on its own line."), h);
  check("it says who a reference is", h.includes("Someone else who knows your work, like a professor or a past manager. Not you."), h);
  check("the person's own details are not filled in", !/sam@example|010-1234/.test(h) && !w.drafts.size, [...w.drafts]);
  check("the yes-or-no question has two buttons and no (Yes/No)", (h.match(/data-act="yn"/g) || []).length === 2 && !/Yes\/No/.test(h) && h.includes('<p class="q">Do you agree to a background check?</p>'), h);
  check("nothing is pressed yet, and a press doesn't submit a form", (h.match(/aria-pressed="false"/g) || []).length === 2 && !/<button(?! type="button")/.test(h));
  w.drafts.set("ans:L:7:1", "No"); const n = w.html(ask(CASE));
  check("a press shows which one", /data-v="No"[^>]*aria-pressed="true"/.test(n) && /data-v="Yes"[^>]*aria-pressed="false"/.test(n) && n.includes('data-key="ans:L:7:1"'), n);
  const focus = [...n.matchAll(/data-draft="([^"]*)"/g)].map(m => m[1]); check("each button can be found again after a redraw", new Set(focus).size === focus.length && focus.length === 3, focus);
  for (const q of ["Can you start in May? (yes / no)", "Can you start in May? ( YES/NO )?", "Can you start in May? (Yes or No)", "Can you start in May (yes/no)", "Can you start in May? Yes or No"]) check(`buttons for "${q}"`, (h2 => /data-act="yn"/.test(h2) && !/yes ?(?:\/|or) ?no/i.test(h2))(world().html([{q, file: false}])));
  for (const q of ["Say why, yes or no", "Yes/No", "Explain (Yes/No) and why", "Do you agree?"]) check(`a box for "${q}"`, /<textarea/.test(world().html([{q, file: false}])));
  const evil = `<img src=x onerror=alert(1)>" ' (Yes/No)`, e = world().html(ask([evil, `Reference #1: "><script>x</script> name?`, `Reference #2: "><script>x</script> name?`]), `"><b>Acme`);
  check("markup in a question stays text", !/<img|<script|<b>/.test(e) && (e.match(/<textarea|data-act="yn"/g) || []).length === 3, e);
  check("the employer's name is left out of a question about the person", !world().html([{q: "Reference #1 for Toshiba: name?", file: false}]).includes("#1 for Toshiba"));
}
{
  const saved = a => [{q: "Do you agree to a background check? (Yes/No)", a}], h = a => { const w = world({saved: saved(a)}); return [w.html(ask([CASE[3]])), w.drafts.get("ans:L:7:0")]; };
  check("a saved Yes is pressed, and says where it is from", /data-v="Yes"[^>]*aria-pressed="true"/.test(h("Yes")[0]) && h("Yes")[0].includes("Filled in from your saved answers."), h("Yes"));
  is("Yes of course counts as Yes", h("Yes of course")[1], "Yes");
  check("an answer that is neither keeps the box", /<textarea/.test(h("Yes for the US, no in the EU")[0]) && h("Only for some jobs")[1] === "Only for some jobs");
  const w = world({saved: [{q: "City", a: "Lisbon"}]}); check("a filled-in box says where it is from, until it is changed", w.html(ask(["City?"])).includes("Filled in from your saved answers.") && (w.drafts.set("ans:L:7:0", "Porto"), !w.html(ask(["City?"])).includes("Filled in")));
}
// what is saved, and how often
{
  const w = world({saved: ME, slow: 3}), q = ask(CASE); w.html(q); w.type(THREE, "Yes"); await w.press(q);
  is("one press makes one file", w.files.length, 1);
  is("with the references apart and no employer or number in the question", JSON.parse(w.files[0].text).answers.slice(3).map(x => [x.q, x.a]), [["References: name, phone and email?", FLAT], ["Do you agree to a background check? (Yes/No)", "Yes"]]);
  is("Claude gets both", w.heard[0], {a: `References: name, phone and email?: ${FLAT}; Do you agree to a background check? (Yes/No): Yes`, show: `7. Toshiba: ${FLAT}, Yes`});
  const again = world({saved: JSON.parse(w.files[0].text).answers}); again.html(ask(CASE.map(x => x.replace("Toshiba", "Acme"))), "Acme");
  is("the next employer's form is filled in from it, one on each line", [again.drafts.get("ans:L:7:0"), again.drafts.get("ans:L:7:1")], [THREE, "Yes"]);
}
{
  const w = world({slow: 3, saved: ME}); w.P.ask([["City", "Lisbon"]]); await tick(); await tick(); w.P.ask([["GPA", "3.7"]]); w.P.ask([["Visa status", "None"]]); w.P.saveAnswers(); await w.wait();
  is("two saves never run at the same time", w.most, 1); is("one file is left, with everything", [w.files.length, w.live().length, JSON.parse(w.live()[0].text).answers.length], [2, 1, 6]);
  const f = world({fail: 1}); let said = ""; await f.P.saveAnswers().catch(e => { said = e.message; }); await f.P.saveAnswers(); is("a failed save is told, and the next one works", [said, f.live().length], ["Drive is away", 1]);
}
// a list already in that state
const NOW = Date.now(), stamp = ms => new Date(NOW - 6e4 + ms).toISOString().replace(/[:.]/g, "-"), many = n => Array.from({length: n}, (_, i) => ({q: "Question " + String.fromCharCode(97 + i), a: "answer"}));
const four = [7, 9, 10, 8].map((n, i) => ({id: "t" + i, title: `answers__${stamp(i * 2)}.json`, createdTime: new Date(NOW - 5e4 - i * 700).toISOString(), text: JSON.stringify({answers: many(n)})}));
{
  const old = {id: "old", title: `answers__${stamp(-5e6)}.json`, createdTime: new Date(NOW - 5e6).toISOString(), text: JSON.stringify({answers: many(20)})};
  const w = world({files: [...four, old]}); w.P.onAnswerFiles(w.live()); await w.wait(); is("another computer takes the one with the most answers, not an older file", w.P.answers.length, 10);
  const n = world({files: four, saved: many(3)}); n.P.onAnswerFiles(n.live()); await n.wait(); is("with answers here, that one is offered", n.P.newer && [n.P.newer.id, n.P.newer.list.length, n.P.newer.diff.length], ["t2", 10, 7]);
  const l = world({files: [...four, old], saved: [{q: "Question a", a: "mine"}]}); await l.P.loadAnswersNow(); is("the setup form starts from the fullest one too, and keeps what is typed here", [l.P.answers.length, l.P.answers[0].a], [10, "mine"]);
  const s = world({files: four.map((f, i) => i === 2 ? {...f, mine: false} : f)}); s.P.onAnswerFiles(s.files.slice()); await s.wait(); is("a file from another account is not among them", s.P.answers.length, 9);
  const o = world({files: four, saved: many(10), own: ["t0", "t1", "t2", "t3"]}); o.P.onAnswerFiles(o.live()); await o.wait(); is("the computer that made them leaves one file with all", o.live().map(f => JSON.parse(f.text).answers.length), [10]);
}
// a reference with the person's own details
for (const [what, text] of [["email", "Sam Lee, SAM@example.com"], ["phone", "Sam Lee, 555 010 1234"], ["phone in another form", "Ada Example, ada@example.com\nSam Lee, 001-555.010.1234"]]){
  const w = world({saved: ME}), q = ask(CASE); w.type(text, "Yes"); await w.press(q);
  check(`their own ${what} as a reference: stopped once, with the reason, and kept`, w.askNote.get("L:7") === "That's your own email or phone. A reference is someone else who knows your work." && !w.heard.length && !w.files.length && w.drafts.get("ans:L:7:0") === text, [...w.askNote]);
  await w.press(q); check("  ... a second press goes through", w.heard.length === 1 && !w.askNote.size && w.files.length === 1);
}
{
  const w = world({saved: ME}), q = ask([...CASE, "Phone?"]); w.type(THREE, "Yes", "+1 555 010 1234"); await w.press(q); check("other people, and their own phone where it belongs: straight through", w.heard.length === 1);
  const d = world(); d.type("City text", {bad: 1}); await d.press([{q: "City?", file: false}, {q: "Transcript", file: true}]); is("a file that can't be saved: the typed answer is kept, in one file", [d.files.length, d.heard.length, /disk full/.test(d.askNote.get("L:7"))], [1, 0, true]);
}
// what fills a box
{
  const find = (saved, q, company) => { const x = world({saved: saved.map(([q2, a]) => ({q: q2, a}))}).P.savedAnswer(q, company); return x && x.a; }, me = ME.map(x => [x.q, x.a]), ada = "Ada Example, 555-010-2001, ada@example.com";
  const people = `${ada}; Bo Sample, 555-010-2002, bo@example.com; Cy Model, 555-010-2003, cy@example.com`, said = ["Please give 3 references (people who know your work): name, phone and email for each.", "Name, phone and email of 3 references (people who know your work, not yourself)?", "References: name, phone and email?", "Reference #1 for Toshiba: name, phone and email?"]; // the first two: Claude's own words in a real run
  is("saved references are found again however Claude words the question", said.flatMap(s => said.slice(0, 3).filter(q => find([[s, people]], q, "Acme") !== people).map(q => [s, q])), []);
  is("but never for another question about them", [find([[said[0], people]], "How do you know your references?"), find([[said[1], people]], "Relationship to your 3 references (people who know your work)?")], [null, null]);
  is("a reference saved for another employer is found", find([["Reference #1 for Toshiba: name, phone and email?", ada]], "Reference #1 for Acme: name, phone and email?", "Acme"), ada);
  is("also when only one argument is given", find([["Reference #1 for Toshiba: name, phone and email?", ada]], "References: name, phone and email?"), ada);
  is("three saved one by one are all found", find([1, 2, 3].map(i => [`Reference #${i} for Toshiba: name, phone and email?`, "Person " + i]), "References: name, phone and email?"), "Person 1; Person 2; Person 3");
  is("however many are asked for", find([["References: name, phone and email?", FLAT]], "Two references: name, phone and email?"), FLAT);
  is("the person themself, saved as their own reference by mistake, is never filled in", find([...me, ["Reference #1 for Toshiba: name, phone and email?", "Sam Lee, 555 010 1234, sam@example.com"]], "Reference #1 for Acme: name, phone and email?", "Acme"), null);
  is("a second reference is not the first one again", find([["References: name, phone and email?", ada]], "Reference #2: name, phone and email?"), null);
  is("(Yes/No) and the employer make no difference", find([["Do you need sponsorship?", "No"]], "Do you need sponsorship at Acme? (Yes/No)", "Acme"), "No");
  for (const [q, saved, company] of [["Reference phone number", [["Phone number", "555"]]], ["Your reference's email", me], ["Reference #1's phone", me], ["Phone", [["Reference phone", "555"]]], ["Emergency contact phone", me], ["Do you need relocation?", [["Do you need sponsorship?", "Yes"]]], ["Do you agree to a credit check? (Yes/No)", [["Do you agree to a background check? (Yes/No)", "Yes"]]],
    ["Do you have 3 years of experience?", [["Do you have 2 years of experience?", "Yes"]]], ["Are you a U.S. citizen? (Yes/No)", [["Are you an E.U. citizen? (Yes/No)", "Yes"]]], ["Can you work without sponsorship?", [["Can you work with sponsorship?", "Yes"]]],
    ["Why do you want to work at Acme?", [["Why do you want to work at Toshiba?", "Laptops"]], "Acme"], ["Have you worked at Acme? (Yes/No)", [["Have you worked at Toshiba? (Yes/No)", "Yes"]], "Acme"], ["電話番号?", [["住所?", "Lisbon"]]], ["", me]]) is(`"${q}" is not filled in from "${saved[0][0]}"`, find(saved, q, company), null);
  { const groups = new Function("return " + range("const APP_GROUPS = ", "const SWE_QS = ").replace("const APP_GROUPS = ", ""))().flatMap(g => g.qs.map(([, q], i) => [q, "answer " + q])), w = world({saved: groups.map(([q, a]) => ({q, a}))}), t0 = Date.now();
    is("each question of the setup form finds its own answer", groups.filter(([q, a]) => (w.P.savedAnswer(q) || {}).a !== a.replace(/ {2,}/g, " ")).map(x => x[0]), []); check("and quickly: this runs on every redraw", (Date.now() - t0) / groups.length < 25, (Date.now() - t0) / groups.length); }
  is("what was found before is still found", [find(me, "Phone"), find(me, "Your phone?"), find([["Website or portfolio", "https://sam.example.com"]], "Your portfolio website"), find([["Expected graduation date", "May 2028"]], "What is your graduation date?"), find([["Are you a US citizen?", "No"]], "Are you a U.S. citizen? (Yes/No)")], ["+1 (555) 010-1234", "+1 (555) 010-1234", "https://sam.example.com", "May 2028", "No"]);
}
{
  const w = world({saved: [...ME, {q: "Reference #1 for Toshiba: name, phone and email?", a: "Sam Lee, 555 010 1234"}]}); await w.P.ask([["References: name, phone and email?", THREE]], "Acme"); is("a good answer takes the place of the mistaken ones", w.P.answers.slice(3).map(x => [x.q, x.a]), [["References: name, phone and email?", FLAT]]);
  await w.P.ask([["Reference #1 for Acme: name, phone and email?", "Ada Example, 555-010-2001, ada@example.com"]], "Acme"); is("one of them picked for a form that wants one: all three stay saved", w.P.answers.slice(3).map(x => x.a), [FLAT]);
  await w.P.ask([["Reference #4 for Acme: name, phone and email?", "Dee Fake, dee@example.com"]], "Acme"); is("one more is added to them", w.P.answers.slice(3).map(x => x.a), [FLAT + "; Dee Fake, dee@example.com"]);
  await w.P.ask([["Phone for Acme", "555 010 9999"], ["Why do you want to work at Acme?", "Robots"], ["Phone #2", "555 010 8888"]], "Acme"); is("the employer stays only where the answer is about it, and Phone #2 is not Phone", w.P.answers.slice(1).filter(x => /phone|why/i.test(x.q) && !/Ref/.test(x.q)).map(x => [x.q, x.a]), [["Phone", "555 010 9999"], ["Why do you want to work at Acme?", "Robots"], ["Phone #2", "555 010 8888"]]);
  await w.P.ask([["Телефон", "1"], ["Город", "2"]]); is("two questions in another alphabet are both kept", w.P.answers.slice(-2).map(x => x.a), ["1", "2"]);
  is("line breaks between people are kept apart when read, others are flattened", W0.P.cleanAnswers([{q: "References", a: "Ada,\r\n\r\nBob\n"}, {q: "Phone", a: "1\n2"}]).map(x => x.a), ["Ada; Bob", "1 2"]);
  const person = i => `Prof. Maria Example-Longname ${i}, Associate Professor of Mechanical Engineering, Example State University, +1 555 010 200${i}, maria.longname${i}@engineering.example.edu, taught me thermodynamics`, all = [1, 2, 3].map(person).join("\n"), long = world(); long.type(all); await long.press(ask(CASE.slice(0, 3)));
  check("three long references fit, whole, everywhere", all.length > 500 && JSON.parse(long.files[0].text).answers[0].a === all.replace(/\n/g, "; ") && world({saved: JSON.parse(long.files[0].text).answers}).P.savedAnswer("References: name, phone and email?").a.endsWith("thermodynamics") && long.heard[0].a.endsWith("thermodynamics"), [all.length]);
}

console.log(failed ? `\n${failed} check${failed === 1 ? "" : "s"} failed` : "\nAll answers-right-away checks passed");
process.exit(failed ? 1 : 0);
