// Windows finds "chrome" through its App Paths entry. Without one, `start` shows a "cannot find chrome" box and waits
// for OK, so look for the entry first (per-user install, then machine-wide, then a 32-bit install).
const CHROME_KEY = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe";
const WIN_HAS_CHROME = `(reg query "HKCU\\${CHROME_KEY}" /ve || reg query "HKLM\\${CHROME_KEY}" /ve || reg query "HKLM\\${CHROME_KEY}" /ve /reg:32) >nul 2>&1`;
async function findClaude(){
  if (HOST){ if (await HOST.has("claude")) return "claude"; throw new Error("the claude command isn't installed on this computer"); } // the app finds the program; the page passes its name
  for (const path of isWin() ? CLAUDE_PATHS_WIN : CLAUDE_PATHS){
    const full = /^~[\\/]/.test(path) ? (await desk.os.homedir()) + path.slice(1) : path;
    if (await desk.fs.exists(full)) return full;
  }
  if (isWin()){ // other installers (WinGet, say) put claude.exe somewhere on the Path: exec runs in cmd.exe, which has where
    const r = await desk.childProcess.exec("where claude.exe", {timeout: 10000}).catch(() => null);
    const hit = r && r.code === 0 && String(r.stdout || "").split(/\r?\n/).map(s => s.trim()).find(s => /^[a-z]:\\.+\\claude\.exe$/i.test(s));
    if (hit && await desk.fs.exists(hit)) return hit;
  }
  throw new Error("the claude command isn't installed on this computer");
}
// Windows caps a whole command line at 32,767 characters (macOS allows about a megabyte). Over it, spawn fails with a
// code no one can act on, so say what happened instead.
const WIN_CMD_MAX = 32000;
const tooLongForWin = (bin, args) => isWin() && [bin, ...args].reduce((n, a) => n + String(a).length + 3, 0) > WIN_CMD_MAX;
// One RemoteTrigger call through `claude mcp serve`: this computer's Claude Code talks to the routines API with your
// Claude login. No AI model is involved, so a prompt reaches the routine exactly as written, and it costs nothing.
// args: {action:"list"|"get"|"create"|"update"|"run", trigger_id?, body?}. Resolves the API's JSON; rejects on any other status.
function remoteTrigger(bin, args){
  return new Promise((resolve, reject) => {
    let buf = "", err = "", done = false;
    const child = desk.childProcess.spawn(bin, ["mcp", "serve"]);
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); child.kill().catch(() => {}); fn(v); };
    const timer = setTimeout(() => finish(reject, new Error("no answer after 60 seconds, so it may or may not have worked")), 60000);
    const send = m => child.stdin.write(JSON.stringify(m) + "\n").catch(e => finish(reject, e));
    child.stdout.on("data", c => {
      buf += c; let i;
      while ((i = buf.indexOf("\n")) >= 0){
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        let m = null; try { m = line ? JSON.parse(line) : null; } catch {}
        if (!m) continue;
        if (m.id === 1){
          send({jsonrpc:"2.0", method:"notifications/initialized"});
          send({jsonrpc:"2.0", id:2, method:"tools/call", params:{name:"RemoteTrigger", arguments:args}});
        } else if (m.id === 2){
          if (m.error) return finish(reject, new Error(String(m.error.message || "RemoteTrigger failed").slice(0, 200)));
          const text = ((m.result && m.result.content) || []).map(b => b && b.text || "").join("");
          let outer = null; try { outer = JSON.parse(text); } catch { try { outer = JSON.parse(text.slice(0, text.lastIndexOf("}") + 1)); } catch {} }
          if (!outer || typeof outer.status !== "number") return finish(reject, new Error(text.slice(0, 200) || "no answer"));
          let data = null; try { data = typeof outer.json === "string" ? JSON.parse(outer.json) : outer.json; } catch {}
          if (outer.status !== 200) return finish(reject, new Error(`HTTP ${outer.status}${data && data.error && data.error.message ? ": " + data.error.message : ""}`.slice(0, 220)));
          finish(resolve, data || {});
        }
      }
    });
    child.stderr.on("data", c => { err += c; });
    child.on("error", e => finish(reject, e));
    child.on("close", code => finish(reject, new Error((err.trim() || "claude stopped (" + code + ")").slice(0, 200))));
    send({jsonrpc:"2.0", id:1, method:"initialize", params:{protocolVersion:"2025-06-18", capabilities:{}, clientInfo:{name:"workamigo", version:"1"}}});
  });
}
function runClaude(bin, args, opts, ms = 90000){
  return new Promise((resolve, reject) => {
    let out = "", err = "", done = false;
    if (tooLongForWin(bin, args)) return reject(new Error("the message is too long to hand to Claude Code on Windows. Send a shorter one"));
    const {input, ...how} = opts || {}, child = opts ? desk.childProcess.spawn(bin, args, how) : desk.childProcess.spawn(bin, args); // input: text it reads, too long for the command itself
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => { child.kill().catch(() => {}); finish(reject, new Error(ms > 90000 ? `TIMEOUT: stopped after ${Math.round(ms / 6e4)} minutes` : "no answer after 90 seconds, so it may or may not have arrived")); }, ms);
    child.stdout.on("data", c => { out += c; });
    child.stderr.on("data", c => { err += c; });
    child.on("error", e => finish(reject, e));
    child.on("close", code => finish(resolve, {code, out, err}));
    (input ? child.stdin.write(input).catch(() => {}) : Promise.resolve()).then(() => child.stdin.end()).catch(() => {});
  });
}
// "Run it now": this computer's Claude Code starts the routine through your Claude login (no AI model, no cost)
const trigOf = r => (/\b(trig_[A-Za-z0-9]+)\b/.exec(String(r && r.url || "")) || [])[1] || "";
const runNowState = new Map(); // routine key -> "starting" | error text
const RUN_GAP = 30*6e4; // runs started from here: one at a time, and at least 30 minutes apart
function runLock(r, now = Date.now()){
  const open = isShortlist(r) ? openList(r.key) : null;
  if (open) return {why:"open", n:open.n, newer:!!open.newer, waits: skipWait.has(open.id) ? busyOn(open.id) : 0}; // a new search would start a new list while jobs of this one are still open
  const last = Number(lsGet("runnow:" + r.key) || 0);
  const f = latestFor(r.key), e = f ? entries.get(f.id) : null, rep = f ? fileTime(f, e && !e.error ? e : null) : 0;
  if (last && now - last < 3*36e5 && !(rep > last)) return {why:"running", until:last + 3*36e5};
  if (sitesAsk(r)) return {why:"sites"}; // it would only find out that job sites are blocked
  if (last && now - last < RUN_GAP && !(rep > last && sitesNoWait(r))) return {why:"gap", until:last + RUN_GAP};
  return null;
}
const lockNote = l => l.why === "open" ? (l.waits ? `Got it. You can search again when Claude finishes the ${plural(l.waits, "job")} it is working on.` : `Finish the ${l.n} open job${l.n === 1 ? "" : "s"} first. A new search starts a new list.`) : l.why === "sites" ? "Let Claude open job sites first. The steps are at the top of this page." : l.why === "running" ? "It's already running. You can start it again once its results are in." : `You can start it again at ${fmtTime(l.until)}.`;
function runNowHtml(r){
  const trig = trigOf(r), st = runNowState.get(r.key);
  if (!trig) return "";
  if (!canChat()) return runElsewhereHtml(r);
  const lock = runLock(r);
  return `<div class="links"><button type="button" class="btn primary" data-act="runnow" data-key="${esc(r.key)}" ${st === "starting" || lock ? "disabled" : ""}>${st === "starting" ? "Starting…" : "Run it now"}</button></div>
    ${st && st !== "starting" ? `<p class="err-msg">${esc(st)}</p>` : lock ? `<p class="sm">${esc(lockNote(lock))}</p>` : ""}`;
}
const runElsewhereHtml = r => safeUrl(r.url) ? `<div class="pair">${claudeLink(r.url, "Open the routine", "btn")}</div><p class="sm center">Starting it from here needs the ${APP_NAME} app on a Mac or Windows computer. On a phone, start it from the routine's page.</p>` : "";
function runBarHtml(v){ // always on screen: run it again whenever you like, but never two at once and never twice in 30 minutes
  const r = v.r;
  if (!trigOf(r) || ["missed", "failed"].includes(v.status)) return ""; // those two show their own Run it now
  if (!canChat()) return runElsewhereHtml(r); // iPhone, or a browser: no Claude Code here
  const jobs = r.action === "cover_letters" || v.items.length > 0;
  const st = runNowState.get(r.key), lock = runLock(r), busy = st === "starting" || (lock && lock.why === "running");
  const label = st === "starting" ? "Starting…" : busy ? (jobs ? "Finding more jobs…" : "Running…") : jobs ? (v.items.length ? "Find more jobs" : "Find jobs now") : "Run it now";
  const note = st && st !== "starting" ? `<p class="err-msg center">${esc(st)}</p>`
    : busy ? `<p class="sm center">${jobs ? "New jobs show" : "Its result shows"} up here in 15 to 30 minutes.</p>`
    : lock ? `<p class="sm center">${esc(lockNote(lock))}</p>${lock.why === "open" && !lock.newer && !lock.waits ? `<p class="sm center"><button type="button" class="textbtn" data-act="skipopen" data-key="${esc(r.key)}">Don't wait for these jobs</button></p>` : ""}`
    : jobs && v.items.length ? `<p class="sm center">Starts a new search now. New jobs show up here.</p>` : "";
  return `<div class="pair"><button type="button" class="btn" data-act="runnow" data-key="${esc(r.key)}" ${st === "starting" || lock ? "disabled" : ""}>${busy ? `<span class="spin" aria-hidden="true"></span> ` : ""}${label}</button></div>${note}`;
}
async function runNow(key){
  const r = routines.find(x => x.key === key), trig = trigOf(r);
  if (!r || !trig || runNowState.get(key) === "starting" || !canChat()) return;
  if (runLock(r)){ render(); return; } // already running, job sites are blocked, or started less than 30 minutes ago
  runNowState.set(key, "starting"); render();
  try {
    await alsoKeep(); // words typed in the box under the list a moment ago: this search should already look for them
    await remoteTrigger(await findClaude(), {action:"run", trigger_id:trig});
    lsSet("runnow:" + key, String(Date.now()));
    runNowState.delete(key); menuOpen = false;
    pollSoonFor(3*36e5);
  } catch (e){
    const raw = String(e && e.message || e);
    runNowState.set(key, noAccess(e) ? NO_ACCESS : /^ENOTSUP\b/.test(raw) ? WINDOW_HIDDEN : "Not started: " + raw.slice(0, 180));
  }
  render(); checkAccess();
}
let runWatch = null;
function pollSoonFor(ms){ // check Drive every minute until the run reports
  clearInterval(runWatch); const until = Date.now() + ms;
  runWatch = setInterval(() => { if (Date.now() > until) clearInterval(runWatch); else refresh(); }, 6e4);
}
async function sendToRun(sid, text, opts){
  text = String(text || "").trim();
  if (!text || sending.has(sid) || !/^session_[A-Za-z0-9]+$/.test(sid) || !/^[\w-]+$/.test(folderId || "") || !canChat()) return false;
  let delivered = false;
  sending.add(sid); chatError.delete(sid); render();
  try {
    const bin = await findClaude();
    const r = await runClaude(bin, ["-p", "--cloud", sid, "--output-format", "json", "--", `${text}\n\n${replyRequest(sid)}`]);
    let ok = false; try { ok = JSON.parse(r.out.trim()).ok === true; } catch {}
    if (r.code !== 0 || !ok) throw new Error((r.err || r.out || "claude exited " + r.code).trim().slice(0, 160));
    saveChat(sid, loadChat(sid).concat({t:Date.now(), text, show:(opts && opts.show) || undefined}));
    delivered = true;
    if ((drafts.get(sid) || "").trim() === text) drafts.delete(sid);
    pollSoon();
  } catch (e){
    const raw = String(e && e.message || e);
    if (/isn't installed/.test(raw)) ccHere = {err:"missing"};
    chatError.set(sid, noAccess(e) ? NO_ACCESS : /^ENOTSUP\b/.test(raw) ? WINDOW_HIDDEN : /isn't installed/.test(raw) ? "Not sent: Claude Code isn't set up on this computer yet. The steps are at the top of this page." : "Not sent: " + raw.slice(0, 180));
  }
  sending.delete(sid); render();
  checkAccess();
  return delivered;
}
// Every job counts as wanted unless it gets a thumbs down. One button asks the run to apply to those and to find
// replacements for the thumbs-down ones. Replacements show up here (a loading row until then) and wait for a go-ahead.
// A run can save several result files. Jobs are kept by url across all of that run's files: a file with no items changes nothing.
const THUMB_DOWN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>`;
const FILE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`;
const BIN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
let lastView = null; // the routine screen last drawn
const runUrlOf = e => e && !e.error ? ([e.run_url].concat((Array.isArray(e.links) ? e.links : []).map(l => l && l.url)).find(u => typeof u === "string" && RUN_RE.test(u)) || null) : null;
const runSidOf = e => { const u = runUrlOf(e); return u ? RUN_RE.exec(u)[1] : null; };
// A run that couldn't read its own session id saves its results with no run link, and then picks can't be sent to it.
// The routine's run list still has the link: take the run that started before the file was saved and was still going
// then. The answer is kept per result file ("-" = no run matched), so each file is looked up once.
const RUN_OF = "runof:", runLookups = new Set();
function withRunUrl(f, e){
  if (e && !e.error && !runUrlOf(e)){ const u = lsGet(RUN_OF + f.id); if (u && RUN_RE.test(u)) e.run_url = u; }
  return e;
}
function runForFile(runs, f){
  const saved = Date.parse(f.createdTime);
  return (Array.isArray(runs) ? runs : []).filter(s => s && RUN_RE.test(String(s.url || "")) &&
    Date.parse(s.created_at) <= saved + 6e4 && saved <= Date.parse(s.last_event_at || s.created_at) + 15*6e4)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] || null;
}
let runQueue = Promise.resolve(); // one lookup at a time: each starts a Claude Code process
function findRun(f){
  const e = entries.get(f.id), r = routines.find(x => x.key === keyOf(f.title)), trig = r && trigOf(r);
  if (!e || e.error || runUrlOf(e) || !trig || lsGet(RUN_OF + f.id) || runLookups.has(f.id) || !canChat() || access !== "granted") return;
  runLookups.add(f.id);
  runQueue = runQueue.then(async () => {
    try {
      const res = await remoteTrigger(await findClaude(), {action:"list_runs", trigger_id:trig});
      const run = runForFile(res && res.data, f);
      lsSet(RUN_OF + f.id, run ? run.url : "-");
      if (run){ e.run_url = run.url; if (shownFor(r.key) === f && Array.isArray(e.items)) loadHistory(r.key); render(); }
    } catch {} // no Claude Code or no answer: the copy-and-open fallback stays, and the next start tries again
    runLookups.delete(f.id);
  });
}
function findRuns(){ for (const r of routines){ const f = shownFor(r.key); if (f && entries.get(f.id)) findRun(f); } }
