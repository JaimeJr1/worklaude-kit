// Checks the box under the shortlist, "Anything else Claude should look for?": Save empties the box and shows a small
// popup with Undo, nothing is saved while the popup is there, Undo puts the words back in the box, and when the popup
// goes the words are added to what is already saved.
// The pieces are cut out of worklaude.html, so this checks the code people actually get.
//   node tests/also-check.mjs     run the checks (exit code 1 if one fails)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// a Windows checkout may turn line endings into \r\n; the cutting below works on \n
const page = fs.readFileSync(path.join(here, "..", "worklaude.html"), "utf8").replace(/\r\n/g, "\n");

// A const, a let or a one-line function is its line; a longer function ends at the first line that is just "}".
function piece(start){
  const i = page.indexOf("\n" + start);
  if (i < 0) throw new Error("not in the page: " + start);
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  if (/^(const|let) /.test(line) || line.split("{").length === line.split("}").length) return line;
  return page.slice(i + 1, page.indexOf("\n}\n", i + 1) + 2);
}

const results = [];
async function check(name, fn){
  let st = "PASS", detail = "";
  try { detail = (await fn()) || ""; } catch (e){ st = "FAIL"; detail = String(e && e.message || e).slice(0, 300); }
  results.push(st);
  console.log(`${st.padEnd(4)} ${name}${detail ? ": " + detail : ""}`);
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const same = (a, b, msg) => must(a === b, `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

const PIECES = ["const normQ = ", "const clean = ", "const ALSO_Q = ", "const LOOK_ICON = ", "let alsoNote = ", "let alsoWait = ", "const ALSO_MAX = ", "const ALSO_UNDO = ", "function alsoSaved(){",
  "function alsoHtml(v){", "function toast(html){", "async function saveAlso(){", "function undoAlso(){", "async function alsoKeep(){"];
const LOGIC = [...PIECES.map(piece), "return {alsoHtml, saveAlso, undoAlso, alsoKeep, alsoSaved, ALSO_Q, ALSO_MAX, ALSO_UNDO, note: () => alsoNote, waits: () => alsoWait && alsoWait.text, answers: () => answers};"].join("\n");

// One computer: what is saved, what is typed in the box, the popup, a clock the check moves by hand, and a save to
// Google Drive that works or fails.
function world({saved = "", fail = false} = {}){
  const drafts = new Map(), saves = [], pop = {innerHTML: "", hidden: true}, timers = [];
  let answers = [{q: "Do you need sponsorship?", a: "No", at: "x"}];
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const field = {value: "", focus(){}}; // the box itself, as it is on the screen
  const $ = id => id === "toast" ? pop : id === "also-in" ? field : null;
  const setTimeout = (fn, ms) => { const t = {fn, ms, on: true}; timers.push(t); return t; }, clearTimeout = t => { if (t) t.on = false; };
  const make = new Function("drafts", "esc", "isShortlist", "render", "saveAnswers", "answers", "$", "setTimeout", "clearTimeout", LOGIC);
  const app = make(drafts, esc, r => r.kind === "shortlist", () => {}, async () => { saves.push(1); if (fail) throw new Error("no Drive"); }, answers, $, setTimeout, clearTimeout);
  if (saved) app.answers().push({q: app.ALSO_Q, a: saved, at: "x"});
  const V = {r: {kind: "shortlist"}};
  const box = () => (app.alsoHtml(V).match(/id="also-in"[^>]* value="([^"]*)"/) || [])[1];
  const type = t => { drafts.set("also", t); field.value = t; };
  // the popup's time is up: run the timers still on
  const later = async () => { for (const t of timers.splice(0)) if (t.on){ t.on = false; await t.fn(); } };
  return {app, drafts, saves, pop, timers, field, V, box, type, later, html: () => app.alsoHtml(V)};
}

await check("Save empties the box and shows the popup with Undo; nothing is saved yet", async () => {
  const w = world(); w.type("Airbus");
  same(w.box(), "Airbus", "the box while typing");
  await w.app.saveAlso();
  same(w.box(), "", "the box after Save");
  same(w.field.value, "", "the box on the screen after Save, when nothing else on the screen changed");
  must(!w.pop.hidden && w.pop.innerHTML.includes("Got it: <b>Airbus</b>") && w.pop.innerHTML.includes('data-act="undoalso"'), "the popup: " + w.pop.innerHTML);
  same(w.app.alsoSaved(), "", "what is saved while the popup is there");
  same(w.saves.length, 0, "saves");
  same(w.timers.filter(t => t.on).map(t => t.ms).join(), String(w.app.ALSO_UNDO), "the popup's time");
  same(w.app.ALSO_UNDO, 10000, "10 seconds");
});
await check("when the popup goes, the words are saved and the popup is gone", async () => {
  const w = world(); w.type("Siemens");
  await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved(), "Siemens", "what is saved");
  must(w.pop.hidden && w.pop.innerHTML === "", "the popup is still there");
  same(w.saves.length, 1, "saves");
  same(w.box(), "", "the box");
  must(!w.html().includes("Siemens"), "the saved words stay on the screen under the box");
});
await check("Undo: nothing is saved, the words are back in the box, the popup is gone", async () => {
  const w = world({saved: "Boeing"}); w.type("Airbus");
  await w.app.saveAlso(); w.app.undoAlso();
  same(w.box(), "Airbus", "the box after Undo");
  must(w.pop.hidden, "the popup is still there");
  await w.later();
  same(w.app.alsoSaved(), "Boeing", "what is saved");
  same(w.saves.length, 0, "saves");
});
await check("Undo does not overwrite something newer typed in the box", async () => {
  const w = world(); w.type("Airbus");
  await w.app.saveAlso(); w.type("jobs in Chicago"); w.app.undoAlso();
  same(w.box(), "jobs in Chicago", "the box");
  same(w.app.alsoSaved(), "", "what is saved");
});
await check("a later Save adds to what is saved, it does not replace it", async () => {
  const w = world({saved: "Airbus"}); w.type("jobs in Chicago");
  await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved(), "Airbus, jobs in Chicago", "what is saved");
});
await check("a second Save while the popup is there saves the first at once; the popup is for the second", async () => {
  const w = world(); w.type("Airbus");
  await w.app.saveAlso(); w.type("jobs in Chicago"); await w.app.saveAlso();
  same(w.app.alsoSaved(), "Airbus", "saved after the second press");
  must(w.pop.innerHTML.includes("Got it: <b>jobs in Chicago</b>"), "the popup: " + w.pop.innerHTML);
  same(w.timers.filter(t => t.on).length, 1, "timers still on");
  await w.later();
  same(w.app.alsoSaved(), "Airbus, jobs in Chicago", "saved in the end");
});
await check("a search that starts, or the app closing, saves the waiting words right away", async () => {
  const w = world(); w.type("Airbus");
  await w.app.saveAlso(); await w.app.alsoKeep();
  same(w.app.alsoSaved(), "Airbus", "what is saved");
  must(w.pop.hidden, "the popup is still there");
  await w.later();
  same(w.saves.length, 1, "saved twice");
  const run = page.slice(page.indexOf("\nasync function runNow(key){"), page.indexOf("\nlet runWatch = "));
  must(run.indexOf("await alsoKeep()") > 0 && run.indexOf("await alsoKeep()") < run.indexOf('action:"run"'), "Find more jobs does not save the waiting words before it starts the search");
  must(/addEventListener\("pagehide", \(\) => \{ alsoKeep\(\); \}\)/.test(page), "closing the app does not save the waiting words");
});
await check("the box starts empty when something is already saved, and the screen says where to find it", () => {
  const w = world({saved: "Airbus"});
  same(w.box(), "", "the box");
  must(w.html().includes("open Settings (the gear in the menu)"), "no word on where the saved words are");
  must(/class="gear" data-act="page" data-key="manage" aria-label="Settings"/.test(page), "the menu has no gear any more");
});
await check("Save with an empty box saves nothing, and no popup shows", async () => {
  const w = world({saved: "Airbus"});
  await w.app.saveAlso();
  same(w.app.note(), "Type what to look for first.", "the note");
  must(w.pop.hidden && !w.app.waits(), "a popup shows");
});
await check("typing something already saved, or still in the popup, does not save it twice", async () => {
  const w = world({saved: "Airbus, jobs in Chicago"}); w.type("  airbus ");
  await w.app.saveAlso();
  same(w.box(), "", "the box");
  same(w.app.note(), "That is already saved.", "the note");
  must(w.pop.hidden, "a popup shows");
  w.type("Boeing"); await w.app.saveAlso(); w.type("boeing"); await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved(), "Airbus, jobs in Chicago, Boeing", "what is saved");
});
await check("part of a saved word is not taken for the same thing", async () => {
  const w = world({saved: "Airbus Defence"}); w.type("Air");
  await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved(), "Airbus Defence, Air", "what is saved");
});
await check("more than fits is not saved, and the typed text stays in the box", async () => {
  const w = world({saved: "a".repeat(290)}); w.type("jobs in Chicago");
  await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved().length, 290, "what is saved");
  same(w.box(), "jobs in Chicago", "the box");
  must(w.app.note().startsWith("That does not fit."), "the note: " + w.app.note());
  must(w.pop.hidden, "a popup shows");
});
await check("Google Drive fails: it is kept on this computer and the note says so", async () => {
  const w = world({fail: true}); w.type("Airbus");
  await w.app.saveAlso(); await w.later();
  same(w.app.alsoSaved(), "Airbus", "what is saved");
  must(w.app.note().startsWith("Kept on this computer"), "the note: " + w.app.note());
});
await check("what was typed is shown as text, never as page code", async () => {
  const w = world(); w.type('<img src=x onerror=1> "quoted"');
  await w.app.saveAlso();
  must(!w.pop.innerHTML.includes("<img") && w.pop.innerHTML.includes("&lt;img"), "typed code reached the popup");
});
await check("another routine's screen has no box", () => {
  same(world().app.alsoHtml({r: {kind: "news"}}), "", "the box");
});

const failed = results.filter(st => st === "FAIL").length;
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
