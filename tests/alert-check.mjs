// The system alert for a job that waits for you: sent only where a status is written, collected for 1.5 s, one alert with the count. The pieces are cut out of workamigo.html, so this checks the code people actually get; Claude, Chrome
// and the app's storage are stand-ins.
//   node tests/alert-check.mjs        (exit code 1 if a check fails)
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
let HOST = null; const applyGate = async () => true, goApply = () => {}, pressSet = () => {}; let applyStarting = false;
const rememberAnswer = (q, a) => { log.remembered.push([q, a]); return Promise.resolve(); }, saveDoc = async f => f.name;
`;
const cut = ["function lsGet(", "function lsSet(", "function loadChat(", "function saveChat(", "function numsIn(", "const saveNums = ", "function fillState(", "const fillKey = ",
  "const upNext = ", "const linedUp = ", "const heard = ", "const hearing = ", "const answerSent = ", "function pressContinue(", "function nextUp(", "function heardAnswer(",
  "async function useAnswer(", "async function answerAll(", "const ALERT_WAIT", "let alertSet", "function alertNew(", "function alertSend(", "async function fillHere("].map(piece).join("\n");
const T = new Function("localStorage", "setTimeout", `${prelude}\n${cut}\nreturn {setHost: h => { HOST = h; }, alertNew, filling, drafts, log, upNext, numsIn, fillState, lsSet, loadChat, linedUp, heard, answerSent, pressContinue, nextUp, heardAnswer, answerAll, fillHere,
  setApply: f => { applyAgain = f; }, setRun: f => { onRun = f; }, setView: v => { lastView = v; }};`)(localStorage, setTimeout);

const job = (n, company, extra) => ({n, company, role: "Intern", url: "https://example.com/job" + n, ...extra});
const L = "list1", r = {key: "job-shortlist"};
const items = [job(1, "Example Robotics"), job(2, "Made-up Cloud", {questions: [{q: "Your expected graduation date", file: false}]}), job(3, "Sample Motors"), job(4, "Fake Fintech")];
const v = {listId: L, sid: "", items, r};
T.setView(v);
const answered = () => [...T.numsIn("answered", L)];
const bubbles = () => T.loadChat(L).map(m => m.text);

const job = (n, company, extra) => ({n, company, role: "Intern", url: "https://example.com/job" + n, ...extra});
const L = "list1", r = {key: "job-shortlist"};
const items = [job(1, "Example Robotics"), job(2, "Made-up Cloud"), job(3, "Sample Motors")];
const v = {listId: L, sid: "", items, r};
T.setView(v);
T.setApply(() => true);
// --- 8. the system alert: told only where a status is written, collected, one for the count --------------------------
{
  const sleep = ms => new Promise(r => setTimeout(r, ms)), told = [];
  let boom = false, lost = 0; process.on("unhandledRejection", () => { lost++; });
  const host = {notify: (what, n) => { told.push([what, n]); return boom ? Promise.reject(new Error("refused")) : Promise.resolve(true); }};
  const ready = (n, y) => ({sid: "s" + n, res: {jobs: [y || {n, status: "ready", form_url: "https://example.com/apply/" + n}]}});
  const reset = () => { store.clear(); T.upNext.length = 0; T.filling.clear(); told.length = 0; };
  T.setApply((v2, it, extra) => T.fillHere(v2, [it], extra));
  // the run answers by the order it is asked in
  const order = []; const runFor = ends => async (file, text) => { await tick(); if (file === "prepare.md"){ const n = order.shift(); return ready(n); } return ready(0, ends.shift()); };
  T.setHost(host);
  reset(); order.push(1, 3);
  T.setRun(runFor([{n: 1, status: "review", written: []}, {n: 3, status: "question", questions: [{q: "Phone", file: false}]}]));
  await T.fillHere(v, [items[0], items[2]]); await sleep(200);
  check("two jobs that need you: nothing is sent while it still collects", told.length === 0, told);
  await sleep(1500);
  check("then one alert with the count of both", told.length === 1 && told[0][0] === "needs" && told[0][1] === 2, told);
  reset(); order.push(1);
  T.setRun(runFor([{n: 1, status: "failed", note: "The page broke."}]));
  await T.fillHere(v, [items[0]]); await sleep(1700);
  check("a failed job is told too", told.length === 1 && told[0][1] === 1, told);
  reset(); order.push(1, 3);
  T.setRun(runFor([{n: 1, status: "submitted"}, {n: 3, status: "skipped", note: "Not for you."}]));
  await T.fillHere(v, [items[0], items[2]]); await sleep(1700);
  check("submitted and skipped jobs say nothing", told.length === 0, told);
  reset(); order.push(1);
  T.setRun(runFor([{n: 1, status: "review", written: []}]));
  await T.fillHere(v, [items[0]]); await sleep(1700); order.push(3);
  T.setRun(runFor([{n: 3, status: "review", written: []}]));
  await T.fillHere(v, [items[2]]); await sleep(1700);
  check("a later one is its own alert", told.length === 2 && told[1][1] === 1, told);
  reset(); boom = true; order.push(1);
  T.setRun(runFor([{n: 1, status: "review", written: []}]));
  await T.fillHere(v, [items[0]]); await sleep(1700); await sleep(50);
  check("an alert the app refuses is dropped quietly", told.length === 1 && lost === 0, {told, lost}); boom = false;
  reset(); T.setHost({}); order.push(1);
  T.setRun(runFor([{n: 1, status: "review", written: []}]));
  await T.fillHere(v, [items[0]]); await sleep(1700);
  check("an older app without notify: nothing, no error", told.length === 0 && T.log.errors.length === 0, T.log.errors);
  reset(); T.setHost(null); order.push(1);
  T.setRun(runFor([{n: 1, status: "review", written: []}]));
  const ok = await T.fillHere(v, [items[0]]); await sleep(1700);
  check("outside the app (no HOST) the card is all there is: no alert, no error", ok === true && told.length === 0, told);
  reset(); T.setHost(host);
  for (let i = 1; i <= 120; i++) T.alertNew({listId: "big", r: {key: "k"}}, {n: i}, "review");
  await sleep(1700);
  check("the count is a whole number from 1 to 99", told.length === 1 && told[0][1] === 99, told);
  reset(); T.alertNew(v, items[0], "skipped"); T.alertNew(v, items[0], "submitted"); T.alertNew(v, items[0], "new"); await sleep(1700);
  check("only question, signin, review and failed count", told.length === 0, told);
  const SRC = n => piece(n);
  check("a redraw, a restart and settleJob can't send one: only put and continueSignin write an alert", !SRC("function render(){").includes("alertNew") && !SRC("function settleJob(").includes("alertNew") && !SRC("function drawDetail(").includes("alertNew")
    && /const put = \(it, s\) => \{[^]*?alertNew\(v, it, s\.status\);/.test(page) && /st\[n\] = s; lsSet\("fill:" \+ id, JSON\.stringify\(st\)\);\n\s+alertNew\(v, it, status\);/.test(page));
  T.setHost(null);
}
console.log(failed ? `\n${failed} check${failed === 1 ? "" : "s"} failed` : "\nAll answers-right-away checks passed");
process.exit(failed ? 1 : 0);
