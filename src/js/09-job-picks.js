const jobKey = it => it.url ? String(it.url).toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "") : (String(it.company) + "|" + String(it.role)).toLowerCase().replace(/\s+/g, " ").trim();
const DONE_STATUS = ["applied", "submitted", "filled"];
function jobsFor(key, f, e, sid){
  const out = new Map();
  const mine = files.filter(g => keyOf(g.title) === key), top = f ? Date.parse(f.createdTime) : 0;
  const list = sid ? mine.filter(g => top - Date.parse(g.createdTime) < 4*864e5).slice(0, 7).reverse() : [f];
  for (const g of list){
    const ge = g === f ? e : entries.get(g.id);
    if (!ge || ge.error || ge.status !== "worked" || (sid && runSidOf(ge) !== sid)) continue;
    for (const it of itemsOf(ge)){
      const k = jobKey(it), old = out.get(k);
      if (!old){ out.set(k, {...it, key: k}); continue; }
      for (const [a, b] of Object.entries(it)) if (a !== "n" && b) old[a] = b;
    }
  }
  const seen = new Set(), all = [...out.values()];
  let top2 = Math.max(0, ...all.map(it => it.n));
  for (const it of all){ if (seen.has(it.n)) it.n = ++top2; seen.add(it.n); }
  return all;
}
// Jobs already sent to the run to apply to. Older pages sent "Go ahead with 1, 2."; count those too.
function askedFor(id, sid, r){
  const here = fillsHere(r), set = here ? new Set() : numsIn("asked", id); // a list that applies here: jobs once sent to its cloud run (older versions) can be picked again
  if (filling.has(id)) filling.get(id).forEach(n => set.add(n));
  upNext.forEach(q => { if (q.id === id) set.add(q.n); }); // a press that waits its turn (see upNext): as good as started
  if (sid && !here) for (const m of loadChat(sid)){ const g = /^Go ahead with ([\d, ]+)\.$/.exec(m.text); if (g) g[1].split(",").map(Number).filter(Number.isInteger).forEach(n => set.add(n)); }
  return set;
}
const doneFor = (id, items) => { const set = numsIn("applied", id); items.forEach(it => { if (DONE_STATUS.includes(it.status) || inLog(it)) set.add(it.n); }); return set; }; // also when you applied somewhere else and your log has it
// Every job starts ticked, so Apply goes to all of them. Unticking one only leaves it out for now: no thumbs down, no
// replacement, and it stays on the list to tick later. Kept per list on this computer.
const tickable = (it, done, no, asked) => !done.has(it.n) && !no.has(it.n) && !asked.has(it.n) && it.status !== "skipped" && it.status !== "review" && it.status !== "signin" && !otherClaim(it) && !jobGone(it);
// Job sites that show their form only after you sign in to an account with that employer. These jobs get their own
// section. Apply opens each one and stops at its sign-in page: you sign in there yourself (Claude never types a password
// or makes an account), press I signed in under the job, and Claude fills the form and stops before Submit.
const SIGNIN_SITES = [["Workday", /(^|\.)myworkday(jobs|site)\.com$/], ["Oracle", /(^|\.)oraclecloud\.com$|^careers\.oracle\.com$/], ["iCIMS", /(^|\.)icims\.com$/], ["Taleo", /(^|\.)taleo\.net$/],
  ["SuccessFactors", /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$/], ["Eightfold", /(^|\.)eightfold\.ai$/], ["UKG", /(^|\.)ultipro\.com$/], ["ADP", /(^|\.)adp\.com$/], ["Dayforce", /(^|\.)dayforcehcm\.com$/]];
function signinSite(it){ // the site's name, from the job's link or from the job's note ("Workday, sign-in" or "Sign-in: Workday"); "" when it needs no sign-in
  let h = ""; try { h = new URL(it.url).hostname.toLowerCase(); } catch {}
  const note = String(it.note || ""), hit = h && SIGNIN_SITES.find(([, re]) => re.test(h)), m = /(?:^|; )([^;,]{2,24}), sign-in(?![a-z])/.exec(note) || /(?:^|; )sign-in: ([^;,]{2,24})/i.exec(note);
  return hit ? hit[0] : m ? m[1].trim() : "";
}
const inSignin = it => it.status === "signin" || !!it.site || !!signinSite(it); // which section a job is listed in
function toggleTick(id, n){
  const off = numsIn("untick", id);
  off.has(n) ? off.delete(n) : off.add(n);
  saveNums("untick", id, off); render();
}
function tickAll(v, on){
  const done = doneFor(v.listId, v.items), no = numsIn("nope", v.listId), asked = askedFor(v.listId, v.sid, v.r);
  saveNums("untick", v.listId, on ? new Set() : new Set(v.items.filter(it => tickable(it, done, no, asked)).map(it => it.n)));
  render();
}
function toggleNope(id, n){
  const no = numsIn("nope", id);
  no.has(n) ? no.delete(n) : no.add(n);
  saveNums("nope", id, no); render();
  const b = document.querySelector(`.nope[data-n="${n}"]`); if (b && no.has(n)) pop(b);
}
// The garbage can takes a job off its list and does nothing else: no other job is looked for, nothing is sent to Claude,
// nothing goes in job_dislikes.md or the log. Kept per list on this computer. Put back, under the list, returns them all.
function keptItems(id, items){ const gone = numsIn("removed", id); return gone.size ? items.filter(it => !gone.has(it.n)) : items; }
function removeJob(id, n){
  const gone = numsIn("removed", id); gone.add(n); saveNums("removed", id, gone);
  const it = lastView && lastView.listId === id ? lastView.items.find(x => x.n === n) : null, st = fillState(id), s = st[n];
  if (s && (s.status === "question" || s.status === "signin")){ // it was waiting for you: it stops holding its list open
    delete st[n]; lsSet("fill:" + id, JSON.stringify(st));
    const q = upNext.findIndex(x => x.id === id && x.n === n); if (q >= 0) upNext.splice(q, 1); // and leaves the line of presses that wait their turn
    if (it) releaseClaim(it);
  }
  const w = swapWait(id);
  if (w && it && !w.known.includes(it.key)) // one of the new jobs that came in: no "Finding a new job…" row comes back for it
    lsSet("swapwait:" + id, JSON.stringify({...w, k: Math.max(0, w.k - 1) || 0}));
  render(); syncPause();
}
function putBack(id){
  const back = numsIn("removed", id), w = swapWait(id);
  saveNums("removed", id, new Set()); render();
  const v = lastView && lastView.listId === id ? lastView : null; // drawn again just now, with those jobs in it
  const old = w && v ? v.items.filter(it => back.has(it.n) && !w.known.includes(it.key)).map(it => it.key) : [];
  if (old.length){ lsSet("swapwait:" + id, JSON.stringify({...w, known: w.known.concat(old)})); render(); } // while new jobs are being found, a job put back is not counted as one that came in
  syncPause();
}
const dislikesPath = () => LOG_FILE ? LOG_FILE.replace(/[^/\\]*$/, "job_dislikes.md") : ""; // read when used: LOG_FILE is set further down
async function addDislikes(add){ // appends lines to job_dislikes.md next to the log
  const JOB_DISLIKES = fsPath(dislikesPath());
  await desk.fs.mkdir(JOB_DISLIKES.replace(/[\\/][^\\/]*$/, ""), {recursive:true}).catch(() => {});
  const old = (await desk.fs.exists(JOB_DISLIKES)) ? await desk.fs.readFile(JOB_DISLIKES, "utf8") : "# Jobs I said no to\nRead this before every shortlist and skip roles like these.\n";
  await desk.fs.writeFile(JOB_DISLIKES, old.replace(/\s*$/, "\n") + add + "\n", "utf8");
}
async function logDislikes(jobs, why){ // kept next to the log so future shortlists can skip roles like these
  if (!dislikesPath() || !canChat() || !jobs.length) return false;
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const add = jobs.map(it => `- ${day}: ${it.company} — ${it.role}${it.location ? " (" + it.location + ")" : ""}${why ? ". Why: " + why.replace(/\s+/g, " ") : ""}`).join("\n");
  if (logHere === false){ sendLogEdit("dislike", [add]).catch(() => {}); return false; } // the computer with the log adds them
  try { await addDislikes(add); return true; } catch { return false; }
}
// Replacements being looked for: {t, k, known:[job keys on screen when asked]}
function swapWait(id){ try { const w = JSON.parse(lsGet("swapwait:" + id) || "null"); return w && Array.isArray(w.known) ? w : null; } catch { return null; } }
// What is left to send: jobs to apply to, and thumbs-down jobs not yet replaced
function planOf(v){
  const id = v.listId, done = doneFor(id, v.items), no = numsIn("nope", id), asked = askedFor(id, v.sid, v.r), noTold = numsIn("nopetold", id), off = numsIn("untick", id);
  return {
    go: v.items.filter(it => tickable(it, done, no, asked) && !off.has(it.n) && !needsYou(v, it, done, no)), // a job with a question waits for its answer
    swap: v.items.filter(it => no.has(it.n) && !noTold.has(it.n) && !done.has(it.n) && !asked.has(it.n))
  };
}
const SCHEMA_NOTE = `In that file, "items" can hold just the new jobs; the page keeps the rest. Each item: n (a new number after the highest one on the list), company, role, location, url, fit, note.`;
function planMsg(v, plan, why, logged){
  const nums = plan.go.map(it => it.n).join(", "), k = plan.swap.length;
  if (!k) return `Go ahead with ${nums}.`;
  const list = plan.swap.map(it => it.n).join(", "); // numbers only: a posting's own words are never put in a message to the run
  return `I don't want these jobs from your list (by their numbers in your result file): ${list}. ${why ? "Why: " + why.replace(/[.!?\s]*$/, ".") : "I didn't say why, so work out what they have in common."} ` +
    `${plan.go.length ? `Go ahead with ${nums}. Before you start on those, f` : "F"}ind ${k} other job${k === 1 ? "" : "s"} to replace them that avoid this, checked the same way as the rest of the list, and save them right away as a new result file for this routine with status "worked". ${SCHEMA_NOTE} ` +
    `Do not fill or submit anything for the new ones; they show up on my page and I'll give the go-ahead there. ` +
    `${logged ? "I added the ones I don't want to job_dislikes.md next to my application log; read it before every shortlist and skip roles like these." : "Keep this in mind for future lists."}`;
}
const prechecking = new Set(); // lists whose picked jobs are being checked again, right before Apply
async function recheckPicked(items){ // is each picked job still open? A closed one drops out of the picks (tickable)
  const urls = [...new Set(items.map(it => it.url).filter(u => u && linkOk(u)))];
  if (!urls.length || !canChat() || access !== "granted") return;
  const mine = urls.filter(u => !linkBusy.has(u));
  mine.forEach(u => linkBusy.add(u)); render();
  for (let i = 0; i < urls.length; i += 4){
    const batch = urls.slice(i, i + 4), res = await Promise.all(batch.map(u => checkLink(u, true).catch(() => null))), m = linksMap();
    batch.forEach((u, j) => { if (res[j]) m[u] = {s: res[j], at: Date.now()}; else if (!m[u]) m[u] = {s: "unknown", at: Date.now()}; }); // can't tell now: keep what the last check found
  }
  mine.forEach(u => linkBusy.delete(u));
  lsSet("joblinks", JSON.stringify(linksMap()));
}
const applying = new Map(); // lists with an Apply press on its way to Claude: from the press until Claude is done with those jobs
async function sendPlan(id){
  applying.set(id, (applying.get(id) || 0) + 1);
  try { await sendPlanNow(id); } finally { const k = applying.get(id) - 1; if (k > 0) applying.set(id, k); else applying.delete(id); render(); }
}
async function sendPlanNow(id){
  if (prechecking.has(id) || !lastView || lastView.listId !== id) return;
  if (planOf(lastView).go.length){
    prechecking.add(id);
    try { await recheckPicked(planOf(lastView).go); } finally { prechecking.delete(id); render(); }
  }
  const v = lastView;
  if (!v || v.listId !== id) return;
  const plan = planOf(v), fill = fillsHere(v.r) && plan.go.length > 0; // fill: the forms are filled here, only thumbs-downs go to the run
  if (!plan.go.length && !plan.swap.length) return;
  if (!v.sid && (!fill || plan.swap.length)) return;
  const why = String(drafts.get("why:" + id) || "").trim().slice(0, 600);
  const logged = await logDislikes(plan.swap, why);
  const goShow = plan.go.length ? `${!fill && v.r.action === "cover_letters" ? "Draft cover letters for" : "Apply to"} ${plan.go.map(it => it.n).join(", ")}.` : "";
  const swapShow = plan.swap.length ? `Find ${plan.swap.length} other job${plan.swap.length === 1 ? "" : "s"} instead of ${plan.swap.map(it => it.n).join(", ")}.${why ? " Why: " + why.replace(/[.!?\s]*$/, ".") : ""}` : "";
  if (!fill || plan.swap.length){
    const ok = await sendToRun(v.sid, planMsg(v, fill ? {go:[], swap:plan.swap} : plan, why, logged), {show: fill ? swapShow : [goShow, swapShow].filter(Boolean).join(" ")});
    if (!ok) return;
    if (!fill && plan.go.length){ const asked = askedFor(id, v.sid, v.r); plan.go.forEach(it => asked.add(it.n)); saveNums("asked", id, asked); }
    const told = numsIn("nopetold", id); plan.swap.forEach(it => told.add(it.n)); saveNums("nopetold", id, told);
    if (plan.swap.length){
      const w = swapWait(id), still = w ? Math.max(0, w.k - v.items.filter(it => !w.known.includes(it.key)).length) : 0;
      lsSet("swapwait:" + id, JSON.stringify({t: Date.now(), k: plan.swap.length + still, known: v.items.map(it => it.key)}));
      pollSoonFor(3*36e5);
    }
  }
  drafts.delete("why:" + id); render();
  if (fill){ // your press shows in Updates at once; it is taken back if Apply could not run
    const t0 = Date.now(), key = fillKey(v); saveChat(key, loadChat(key).concat({t:t0, text:goShow}));
    if (!(await fillHere(v, plan.go))) saveChat(key, loadChat(key).filter(m => m.t !== t0));
    render();
  }
}
