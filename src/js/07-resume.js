// --- the Resume tab ---
// Your resume on screen, and a chat beside it to say what to change. It works on the editable copy (base-resume.html).
// A change is a new version you look at first: nothing you send uses it until you press Use this version. Claude gets the
// resume's text and gives back the lines to change; it has no tools, and this page puts the lines in.
let resumeSaved = null;   // {h, html, pages}: the copy Apply uses, as read from this computer
let resumeWork = "";      // "" | "read" | "ask" | "save"
let resumeErr = "";
const RESUME_STEPS = 10, RESUME_TALK = 30, RESUME_ASKS = ["What looks out of date?", "Make the wording stronger", "Make it shorter"];
function resumeDraft(){ // {h, steps: [{html, pages}], chat}: the versions not used yet. Another CV chosen since: start over
  let d = null; try { d = JSON.parse(lsGet("resumeDraft") || "null"); } catch {}
  return d && d.h === lsGet("cvSha") && Array.isArray(d.steps) && Array.isArray(d.chat) ? d : {h: lsGet("cvSha") || "", steps: [], chat: []};
}
function saveDraft(d){ d.steps = d.steps.slice(-RESUME_STEPS); d.chat = d.chat.slice(-RESUME_TALK); lsSet("resumeDraft", JSON.stringify(d)); }
const resumeStep = d => d.steps[d.steps.length - 1] || resumeSaved;
async function loadResume(){ // the saved copy; made from the CV first when there is none yet
  if (resumeWork || !canRead() || !cvName()) return;
  resumeWork = "read"; resumeErr = "";
  try {
    await newerResume();
    const cv = await cvHere(); if (!cv) throw new Error("Your CV isn't on this computer any more. Choose it again");
    const h = await cvSha(cv), {dir, sep} = await workDir(), base = dir + sep + "base-resume.html";
    if ((lsGet("resumeFor") !== h || !(await desk.fs.exists(base))) && HOST) await adoptCopy(h); // one that is already approved (here or in Drive) is not made again
    if (lsGet("resumeFor") !== h || !(await desk.fs.exists(base))){
      if (resumeMaking && resumeMaking !== "busy") throw new Error(resumeMaking.replace(/\.$/, ""));
      if (resumeMaking !== "busy") makeResume(); // about 2 minutes; the screen is drawn again when it's done
    } else {
      if (!(await desk.fs.exists(dir + sep + "base-resume.pdf"))) await toPdf(base, dir + sep + "base-resume.pdf");
      resumeSaved = {h, ...(await fitCopy(cv))};
    }
  } catch (e){ resumeErr = noAccess(e) ? "Full access is off for this app" : String(e && e.message || e).slice(0, 160); }
  resumeWork = ""; render();
}
const RESUME_BLOCKS = "h1,h2,h3,h4,p,li,div,td,dt,dd";
const resumeBlocks = root => [...root.querySelectorAll(RESUME_BLOCKS)].filter(x => !x.querySelector(RESUME_BLOCKS) && clean(x.textContent));
const lineOf = x => { const parts = [...x.childNodes].filter(n => clean(n.textContent)); // "Intern" and the date at the other end of its line are two pieces
  return clean(parts.length > 1 && parts.every(n => n.nodeType === 1) ? parts.map(n => clean(n.textContent)).join(" · ") : x.textContent).replace(/\s+/g, " "); };
const resumeLines = html => resumeBlocks(new DOMParser().parseFromString(html, "text/html").body).map(lineOf);
function resumeDiff(was, now){ // [[line before, line after]], "" where one was added or taken out
  const left = was.slice(), added = [];
  for (const l of now){ const i = left.indexOf(l); if (i >= 0) left.splice(i, 1); else added.push(l); }
  const words = s => new Set(s.toLowerCase().match(/[\p{L}\d]+/gu) || []), alike = (a, b) => { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.max(1, Math.min(x.size, y.size)); };
  const out = added.map(a => { let best = -1, top = .3; left.forEach((l, i) => { const k = alike(l, a); if (k > top){ top = k; best = i; } }); return [best < 0 ? "" : left.splice(best, 1)[0], a]; });
  return out.concat(left.map(l => [l, ""]));
}
const numbersIn = s => (String(s).match(/\d[\d.,]*/g) || []).map(n => n.replace(/[.,]+$/, ""));
function putEdits(html, edits){ // each old text has to be there exactly once
  const bad = []; let out = html;
  for (const e of Array.isArray(edits) ? edits.slice(0, 60) : []){
    const a = e && e.old, b = e && e.new;
    if (typeof a !== "string" || typeof b !== "string" || !a || out.split(a).length !== 2) bad.push(String(a || "").slice(0, 120)); else out = out.split(a).join(b);
  }
  return {html: out, bad};
}
const RESUME_UNSAFE = /<\s*(script|iframe|object|embed|link|meta|base|img|svg|form)\b|\son\w+\s*=|javascript:|url\s*\(|@import/gi;
const RESUME_PROMPT = pages => `You help one person keep their resume right. The input holds today's date, their resume as HTML, their own notes if they keep any, and your conversation so far. Do what their last message asks.
- True facts only: from the resume, the notes, or what they told you. Never make up a number, date, employer, skill or result, and never make a claim bigger than it was. If a change needs something you don't know, ask for it in "say" and leave that change out.
- Change only what they ask for. Keep the look, the order, the tags and the classes. A new bullet point copies the tags of the ones beside it.
- It has to stay on ${pages} page${pages === 1 ? "" : "s"}. If something has to go to make room, take the least important thing and say what it was.
- If they ask a question, answer it and change nothing. For what is out of date, compare it with today's date and the notes, and name the lines.
- say: plain words to them, at most 2 short sentences. For a list, one short line first and then at most 5 lines that start with "- ". No HTML.
- edits: "old" is copied exactly from the resume's HTML, long enough to be there only once; "new" replaces it. No change: an empty list.
Reply with this JSON and nothing else: {"say":"","edits":[{"old":"","new":""}]}`;
async function askResume(bin, dir, html, pages, notes, chat, fix){
  const said = chat.map(c => c.me ? `They: ${c.me}` : `You: ${c.say || ""}${c.undone ? " (they undid this change)" : ""}`).join("\n");
  const input = `===TODAY===\n${new Date().toLocaleDateString("en-CA")}\n\n===RESUME===\n${html}\n\n${notes ? `===NOTES===\n${notes}\n\n` : ""}===CONVERSATION===\n${said}${fix ? `\n\n===FIX===\n${fix}` : ""}`;
  const r = await runClaude(bin, ["-p", "--model", "sonnet", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools=", "--", RESUME_PROMPT(pages)], {cwd: dir, input}, 4*6e4);
  let txt = "", got = null; try { txt = String(JSON.parse(String(r.out).trim()).result || ""); got = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch {}
  if (!got || typeof got !== "object" || (!got.say && !(got.edits || []).length)) throw new Error(/limit/i.test(txt) ? "Your Claude plan is out of usage for now" : "Claude didn't answer");
  return got;
}
async function tellResume(text){
  text = String(text || "").trim().slice(0, 2000);
  if (!text || resumeWork || !resumeSaved) return;
  const d = resumeDraft(); d.chat.push({me: text}); saveDraft(d); drafts.delete("resume"); resumeWork = "ask"; resumeErr = ""; render(); talkDown();
  try {
    const bin = await findClaude(), {dir, sep} = await workDir(), was = resumeStep(d), limit = resumeSaved.pages || 1, file = dir + sep + "resume-draft";
    let notes = ""; try { if (NOTES_PATH && await desk.fs.exists(fsPath(NOTES_PATH))) notes = String(await desk.fs.readFile(fsPath(NOTES_PATH), "utf8")).slice(0, 60000); } catch {}
    let got = null, now = was.html, pages = was.pages, fix = "";
    for (let i = 0; i < 3; i++){ // a second look when a line wasn't found, or when it no longer fits
      got = await askResume(bin, dir, was.html, limit, notes, d.chat, fix);
      const put = putEdits(was.html, got.edits), unsafe = s => (s.match(RESUME_UNSAFE) || []).length;
      if (put.bad.length){ fix = `These "old" texts were not in the resume's HTML exactly once: ${JSON.stringify(put.bad)}. Send the whole answer again, with "old" copied exactly.`; now = null; continue; }
      if (unsafe(put.html) > unsafe(was.html)) throw new Error("The change held something other than text, so it was left out");
      now = put.html; pages = was.pages; if (now === was.html) break;
      await desk.fs.writeFile(file + ".html", now, "utf8");
      pages = await toPdf(file + ".html", file + ".pdf").then(() => pdfPages(file + ".pdf")).catch(() => 0);
      if (pages <= limit) break;
      fix = `With your last edits (${JSON.stringify(got.edits).slice(0, 6000)}) the resume runs to ${pages} pages. It has to fit on ${limit}. Send the whole answer again with shorter wording, and take out the least important line if you must.`;
    }
    if (now === null) throw new Error("Claude couldn't place the change");
    if (pages > limit){ const f = await fitPages(now, limit, file, .9).catch(() => null); if (f){ now = f.html; pages = f.pages; } } // a line over: a little smaller
    const lines = now === was.html ? [] : resumeDiff(resumeLines(was.html), resumeLines(now)), known = new Set(numbersIn([was.html, notes, ...d.chat.map(c => c.me || "")].join(" ")));
    const c = {say: String(got.say || "").trim().slice(0, 1200)};
    if (now !== was.html){
      d.steps.push({html: now, pages}); c.lines = lines.slice(0, 12); c.more = Math.max(0, lines.length - 12);
      c.nums = [...new Set(lines.flatMap(l => numbersIn(l[1])).filter(n => !known.has(n)))].slice(0, 6); if (pages > limit) c.pages = pages;
    }
    d.chat.push(c);
  } catch (e){ d.chat.push({say: `${String(e && e.message || e).replace(/^\w*Error: /, "").replace(/\.$/, "").slice(0, 160)}. Nothing was changed.`, err: 1}); if (!drafts.get("resume")) drafts.set("resume", text); }
  saveDraft(d); resumeWork = ""; render(); talkDown();
}
function undoResume(){
  const d = resumeDraft(); if (resumeWork || !d.steps.length) return;
  d.steps.pop(); const c = d.chat.filter(x => x.lines && !x.undone).pop(); if (c) c.undone = 1;
  saveDraft(d); render();
}
async function useResume(){ // the new version becomes this computer's CV, and the one your search and your other computers read
  const d = resumeDraft(), v = d.steps[d.steps.length - 1];
  if (!v || resumeWork) return;
  if (filling.size){ resumeErr = "Apply is using your resume right now. Press this again when it's done"; render(); return; }
  resumeWork = "save"; resumeErr = ""; render();
  try {
    const {dir, sep} = await workDir(), old = resumeSaved && resumeSaved.html, stamp = new Date().toISOString();
    await setResume(v.html, stamp);
    if (old) lsSet("resumeBack", old);
    lsSet("resumeDraft", null);
    const at = await shareResume(v.html, stamp, dir, sep);
    const n = resumeDraft(); n.chat = [{say: at === "all" ? "Done. Apply and your job search use this version from now on." : at === "apply" ? "Done. Apply uses this version from now on. Your job search still reads the CV in your Google Drive." : "Done. Apply on this computer uses this version from now on. Google Drive didn't answer, so your job search still reads the old one.", back: old ? 1 : 0}]; saveDraft(n);
  } catch (e){ resumeErr = (noAccess(e) ? "Full access is off for this app" : String(e && e.message || e).replace(/\.$/, "").slice(0, 160)) + ". Nothing was changed"; }
  resumeWork = ""; chromeHere = null; render(); checkChromeHere();
}
async function setResume(html, stamp){ // the PDF is made first: if that fails, the old one stays
  const {dir, sep} = await workDir(), mode = resumeMode(), tmp = dir + sep + "resume-draft", name = cvName() || "Resume.pdf", keep = dir + sep + "first-" + name;
  await desk.fs.writeFile(tmp + ".html", html, "utf8"); await toPdf(tmp + ".html", tmp + ".pdf");
  const bytes = Uint8Array.from(atob(await desk.fs.readFile(tmp + ".pdf", "base64")), c => c.charCodeAt(0));
  if (cvName() && !(await desk.fs.exists(keep))) await desk.fs.writeFile(keep, Uint8Array.from(atob(await desk.fs.readFile(dir + sep + name, "base64")), c => c.charCodeAt(0))); // the file you chose yourself is never lost
  await desk.fs.writeFile(dir + sep + "base-resume.html", html, "utf8"); await desk.fs.writeFile(dir + sep + "base-resume.pdf", bytes);
  await saveCvHere(new File([bytes], name, {type: "application/pdf"}));
  const h = lsGet("cvSha"); lsSet("resumeFor", h); lsSet("resumeMode", `${h}:${mode || "tailor"}`); lsSet("resumeStamp", stamp);
  await resumeNote(h, true).catch(() => {}); // the app: another run of it finds this copy approved
  resumeSaved = {h, html, pages: await pdfPages(dir + sep + "base-resume.pdf").catch(() => 1)};
  for (const x of [".html", ".pdf"]) await desk.fs.rm(tmp + x, {force: true}).catch(() => {});
}
async function shareResume(html, stamp, dir, sep){ // "all" | "apply": no CV of the job search in the Worklaude folder | "here": Drive didn't answer
  if (!folderId || !mcp) return "here";
  try {
    const find = async q => { const r = await mcp.callTool(DRIVE, "search_files", {query: `parentId = '${folderId}' and title contains '${q}' and trashed = false`, excludeContentSnippets: true, pageSize: 20}, {cache: false}); return (r.payload && r.payload.files) || []; };
    const olds = (await find("my-resume__")).filter(f => /^my-resume__/.test(f.title)), cvs = (await find("CV - ")).filter(f => /^CV - /.test(f.title));
    const made = await mcp.callTool(DRIVE, "create_file", {title: `my-resume__${stamp.replace(/[:.]/g, "-")}.html`, parentId: folderId, contentMimeType: "text/html", disableConversionToGoogleType: true, textContent: html});
    ownFile(made && made.payload && made.payload.id); resumeNewer = null;
    for (const f of olds) mcp.callTool(DRIVE, "trash_file", {fileId: f.id}).catch(() => {});
    if (!cvs.length) return "apply";
    const title = cvs[0].title, bytes = Uint8Array.from(atob(await desk.fs.readFile(dir + sep + "base-resume.pdf", "base64")), c => c.charCodeAt(0));
    await mcp.callTool(DRIVE, "create_file", await cvUpload(title, new File([bytes], title + ".pdf", {type: "application/pdf"})));
    for (const f of cvs) if (f.title === title) mcp.callTool(DRIVE, "trash_file", {fileId: f.id}).catch(() => {}); // it stays in Drive's trash for 30 days
    return "all";
  } catch { return "here"; }
}
let resumeNewer = null; // {id, stamp, html}: a resume in Drive that this computer did not write, waiting for a choice
const resumeJudged = new Set();
async function newerResume(){ // a version made elsewhere since: used here when this computer has none yet, otherwise offered
  if (!folderId || !mcp || filling.size) return false;
  try {
    const r = await mcp.callTool(DRIVE, "search_files", {query: `parentId = '${folderId}' and title contains 'my-resume__' and trashed = false and owner = 'me'`, excludeContentSnippets: true, pageSize: 20, orderBy: "createdTime desc"}, {cache: false});
    const at = f => (/^my-resume__(.+)\.html$/.exec(String(f.title || "")) || [])[1] || "", mine = String(lsGet("resumeStamp") || "").replace(/[:.]/g, "-");
    const hit = ((r.payload && r.payload.files) || []).filter(f => at(f) && stampOk(stampMs(f.title, /^my-resume__(.+)\.html$/))).sort((a, b) => Date.parse(b.createdTime) - Date.parse(a.createdTime))[0];
    if (!hit || at(hit) <= mine || ownIds().includes(hit.id) || (resumeNewer && resumeNewer.id === hit.id)) return false;
    if (mine && resumeJudged.has(hit.id)) return false; // the person looked at this one and kept their own
    const c = await mcp.callTool(DRIVE, "read_file_content", {fileId: hit.id}, {cache: false}), html = driveHtml(c.payload); // Drive's reader escapes some marks: they are taken out again
    if (!html) return false;
    if (mine){ resumeNewer = {id: hit.id, stamp: at(hit), html, made: hit.createdTime}; render(); return false; } // this computer has one: nothing changes until the person says so
    await setResume(html, at(hit)); return true;
  } catch { return false; }
}
async function useNewResume(){
  const n = resumeNewer; if (!n || resumeWork) return;
  resumeWork = "save"; render();
  try { await setResume(n.html, n.stamp); resumeNewer = null; } catch (e){ resumeErr = String(e && e.message || e).slice(0, 160) + ". Nothing was changed"; }
  resumeWork = ""; chromeHere = null; render(); checkChromeHere();
}
async function keepMyResume(){ // this computer's copy becomes the newest again
  const n = resumeNewer; if (!n || resumeWork) return;
  resumeJudged.add(n.id); resumeNewer = null; render();
  try {
    const {dir, sep} = await workDir(), html = resumeSaved ? resumeSaved.html : await desk.fs.readFile(dir + sep + "base-resume.html", "utf8"), stamp = new Date().toISOString();
    lsSet("resumeStamp", stamp); await shareResume(html, stamp, dir, sep);
  } catch {}
}
function lookAtNewResume(){ // shown in the Resume tab like any new version, with its changes marked
  const n = resumeNewer, old = resumeSaved && resumeSaved.html; if (!n) return;
  const d = resumeDraft(), lines = old ? resumeDiff(resumeLines(old), resumeLines(n.html)) : [];
  d.steps.push({html: n.html, pages: resumeSaved ? resumeSaved.pages : 1}); d.chat.push({say: "This is the version found in your Google Drive. Use this version to keep it, or Undo.", lines: lines.slice(0, 12), more: Math.max(0, lines.length - 12), nums: []});
  saveDraft(d); openPage("resume");
}
function newerCardHtml(){ // on every screen, above the page: a newer copy that this computer didn't write
  const bits = [];
  if (answersNewer){
    const d = answersNewer.diff, rows = d.slice(0, 5).map(x => `<li><b>${esc(x.q)}</b> ${x.was && x.now ? `was <q>${esc(x.was)}</q>, newer: <q>${esc(x.now)}</q>` : x.now ? `only in the newer one: <q>${esc(x.now)}</q>` : `not in the newer one (here: <q>${esc(x.was)}</q>)`}</li>`).join("");
    bits.push(`<div class="note"><p><b>A newer set of saved answers was found in your Google Drive.</b> It may come from your other computer. ${APP_NAME} keeps using the answers on this computer until you choose.</p>
      <ul class="steps">${rows}</ul>${d.length > 5 ? `<p class="sm">and ${d.length - 5} more.</p>` : ""}
      <div class="links"><button type="button" class="btn primary" data-act="answersnew">Use the new one</button><button type="button" class="btn" data-act="answerskeep">Keep mine</button></div></div>`);
  }
  if (resumeNewer){
    const when = Date.parse(resumeNewer.made) || Date.parse(String(resumeNewer.stamp).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, "T$1:$2:$3.$4Z")) || 0;
    bits.push(`<div class="note"><p><b>A newer version of your resume was found in your Google Drive.</b> It was changed on ${when ? esc(new Date(when).toLocaleDateString([], {month: "short", day: "numeric", year: "numeric"})) : "another day"}, maybe on your other computer. Apply keeps using the one on this computer until you choose.</p>
      <div class="links"><button type="button" class="btn" data-act="resumelook">Look at it</button><button type="button" class="btn primary" data-act="resumenew"${resumeWork ? " disabled" : ""}>Use the new one</button><button type="button" class="btn" data-act="resumekeep"${resumeWork ? " disabled" : ""}>Keep mine</button></div></div>`);
  }
  return bits.join("");
}
function resumeBack(){ // the version before the last one, as a new version to look at
  const old = lsGet("resumeBack"), d = resumeDraft(); if (!old || resumeWork || !resumeSaved) return;
  const lines = resumeDiff(resumeLines(resumeSaved.html), resumeLines(old));
  d.steps.push({html: old, pages: resumeSaved.pages}); d.chat.push({say: "This is the version from before.", lines: lines.slice(0, 12), more: Math.max(0, lines.length - 12), nums: []});
  saveDraft(d); render(); talkDown();
}
function resumeHtml(){ // the middle of the screen: the resume itself
  const d = resumeDraft(), v = resumeSaved && resumeSaved.h === lsGet("cvSha") ? resumeStep(d) : null, fresh = d.steps.length > 0;
  jobPaneHtml = v ? resumeTalkHtml(d) : "";
  const top = (line, more = "") => `<div class="pagehead"><div class="txt"><h1 class="title">Your resume</h1><p>${line}</p></div>${more}</div>`;
  if (!canRead()) return top("Turn on full access to see it and change it here.") + PERMS_BTN;
  if (!cvName()) return top(cvErr ? esc(cvErr) : "Choose your CV as a PDF. It stays on this computer.") + `<div class="links">${CV_PICK()}</div>`;
  if (!v){
    if (resumeErr) return top(esc(resumeErr) + ".") + `<div class="links"><button type="button" class="btn" data-act="resumeagain">Try again</button>${CV_PICK()}</div>`;
    setTimeout(loadResume, 0);
    if (HOST && resumeMaking === "busy"){ setTimeout(makingTick, 0); return top("Claude is making a copy of your CV that it can edit. Only this once.") + makingHtml(); }
    return top(resumeMaking === "busy" ? "Claude is making a copy it can edit. About 2 minutes, only this once." : "Opening it…");
  }
  return top(fresh ? "New version. Changes are marked. Nothing you send uses it yet." : "Apply uses this one.", fresh ? "" : `<div class="navr"><button type="button" class="textbtn" data-act="resumepdf">Open the PDF</button></div>`)
    + `<div class="sheet" data-sheet="${d.steps.length}:${v.html.length}" role="document" aria-label="Your resume"></div>`;
}
function changedSay(c){ const gone = c.lines.filter(l => !l[1]).length, n = c.lines.length - gone + (c.more || 0); return [n ? `${plural(n, "line")} changed` : "", gone ? `${n ? gone : plural(gone, "line")} taken out` : ""].filter(Boolean).join(", "); }
function resumeTalkHtml(d){
  const last = d.chat.filter(c => c.lines && !c.undone).pop(), fresh = d.steps.length > 0, busy = resumeWork === "ask";
  const say = t => esc(t).split("\n").map(l => /^\s*[-•] /.test(l) ? `<span class="li">${l.replace(/^\s*[-•] /, "")}</span>` : l ? `<span>${l}</span>` : "").join("");
  const talk = d.chat.map(c => c.me ? `<div class="me">${esc(c.me)}</div>` : `<div class="it${c.undone ? " undone" : ""}"><div class="say">${say(c.say || "Done.")}</div>${(c.lines || []).length && !c.undone ? `<details class="chgs"><summary>${changedSay(c)}</summary><ul class="chg">${c.lines.map(([a, b]) => `<li>${a ? `<del>${esc(a)}</del>` : ""}${b ? `<ins>${esc(b)}</ins>` : ""}</li>`).join("")}${c.more ? `<li>and ${c.more} more</li>` : ""}</ul></details>` : ""}${(c.nums || []).length && !c.undone ? `<p class="flag">Claude worked out ${c.nums.map(esc).join(", ")} itself. Check ${c.nums.length === 1 ? "that it's" : "they're"} true.</p>` : ""}${c.pages && !c.undone ? `<p class="flag">It now runs to ${c.pages} pages.</p>` : ""}${c.undone ? `<p class="sm">Undone</p>` : ""}${c.back && lsGet("resumeBack") && !fresh ? `<button type="button" class="textbtn" data-act="resumeback">Put the old one back</button>` : ""}</div>`).join("");
  return `<div class="talk"><h2>${d.chat.length ? "Your changes" : "What should change?"}</h2>
    ${d.chat.length ? `<div class="says" id="says" aria-live="polite">${talk}${busy ? `<div class="it"><span class="sm">Claude is on it. About 20 seconds…</span></div>` : ""}</div>` : `<p class="sm">Say it in your own words: what's new, what's old, what you don't like.</p>
    <div class="asks3">${RESUME_ASKS.map(a => `<button type="button" class="btn" data-act="resumeask" data-key="${esc(a)}">${esc(a)}</button>`).join("")}</div>`}
    ${fresh && last && !busy ? `<div class="useit"><button type="button" class="cta" data-act="resumeuse"${resumeWork ? " disabled" : ""}>${resumeWork === "save" ? "Saving…" : "Use this version"}</button><button type="button" class="btn" data-act="resumeundo"${resumeWork ? " disabled" : ""}>Undo</button></div>` : ""}
    ${resumeErr ? `<p class="flag">${esc(resumeErr)}.</p>` : ""}
    <div class="alsofield talkfield"><textarea data-draft="resume" rows="1" maxlength="2000" placeholder="I graduated in May. My GPA is 3.8 now." aria-label="What should change on your resume">${esc(drafts.get("resume") || "")}</textarea><button type="button" class="btn" data-act="resumesend"${resumeWork ? " disabled" : ""}>Send</button></div></div>`;
}
function talkDown(){ const s = $("says"); if (s) s.scrollTop = s.scrollHeight; }
// The resume is drawn inside its own shadow root, so its styles and the app's don't touch each other. Only its text and
// look are taken, and only what is on a list: the page is read in a parser with scripts off, and what is allowed is
// moved over node by node (never written out as text and read again, which can turn a comment into live markup).
const RESUME_TAGS = new Set("div span p br hr a h1 h2 h3 h4 h5 h6 ul ol li b strong i em u s small sub sup table thead tbody tfoot tr td th col colgroup caption section article header footer main nav aside blockquote pre code dl dt dd address figure figcaption time mark abbr center".split(" "));
const RESUME_DROP = new Set("script style noscript template svg math xmp noembed noframes title textarea iframe object embed link meta base img picture video audio source track canvas map area form input button select option optgroup datalist frame frameset applet head plaintext portal dialog slot".split(" "));
function cleanCss(css){ // a style that can't load anything from the network
  css = String(css).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (m, h, c) => h ? (parseInt(h, 16) > 0 && parseInt(h, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(h, 16)) : " ") : c); // escapes written out first: \75rl( is url(
  return css.replace(/@font-face\s*\{[^}]*\}/gi, "").replace(/@(?:import|namespace|charset)[^;{]*;?/gi, "").replace(/(?:-webkit-|-moz-)?(?:url|image-set|image|src|element|cross-fade|paint|expression)\s*\([^)]*\)/gi, "none").replace(/-moz-binding|behavior\s*:/gi, "x-blocked").replace(/position\s*:\s*(?:fixed|sticky)/gi, "position:static"); // nothing from a resume may cover the page around it
}
function resumeSheet(html, mark){ // {css, cls, node}: the resume's own style, the body's class, and its clean content
  const doc = new DOMParser().parseFromString(String(html), "text/html");
  const css = [...doc.querySelectorAll("style")].filter(x => !x.closest("noscript,template,svg,math,xmp,noembed,noframes,title,textarea")).map(x => cleanCss(x.textContent)).join("\n").replace(/(^|[\s,}])(?:html|body)(?=\s*[,{.:\s>])/gi, "$1.rbody");
  if (mark) mark(doc);
  const node = document.createElement("div"), take = (from, into, depth) => {
    for (const n of [...from.childNodes]){
      if (n.nodeType === 3) into.append(document.importNode(n, false));
      else if (n.nodeType === 1 && depth < 100){
        const t = n.localName;
        if (n.namespaceURI !== "http://www.w3.org/1999/xhtml" || RESUME_DROP.has(t)) continue;
        if (!RESUME_TAGS.has(t)){ take(n, into, depth + 1); continue; }
        const e = document.importNode(n, false);
        for (const a of [...e.attributes]){
          const v = a.value;
          const keep = a.name === "class" ? v.length < 300 : a.name === "id" ? /^[A-Za-z][\w-]{0,60}$/.test(v) : a.name === "data-new" ? true : (a.name === "colspan" || a.name === "rowspan") ? /^\d{1,3}$/.test(v) : a.name === "style" ? cleanCss(v) === v.replace(/\/\*[\s\S]*?\*\//g, "") : false;
          if (!keep) e.removeAttribute(a.name);
        }
        take(n, e, depth + 1); into.append(e);
      }
    }
  };
  take(doc.body, node, 0);
  return {css, cls: String(doc.body.getAttribute("class") || "").slice(0, 300), node};
}
function paintSheet(){
  const box = document.querySelector("[data-sheet]"); if (!box || box.shadowRoot) return;
  const d = resumeDraft(), v = resumeStep(d); if (!v) return;
  const sheet = resumeSheet(v.html, doc => {
    if (d.steps.length && resumeSaved){ const was = resumeLines(resumeSaved.html); for (const x of resumeBlocks(doc.body)){ const i = was.indexOf(lineOf(x)); if (i >= 0) was.splice(i, 1); else x.setAttribute("data-new", ""); } }
  });
  const root = box.attachShadow({mode: "open"}), page = document.createElement("div"), style = document.createElement("style");
  style.textContent = `:host{color-scheme:light}${sheet.css}\n.paper{width:816px;min-height:1056px;overflow:hidden;background:#fff}.rbody{margin:0!important}[data-new]{background:#ffe9df;box-shadow:-4px 0 0 #ffe9df,4px 0 0 #ffe9df}`;
  page.className = "rbody " + sheet.cls; page.append(...sheet.node.childNodes);
  const paper = document.createElement("div"); paper.className = "paper"; paper.append(page); root.append(style, paper);
  const fit = () => { if (box.clientWidth) paper.style.zoom = box.clientWidth / 816; };
  fit(); new ResizeObserver(fit).observe(box);
}
const SIGN_IN_EXT = `<li>In Chrome, click the Claude icon in the toolbar (if you don't see it, click the puzzle piece first) and sign in with the same Claude account you use in this app.</li>`;
const CV_PICK = () => `<label class="btn">${cvName() ? "Choose another CV" : "Choose your CV"}<input type="file" data-cvhere="1" accept=".pdf,application/pdf" hidden></label>`;
function chromeSteps(kind){
  const back = `<li>Come back to this window and press <b>Check again</b>.</li>`;
  if (kind === "nocv") return `${wrow("err", "Pick your CV, as a PDF", cvErr ? esc(cvErr) : "Claude tailors it for each job. It stays on this computer, in a .worklaude folder in your home folder. In Word: File, Save As, PDF.")}
    <div class="links">${CV_PICK()}</div>`;
  if (kind === "resume"){
    if (resumeMaking === "busy" || resumeMaking === null && !(chromeHere && chromeHere.made)) return wrow("busy", "Making an editable copy of your CV", "So Claude can tailor it for each job. About 2 minutes: you can keep using " + APP_NAME + ".");
    if (chromeHere && chromeHere.made) return `${wrow("err", "Check the copy Claude made of your CV", "Each job gets a tailored version of it, so it should look like yours. Press Open it.")}
      <div class="links"><button type="button" class="btn" data-wiz="resumeopen">Open it</button><button type="button" class="btn primary" data-wiz="resumeok">Looks right</button><button type="button" class="btn" data-wiz="resumeasis">Use my CV as it is</button></div>`;
    return `${wrow("err", "The copy of your CV wasn't made", esc(resumeMaking || ""))}
      <div class="links"><button type="button" class="btn" data-wiz="resumemake">Try again</button><button type="button" class="btn" data-wiz="resumeasis">Use my CV as it is</button></div>`;
  }
  if (kind === "nolink") return `${wrow("err", "Chrome on this computer isn't connected to Claude", "Connect it in about a minute:")}
    <ol class="steps"><li>Press <b>Open Chrome</b>.</li>${SIGN_IN_EXT}${back}</ol>
    <div class="links"><button type="button" class="btn" data-wiz="chromeopen">Open Chrome</button></div>`;
  const none = kind === "nochrome";
  return `${wrow("err", none ? "Google Chrome isn't installed yet" : "Claude's Chrome extension isn't added yet", none ? "Install it and add Claude's extension, about 5 minutes:" : "Add it in about 2 minutes:")}
    <ol class="steps">${none ? `<li>Press <b>Get Chrome</b>. Download it, open the file and follow the installer.</li>` : ""}
    <li>Press <b>Add the Claude extension</b>. It opens in Chrome: choose <b>Add to Chrome</b>, then <b>Add extension</b>.</li>
    ${SIGN_IN_EXT}${back}</ol>
    <div class="links">${none ? `<a class="btn" href="${CHROME_URL}" target="_blank" rel="noopener">Get Chrome</a>` : ""}<button type="button" class="btn" data-wiz="chromeext">Add the Claude extension</button></div>`;
}
function renderAccess(){
  // the setup steps ask for full access themselves, with their own button
  const box = $("access"), today = canChat() && setupMode() !== "wizard", need = today && (access === "prompt" || access === "denied");
  const cc = today && !need && access === "granted" && ccHere && ccHere.err ? ccHere : null;
  const ch = !HOST && today && !need && !cc && access === "granted" && chromeHere && chromeHere.err ? chromeHere : null;
  const card = HOST && today && !need && !cc && access === "granted" && lsGet("applyAsked") === "1" ? applyCardHtml() : ""; // the app: one checklist, after the first press of Apply
  applyCard = !!card; if (HOST) applyWatch(applyCard);
  const newer = canChat() && access === "granted" ? newerCardHtml() : "";
  box.hidden = !need && !cc && !ch && !card && !newer;
  setHtml(box, (need ? `<div class="note"><p><b>Messaging is off.</b> Press Turn on full access, then Allow. It lets the page run programs and change files on this computer.${OS === "darwin" ? ` In full screen Claude can't show the box: use the menu bar instead, ${APP_NAME}, then Permissions.` : ""}</p>${PERMS_BTN}</div>`
    : cc ? `<div class="note"><p><b>Set up Claude Code on this computer.</b> Apply, Run it now and sending your picks use it. It's the same Claude account, nothing new to pay for.</p>
      ${ccSteps(cc.err, cc.bin, cc.api)}<div class="links"><button type="button" class="btn primary" data-wiz="cchere">Check again</button></div></div>`
    : ch ? `<div class="note"><p><b>Set up applying on this computer.</b> Apply tailors your resume for each job and fills in each application in Chrome here, with Claude's Chrome extension. It never submits: you check each form and press Submit yourself.</p>
      ${chromeSteps(ch.err)}${ch.err === "resume" ? "" : `<div class="links"><button type="button" class="btn primary" data-wiz="chromehere">Check again</button></div>`}</div>` : card) + (need ? "" : newer));
  if (card && /data-mk=/.test(card)) makingTick();
}
window.addEventListener("focus", () => checkAccess());
let cvErr = "";
const pickedEv = new WeakSet(), pickers = new WeakSet();
function onPick(ev){ // a file picked in "Choose your CV" or in a question box
  if (pickedEv.has(ev)) return; pickedEv.add(ev);
  const t = ev.target, f = t && t.files && t.files[0];
  if (!f) return;
  if (t.matches("[data-cvhere]")) cvPicked(f); else if (t.matches("[data-docfile]")) docPicked(t.dataset.docfile, f);
}
document.addEventListener("click", ev => { // the file dialog can outlast a redraw of the page, so listen on the picker itself
  const t = ev.target;
  if (t && t.matches && t.matches("input[type=file][data-cvhere], input[type=file][data-docfile]") && !pickers.has(t)){ pickers.add(t); t.addEventListener("change", onPick); }
}, true);
document.addEventListener("change", ev => { const t = ev.target; if (t && t.matches && t.matches("[data-cvhere], [data-docfile]")) onPick(ev); });
function cvPicked(f){ // "Choose your CV": this computer's copy, for forms that ask for a resume
  if (!/\.pdf$/i.test(f.name)){ cvErr = "Pick it as a PDF. In Word: File, Save As, PDF."; chromeHere = {err:"nocv"}; render(); return; }
  if (f.size > 9.5e6){ cvErr = "That file is over 9.5 MB. Forms can't take it: pick a smaller PDF."; chromeHere = {err:"nocv"}; render(); return; }
  saveCvHere(f).then(() => { lsSet("resumeStamp", new Date().toISOString()); resumeErr = ""; cvErr = ""; chromeHere = null; checkChromeHere(); render(); }, e => { cvErr = "Couldn't save it: " + String(e && e.message || e).slice(0, 120); chromeHere = {err:"nocv"}; render(); });
}
function docPicked(k, f){ // a file a question box asks for (a transcript, say)
  const box = k.replace(/:\d+$/, "");
  if (f.size > 9.5e6){ askNote.set(box, "That file is over 9.5 MB. Forms can't take it: pick a smaller one."); render(); return; }
  pendingDocs.set(k, f); askNote.delete(box); render();
}
document.addEventListener("click", ev => { // every data-perms button; manage() must be called straight from the click
  const b = ev.target.closest && ev.target.closest("[data-perms]");
  if (!b || !desk || !desk.permissions) return;
  pressAccess(t => { b.textContent = t; });
});
