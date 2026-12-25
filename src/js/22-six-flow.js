// --- the six setup screens: what they do (the app only) ----------------------------------------------------------------
// welcome, sign in to Claude, connect Drive, CV, answers, first search (which waits until job sites are allowed). 21-six-look.js draws them (sixDraw). What a screen
// needs lives in wiz.six and outlives closing the app; what is going on right now is in six. The folder, the CV and the
// routine are made by the same code as in today's setup (createAll).
const SIX = ["welcome", "signin", "drive", "cv", "answers", "search"];
const SIX_LINKS = {plans: "https://claude.com/pricing", google: "https://accounts.google.com/signup"};
const six = {run: 0, busy: "", say: "", err: "", links: [], fails: 0, email: "", signed: false, waits: 0, at: 0, sites: 0}; // sites: the page where job sites are allowed was opened
const sixPause = ms => new Promise(r => setTimeout(r, ms));
const sixWord = s => clean(String(s || "")).slice(0, 200);

function sixState(){ // starts it for somebody new; picks and auto are what the first screen of today's setup sets
  if (!wiz.six){ wiz.six = {step: 0, got: [0, 0, 0, 0, 0], cv: "", found: 0}; if (!wiz.picks.length){ wiz.picks = ["job-shortlist"]; wiz.auto = 1; } saveWiz(); }
  return wiz.six;
}
const sixMade = () => (wiz.made["job-shortlist"] || {});
const sixShortlist = () => routines.find(r => r.key === sixMade().key);
const sixAsk = () => { const r = sixMade().cfg && sixShortlist(); return r ? sitesAsk(r) : ""; }; // job sites have to be allowed before the first search (04-job-links.js)
const sixAnswers = () => { const f = wiz.f, app = f.app || (f.app = {}); return [f.roles, f.locations, app.authc, app.spons].map(v => String(v || "")); };
function sixGot(){ // how much of each step is done. It never goes down, except the answers while they are being changed
  const s = sixState(), g = s.got, here = SIX[s.step], up = (i, v) => { g[i] = Math.max(g[i], v); };
  if (here === "signin" && six.busy) up(0, .5);
  if (here === "drive" && six.busy) up(1, .5);
  if (here === "cv" && six.busy) up(2, .5);
  if (g[3] < 1) g[3] = s.step >= 4 ? sixAnswers().filter(v => v.trim()).length / 4 * .9 : 0;
  if (here === "search"){ const parts = [folderId, ...(s.cv ? [(wizRows.get("cv") || {}).st === "ok" || sixMade().cfg] : []), sixMade().cfg, sixMade().cfg && !sixAsk()]; up(4, parts.filter(Boolean).length / parts.length); }
  return g.slice();
}

// ---- drawing
let sixAside = []; // what lies behind the screens can't be reached with the keyboard or a screen reader meanwhile
function sixAlone(box, on){
  if (!on){ for (const el of sixAside) el.inert = false; sixAside = []; return; }
  for (let el = box; el.parentElement && el !== document.body; el = el.parentElement)
    for (const x of el.parentElement.children) if (x !== el && !x.inert && !/^(SCRIPT|STYLE)$/.test(x.tagName)){ x.inert = true; sixAside.push(x); }
}
function sixRender(){
  const box = $("setup"), s = sixState(), here = SIX[s.step], back = {act: "back", label: "Back"}, rows = [];
  const v = {screen: here, got: sixGot(), title: "", sub: "", rows, drop: false, fields: [], more: "", moreTitle: "", err: six.err, links: six.links.slice(), quiet: s.step ? back : null, main: null,
    pic: here, vals: sixAnswers(), party: false, lock: creating || !!sixMade().trig};
  if (here === "welcome"){ v.main = {act: "next", label: "Get started", off: false}; v.links = [{act: "plans", label: "See Claude's paid plans"}, {act: "google", label: "Make a Google account"}]; }
  if (here === "signin"){
    if (six.signed){ rows.push({st: "ok", title: "Signed in", text: six.email ? "as " + six.email : ""}); if (!six.busy) v.links.push({act: "switch", label: "Not you? Switch account"}); }
    else if (six.busy) rows.push({st: "wait", title: six.busy, text: six.say});
    v.main = six.signed && !six.err ? {act: "next", label: "Continue", off: !!six.busy} : {act: "signin", label: six.fails || six.signed ? "Try again" : "Sign in", off: !!six.busy};
  }
  if (here === "drive"){
    const ok = s.got[1] === 1 && !six.busy;
    if (ok) rows.push({st: "ok", title: "Google Drive connected", text: ""}); else if (six.busy) rows.push({st: "wait", title: six.busy, text: six.say});
    v.main = ok ? {act: "next", label: "Continue", off: false} : {act: "connect", label: six.waits ? "Open the page again" : "Connect", off: !!six.busy && !six.waits};
  }
  if (here === "cv"){
    if (six.busy) rows.push({st: "wait", title: six.busy, text: six.say});
    else if (s.cv){ rows.push({st: "ok", title: s.cv, text: s.cvSay || ""}); v.links.push({act: "othercv", label: "Choose another CV"}); }
    else v.drop = true;
    if (s.cv && !six.busy) v.main = {act: "next", label: "Continue", off: false}; else if (!s.cv && !six.busy) v.links.push({act: "skipcv", label: "Skip for now"});
  }
  if (here === "answers"){
    const app = wiz.f.app || {}, f = (id, label, value, ph, isApp) => ({id, label, value: String(value || ""), ph, app: !!isApp});
    v.sub = s.cv && [wiz.f.roles, wiz.f.locations].some(clean) ? "Filled in from your CV where it could be. Change anything that's wrong." : "Four quick answers. The search uses them to pick your jobs.";
    v.fields = [f("roles", "What are you looking for?", wiz.f.roles, "Software internship"), f("locations", "Where? Cities, countries, or remote", wiz.f.locations, "Berlin or remote"),
      f("authc", "Where are you allowed to work?", app.authc, "EU (citizen)", 1), f("spons", "Do you need a visa sponsor? Where?", app.spons, "No, or: yes, in the US", 1)];
    const n = allAppQs().filter(([k]) => clean(app[k]) && k !== "authc" && k !== "spons").length;
    v.moreTitle = n ? `From your CV: ${n} answer${n === 1 ? "" : "s"}. See or change them` : "More answers for the forms (optional)";
    v.more = `${field("companies", "Which employers do you want to work for? (optional)", "Airbus, Siemens, Deloitte")}${field("avoid", "Anything to avoid? (optional)", "unpaid roles, big consultancies")}${field("name", "Your first name (optional)", "Sam")}${appFieldset(["authc", "spons"])}`;
    if (clean(wiz.f.roles) && clean(wiz.f.locations) && !(clean(app.authc) && clean(app.spons))) rows.push({st: "idle", title: "You can leave the last two empty", text: "Jobs will then be marked for you to double-check."});
    v.main = {act: "answers", label: "Looks right", off: false};
  }
  if (here === "search") sixSearchView(v, s);
  sixDraw(box, v);
  if (mcp && sixEntered !== here){ sixEntered = here; setTimeout(() => sixOn() && sixEnter(), 0); } // the app was closed on this screen
}
function sixSearchView(v, s){
  const st = id => (wizRows.get(id) || {}).st, m = sixMade(), set = !!m.cfg, bad = [...wizRows.values()].filter(r => r.st === "err"), row = (ok, on, title, text = "") => v.rows.push({st: ok ? "ok" : on ? "wait" : "idle", title, text});
  v.quiet = null;
  if (set && !creating && sixAsk()) return sixSitesView(v);
  if (s.found){
    const r = routines.find(x => x.key === m.key), next = r && slots(r, Date.now(), 8).find(t => t > Date.now()), when = next ? " Next search: " + fmtWhen(next) + "." : "";
    v.pic = "found"; v.party = s.found > 0; v.title = s.found > 0 ? "Your first internships are here" : s.found === -1 ? "The first search is done" : "The first search had a problem";
    v.sub = (s.found > 0 ? `${plural(s.found, "job")} for you to look at.` : s.found === -1 ? "It found nothing that fits you this time. You can change your answers in Settings." : "You can start it again from your list.") + when;
    v.rows.push({st: "ok", title: "Everything is set up", text: ""}); v.main = {act: "finish", label: s.found > 0 ? "See them" : "Open " + APP_NAME, off: false}; return;
  }
  row(folderId, creating, "Folder made in your Google Drive");
  if (s.cv) row(st("cv") === "ok" || set, folderId && creating, "CV saved");
  row(set, creating && (st("job-shortlist") === "busy" || st("env") === "busy" || st("app") === "busy"), "Daily search set up", "Every day at 12:00");
  const why = runNowState.get(m.key), started = Number(lsGet("runnow:" + m.key) || 0);
  row(false, set && (started || why === "starting"), "Searching job sites");
  if (bad.length || wizErr) v.err = sixWord(wizErr || bad[0].text);
  if (set && why && why !== "starting") v.err = sixWord(why);
  if (v.err && !creating && !set){ v.main = {act: "make", label: "Try again", off: false}; v.quiet = {act: "back", label: "Back"}; if (m.trig) v.quiet = null; }
  else if (v.err && set) { v.main = {act: "finish", label: "Open " + APP_NAME, off: false}; v.links.push({act: "search", label: "Start the search again"}); }
  else v.main = {act: "finish", label: "Open " + APP_NAME, off: !set};
}
function sixSitesView(v){ // the last thing before the first search: nothing is started before this is done, or the person goes on without it
  const r = sixShortlist(), n = SITES_ASK.length, again = sixAsk() === "again";
  if (!sitesEnv.has(r.key)) setTimeout(() => findSitesEnv(r), 0);
  const wait = sitesWait(r), url = sitesUrl(r);
  v.title = again ? "Job sites are still blocked" : "Last step: let Claude open job sites";
  v.sub = again ? "The search looked first and stopped, so it used very little. Allow them, then start it again." : "Claude's cloud blocks job sites until you allow them. A search without them finds mostly closed jobs.";
  if (url || wait) v.rows.push({st: six.sites ? "ok" : "idle", title: "1. Press Allow job sites", text: "Claude opens in your browser with the message already written. Send it. If it asks for a repository, choose none."},
    {st: "idle", title: "2. Accept the change Claude shows", text: `Check that it only adds the ${n} addresses listed below.`}, {st: "idle", title: "3. Come back here and press Done", text: "Then your first search starts."});
  else v.rows.push({st: "idle", title: "Follow the steps below, then press Done", text: "Then your first search starts."});
  v.moreTitle = url || wait ? `The ${n} addresses, and how to do it by hand` : "The steps"; v.more = url || wait ? `${sitesList()}<p>By hand also allows Workday and more:</p>${sitesByHand(r)}` : `${sitesList(sitesHand(r))}${sitesByHand(r)}`;
  if (sitesErr) v.err = sitesErr;
  const done = {act: "sitesdone", label: "Done, start the search", off: sitesBusy};
  v.main = six.sites || !(url || wait) ? done : {act: "sites", label: "Allow job sites", off: !url || sitesBusy};
  v.links = v.main === done ? (url ? [{act: "sites", label: "Open the page again"}] : []) : [{act: "sitesdone", label: "I already allowed them"}];
  v.links.push({act: "siteswithout", label: "Search without them"}); v.quiet = {act: "finish", label: "Later"};
}

// ---- moving between the screens
function sixGo(n){
  if (six.busy && SIX[sixState().step] === "signin") HOST.stopSignIn().catch(() => {});
  six.run++; Object.assign(six, {busy: "", say: "", err: "", links: [], waits: 0}); wizErr = "";
  wiz.six.step = Math.max(0, Math.min(SIX.length - 1, n)); sixEntered = SIX[wiz.six.step]; six.at = Date.now(); saveWiz(); sixRender(); window.scrollTo(0, 0); sixEnter();
}
// Work that takes a while: gone() is true once the person has left that screen, and then its result changes nothing on screen.
function sixWork(busy, say = ""){ const run = ++six.run; Object.assign(six, {busy, say, err: "", links: []}); sixRender(); return () => run !== six.run || !sixOn(); }
function sixRest(more = {}){ Object.assign(six, {busy: "", say: "", waits: 0}, more); saveWiz(); sixRender(); }
async function sixOnward(gone){ await sixPause(1100); if (!gone()) sixGo(wiz.six.step + 1); }
let sixEntered = "";
function sixEnter(){ // what a screen looks up by itself when it opens; also after the app was closed on it
  const here = SIX[sixState().step]; sixEntered = here;
  if (here === "signin" && !six.signed) sixLook();
  if (here === "drive" && wiz.six.got[1] < 1) sixDriveLook();
  if (here === "search" && !creating){ if (!sixMade().cfg) sixMake(); else sixFirst(); }
}

// ---- 2: Claude
async function sixLook(){ // signed in already? Then there is nothing to do here
  const run = six.run, st = await HOST.claudeState().catch(() => null);
  if (run !== six.run || !sixOn() || !st) return;
  if (st.signedIn) await sixSigned(st, () => run !== six.run || !sixOn());
}
async function sixSigned(st, gone){ // signed in: can this account's Claude Code reach the routines?
  six.email = sixWord(st.email); six.signed = true;
  if (wiz.six.who && six.email && wiz.six.who !== six.email) sixNewAccount();
  if (six.email) wiz.six.who = six.email; saveWiz();
  if (/free/i.test(st.plan || "")){ sixRest({err: APP_NAME + " needs a paid Claude plan, and this account is on the free one.", links: [{act: "plans", label: "See the paid plans"}]}); return false; }
  Object.assign(six, {busy: "Checking your account", say: "", err: ""}); sixRender();
  await checkClaudeCode();
  if (gone()) return false;
  if (cc && cc.ok){ wiz.six.got[0] = 1; sixRest({fails: 0}); return true; }
  sixRest({signed: !(cc && cc.err === "signin"), err: cc && cc.err === "signin" ? "That sign-in didn't work. Try again." : "You're signed in, but Claude didn't answer. Check that the account has a paid plan and that you're online, then try again.", links: [{act: "plans", label: "See the paid plans"}]});
  return false;
}
function sixNewAccount(){ // another account: its Drive is another one, so nothing found or saved in the first one counts
  if (unwatch) unwatch(); unwatch = null; bootRun++; folderId = null; folderState = "loading"; for (const k of ["folderId", "hadFolder", "sixFirst", "sixStart"]) lsSet(k, null);
  files = []; replyFiles = []; configFiles = []; routines = []; entries.clear(); answerFiles = []; answersFileId = null; envGuess = null; cvFile = null;
  Object.assign(wiz, {cv: null, env: "", made: {}, appSaved: ""}); Object.assign(wiz.f, {cvMode: "none", cvName: ""});
  const s = wiz.six; s.cv = s.cvSay = ""; s.found = 0; s.got[1] = s.got[2] = s.got[4] = 0;
}
const SIX_LOST = {server_not_connected: 2, server_not_found: 2, needs_reauth: 2, signed_out: 1};
function sixLost(code, text = ""){ // the sign-in or the Drive connection is gone: back to the screen that brings it back
  const n = SIX_LOST[code] || (/not logged in|run \/login/i.test(text) ? 1 : 0); if (!n || !sixOn()) return false;
  wiz.six.got[n - 1] = 0; if (n === 1) six.signed = false;
  sixGo(n); six.err = n === 1 ? "You're signed out of Claude. Sign in again, then go on." : "Google Drive isn't connected any more. Press Connect, then go on."; sixRender(); return true;
}
async function sixSignIn(){
  let gone = sixWork("One moment", "");
  let st = await HOST.claudeState().catch(() => null); if (gone()) return;
  if (st && !st.installed){
    gone = sixWork("Installing Claude Code", "Anthropic's free helper program. Usually less than a minute.");
    try { await HOST.installClaude(); }
    catch (e){ if (gone()) return; six.fails++; return sixRest({err: e && e.code === "offline" ? "There's no internet connection. Connect, then try again." : "Claude Code couldn't be installed. Try again. If it keeps failing, restart the computer and try once more.", links: []}); }
    if (gone()) return;
  }
  six.signed = false; gone = sixWork("Waiting for you in the browser", "Sign in there and approve. This screen moves on by itself.");
  const how = await HOST.signIn().catch(() => "failed"); if (gone()) return;
  st = await HOST.claudeState().catch(() => null); if (gone()) return;
  if (st && st.signedIn){ if (await sixSigned(st, gone)) await sixOnward(gone); return; }
  six.fails++;
  sixRest({err: how === "timeout" ? "Nobody signed in for 5 minutes, so it stopped. Try again when you're ready." : "The sign-in didn't finish. Try again.", links: six.fails > 1 ? [{act: "other", label: "Sign in another way"}] : []});
}
async function sixOther(){ // the rare way out: Claude Code's own sign-in, in a window of its own
  const gone = sixWork("Waiting for you in the other window", "A window with text opened. Follow what it says, then come back here. This screen moves on by itself.");
  try { await HOST.signInOther(); } catch { if (!gone()) sixRest({err: "That window didn't open. Press Try again.", links: [{act: "other", label: "Sign in another way"}]}); return; }
  for (let i = 0; i < 150; i++){ // 10 minutes
    await sixPause(4000); if (gone()) return;
    const st = await HOST.claudeState().catch(() => null); if (gone()) return;
    if (st && st.signedIn){ if (await sixSigned(st, gone)) await sixOnward(gone); return; }
  }
  sixRest({err: "Nobody signed in for 10 minutes, so it stopped waiting. Try again when you're ready."});
}

// ---- 3: Google Drive
async function sixDriveLook(){ // connected already? Then this step is done, and somebody who used it before goes to their list
  const run = six.run, gone = () => run !== six.run || !sixOn(), st = await HOST.driveState().catch(() => "unknown");
  if (gone()) return;
  if (st === "connected"){ await sixDriveOk(gone); return; }
  if (st === "expired"){ six.err = "Your Google Drive connection ran out. Press Connect, then connect it again on the page that opens."; sixRender(); }
}
async function sixDriveOk(gone){ // finds the Workamigo folder; when there are routines in it, setup is over (setupMode) and the list opens
  Object.assign(six, {busy: "Opening your Google Drive", say: "", err: "", waits: 0}); sixRender();
  problem = null; $("notice").innerHTML = "";
  await boot2();
  if (gone()) return false;
  if (!driveOk()){ sixRest({err: "Google Drive is connected, but it didn't answer. Check your internet, then press Connect again."}); return false; }
  wiz.six.got[1] = 1; sixRest(); return true;
}
async function sixConnect(){
  const gone = sixWork("Waiting for Google Drive", "This screen moves on by itself once you allow it there.");
  six.waits = 1; sixRender();
  try { await HOST.openConnectors(); } catch { if (!gone()) sixRest({err: "The page didn't open. Press Connect again."}); return; }
  for (let odd = 0, end = Date.now() + 15*6e4; Date.now() < end;){
    const st = await HOST.driveState().catch(() => "unknown"); if (gone()) return;
    if (st === "connected"){ if (await sixDriveOk(gone)) await sixOnward(gone); return; }
    if (st === "unknown" && ++odd % 3 === 0){ await boot2(); if (gone()) return; if (driveOk()){ if (await sixDriveOk(gone)) await sixOnward(gone); return; } } // the list of connections can't be read: ask Drive itself
    await sixPause(4000); if (gone()) return;
  }
  sixRest({err: "Google Drive isn't connected yet. Press Connect to open the page again."});
}

// ---- 4: the CV. It is saved in Drive first (the search reads it there), then read here to fill in the answers
async function sixCv(file){
  if (!file || six.busy) return;
  const name = clean(file.name).slice(-80) || "CV", s = sixState(), app = wiz.f.app || (wiz.f.app = {});
  if (!/\.(pdf|docx|txt|md)$/i.test(name)){ six.err = "Choose a PDF, Word (.docx) or text file."; return sixRender(); }
  const gone = sixWork("Saving " + name, "In your own Google Drive.");
  try {
    cvFile = file; wiz.f.cvMode = "file"; wiz.f.cvSet = 1; wiz.cv = null;
    if (/\.pdf$/i.test(name)) await saveCvHere(file).then(() => lsSet("resumeStamp", new Date().toISOString())).catch(() => {}); // Apply on this computer tailors it; newer than any copy in Drive
    await ensureFolder();
    const base = "CV - " + (clean(name.replace(/\.\w+$/, "").replace(/['"’<>\\$`]/g, "")).slice(0, 60) || "me"); let title = base;
    for (let i = 2; await findInFolder(title); i++) title = `${base} (${i})`; // another CV with that name: this one is newer
    await mcp.callTool(DRIVE, "create_file", await cvUpload(title, file));
    wiz.f.cvMode = "drive"; wiz.f.cvName = title; wiz.cv = {title}; s.cv = name; s.cvSay = "Saved in your Google Drive."; saveWiz();
  } catch (e){
    cvFile = null; wiz.f.cvMode = "none"; s.cv = ""; if (gone()) return saveWiz();
    if (sixLost(e && e.code)) return;
    return sixRest({err: "Not saved. " + sixWord(e && e.code ? writeErrorText(e, "save it") : (e && e.message || "Try again").replace(/, or put it in Google Drive.*$/, "")).replace(/^./, c => c.toUpperCase())});
  }
  if (!gone()){ Object.assign(six, {busy: "Reading " + name, say: "About 20 seconds."}); sixRender(); }
  let n = 0, read = true, dir = null;
  try {
    const sep = (await workDir()).sep; dir = (await desk.os.tmpdir()).replace(/[\\/]+$/, "") + sep + "workamigo-fill-" + Date.now();
    await desk.fs.mkdir(dir, {recursive: true});
    for (const [o, had] of [[wiz.f, (s.from || {}).f], [app, (s.from || {}).app]]) for (const [k, x] of Object.entries(had || {})) if (o[k] === x) delete o[k]; // what another CV filled in, and nobody changed
    s.from = null; n = fromSaved(); const f0 = {...wiz.f}, app0 = {...app};
    if (!unreadable(file)) wiz.f.cvMode = "file"; // read the file itself; a Word file is read from Drive
    let src; try { src = await fillSources(dir, sep); } finally { wiz.f.cvMode = "drive"; }
    if (!src.names.some(x => x.what === "CV")) throw new Error("not read");
    n += await fillPass((cc && cc.bin) || await findClaude(), dir, src.names);
    const mine = (o, was) => Object.fromEntries(Object.entries(o).filter(([k, x]) => typeof x === "string" && !clean(was[k]) && clean(x) && !/^cv/.test(k)));
    s.from = {f: mine(wiz.f, f0), app: mine(app, app0)};
  } catch { read = false; }
  if (dir) desk.fs.rm(dir, {recursive: true, force: true}).catch(() => {});
  if (!wiz) return;
  wiz.af = 1; s.cvSay = read ? `${n} answer${n === 1 ? "" : "s"} found.` : "Saved. It couldn't be read just now, so type your answers on the next screen."; s.got[2] = 1; saveWiz();
  if (gone()) return void (sixOn() && sixRender());
  sixRest(); if (read) await sixOnward(gone);
}

// ---- 5: the answers
function sixCheckAnswers(){
  const p = formProblem();
  if (p){ six.err = p[1]; sixRender(); const el = document.getElementById("six-" + p[0]) || document.getElementById("w-" + p[0]); if (el) el.focus(); return; }
  wiz.six.got[3] = 1; sixGo(5);
}

// ---- 6: the first search
async function sixMake(){
  six.err = ""; wizRows.clear(); await createAll();
  if (!sixOn()) return;
  if (sixMade().cfg){ sixRender(); return sixFirst(); }
  if (!sixLost(wizCode, wizErr + [...wizRows.values()].map(r => r.st === "err" ? r.text : "").join(" "))) sixRender();
}
async function sixRan(key, since){
  try { const r = await remoteTrigger(await findClaude(), {action: "list_runs", trigger_id: trigOf(routines.find(x => x.key === key))}); return ((r && r.data) || []).some(x => Date.parse(x.created_at) > since - 6e4); } catch { return false; }
}
async function sixFirst(again){ // starts the first search once, by itself. A cloud run: it goes on when the app is closed
  const key = sixMade().key; if (!key || wiz.six.found) return;
  if (!again && lsGet("sixFirst") === key) return pollSoonFor(3*36e5);
  for (let i = 0; i < 60 && !routines.some(r => r.key === key); i++) await sixPause(1000); // the app was just opened: the list isn't read yet
  if (!routines.some(r => r.key === key)) return;
  if (sixAsk()) return void (sixOn() && sixRender()); // not before job sites are allowed, or the person said to search without them
  const before = Number(lsGet("sixStart") || 0); // it was being started when the app was closed: did it?
  if (before && await sixRan(key, before)) lsSet("runnow:" + key, String(before));
  else {
    lsSet("sixStart", String(Date.now())); runNowState.delete(key); await runNow(key);
    if (runNowState.get(key)){ lsSet("sixStart", null); return void (sixOn() && sixRender()); } // it says why
  }
  lsSet("sixStart", null); pollSoonFor(3*36e5);
  lsSet("sixFirst", key); if (sixOn()) sixRender();
}
function sixWatch(){ // with every drawing of the page: has the first list arrived? Then say so once, also after setup was closed
  const key = lsGet("sixFirst"); if (!key) return;
  const f = latestFor(key), e = f && entries.get(f.id); if (!e || e.error || Date.parse(f.createdTime) < Number(lsGet("runnow:" + key) || 0) - 12e4) return; // a list from before this setup is not it
  const n = jobsFor(key, f, e).length; lsSet("sixFirst", null);
  if (sixAsk()){ six.sites = 0; return; } // it was blocked and stopped: the screen asks again
  if (wiz && wiz.six && !wiz.done){ wiz.six.found = n || (e.status === "failed" ? -2 : -1); saveWiz(); }
  if (n) HOST.notify("found", Math.min(99, n)).catch(() => {});
}

// ---- presses, typing, a dropped file
function sixAct(act, b){
  const s = sixState();
  if (act === "next"){ if (SIX[s.step] === "cv" && s.cv) s.got[2] = 1; return sixGo(s.step + 1); }
  if (act === "back") return creating ? undefined : sixGo(s.step - 1);
  if (act === "go"){ const n = Number(b.dataset.key) + 1; if (!creating && !sixMade().trig && n >= 1 && n <= 5 && (n <= s.step || s.got.slice(0, n - 1).every(g => g === 1))) sixGo(n); return; }
  if (SIX_LINKS[act]) return void HOST.openLink(SIX_LINKS[act]).catch(() => {});
  if (act === "signin") return six.signed ? sixLook() : sixSignIn();
  if (act === "switch"){ six.signed = false; s.got[0] = 0; return sixSignIn(); }
  if (act === "other") return sixOther();
  if (act === "connect") return six.waits ? void HOST.openConnectors().catch(() => {}) : sixConnect();
  if (act === "skipcv"){ wiz.f.cvMode = "none"; wiz.f.cvSet = 1; s.got[2] = 1; return sixGo(4); }
  if (act === "othercv"){ s.cv = ""; s.cvSay = ""; return sixRender(); }
  if (act === "answers") return sixCheckAnswers();
  if (act === "make") return sixMake();
  if (act === "search") return sixFirst(true);
  if (act === "sites"){ const r = sixShortlist(), url = r && sitesUrl(r); if (url){ six.sites = 1; HOST.openLink(url).catch(() => { six.sites = 0; six.err = "The page didn't open. Press Allow job sites again."; sixRender(); }); six.err = ""; sixRender(); } return; }
  if (act === "sitesdone" || act === "siteswithout"){ six.err = ""; return sitesSay(sixShortlist(), act === "sitesdone" ? "allowed" : "without").then(ok => ok ? sixFirst(true) : undefined); }
  if (act === "finish"){ wiz.done = true; saveWiz(); render(); window.scrollTo(0, 0); refresh(); }
}
document.addEventListener("click", ev => {
  const b = ev.target.closest && ev.target.closest("[data-six]"); if (!b || b.disabled || !sixOn()) return;
  ev.preventDefault(); if (ev.isTrusted && (ev.detail > 1 || Date.now() - six.at < 500)) return; // a double-click, or meant for the screen before
  sixAct(b.dataset.six, b);
});
document.addEventListener("input", ev => {
  const t = ev.target, k = t && t.dataset && t.dataset.sixF; if (!k || !sixOn()) return;
  if (t.dataset.sixApp) (wiz.f.app || (wiz.f.app = {}))[k] = t.value; else { wiz.f[k] = t.value; if (wiz.sug) delete wiz.sug[k]; }
  six.err = ""; wiz.six.got[3] = Math.min(wiz.six.got[3], .9); saveWiz(); sixRender();
});
document.addEventListener("change", ev => {
  const t = ev.target; if (!t || !sixOn()) return;
  if (t.id === "six-file"){ const f = t.files && t.files[0]; t.value = ""; sixCv(f); }
  else if (t.dataset && t.dataset.sixF === "roles") tailorQuestions(); // a job outside software gets its own questions
});
for (const k of ["dragover", "drop"]) document.addEventListener(k, ev => { // a file dropped beside the area must not replace the page
  if (!HOST) return; ev.preventDefault();
  if (k === "drop" && sixOn() && ev.target.closest && ev.target.closest(".six-drop")) sixCv(ev.dataTransfer && ev.dataTransfer.files[0]);
});
