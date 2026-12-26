// The first press of Apply in the app: if Chrome, the extension or the resume copy is missing, the press is kept (which list, which
// jobs) and goes on by itself, once, when all three are there. In memory and in storage, so closing the app doesn't lose it.
const PRESS_AGE = 24*36e5;
let applyPress = null, applyStarting = false, applyLooking = false, goingApply = false; // {id, list, nums, t, fired}
function pressGet(){ // the press that still waits: not older than 24 hours, not started yet
  if (!applyPress){ try { const p = JSON.parse(lsGet("applyPress") || "null"); if (p && typeof p.id === "string" && typeof p.list === "string" && Array.isArray(p.nums) && Number.isFinite(p.t)) applyPress = {id: p.id, list: p.list, nums: p.nums.filter(Number.isInteger), t: p.t, fired: p.fired ? 1 : 0}; } catch {} }
  return applyPress && !applyPress.fired && Date.now() - applyPress.t < PRESS_AGE && applyPress.t <= Date.now() + 6e4 ? applyPress : null;
}
function pressSet(list, nums){ applyPress = {id: list + ":" + Date.now() + ":" + Math.random().toString(36).slice(2, 8), list, nums: [...nums], t: Date.now(), fired: 0}; lsSet("applyPress", JSON.stringify(applyPress)); }
const pressSave = () => lsSet("applyPress", JSON.stringify(applyPress));
async function applyGate(v, jobs, keep){ // true: Chrome, the extension and the resume copy are all there. Else the press is kept (unless it is an answer, which has its own box)
  lsSet("applyAsked", "1");
  applyLooking = true; render(); // at once: "Checking…", before Drive or the disk has answered
  try {
    if (chromeHere === null || chromeHere.err && chromeHere.err !== "nolink") await checkChromeHere(); // what the card says may be old
    for (let i = 0; chromeChecking && i < 1200; i++) await new Promise(r => setTimeout(r, 50)); // a look that is already running: wait for it, don't refuse
  } finally { applyLooking = false; }
  if (!applySetup()){
    const p = keep && pressGet(); // this press passes: it also uses up what an earlier one kept for the same jobs
    if (p && p.list === v.listId){ p.nums = p.nums.filter(n => !jobs.some(it => it.n === n)); if (!p.nums.length) p.fired = 1; pressSave(); }
    return true;
  }
  if (keep) pressSet(v.listId, jobs.map(it => it.n));
  render();
  return false;
}
async function goApply(){ // once, for exactly those jobs, minus any that were pressed on, removed or applied to meanwhile
  const p = HOST && pressGet();
  if (!p || applyStarting || goingApply || chromeHere !== "ok" || filling.size || !canChat()) return false;
  let v = lastView && lastView.listId === p.list ? lastView : null; if (!v) return false; // goes on when that list is on screen
  if (!v.ok || !v.items.length) return false; // the list could not be read just now: the press waits, it is not used up
  goingApply = true;
  try {
    const first = planOf(v).go.filter(it => p.nums.includes(it.n));
    if (first.length){ prechecking.add(p.list); try { await recheckPicked(first); } finally { prechecking.delete(p.list); render(); } } // a job that closed meanwhile drops out, as with a press
    v = lastView && lastView.listId === p.list ? lastView : null;
    if (!v || !v.ok || pressGet() !== p || chromeHere !== "ok" || filling.size) return false; // something changed while it looked: still waiting
    const can = new Set(planOf(v).go.map(it => it.n)), gone = numsIn("removed", p.list);
    const jobs = v.items.filter(it => p.nums.includes(it.n) && can.has(it.n) && !gone.has(it.n) && !inLog(it));
    p.fired = 1; pressSave(); // before it starts: a second start for this press never happens, also after a reload
    if (!jobs.length){ render(); return false; }
    const t0 = Date.now(), key = fillKey(v);
    saveChat(key, loadChat(key).concat({t: t0, text: `Apply to ${jobs.map(it => it.n).join(", ")}.`}));
    const ok = await fillHere(v, jobs);
    if (!ok) saveChat(key, loadChat(key).filter(m => m.t !== t0));
    return ok;
  } finally { goingApply = false; }
}
// A status that waits for you goes to the app, which may show a system alert. Only where a status is written (put, continueSignin):
// never from render() or settleJob, so a redraw, a restart or a button of yours can't say it again. Collected for 1.5 s: one alert.
const ALERT_WAIT = 1500;
let alertSet = new Map(), alertTimer = null, lastAlert = null; // job -> {id, n, rk: its routine, failed}; lastAlert: what the person's press on the alert opens
function alertNew(v, it, status){
  if (!["question", "signin", "review", "failed"].includes(status) || typeof HOST === "undefined" || !HOST || typeof HOST.notify !== "function") return;
  alertSet.set(v.listId + ":" + it.n, {id: v.listId, n: it.n, rk: v.r && v.r.key, failed: status === "failed"});
  if (!alertTimer) alertTimer = setTimeout(alertSend, ALERT_WAIT);
}
function alertSend(){
  alertTimer = null; const all = [...alertSet.values()]; alertSet = new Map();
  if (!all.length) return;
  lastAlert = {check: all.some(a => !a.failed), failed: all.find(a => a.failed) || null};
  try { Promise.resolve(HOST.notify("needs", Math.min(99, all.length))).catch(() => {}); } catch {} // an app that refuses it: the card is still there
}
const missingOf = y => { const a = attachOf(y), s = y && y.status; return s === "attach" ? (a.length ? a : ["resume"]) : s === "review" ? a : []; }; // the files a form still needs because Claude couldn't attach them ("review" with one missing isn't ready)
const writtenOf = (y, before) => { // the answers Claude wrote itself, with the ones it wrote on the pages before
  const all = new Map(); for (const w of [...(before || []), ...(Array.isArray(y && y.written) ? y.written : [])]) if (w && w.q && w.a) all.set(clip(w.q, 200), String(w.a).trim().slice(0, 3000));
  return [...all].slice(0, 8).map(([q, a]) => ({q, a}));
};
const jobIn = (res, n) => res.jobs.find(j => Number(j && j.n) === n) || (res.jobs.length === 1 ? res.jobs[0] : null);
// An upload box Claude's tool can't see: the app has one fixed script for it (app/lib/reach.mjs). True when it was uploaded; the run after it looks at the form.
async function reachFile(y, sess, o){
  const tab = Number(y && y.tab), files = missingOf(y).map(w => [w, w === "cover" ? o.cover : o.resume]);
  if (typeof HOST === "undefined" || !HOST || HOST.reach !== true || !sess || !Number.isSafeInteger(tab) || tab < 1 || files.some(f => !f[1])) return false;
  try {
    const r = await runClaude(await findClaude(), ["-p", "--resume", sess, "--chrome", "--output-format", "json", ...LOCKED, "--tools=", "--reach-upload", String(tab), "--", REACH_BRIEF(tab, files)], {cwd: o.pdir}, 6*6e4);
    const res = fillResult(r.out); return !!res && res.attached === true;
  } catch { return false; } // the person adds it then
}
// After a run that filled a form: while a file is missing, try to add it that way and go on with the pages behind it.
async function addFiles(p, o){
  let written = [];
  for (let i = 0; i < 3; i++){
    const y = jobIn(p.res, o.it.n), miss = missingOf(y); written = writtenOf(y, written);
    if (!miss.length || !(await reachFile(y, p.sid, o))) break;
    p = await claudeRun("fill.md", signinBrief({it: o.it, pdir: o.pdir, resume: o.resume, cover: o.cover, form: safeUrl(y.form_url) || o.form, wait: "file", attach: miss}, o.docs, o.sep, o.extra, o.profile), {chrome:CHROME_FILL, dir:o.rel, files:["answers.md"], sess:p.sid});
  }
  return {...p, written: writtenOf(jobIn(p.res, o.it.n), written)};
}
async function fillHere(v, jobs, extra){
  const id = v.listId, key = fillKey(v);
  if (!jobs.length || filling.size || !canChat()) return false;
  if (typeof HOST !== "undefined" && HOST){ applyStarting = true; try { if (!(await applyGate(v, jobs, !extra)) || filling.size) return false; } finally { applyStarting = false; } } // the first press: the checklist comes first
  filling.set(id, jobs.map(it => it.n)); fillingKey = key; fillPhase = "prep"; chatError.delete(key); render(); syncPause();
  const st = fillState(id), lines = [];
  const final = new Map(), reached = new Set(); // job number -> how it ended; jobs that got to the fill step
  // Each result is added to what is saved now, not to what was saved when Apply started: a button pressed meanwhile
  // (I submitted it, Don't submit, an answer) is kept. A job with a result is no longer being worked on, so its own
  // buttons (an answer, I signed in) work while Apply goes on with the others.
  const put = (it, s) => {
    final.set(it.n, s.status);
    if (filling.has(id)) filling.set(id, filling.get(id).filter(n => n !== it.n));
    const cur = fillState(id); cur[it.n] = st[it.n] = {...s, at: Date.now()}; lsSet("fill:" + id, JSON.stringify(cur));
    if (s.status === "question"){ const a = numsIn("answered", id); a.delete(it.n); saveNums("answered", id, a); }
    lines.push(fillLine(it, s)); alertNew(v, it, s.status);
  };
  let ok = false, cl = null, told = false;
  const tell = () => { if (lines.length){ addFillMsg(key, lines.join("\n\n")); lines.length = 0; told = true; render(); } }; // to Updates, as soon as it is known
  try {
    if (!(await hasChrome())){ chromeHere = {err:"nochrome"}; throw new Error("Chrome isn't set up on this computer yet. The steps are at the top of this page"); }
    const cv = await cvHere(), mode = resumeMode();
    if (!cv || !mode){ chromeHere = null; checkChromeHere(); throw new Error(`${cv ? "Check the copy of your CV" : "Pick your CV"} first. The step is at the top of this page`); }
    const profile = await loadProfile();
    const fresh = jobs.filter(it => !inLog(it));
    for (const it of jobs.filter(it => inLog(it))) put(it, {status:"skipped", note:"It's already in your application log."});
    for (const it of fresh.filter(it => it.url && !linkOk(it.url))) put(it, {status:"skipped", note:`Its link isn't a normal web address, so ${APP_NAME} won't open it.`}); // the same rule as for checking a link: never this computer or its network
    const sound = fresh.filter(it => !it.url || linkOk(it.url));
    cl = await claimJobs(sound);
    const todo = cl ? sound.filter(it => cl.mine.has(it.n) || !cl.taken.some(t => t.it === it)) : sound;
    if (cl) for (const t of cl.taken) lines.push(`${t.it.n}. ${t.it.company}: left out. ${claimWhere(t.c).replace(/^./, ch => ch.toUpperCase())} ${t.c.state === "applying" ? "is applying to it now" : t.c.state === "waiting" ? "has a question about it for you" : "already filled it in"}.`);
    filling.set(id, todo.map(it => it.n)); render();
    // One job at a time, each with its own Claude session and its own folder: what one employer's page says never reaches
    // another employer's form or files. The ones behind a sign-in go first, so you can sign in while the others are being
    // filled. Apply again for one job carries on that job's session, which has its tab.
    const order = todo.filter(inSignin).concat(todo.filter(it => !inSignin(it)));
    for (let i = 0; i < order.length; i++){
      const it = order[i], was = extra ? st[it.n] : null, rel = was && /^packets\/[\w-]+$/.test(was.dir || "") ? was.dir : "packets/" + packetSlug(it);
      filling.set(id, order.slice(i).map(x => x.n)); fillPhase = "prep"; render();
      const {pdir, sep, docs} = await jobFolder(id, it, rel, cv, mode), files = ["cover.html", "answers.md"].concat(mode === "tailor" ? ["resume.html"] : []);
      const p1 = await claudeRun("prepare.md", prepBrief(it, extra, cv, profile, mode, docs), {chrome:CHROME_LOOK, dir:rel, files, sess: ownSess(was)});
      const x = p1.res.jobs.find(j => Number(j && j.n) === it.n) || (p1.res.jobs.length === 1 ? p1.res.jobs[0] : null);
      if (!x){ lines.push(`${it.n}. ${it.company}: Claude didn't say. Check its tab in Chrome.`); tell(); continue; }
      const formOf = y => { const u = safeUrl(y && y.form_url); return u && linkOk(u) ? u : ""; };
      const wait = x.status === "signin"; // its form sits behind a sign-in: its files are made, then it waits for you
      if (x.status !== "ready" && !wait){
        const q = x.status === "question" && questionsOf(x).length > 0, qs = q ? questionsOf(x) : [], s = {status: q ? "question" : "skipped", questions: qs, question: qs.map(y => y.q).join("; "), note: clip(x.note, 200), sess: p1.sid, dir: rel};
        put(it, s); if (!q) logApp(it, s); tell(); continue;
      }
      fillPhase = "pdf"; render();
      const resume = pdir + sep + cv.name; let note = "";
      if (mode === "tailor"){
        try {
          if (!(await desk.fs.exists(pdir + sep + "resume.html"))) throw new Error("no resume");
          await toPdf(pdir + sep + "resume.html", resume);
          if ((await pdfPages(resume)) > 1) throw new Error("too long");
        } catch (e){ await copyTo(cv.path, resume); note = `Its tailored resume ${String(e && e.message) === "too long" ? "came out longer than a page" : "couldn't be made"}, so it got your CV as it is.`; }
      }
      let cover = "";
      if (await desk.fs.exists(pdir + sep + "cover.html")){ cover = pdir + sep + "Cover_Letter.pdf"; await toPdf(pdir + sep + "cover.html", cover).catch(() => { cover = ""; }); }
      if (wait){ put(it, {status:"signin", site: clip(x.site, 30), form: formOf(x), note, rel, resume, cover, answers: pdir + sep + "answers.md", sess: p1.sid}); tell(); continue; }
      fillPhase = "fill"; reached.add(it.n); render();
      const p2 = await addFiles(await claudeRun("fill.md", fillBrief({it, pdir, resume, cover}, docs, sep), {chrome:CHROME_FILL, dir:rel, files:["answers.md"], sess:p1.sid}), {it, pdir, resume, cover, docs, sep, extra, profile, rel, form: formOf(x)});
      const y = jobIn(p2.res, it.n);
      if (!y){ lines.push(`${it.n}. ${it.company}: Claude didn't say. Check its tab in Chrome.`); tell(); continue; }
      const att = missingOf(y); // a file the form needs that Claude couldn't attach: it waits for you, like a sign-in. "review" with a missing file is "attach"
      const status = att.length ? "signin" : y.status === "question" && !questionsOf(y).length ? "failed" : ["submitted", "review", "question", "skipped", "failed", "signin"].includes(y.status) ? y.status : "failed", qs = status === "question" ? questionsOf(y) : [];
      const written = status === "review" || att.length ? p2.written : [];
      const s = {status, questions: qs, question: qs.map(z => z.q).join("; "), note: status === "failed" ? clip(y.note, 200) || "Claude didn't say why." : [note, clip(y.note, 200)].filter(Boolean).join(" "), written,
        sess: p2.sid || p1.sid, dir: rel, resume, cover, answers: pdir + sep + "answers.md", form: formOf(y) || formOf(x),
        ...(status === "signin" ? {site: clip(y.site, 30), rel} : {}), ...(att.length ? {wait: "file", attach: att} : {})};
      put(it, s);
      if (["submitted", "review", "skipped"].includes(status)) logApp(it, s);
      if (status === "submitted") packetToDrive(it, s);
      tell();
    }
    if ([...final.values()].includes("submitted") && folderId) lines.push(`What each one sent is in Applications, in your ${folderName} folder in Google Drive.`);
    if (lines.length || !told) addFillMsg(key, lines.length ? lines.join("\n\n") : "Nothing was done. Check the tabs in Chrome.");
    if (chromeHere && chromeHere.err === "nolink") chromeHere = null;
    ok = true;
  } catch (e){
    fillError(e, key);
    if (typeof HOST !== "undefined" && HOST && !extra && String(e && e.message) === "NOLINK"){ // Chrome isn't connected to Claude yet: the jobs that didn't start wait for Check again
      const left = jobs.filter(it => !final.has(it.n)); if (left.length) pressSet(id, left.map(it => it.n));
    }
    if (lines.length) addFillMsg(key, lines.join("\n\n"));
  } finally { filling.delete(id); fillingKey = null; fillPhase = ""; if (cl) settleClaims(cl.mine, final, reached); render(); checkAccess(); nextUp(); syncPause(); if (typeof HOST !== "undefined" && HOST) setTimeout(goApply, 0); }
  return ok;
}
// Presses that need Chrome: I signed in, and an answer to what Claude asked. Apply drives this computer's Chrome one job
// at a time, but a press never has to wait for it: it is taken in at once (the answer is saved, its job says Next in
// line, Updates shows it) and it starts when the job before it ends. The line is kept only while the app is open: after
// a restart the question box is back, filled in with the saved answer.
const upNext = []; // {v, id, n, kind: "signin" | "answer", extra, t}
const linedUp = (id, n) => upNext.some(q => q.id === id && q.n === n);
const heard = (id, n) => linedUp(id, n) || (filling.get(id) || []).includes(n); // Claude has it: in line, or being used now
const hearing = new Set(); // "<list>:<job>" while an answer's file is being saved
// The answer box is replaced by "Got it" or "Using it now" only while that is true (a list that applies in the cloud: once sent)
const answerSent = (r, id, n) => numsIn("answered", id).has(n) && (!fillsHere(r) || heard(id, n));
function pressContinue(id, n){
  const v = lastView && lastView.listId === id ? lastView : null;
  if (!v) return;
  if (!filling.size) return continueSignin(v, n);
  if (!linedUp(id, n)) upNext.push({v, id, n, kind:"signin"});
  render();
}
function nextUp(){ const q = upNext.shift(); if (q) setTimeout(() => q.kind === "answer" ? useAnswer(q.v, q.n, q.extra, q.t) : continueSignin(q.v, q.n), 0); }
function heardAnswer(v, it, extra, show){ // an answer just given: marked on its job and shown in Updates before Claude gets to it
  const id = v.listId, n = it.n, t = Date.now();
  if (heard(id, n)) return false;
  const a = numsIn("answered", id); a.add(n); saveNums("answered", id, a);
  saveChat(fillKey(v), loadChat(fillKey(v)).concat({t, text:show}));
  if (filling.size){ upNext.push({v, id, n, kind:"answer", extra, t}); render(); return true; }
  render();
  return useAnswer(v, n, extra, t);
}
async function useAnswer(v, n, extra, t){ // Apply again for that job, with the answer
  const id = v.listId, it = v.items.find(x => x.n === n), base = `ans:${id}:${n}`;
  if (it && await applyAgain(v, it, extra)){
    for (const k of [...drafts.keys()]) if (k === base || String(k).startsWith(base + ":")) drafts.delete(k);
    for (const k of [...pendingDocs.keys()]) if (String(k).startsWith(`${id}:${n}:`)) pendingDocs.delete(k);
    render(); return true;
  }
  const b = numsIn("answered", id); b.delete(n); saveNums("answered", id, b); // not used: its box comes back, still filled in
  saveChat(fillKey(v), loadChat(fillKey(v)).filter(m => m.t !== t)); render();
  return false;
}
async function continueSignin(v, n, extra){
  const id = v.listId, key = fillKey(v), it = v.items.find(x => x.n === n), s0 = fillState(id)[n];
  if (!it || !s0 || !s0.rel || filling.size || !canChat()) return false;
  filling.set(id, [n]); fillingKey = key; fillPhase = "fill"; chatError.delete(key); render();
  let ok = false;
  try {
    if (!(await hasChrome())){ chromeHere = {err:"nochrome"}; throw new Error("Chrome isn't set up on this computer yet. The steps are at the top of this page"); }
    const profile = await loadProfile(), cv = await cvHere();
    if (!cv) throw new Error("Pick your CV first. The step is at the top of this page");
    const {pdir, sep, docs} = await jobFolder(id, it, s0.rel, cv, ""), resume = pdir + sep + cv.name;
    if (!(await desk.fs.exists(resume))) await copyTo(s0.resume && (await desk.fs.exists(s0.resume)) ? s0.resume : cv.path, resume);
    const cover = s0.cover && (await desk.fs.exists(s0.cover)) ? s0.cover : "";
    const filed = s0.wait === "file" || (s0.wait === "failed" && attachOf(s0).length > 0); // the person added a file (the try after it may have failed): not a sign-in
    const p = await addFiles(await claudeRun("fill.md", signinBrief({it, pdir, resume, cover, site: s0.site, form: s0.form, wait: filed ? "file" : s0.wait, attach: s0.attach}, docs, sep, extra, profile), {chrome:CHROME_FILL, dir:s0.rel, files:["answers.md"], sess: ownSess(s0)}),
      {it, pdir, resume, cover, docs, sep, extra, profile, rel: s0.rel, form: s0.form});
    const x = jobIn(p.res, n) || {}, qs = x.status === "question" ? questionsOf(x) : [];
    const att = missingOf(x); // the file is still missing: it keeps waiting for it
    const status = qs.length ? "question" : att.length ? "signin" : x.status === "review" || x.status === "skipped" ? x.status : "signin"; // anything else: it keeps waiting, and says why
    const wait = status !== "signin" ? "" : att.length ? "file" : x.status === "signin" ? "signin" : x.status === "blocked" ? "check" : "failed";
    const written = status === "review" || att.length || wait === "failed" ? writtenOf({written: p.written}, s0.written) : [];
    const s = {...s0, status, wait, attach: wait === "file" ? att : wait === "failed" && filed ? attachOf(s0) : [], questions: qs, question: qs.map(y => y.q).join("; "), note: clip(x.note, 200), written, sess: p.sid, resume, cover, form: (safeUrl(x.form_url) && linkOk(safeUrl(x.form_url)) ? safeUrl(x.form_url) : "") || s0.form || "", at: Date.now()};
    const st = fillState(id); st[n] = s; lsSet("fill:" + id, JSON.stringify(st));
    alertNew(v, it, status);
    if (status === "question"){ const a = numsIn("answered", id); a.delete(n); saveNums("answered", id, a); }
    if (status === "review" || status === "skipped") logApp(it, s);
    reclaim(it, status);
    addFillMsg(key, fillLine(it, s));
    if (chromeHere && chromeHere.err === "nolink") chromeHere = null;
    ok = true;
  } catch (e){ fillError(e, key); }
  finally { filling.delete(id); fillingKey = null; fillPhase = ""; render(); checkAccess(); nextUp(); syncPause(); }
  return ok;
}
// Apply again for one job, with what you just answered. A job that came through a sign-in carries on in its form.
const applyAgain = (v, it, extra) => (fillState(v.listId)[it.n] || {}).rel ? continueSignin(v, it.n, extra) : fillHere(v, [it], extra);
function settleJob(id, n, how){ // "Don't submit", or "I submitted it"
  const v = lastView && lastView.listId === id ? lastView : null, it = v && v.items.find(x => x.n === n), st = fillState(id), s = st[n];
  if (!it || !s) return;
  st[n] = {...s, status: how, note: how === "skipped" ? "You chose not to submit it." : "", at: Date.now()}; lsSet("fill:" + id, JSON.stringify(st));
  logQueue = logQueue.then(waitLog).then(() => fixForm(it.company, it.url || s.form, how)).catch(() => {});
  if (how === "submitted") packetToDrive(it, s); else releaseClaim(it);
  addFillMsg(fillKey(v), fillLine(it, st[n])); render(); syncPause();
}
function openFillFile(id, n, what, b){
  const s = fillState(id)[n], path = s && (what === "cover" ? s.cover : s.resume);
  if (path) openPath(path).catch(() => { b.textContent = "It didn't open"; });
}
// "I applied" is the user's own word. Rows are marked at once; the run is then asked to update the application log.
let confirmAll = null; // result-file id whose "Applied to all" button is waiting for a second tap
function numsIn(kind, id){ try { const a = JSON.parse(lsGet(kind + ":" + id) || "[]"); return new Set(Array.isArray(a) ? a.filter(Number.isInteger) : []); } catch { return new Set(); } }
const saveNums = (kind, id, set) => lsSet(kind + ":" + id, JSON.stringify([...set].sort((a,b) => a-b)));
async function tellLog(fileId, sid){
  const told = numsIn("told", fileId), fresh = [...numsIn("applied", fileId)].filter(n => !told.has(n));
  if (!sid || !fresh.length || !canChat()) return;
  const ok = await sendToRun(sid, `I submitted the applications for these numbers on your list myself: ${fresh.join(", ")}. Note that I applied to them, in my application log if you keep one. Do not fill or submit anything.`, {show:`I applied to ${fresh.join(", ")}.`});
  if (ok){ const now = numsIn("told", fileId); fresh.forEach(n => now.add(n)); saveNums("told", fileId, now); render(); }
}
function markApplied(fileId, sid, nums){
  const done = numsIn("applied", fileId); nums.forEach(n => done.add(n)); saveNums("applied", fileId, done);
  confirmAll = null; render();
  tellLog(fileId, sid); // redraws once more, so animate after it
  for (const n of nums){ const t = document.querySelector(`.tickdone[data-n="${n}"]`); if (t){ pop(t); pop(t.parentElement.querySelector(".applied")); } }
}
function unmarkApplied(fileId, sid, n){
  const done = numsIn("applied", fileId); done.delete(n); saveNums("applied", fileId, done);
  const told = numsIn("told", fileId), wasTold = told.delete(n); saveNums("told", fileId, told);
  const picks = picksFor(fileId); picks.delete(n); savePicks(fileId, picks);
  render();
  if (wasTold && sid) sendToRun(sid, `Correction: I have not submitted number ${n} on your list. Correct your note, and my application log if you keep one. Do not fill or submit anything.`, {show:`I haven't submitted ${n}.`});
}
let pollTimer = null;
const WATCH_FOR = 30*6e4;
function pollSoon(){ // a run can reply several times: check every 10 s for two minutes after a message, then every 30 s, for WATCH_FOR
  clearTimeout(pollTimer);
  const ages = Object.keys(localStorage).filter(k => k.startsWith("chat:")).map(k => { const mine = loadChat(k.slice(5)); return mine.length ? mine[mine.length-1].t : 0; }).filter(Boolean).map(t => Date.now() - t).filter(a => a < WATCH_FOR);
  if (!ages.length) return;
  pollTimer = setTimeout(async () => { await refresh(); pollSoon(); }, Math.min(...ages) < 12e4 ? 1e4 : 3e4);
}
