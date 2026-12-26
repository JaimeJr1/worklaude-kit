// --- one job, one computer ---------------------------------------------------------------------------------------
// Apply on two computers at once could fill the same job twice. Before it starts, Apply here saves a claim for each job
// in the feed folder (applying__<job>__<computer>__<os>__<state>__<time>.json) and leaves out jobs another computer has
// claimed: "applying" (for 3 hours), "waiting" (it asked you something there; 7 days) or "filled" (30 days). A claim is
// dropped when its job fails, is skipped or you press Don't submit. If Drive doesn't answer, Apply goes ahead anyway.
const CLAIM_FOR = {applying: 3*36e5, waiting: 7*864e5, filled: 30*864e5};
const CLAIM_STATE = {review:"filled", submitted:"filled", filled:"filled", question:"waiting", signin:"waiting"};
const CLAIM_RE = /^applying__([0-9a-f]{16})__([0-9a-f]{8})__(mac|win|linux)__(applying|waiting|filled)__/;
let claimFiles = []; // from the feed folder's list: {id, h, cid, os, state, at}
const dropped = new Set(); // claim files trashed from here
function computerId(){ let c = lsGet("computerId"); if (!/^[0-9a-f]{8}$/.test(c || "")){ c = uuid().replace(/-/g, "").slice(0, 8); lsSet("computerId", c); } return c; }
const myOs = () => isWin() ? "win" : OS === "darwin" ? "mac" : "linux";
function jobHash(it){ // 16 hex characters for a job, the same on every computer
  const s = jobKey(it); let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++){ const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
function claimsFrom(list){
  return list.map(f => { const m = CLAIM_RE.exec(String(f.title || "")); return m && !dropped.has(f.id) ? {id:f.id, h:m[1], cid:m[2], os:m[3], state:m[4], at:Date.parse(f.createdTime) || 0} : null; }).filter(Boolean);
}
const liveClaim = c => Date.now() - c.at < CLAIM_FOR[c.state];
function otherClaim(it){ const h = jobHash(it), me = computerId(); return claimFiles.find(c => c.h === h && c.cid !== me && liveClaim(c)) || null; }
function claimWhere(c){ const name = {mac:"Mac", win:"Windows PC", linux:"Linux computer"}[c.os]; return c.os === myOs() ? `your other ${name}` : `your ${name}`; }
const claimTag = c => `${{applying:"Applying", waiting:"Waiting", filled:"Filled"}[c.state]} on ${claimWhere(c)}`;
const claimWhy = c => c.state === "applying" ? "Claude is applying to it there now, so Apply leaves it out here."
  : c.state === "waiting" ? "Claude asked you something about it there. Answer it on that computer." : "Claude filled it in Chrome there. Check it and submit it on that computer.";
function myClaims(){ try { const o = JSON.parse(lsGet("myclaims") || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } }
function saveMyClaims(o){ for (const [h, c] of Object.entries(o)) if (!c || Date.now() - c.at > 31*864e5) delete o[h]; lsSet("myclaims", Object.keys(o).length ? JSON.stringify(o) : null); }
function dropClaim(c){ if (!c || !mcp || dropped.has(c.id)) return; dropped.add(c.id); const o = myClaims(); for (const [h, x] of Object.entries(o)) if (x && x.id === c.id){ delete o[h]; saveMyClaims(o); } claimFiles = claimFiles.filter(x => x.id !== c.id); mcp.callTool(DRIVE, "trash_file", {fileId:c.id}).catch(() => {}); }
async function newClaim(it, state){
  const at = new Date().toISOString(), h = jobHash(it);
  const res = await mcp.callTool(DRIVE, "create_file", {title:`applying__${h}__${computerId()}__${myOs()}__${state}__${at.replace(/[:.]/g, "-")}.json`, parentId:folderId, contentMimeType:"application/json", disableConversionToGoogleType:true,
    textContent:JSON.stringify({kind:"Workamigo apply claim", about:"Workamigo on one of your computers is applying to this job, so your other computers leave it out.", company:it.company, role:it.role || "", computer:FILL_OS(), state, at})});
  const p = res && res.payload;
  if (!p || !p.id) throw new Error("Google Drive didn't save it");
  const c = {id:p.id, h, cid:computerId(), os:myOs(), state, at:Date.parse(p.createdTime) || Date.now()}, o = myClaims();
  o[h] = {id:c.id, state, at:c.at}; saveMyClaims(o);
  return c;
}
async function listClaims(){
  const r = await mcp.callTool(DRIVE, "search_files", {query:`parentId = '${folderId}' and title contains 'applying__' and trashed = false`, excludeContentSnippets:true, pageSize:100}, {cache:false});
  return claimsFrom((r && r.payload && r.payload.files) || []);
}
// Before Apply here: {taken: jobs another computer has, mine: job number -> {it, c} claimed here}. null: Drive didn't answer.
async function claimJobs(jobs){
  if (!folderId || !mcp || !jobs.length) return null;
  try {
    const me = computerId(), before = await listClaims(), theirs = (list, it) => list.find(c => c.h === jobHash(it) && c.cid !== me && liveClaim(c));
    const taken = jobs.filter(it => theirs(before, it)).map(it => ({it, c: theirs(before, it)})), free = jobs.filter(it => !theirs(before, it));
    const mine = new Map();
    await Promise.allSettled(free.map(async it => { mine.set(it.n, {it, c: await newClaim(it, "applying")}); }));
    before.filter(c => c.cid === me && free.some(it => jobHash(it) === c.h) && ![...mine.values()].some(m => m.c.id === c.id)).forEach(dropClaim); // this computer's older claims for them
    const now = await listClaims(); // two computers pressed Apply at the same moment: the earlier claim keeps the job
    for (const [n, m] of [...mine]){
      const at = (now.find(x => x.id === m.c.id) || m.c).at; // Drive's time, like the others'
      const rival = now.find(x => x.h === m.c.h && x.cid !== me && liveClaim(x) && (x.at < at || (x.at === at && x.cid < me)));
      if (rival){ dropClaim(m.c); mine.delete(n); taken.push({it: m.it, c: rival}); }
    }
    claimFiles = now.filter(c => !dropped.has(c.id));
    return {taken, mine};
  } catch { return null; }
}
// After Apply here: jobs filled or waiting on you keep a claim; the rest are dropped. A job Claude didn't report on after
// it got to the form keeps its "applying" claim, which runs out by itself.
function settleClaims(mine, final, reached){
  for (const {it, c} of mine.values()){
    const state = CLAIM_STATE[final.get(it.n)];
    if (!state){ if (final.has(it.n) || !reached.has(it.n)) dropClaim(c); continue; }
    newClaim(it, state).then(() => dropClaim(c), () => {}); // the "applying" one runs out by itself if Drive didn't answer
  }
}
function releaseClaim(it){ // "Don't submit": your other computers may apply to it again
  const o = myClaims(), h = jobHash(it), c = o[h];
  if (!c) return;
  dropClaim({id:c.id});
}
function reclaim(it, status){ // I signed in changed a job this computer has claimed: waiting for you, then filled
  if (!folderId || !mcp) return;
  const old = myClaims()[jobHash(it)], state = CLAIM_STATE[status];
  if (!state){ if (old) dropClaim({id: old.id}); return; }
  if (old && old.state === state) return;
  newClaim(it, state).then(() => { if (old) dropClaim({id: old.id}); }, () => {});
}
function onClaimFiles(list){ // every time the feed folder is listed
  claimFiles = claimsFrom(list);
  const me = computerId();
  for (const c of claimFiles) // this computer's claims that ran out, or that a closed window left "applying"; anyone's after a month
    if ((c.cid === me && (!liveClaim(c) || (c.state === "applying" && !filling.size))) || Date.now() - c.at > 31*864e5) dropClaim(c);
}
// Applying on this computer (see fillsHere). One at a time: it drives this computer's Chrome.
// 1. Claude reads each posting and form, tailors the resume and drafts every answer, in packets/<job>/ in .workamigo.
// 2. Chrome turns the resume and cover letter into PDFs. 3. Claude fills each form and leaves it open in its Chrome tab.
// It never submits: you check the form, press Submit on it yourself, then I submitted it under the job. Every job goes
// in your log, and what was sent is copied to Applications in your Workamigo folder in Drive.
const filling = new Map(); // list id -> job numbers being worked on now
let fillingKey = null, fillPhase = ""; // where that work's Updates go; "prep" | "pdf" | "fill"
const PHASE_TAG = {prep:"Tailoring resume", pdf:"Tailoring resume", fill:"Filling in Chrome"};
const FILL_WAIT = {prep:"Reading each posting and tailoring your resume, on this computer.", pdf:"Making the PDFs.", fill:"Filling in the forms in Chrome on this computer."};
const fillKey = v => v.sid || v.listId;
function fillState(id){ try { const o = JSON.parse(lsGet("fill:" + id) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } }
function fillMsgs(key){ try { const a = JSON.parse(lsGet("fillmsg:" + key) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
const addFillMsg = (key, text) => lsSet("fillmsg:" + key, JSON.stringify(fillMsgs(key).concat({t:Date.now(), text:String(text).slice(0, 1500)}).slice(-30)));
function withFill(id, items){ // what Apply on this computer did, on top of what the run reported
  const st = fillState(id);
  for (const it of items){
    const x = st[it.n];
    if (!x || DONE_STATUS.includes(it.status)) continue;
    it.status = ["filled", "skipped", "submitted", "review", "signin"].includes(x.status) ? x.status : "new";
    if (x.site || x.rel) it.site = x.site || "its job site"; // it came through a sign-in: it stays in that section
    it.question = x.status === "question" ? x.question || it.question : "";
    it.questions = x.status === "question" && Array.isArray(x.questions) && x.questions.length ? x.questions : null;
    if ((x.status === "failed" || x.status === "skipped") && x.note) it.note = x.note;
    it.failed = x.status === "failed" ? x.at || 0 : 0; // stays in the list, but says it was not done
  }
  return items;
}
let logQueue = Promise.resolve(); // log changes from Apply, one after another
const waitLog = async () => { for (let i = 0; logBusy && i < 100; i++) await new Promise(r => setTimeout(r, 300)); }; // a button here is saving
function logApp(it, s){ // one row per job in your log, on the computer that has it
  if (!LOG_FILE) return;
  const day = dayKey(Date.now()), sub = s.status === "submitted";
  const row = {date:day, company:it.company, role:it.role || "", location:it.location || "", job_url:it.url || "", application_url:s.form || "", base_resume:cvName(), tailored_resume:s.resume || "",
    status: sub ? "submitted" : s.status === "review" ? "ready for review" : "skipped: " + (clip(s.note, 120) || "couldn't apply"),
    [NEEDS_COL]: s.status === "review" ? "Check the form in Chrome and press Submit, then press I submitted it in " + APP_NAME : "None", notes:`Applied with ${APP_NAME} on ${FILL_OS()}`, applied_date: sub ? day : ""};
  logQueue = logQueue.then(async () => {
    await waitLog();
    const json = JSON.stringify(row), first = logHere === false && logListed && !logCopyFiles.length; // no log anywhere yet: it starts on this computer
    return first ? editLog(LOG_OPS.add(json, day), true) : logOp("add", json);
  }).catch(() => {});
}
function inLog(it){ // already applied to (the log here, or its copy)
  const rows = apps && apps.rows || [], c = normQ(it.company), r = normQ(it.role);
  return rows.some(x => normQ(x.company) === c && (it.url && (x.job_url === it.url || x.application_url === it.url) || normQ(x.role) === r) && x.bucket && x.bucket !== "ready");
}
async function appsFolder(){ // "Applications" in your Workamigo folder: a copy of what each application sent
  const k = "appsFolder:" + folderId; if (lsGet(k)) return lsGet(k);
  const r = await mcp.callTool(DRIVE, "search_files", {query:`parentId = '${folderId}' and title = 'Applications' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, excludeContentSnippets:true, pageSize:1}, {cache:false});
  let id = (((r.payload && r.payload.files) || [])[0] || {}).id;
  if (!id){ const c = await mcp.callTool(DRIVE, "create_file", {title:"Applications", parentId:folderId, contentMimeType:"application/vnd.google-apps.folder"}); id = c && c.payload && c.payload.id; }
  if (id) lsSet(k, id);
  return id;
}
async function packetToDrive(it, s){
  if (!folderId || !mcp) return;
  try {
    const parent = await appsFolder(); if (!parent) return;
    const pre = `${dayKey(Date.now())} ${clip(it.company, 60)} — ${clip(it.role, 60)} — `;
    for (const [path, name, type] of [[s.resume, "Resume.pdf", "application/pdf"], [s.cover, "Cover letter.pdf", "application/pdf"], [s.answers, "Answers.md", "text/markdown"]]){
      if (!path || !(await desk.fs.exists(path))) continue;
      const args = {title: pre + name, parentId: parent, contentMimeType: type, disableConversionToGoogleType: true};
      if (type === "application/pdf") args.base64Content = await desk.fs.readFile(path, "base64"); else args.textContent = await desk.fs.readFile(path, "utf8");
      await mcp.callTool(DRIVE, "create_file", args).catch(() => {});
    }
  } catch {}
}
const fileDone = s => { const w = attachWords(s); return w.length > 1 ? "Files added, continue" : w[0] === "resume" ? "Resume added, continue" : "Cover letter added, continue"; }; // the button under a job that waits for a file
const fileWait = (id, it) => { const s = fillState(id)[it.n]; return it.status === "signin" && s && s.wait === "file" ? s : null; }; // the saved state of a job that waits for a file, else null
function fillLine(it, s){
  const note = s.note ? " " + s.note : "";
  return `${it.n}. ${it.company}: ` + (s.status === "submitted" ? `submitted ✓${note}`
    : s.status === "review" ? `filled in Chrome, not submitted. Check its tab, press Submit on the form yourself, then press I submitted it under the job.${note}`
    : s.status === "question" ? "needs " + s.question : s.status === "skipped" ? `crossed off.${note}`
    : s.status === "signin" ? (s.wait === "file" ? `needs your ${attachWords(s).join(" and ")} on the form. Drag it onto the form's box in its Chrome tab, then press ${fileDone(s)} under the job.${note}`
      : s.wait === "check" ? "stopped at a bot check, which Claude never does. Do it yourself in its Chrome tab, then press I did it under the job."
      : s.wait === "failed" ? `not done.${note} Press Try again under the job.`
      : s.wait === "signin" ? "its tab is still on the sign-in page. Sign in there, then press I signed in under the job."
      : `needs your sign-in${s.site ? " on " + s.site : ""}. Sign in in its Chrome tab, then press I signed in under the job.`)
    : `not done.${note} Press Apply to try again.`);
}
function fillError(e, key){
  const raw = String(e && e.message || e);
  chatError.set(key, noAccess(e) ? NO_ACCESS : /^ENOTSUP\b/.test(raw) ? WINDOW_HIDDEN : /isn't installed/.test(raw) ? "Not done: Claude Code isn't set up on this computer yet. The steps are at the top of this page."
    : raw === "NOLINK" ? "Not done: Chrome on this computer isn't connected to Claude. The steps are at the top of this page."
    : /^TIMEOUT\b/.test(raw) ? "Stopped after an hour. Check the tabs in Chrome, then press Apply again for any left." : "Not done: " + raw.replace(/^\w+: /, "").slice(0, 200) + ".");
  if (/isn't installed/.test(raw)) ccHere = {err:"missing"};
}
// Every job has a Claude session of its own, and so a Chrome tab group of its own: what one employer's page says is never
// in the conversation when another employer's form is filled. The job's later runs (after you sign in, after you answer a
// question) carry on that session (--resume), which has its tab, so nothing opens twice. A tab stays open only when it
// needs you: a filled form that waits for your Submit, a sign-in page, a bot check. Claude closes the tab of a job it
// crossed off, could not fill or has a question about, and opens that form again once you have answered.
const OWN_FOR = 864e5;
const ownSess = s => s && s.sess && Date.now() - (s.at || 0) < OWN_FOR ? s.sess : ""; // the session that has this job's tab
// --- one shortlist open at a time --------------------------------------------------------------------------------
// The feed shows a routine's newest result, and Apply keeps each job's progress under the list it was pressed on. A
// result that landed while jobs were still open used to take that list, and its buttons (I signed in, I submitted it),
// off the screen. Now a job shortlist with jobs still open on this computer stays on screen and a newer result waits
// behind it. The routine keeps its schedule in Claude meanwhile; only Find more jobs is off, since you'd press it for
// a list you can't see yet. A job is open while Apply works on it, while it waits for you (a sign-in, a question) or
// while its form is filled and you haven't said whether you submitted it. A job nobody touched for 3 days stops holding
// its list, and so does one you marked applied or took off the list.
const HOLD_FOR = 3*864e5, OPEN_STATUS = ["review", "question", "signin"];
function openJobs(id, items){ // job numbers of a list that are still open here. items: the list's jobs as its run reported them, when known
  const out = new Set(filling.get(id) || []), from = Math.max(Date.now() - HOLD_FOR, Number(lsGet("openskip:" + id) || 0));
  // what Apply last noted for a job doesn't keep it open once you marked it applied, took it off, or its run says it's applied
  const done = numsIn("applied", id), off = numsIn("removed", id), on = items ? new Set(items.filter(it => !DONE_STATUS.includes(it.status)).map(it => it.n)) : null;
  const wait = typeof HOST !== "undefined" && HOST && pressGet(); // (typeof: the checks cut this out of the page)
  // the app: a press waiting for Chrome or the resume copy keeps its list on screen, so it can start
  if (wait && wait.list === id) wait.nums.forEach(n => { if (!done.has(n) && !off.has(n)) out.add(n); });
  for (const [k, st] of Object.entries(fillState(id))){
    const n = Number(k);
    if (st && OPEN_STATUS.includes(st.status) && (st.at || 0) > from && !done.has(n) && !off.has(n) && (!on || on.has(n))) out.add(n);
  }
  return out;
}
function openList(key){ // the list to keep on screen: the routine's oldest result (of its last 7) with open jobs. null: show the newest
  const mine = resultsOf(key).slice(0, 7).map(f => { const e = entries.get(f.id); return e && !e.error ? {f, e, id: runSidOf(e) || f.id} : null; }).filter(Boolean);
  const count = new Map(); // list -> how many of its jobs are open. A run's later files (swapped jobs) belong to the same list
  for (const x of mine) if (!count.has(x.id)) count.set(x.id, openJobs(x.id, jobsFor(key, x.f, x.e, runSidOf(x.e))).size);
  const old = [...mine].reverse().find(x => count.get(x.id));
  if (!old) return null;
  const top = mine.find(x => x.id === old.id), newest = resultsOf(key)[0]; // a stopped run is no newer list
  return {f: top.f, e: top.e, id: old.id, n: count.get(old.id), newer: newest && newest.id !== top.f.id ? newest : null};
}
// Versions 15 to 17 switched the routine off in Claude while a list was open, and only the open app switched it back on.
// Closing the app with a job open left the routine off, and it missed its runs without a word. Nothing is switched off
// any more. What is left here switches back on a routine that one of those versions switched off on this computer.
const pausedHere = key => /^trig_/.test(lsGet("paused:" + key) || "");
let pauseBusy = false, pauseAgain = false, pauseFailAt = 0;
async function syncPause(){
  if (pauseBusy){ pauseAgain = true; return; } // things changed while Claude was answering: look once more afterwards
  if (ccHere !== "ok" || access !== "granted" || !canChat() || Date.now() - pauseFailAt < 10*6e4) return;
  pauseBusy = true;
  try {
    for (const r of routines.filter(isShortlist)){
      const mark = lsGet("paused:" + r.key) || "";
      if (/^trig_/.test(mark)){
        try { await remoteTrigger(await findClaude(), {action:"update", trigger_id:mark, body:{enabled:true}}); } catch (e){ pauseFailAt = Date.now(); throw e; } // tried again at the next refresh
        lsSet("paused:" + r.key, null); render();
      } else if (mark) lsSet("paused:" + r.key, null);
    }
  } catch {} finally { pauseBusy = false; if (pauseAgain){ pauseAgain = false; setTimeout(syncPause, 0); } }
}
// "Show the new list now" and "Don't wait for these jobs" let go of the open list. While Claude is in the middle of a job
// from that list it can't leave the screen: the press is kept, the screen says why it waits, and it happens when Claude is done.
// skipWait: the lists with such a press waiting. busyOn: how many jobs of a list Claude is on, or about to be: being
// filled, waiting their turn, or just picked with Apply (they are checked once more before Claude starts on them).
const skipWait = new Set();
function busyOn(id){
  const n = (filling.get(id) || []).length + upNext.filter(q => q.id === id).length;
  return n || (applying.has(id) ? (lastView && lastView.listId === id ? planOf(lastView).go.length : 0) || 1 : 0);
}
function skipOpen(key){
  const o = openList(key);
  if (!o) return;
  const p = HOST && pressGet(); if (p && p.list === o.id){ p.fired = 1; pressSave(); } // you went on to the new list: the press that waited on this one is over
  if (busyOn(o.id)) skipWait.add(o.id); else lsSet("openskip:" + o.id, String(Date.now()));
  render(); syncPause();
}
function skipDue(){ // at every redraw: Claude finished with a list whose press waited
  for (const id of [...skipWait]) if (!busyOn(id)){ skipWait.delete(id); lsSet("openskip:" + id, String(Date.now())); }
}
function openNoteHtml(x){ // above the jobs of a list that is kept on screen while a newer one waits behind it
  const o = x.open;
  if (!o || !o.newer) return "";
  const head = `A newer list is waiting (${o.newer.jobs ? `${o.newer.jobs} jobs, ` : ""}${esc(fmtWhen(o.newer.at))}).`;
  if (o.waits) return `<div class="note"><p><b>Got it. The new list opens when Claude finishes the ${plural(o.waits, "job")} it is working on.</b> Switching now would take ${o.waits === 1 ? "that job" : "those jobs"} off the screen while Claude is still filling ${o.waits === 1 ? "it" : "them"} in.</p></div>`;
  return `<div class="note"><p><b>${head}</b> It shows up here when you finish the ${plural(o.n, "open job")} below.</p>
    <div class="links"><button type="button" class="textbtn" data-act="skipopen" data-key="${esc(x.r.key)}">Show the new list now</button></div></div>`;
}

// --- one line that says what is going on -----------------------------------------------------------------------------
// On Settings and at the top of an open routine. It says the first of these that is true: what Claude is doing
// right now, what waits for you, what went wrong, what is running, what is ready, and otherwise what comes next. One
// line from one place, so the screen can't say two things that disagree.
let lastStatus = null;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
const listed = a => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
function waitingOn(today){ // on the job shortlists on screen: what waits for you, and on which one
  const w = {forms: 0, asks: 0, signins: 0, files: 0, ready: 0, key: "", readyKey: "", busyKey: ""};
  for (const x of today){
    if (!isShortlist(x.r)) continue;
    const v = viewOf(x), done = doneFor(v.listId, v.items), left = v.items.filter(it => !done.has(it.n));
    const forms = left.filter(it => it.status === "review").length, files = left.filter(it => fileWait(v.listId, it)).length, signins = left.filter(it => it.status === "signin").length - files;
    const asks = left.filter(it => (it.question || it.questions) && !answerSent(v.r, v.listId, it.n)).length;
    const ready = v.items.length ? planOf(v).go.length : 0;
    w.forms += forms; w.asks += asks; w.signins += signins; w.files += files; w.ready += ready;
    if (forms + asks + signins + files && !w.key) w.key = x.r.key;
    if (ready && !w.readyKey) w.readyKey = x.r.key;
    if (filling.has(v.listId) || prechecking.has(v.listId)) w.busyKey = x.r.key;
  }
  return w;
}
function statusOf(today, coming, mine = 0){ // mine: how many things the Waiting on you card shows
  // {tone: "busy" | "you" | "warn" | "idle", text, key: the routine it is about, "" for none}
  const w = waitingOn(today);
  const you = [w.forms ? `${plural(w.forms, "filled form")} to check and submit in Chrome` : "", w.asks ? `${plural(w.asks, "question")} to answer` : "", w.signins ? `${plural(w.signins, "sign-in")} to do` : "", w.files ? `${plural(w.files, "form")} ${w.files === 1 ? "needs" : "need"} a file from you` : ""].filter(Boolean);
  const busy = [...filling.values()].reduce((a, b) => a + b.length, 0);
  if (busy) return {tone: "busy", key: w.busyKey, text: (fillPhase === "fill" ? `Claude is filling ${plural(busy, "application")} in Chrome.` : `Claude is preparing ${plural(busy, "application")}. It fills ${busy === 1 ? "it" : "them"} in Chrome next.`)
    + (upNext.length ? ` ${plural(upNext.length, "more job")} next in line.` : "") + (you.length ? ` Waiting for you meanwhile: ${listed(you)}.` : "")};
  if (prechecking.size) return {tone: "busy", key: w.busyKey, text: "Checking that the jobs you picked are still open. Claude starts on them right after."};
  if (you.length) return {tone: "you", key: w.key, page: "check", text: `Waiting for you: ${listed(you)}.`};
  if (HOST && stoppedIds().length) return {tone: "warn", key: "", page: "manage", text: "Your routines are stopped. You can start them again in Settings."};
  const bad = today.find(x => (x.status === "failed" || x.status === "missed") && !x.older);
  if (bad) return {tone: "warn", key: bad.r.key, text: bad.status === "failed" ? `${bad.r.name} failed today. Open it to see what happened.` : `${bad.r.name} hasn't reported today.`};
  const run = today.find(x => x.status === "running");
  if (run) return {tone: "busy", key: run.r.key, text: `${run.r.name} is running now. Its result shows up here in 15 to 30 minutes.`};
  if (w.ready) return {tone: "you", key: w.readyKey, ready: true, text: `${plural(w.ready, "job")} ${w.ready === 1 ? "is" : "are"} ready for you to apply to.`};
  const off = today.find(x => isShortlist(x.r) && pausedHere(x.r.key));
  if (off) return {tone: "warn", key: "", text: `${off.r.name} is switched off in Claude. ${access === "granted" ? APP_NAME + " is switching it back on." : "Turn on full access and " + APP_NAME + " switches it back on."}`};
  const next = coming.length ? coming.reduce((a, b) => a.next <= b.next ? a : b) : null;
  return {tone: "idle", key: "", text: (mine ? `Nothing is running. ${plural(mine, "thing")} ${mine === 1 ? "is" : "are"} under Waiting on you.` : "Nothing is running and nothing waits for you.") + (next ? ` Next: ${next.r.name}, ${fmtWhen(next.next)}.` : "")};
}
const calmStatus = st => st && st.tone === "busy" ? {...st, quiet: true, text: st.text.replace(/ Waiting for you meanwhile:.*$/, "")} : st; // while the card says what waits: what Claude is doing, small
function statusHtml(st, here){ // here: the routine on screen. A line about another routine opens that one
  if (!st) return "";
  const mark = st.tone === "busy" ? `<span class="spin" aria-hidden="true"></span>` : `<i class="sdot" aria-hidden="true"></i>`;
  if (st.page) return `<button type="button" class="status ${st.tone}${st.quiet ? " quiet" : ""}" data-act="page" data-key="${esc(st.page)}">${mark}<span class="stxt">${esc(st.text)}</span><em class="chev" aria-hidden="true">›</em></button>`;
  return st.key && st.key !== here ? `<button type="button" class="status ${st.tone}${st.quiet ? " quiet" : ""}" data-open="${esc(st.key)}">${mark}<span class="stxt">${esc(st.text)}</span><em class="chev" aria-hidden="true">›</em></button>`
    : `<p class="status ${st.tone}${st.quiet ? " quiet" : ""}">${mark}<span class="stxt">${esc(st.text)}</span></p>`;
}

// --- one routine of each kind in Claude ------------------------------------------------------------------------------
// Claude keeps every routine ever made, so a routine that was made a second time left its older copy running next to
// it. Each routine on the feed is one routine in Claude: the one its newest settings point to. Any other routine in the
// account that writes results for the same feed routine is an old copy, and so is the older of two job shortlists. Workamigo
// switches old copies off and names them "(old copy, delete me)". Claude's routines API can't delete a routine, so Manage
// routines lists them, each with a link to its page, where you can delete it.
const OLD_TAG = "(old copy, delete me)", LEFT_RE = /\((?:old copy|unused copy), delete me\)|\(delete me\)/i, TIDY_GAP = 6*36e5;
let tidying = false, tidyAt = 0;
function oldCopies(){ try { const a = JSON.parse(lsGet("oldcopies") || "[]"); return Array.isArray(a) ? a.filter(o => o && /^trig_[A-Za-z0-9]+$/.test(o.id || "")) : []; } catch { return []; } }
function feedKeyOf(t){ // the feed routine a routine in Claude writes results for, when it writes to this feed's folder
  const p = String((t && t.derived_state && t.derived_state.prompt) || ""), m = folderId && p.includes(folderId) ? /"routine"\s*:\s*"([a-z0-9-]{1,30})"/.exec(p) : null;
  return m ? m[1] : null;
}
async function tidyRoutines(force){
  if (tidying || ccHere !== "ok" || access !== "granted" || !canChat() || setupMode() === "wizard" || !routines.length || !folderId || filling.size) return;
  if (!force && Date.now() - tidyAt < TIDY_GAP) return;
  tidying = true; tidyAt = Date.now();
  try {
    const bin = await findClaude(), list = ((await remoteTrigger(bin, {action:"list"})) || {}).data;
    if (!Array.isArray(list)) return;
    if (HOST) seenRoutines(list);
    const used = new Set(routines.map(trigOf).filter(Boolean)), byKey = new Map(routines.map(r => [r.key, r]));
    const old = new Map(); // routine id -> {t, drop: the feed routine that leaves the feed with it}
    for (const t of list){
      if (used.has(t.id)) continue;
      const r = byKey.get(feedKeyOf(t));
      if ((r && trigOf(r)) || (t.enabled === false && LEFT_RE.test(t.name || ""))) old.set(t.id, {t});
    }
    const lists = routines.filter(r => isShortlist(r) && trigOf(r)).map(r => ({r, t: list.find(t => t.id === trigOf(r))})).filter(x => x.t)
      .sort((a, b) => Date.parse(b.t.created_at) - Date.parse(a.t.created_at));
    for (const x of lists.slice(1)) if (!openList(x.r.key)) old.set(x.t.id, {t: x.t, drop: x.r}); // two job shortlists: the newer one stays
    const had = new Set(oldCopies().map(o => o.id)), out = [];
    for (const {t, drop} of old.values()){
      let on = t.enabled !== false, name = String(t.name || "Routine");
      if (on || !LEFT_RE.test(name)){
        const next = LEFT_RE.test(name) ? name : `${name.slice(0, 79 - OLD_TAG.length)} ${OLD_TAG}`;
        try { await remoteTrigger(bin, {action:"update", trigger_id:t.id, body:{name:next, enabled:false}}); on = false; name = next; } catch {} // Claude refused: it is listed as still on
      }
      if (drop && !on){
        for (const f of configFiles.filter(f => configKeyOf(f.title) === drop.key)) await mcp.callTool(DRIVE, "trash_file", {fileId:f.id}).catch(() => {});
        configFiles = configFiles.filter(f => configKeyOf(f.title) !== drop.key);
        lsSet("paused:" + drop.key, null);
      }
      out.push({id:t.id, name:name.slice(0, 80), on});
    }
    lsSet("oldcopies", out.length ? JSON.stringify(out) : null);
    if (out.some(o => !had.has(o.id))) lsSet("oldnote", "1");
    if (!out.length) lsSet("oldnote", null);
    rebuildRoutines(); render();
  } catch {} finally { tidying = false; }
}
function oldCopiesHtml(){ // in Settings
  const a = oldCopies();
  if (!a.length) return "";
  return `<h2>Old copies in Claude</h2><p class="sm">A newer routine does the same job, so ${APP_NAME} switched these off. Claude only deletes a routine from its own page: open it, open the menu next to its name and choose Delete. It leaves this list after that.</p>
    ${a.map(o => `<div class="rrow"><div class="txt"><b>${esc(o.name)}</b><p class="sm">${o.on ? `Still on: Claude didn't let ${APP_NAME} switch it off. Switch it off or delete it on its page.` : "Switched off"}</p></div>
      <div class="links">${claudeLink("https://claude.ai/code/routines/" + o.id, "Open to delete", "btn")}</div></div>`).join("")}`;
}
function oldNoteHtml(){ // once, after old copies were found
  const n = oldCopies().length;
  if (!n || lsGet("oldnote") !== "1" || setupMode() === "wizard") return "";
  return `<div class="note"><p><b>${n} old routine ${n === 1 ? "copy is" : "copies are"} switched off in Claude.</b> ${n === 1 ? "It" : "Each"} had a newer routine doing the same job. To delete ${n === 1 ? "it" : "them"}, open Settings (the gear): it links to ${n === 1 ? "its" : "each one's"} page in Claude.</p>
    <div class="links"><button type="button" class="textbtn" data-act="oldnoteok">OK</button></div></div>`;
}

