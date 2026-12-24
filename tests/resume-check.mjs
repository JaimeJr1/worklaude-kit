// Checks the Resume tab's own code: what Claude's answer may change, what happens before and after "Use this version",
// and a version made on another computer. Claude, Chrome, Drive and the disk are stand-ins.
//   node tests/resume-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
import { readPage, piece as pieceOf } from "./piece.mjs";
const page = readPage();
const piece = start => pieceOf(page, start);
const PIECES = ["const clean = ", "const NO_ACCESS", "const noAccess", "let resumeSaved", "let resumeWork", "let resumeErr", "const RESUME_STEPS", "function resumeDraft(){", "function saveDraft(d){", "const resumeStep = ", "function resumeDiff(was, now){", "const numbersIn = ",
  "function putEdits(html, edits){", "const RESUME_UNSAFE", "const RESUME_PROMPT", "async function askResume(", "async function tellResume(text){", "function undoResume(){", "async function useResume(){", "async function setResume(html, stamp){", "async function shareResume(", "let resumeNewer", "const resumeJudged", "async function newerResume(){", "const ownIds", "const ownFile", "const stampMs", "const stampOk",
  "const LOCKED = ", "async function fitPages(", "async function cvPages(path){", "async function fitCopy(cv){", "function resumeMode(){", "const cvName = ", "async function saveCvHere(file){", "const shaOf = ", "const driveHtml = ", "const htmlSha = ", "async function resumeNote(", "async function cvUpload(title, file){"].map(piece).join("\n") + "\n" + (i => page.slice(i + 1, page.indexOf("\n", i + 1)))(page.indexOf("\nconst DRIVE_MARK")); // its regex has a backtick in it, which piece() would take for a template
const make = new Function("W", `const {store, disk, desk, mcp, filling} = W, HOST = W.HOST || null, folderId = "F", DRIVE = "Google Drive", NOTES_FILE = "", fsPath = p => p, DOCX = "docx", drafts = new Map(), render = () => {}, talkDown = () => {}, checkChromeHere = () => {};
let chromeHere = null, resumeMaking = null, makerOn = false; const lsGet = k => store[k] ?? null, lsSet = (k, v) => { if (v == null) delete store[k]; else store[k] = String(v); };
const findClaude = async () => "claude", workDir = async () => ({dir: "/w", sep: "/"}), runClaude = (b, a, o) => W.claude(a, o), toPdf = async (h, p) => { if (W.nopdf) throw new Error("Chrome isn't installed"); disk[p] = "PDF:" + disk[h]; }, pdfPages = async p => W.pages(disk[p]);
const resumeLines = html => html.split(/<[^>]+>/).map(x => x.trim()).filter(Boolean);
${PIECES}
return {fitPages, fitCopy, tellResume, undoResume, useResume, newerResume, putEdits, resumeDiff, resumeDraft, drafts, saved: v => { if (v) resumeSaved = v; return resumeSaved; }, err: () => resumeErr, mode: resumeMode};`);
const b64 = s => Buffer.from(s, "latin1").toString("base64"), BASE = "<body><p>Sam Lee</p><p>Expected May 2026</p><p>GPA 3.6</p>", SHA = "aaaa";
function world(answers, more = {}){
  const W = {store: {cvHere: "cv.pdf", cvSha: SHA, resumeFor: SHA, resumeMode: SHA + ":asis"}, disk: {"/w/cv.pdf": "FIRST", "/w/base-resume.html": BASE, "/w/base-resume.pdf": "PDF:" + BASE}, asked: [], drive: [{id: "1", title: "CV - Sam"}], trashed: [], filling: new Map(), pages: () => 1, ...more};
  W.claude = async (args, o) => { W.asked.push({args, input: o.input}); const a = answers.shift(); return {code: 0, out: JSON.stringify({result: typeof a === "string" ? a : JSON.stringify(a)})}; };
  W.desk = {fs: {exists: async p => p in W.disk, readFile: async (p, enc) => enc === "base64" ? b64(W.disk[p]) : W.disk[p], writeFile: async (p, d) => { W.disk[p] = typeof d === "string" ? d : Buffer.from(d).toString("latin1"); }, rm: async p => { delete W.disk[p]; }}};
  W.mcp = {listTools: async () => ({fileArgs: false}), callTool: async (s, tool, a) => { if (W.nodrive) throw new Error("no answer");
    if (tool === "search_files"){ const q = /title contains '([^']+)'/.exec(a.query)[1]; return {payload: {files: W.drive.filter(f => f.title.includes(q))}}; }
    if (tool === "create_file"){ const f = {id: String(W.drive.length + 1), title: a.title, body: a.textContent, type: a.contentMimeType}; W.drive.push(f); return {payload: f}; }
    if (tool === "trash_file"){ W.trashed.push(a.fileId); return {}; } if (tool === "read_file_content") return {payload: {fileContent: W.drive.find(f => f.id === a.fileId).body}}; }};
  const P = make(W); P.saved({h: SHA, html: BASE, pages: 1}); return [P, W];
}
let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got))); if (!yes) bad++; };
const E = (a, b) => ({old: a, new: b}), last = P => P.resumeDraft().chat.at(-1), now = P => P.resumeDraft().steps.at(-1)?.html;

{ const [P, W] = world([{say: "Done.", edits: [E("Expected May 2026", "May 2026"), E("GPA 3.6", "GPA 3.8")]}]);
  await P.tellResume("I graduated, GPA 3.8");
  is("the change is a new version", now(P), "<body><p>Sam Lee</p><p>May 2026</p><p>GPA 3.8</p>");
  is("the lines before and after", last(P).lines, [["Expected May 2026", "May 2026"], ["GPA 3.6", "GPA 3.8"]]);
  is("a number they gave isn't questioned", last(P).nums, []);
  is("nothing that is sent has changed yet", [W.disk["/w/cv.pdf"], W.disk["/w/base-resume.html"], W.drive.length], ["FIRST", BASE, 1]);
  is("Claude gets no tools, and the resume as text it reads", [W.asked[0].args.includes("--tools="), W.asked[0].args.join(" ").includes("Sam Lee"), W.asked[0].input.includes("Sam Lee")], [true, false, true]);
  P.undoResume(); is("Undo", [P.resumeDraft().steps.length, last(P).undone], [0, 1]); }
{ const [P] = world([{say: "Done.", edits: [E("GPA 3.6", "GPA 3.6, top 5% of class")]}]); await P.tellResume("make it better"); is("a number Claude came up with is pointed out", last(P).nums, ["5"]); }
{ const [P] = world([{say: "Did you graduate?", edits: []}]); await P.tellResume("what is old?"); is("a question changes nothing", [P.resumeDraft().steps.length, last(P).say, last(P).lines], [0, "Did you graduate?", undefined]); }
{ const [P, W] = world([{say: "x", edits: [E("not there", "y")]}, {say: "Done.", edits: [E("GPA 3.6", "GPA 3.7")]}]); await P.tellResume("GPA is 3.7"); is("a line that isn't found is asked for again", [W.asked.length, /not in the resume/.test(W.asked[1].input), now(P).includes("3.7")], [2, true, true]); }
{ const x = {say: "x", edits: [E("not there", "y")]}, [P, W] = world([x, x, x]); await P.tellResume("GPA is 3.7"); is("never found: nothing changes, and their words come back", [P.resumeDraft().steps.length, last(P).err, W.asked.length, P.drafts.get("resume")], [0, 1, 3, "GPA is 3.7"]); }
{ const [P, W] = world([{say: "long", edits: [E("GPA 3.6", "LONG LONG")]}, {say: "short", edits: [E("GPA 3.6", "SHORT")]}], {pages: t => /LONG/.test(t) ? 2 : 1}); await P.tellResume("add a lot"); is("over a page: shortened by itself", [W.asked.length, now(P).includes("SHORT"), last(P).pages], [2, true, undefined]); }
for (const x of ["<script>alert(1)</script>", "<img src=x onerror=a()>", '<b onclick="a()">x</b>', "<i style='background:url(http://x)'>x</i>"]){ const [P] = world([{say: "x", edits: [E("GPA 3.6", x)]}]); await P.tellResume("hi"); is("left out: " + x.slice(0, 24), [P.resumeDraft().steps.length, last(P).err], [0, 1]); }
{ const [P] = world(["You've hit your usage limit"]); await P.tellResume("hi"); is("out of usage is said plainly", last(P).say, "Your Claude plan is out of usage for now. Nothing was changed."); }

const NEW = {say: "Done.", edits: [E("GPA 3.6", "GPA 3.8")]}, GOT = "<body><p>Sam Lee</p><p>Expected May 2026</p><p>GPA 3.8</p>";
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); await P.useResume(); await new Promise(r => setTimeout(r, 5));
  is("Use this version: forms get it", [W.disk["/w/cv.pdf"], W.disk["/w/base-resume.html"]], ["PDF:" + GOT, GOT]);
  is("the file they chose themselves is kept", W.disk["/w/first-cv.pdf"], "FIRST");
  is("tailoring stays as they had it", [P.mode(), W.store.resumeFor === W.store.cvSha, W.store.cvSha !== SHA], ["asis", true, true]);
  is("Drive: the search's CV and one for other computers", [W.drive.slice(1).map(f => f.title.replace(/__.*/, "__")), W.trashed], [["my-resume__", "CV - Sam"], ["1"]]);
  is("the draft is empty again, the old one can come back", [P.resumeDraft().steps.length, W.store.resumeBack === BASE, last(P).back], [0, true, 1]);
  const [Q, V] = world([]); V.drive = W.drive; is("another computer takes it over", [await Q.newerResume(), V.disk["/w/base-resume.html"], Q.mode()], [true, GOT, "asis"]); is("only once", await Q.newerResume(), false); is("not where it was made", await P.newerResume(), false); }
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); await P.useResume(); is("today's page writes no note file next to the copy", "/w/base-resume.json" in W.disk, false); }
{ const [P, W] = world([NEW], {HOST: {name: "App"}}); await P.tellResume("GPA 3.8"); await P.useResume(); const n = JSON.parse(W.disk["/w/base-resume.json"] || "{}");
  is("the app notes the approved copy, for its next run (fingerprints only)", [n.ok, n.cv === W.store.cvSha, typeof n.html, Object.keys(n).sort()], [true, true, "string", ["cv", "html", "ok", "v"]]); }
const drived = h => h.replace(/\\/g, "\\\\").replace(/([<>*_`~])/g, "\\$1"); // what Drive's text reader does to a page
{ const [Q, V] = world([], {drive: [{id: "1", title: "CV - Sam"}, {id: "7", title: "my-resume__" + new Date(Date.now() - 36e5).toISOString().replace(/[:.]/g, "-") + ".html", body: drived("<html><body><p>a*b_c</p></body></html>")}]});
  is("a page from another computer comes back from Drive's reader as it was", [await Q.newerResume(), V.disk["/w/base-resume.html"]], [true, "<html><body><p>a*b_c</p></body></html>"]);
  const [R, X] = world([], {drive: [{id: "1", title: "CV - Sam"}, {id: "7", title: "my-resume__" + new Date(Date.now() - 36e5).toISOString().replace(/[:.]/g, "-") + ".html", body: "Sorry, I can't read that file."}]});
  is("something that isn't a page replaces nothing", [await R.newerResume(), X.disk["/w/base-resume.html"], X.disk["/w/cv.pdf"]], [false, BASE, "FIRST"]); }
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); W.nopdf = true; await P.useResume(); is("no PDF: everything stays as it was", [W.disk["/w/cv.pdf"], W.disk["/w/base-resume.html"], W.store.cvSha, P.resumeDraft().steps.length, P.err()], ["FIRST", BASE, SHA, 1, "Chrome isn't installed. Nothing was changed"]); }
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); W.filling.set("x", [1]); await P.useResume(); is("not while Apply is using it", [W.disk["/w/cv.pdf"], P.resumeDraft().steps.length], ["FIRST", 1]); }
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); W.nodrive = true; await P.useResume(); is("Drive is out: used here, and it says so", [W.disk["/w/base-resume.html"] === GOT, /Google Drive didn't answer/.test(last(P).say)], [true, true]); }
{ const [P, W] = world([NEW], {drive: []}); await P.tellResume("GPA 3.8"); await P.useResume(); is("no CV of the search in the folder: it says so", /still reads the CV/.test(last(P).say), true); }
{ const [P, W] = world([NEW]); await P.tellResume("GPA 3.8"); W.store.cvSha = "bbbb"; is("another CV chosen: the draft is dropped", P.resumeDraft().steps.length, 0); }
{ const over = h => Number((/data-fit="([\d.]+)"/.exec(h) || [])[1] || 1) > .92 ? 2 : 1, CV = "/Type /Pages /Count 1", [P, W] = world([], {pages: t => t === CV ? 1 : over(t)}); W.disk["/w/cv.pdf"] = CV;
  const f = await P.fitCopy({path: "/w/cv.pdf"}); is("a copy that runs over is made smaller until it fits", [f.pages, /data-fit="0.91"/.test(f.html), W.disk["/w/base-resume.html"] === f.html, W.disk["/w/base-resume.pdf"] === "PDF:" + f.html, "/w/resume-draft.html" in W.disk], [1, true, true, true, false]);
  const g = await P.fitPages(f.html, 1, "/w/x"); is("shrunk once, not twice over", (g.html.match(/data-fit/g) || []).length, 1); }
{ const [P, W] = world([], {pages: () => 2}); const f = await P.fitCopy({path: "/w/cv.pdf"}); is("a CV that doesn't say its pages: left as it is", [f.html, f.pages], [BASE, 2]); }
{ const CV = "/Type /Pages /Count 2", [P, W] = world([], {pages: () => 2}); W.disk["/w/cv.pdf"] = CV; is("a CV of two pages keeps two", (await P.fitCopy({path: "/w/cv.pdf"})).html, BASE); }
process.exit(bad ? 1 : 0);
