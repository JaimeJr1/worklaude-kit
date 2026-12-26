// --- welcome, quote, streak, companies --------------------------------------
const USER_NAME = "";             // shown after "Welcome"; tap the name on the page to change it
const NOTES_FILE = "";            // a file on this computer with this person's own notes about themselves, if they keep one: the setup form reads it along with the CV
const NOTES_PATH = hostSet("notesFile", NOTES_FILE); // what the page reads: the app's chosen file, or the line above
const LOGO_DOMAINS = {};       // company name -> website, for names whose website can't be guessed
let editing = null;            // "name" | "dream" while that text box is open
let showMonth = false;
const logoBusy = new Set();
const dayKey = t => new Date(t).toLocaleDateString("en-CA"); // YYYY-MM-DD in this computer's time zone
function openedDays(){ try { const a = JSON.parse(lsGet("days") || "[]"); return new Set(Array.isArray(a) ? a : []); } catch { return new Set(); } }
function markToday(){
  const days = openedDays(), today = dayKey(Date.now());
  if (!days.has(today)){ days.add(today); lsSet("days", JSON.stringify([...days].sort().slice(-400))); }
  return days;
}
function streakLength(days){
  let n = 0; const d = new Date(); d.setHours(12,0,0,0);
  while (days.has(dayKey(d))){ n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderStreak(){
  const days = markToday(), n = streakLength(days), today = dayKey(Date.now());
  if (setupMode() === "wizard"){ setHtml($("streak"), ""); return; } // nothing to count yet: the setup screens come first
  const applied = new Set(apps && apps.rows ? apps.rows.map(x => x.applied_date).filter(Boolean) : []);
  const start = new Date(); start.setHours(12,0,0,0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (showMonth ? 28 : 0)); // Monday
  const cells = [], end = new Date(start); end.setDate(start.getDate() + (showMonth ? 34 : 6));
  const mon = d => d.toLocaleDateString([], {month:"long"});
  const monthLabel = mon(start) === mon(end) ? `${mon(start)} ${start.getFullYear()}` : `${mon(start)} – ${mon(end)} ${end.getFullYear()}`;
  for (let i = 0; i < (showMonth ? 35 : 7); i++){
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dayKey(d), used = days.has(k), app = applied.has(k);
    const cls = [used ? "used" : "", k === today ? "now" : "", k > today ? "later" : ""].filter(Boolean).join(" ");
    cells.push(`<span class="day ${cls}" title="${k}${used ? " · opened" : ""}${app ? " · applied" : ""}">${used ? "✓" : d.getDate()}${app ? "<i></i>" : ""}</span>`);
  }
  setHtml($("streak"), `<div class="streakcard">
    <div class="sk-head"><b>${n} day streak</b>${foldBtn("streak", "calendar")}</div>
    <p class="sk-month">${monthLabel}</p>
    <div class="cal">${["M","T","W","T","F","S","S"].map(x => `<em>${x}</em>`).join("")}${cells.join("")}</div>
    <div class="sk-foot"><span>✓ opened · • applied</span><button type="button" data-act="month">${showMonth ? "This week" : "Show weeks"}</button></div>
  </div>`);
}
function deadlineIn(note){ const m = /(?:by|before|due)\s+(\d{4}-\d{2}-\d{2})/i.exec(note || ""); return m ? m[1] : null; }
function waitingItems(){
  if (!apps || !apps.rows) return null;
  const today = dayKey(Date.now()), groups = {}, other = [];
  for (const x of apps.rows){
    const note = noteOf(x);
    if ((x.bucket === "interview" || x.bucket === "oa") && note){
      const due = deadlineIn(note), key = x.bucket + "|" + x.company;
      const t = groups[key] ||= {id: "", company: x.company, kind: x.bucket, count: 0, due: null};
      t.count++; if (due && (!t.due || due < t.due)) t.due = due;
    } else if (x.bucket === "waiting" && note && !/submit/i.test(note)){
      other.push({id: "note|" + x.company + "|" + note.slice(0, 40), company: x.company, kind: "note", note});
    }
  }
  const tests = Object.values(groups).map(t => ({...t, id: `${t.kind}|${t.company}|${t.due || ""}`, passed: !!(t.due && t.due < today)}))
    .sort((a,b) => (a.passed - b.passed) || String(a.due || "9999").localeCompare(String(b.due || "9999")));
  const hide = dismissed(), all = [...tests, ...other.slice(0, 5)], ready = countOf(apps.rows, "ready");
  const readyId = "ready|" + ready;
  return {items: all.filter(i => !hide.has(i.id)), ready: hide.has(readyId) ? 0 : ready, readyId,
    hidden: all.filter(i => hide.has(i.id)).length + (ready && hide.has(readyId) ? 1 : 0)};
}
function dueText(due){
  const days = Math.round((new Date(due + "T12:00") - new Date(dayKey(Date.now()) + "T12:00")) / 864e5);
  const date = new Date(due + "T12:00").toLocaleDateString([], {weekday:"short", day:"numeric", month:"short"});
  return days < 0 ? `Date passed (${date})` : days === 0 ? "Due today" : `Due ${date} · ${days} day${days === 1 ? "" : "s"} left`;
}
function renderWaiting(){
  const w = waitingItems();
  if (!w || !(w.items.length || w.ready || w.hidden || lastDismissed)){ setHtml($("waiting"), ""); return; }
  const k = s => esc(s), busy = logBusy ? "disabled" : "";
  const item = i => {
    const label = i.kind === "interview" ? "interview" : "test", n = i.count;
    const sub = i.kind === "note" ? i.note.slice(0, 90) : `${n} ${label}${n === 1 ? "" : "s"}${i.due ? " · " + dueText(i.due) : ""}`;
    let acts;
    if (i.kind === "note") acts = `<button type="button" class="fixbtn" data-act="fixnote" data-key="${k(i.company)}" ${busy}>Done ✓</button>`;
    else if (i.passed) acts = `<button type="button" class="fixbtn" data-act="fixoa" data-key="${k(i.company)}" data-kind="${i.kind}" data-how="done" ${busy}>I took it</button><button type="button" class="fixbtn" data-act="fixoa" data-key="${k(i.company)}" data-kind="${i.kind}" data-how="missed" ${busy}>I missed it</button>`;
    else acts = `<a class="fixbtn" href="${esc(inviteSearch(i.company, i.kind))}" target="_blank" rel="noopener">Open invite email</a><button type="button" class="fixbtn" data-act="fixoa" data-key="${k(i.company)}" data-kind="${i.kind}" data-how="done" ${busy}>Done ✓</button>`;
    return `<div class="witem"><div class="wtop"><button type="button" class="waitrow" data-act="company" data-key="${k(i.company)}">${logoHtml(i.company)}<span><b>${esc(i.company)}</b><small>${esc(sub)}</small></span></button><button type="button" class="wx" data-act="dismiss" data-key="${k(i.id)}" aria-label="Dismiss ${esc(i.company)}">✕</button></div><div class="wacts">${acts}</div></div>`;
  };
  setHtml($("waiting"), `<div class="waitcard"><div class="wtitle"><p>Waiting on you${isFolded("waiting") ? ` (${w.items.length + (w.ready ? 1 : 0)})` : ""}</p>${foldBtn("waiting", "waiting on you")}</div>
    ${w.items.map(item).join("")}
    ${w.ready ? `<div class="wtop"><button type="button" class="waitpill" data-act="stats" data-key="ready">${w.ready} filled forms to check or submit · Review ›</button><button type="button" class="wx" data-act="dismiss" data-key="${k(w.readyId)}" aria-label="Dismiss filled forms">✕</button></div>` : ""}
    ${!w.items.length && !w.ready ? `<small>All clear.</small>` : ""}
    ${logNote ? `<small class="wnote">${esc(logNote)}</small>` : ""}
    <div class="wfoot">${lastDismissed ? `<button type="button" data-act="undismiss" data-key="${k(lastDismissed)}">Undo dismiss</button>` : "<span></span>"}${w.hidden ? `<button type="button" data-act="undismiss">Show dismissed (${w.hidden})</button>` : ""}</div>
  </div>`);
}
function domainOf(company){
  if (LOGO_DOMAINS[company]) return LOGO_DOMAINS[company];
  const guess = String(company).toLowerCase().replace(/\(.*?\)/g, "").replace(/\b(inc|llc|ltd|corp|co|the)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
  return guess ? guess + ".com" : null;
}
// Logos: only the company's website name is sent to Google's icon service; the picture is kept on this computer.
const CURL = () => HOST ? "curl" : isWin() ? "curl.exe" : OS === "linux" ? "curl" : "/usr/bin/curl";
async function fetchLogo(domain){
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) || logoBusy.has(domain) || !canChat() || access !== "granted") return;
  logoBusy.add(domain);
  try {
    if (HOST){ // the app fetches the picture itself
      const data = String(await HOST.logo(domain) || "");
      if (/^[A-Za-z0-9+/=]{100,60000}$/.test(data)){ lsSet("logo:" + domain, data); render(); }
      else lsSet("logo:" + domain, "none:" + dayKey(Date.now()));
      logoBusy.delete(domain); return;
    }
    const tmp = (await desk.os.tmpdir()) + (isWin() ? "\\" : "/") + "workamigo-logo-" + domain + ".png";
    await desk.childProcess.exec(`${CURL()} -sfL -m 10 -o "${tmp}" "https://www.google.com/s2/favicons?domain=${domain}&sz=128"`, {timeout: 15000});
    let data = "";
    if (await desk.fs.exists(tmp)){ data = await desk.fs.readFile(tmp, "base64"); desk.fs.rm(tmp, {force:true}).catch(() => {}); }
    if (/^[A-Za-z0-9+/=]{100,60000}$/.test(data)){ lsSet("logo:" + domain, data); render(); }
    else lsSet("logo:" + domain, "none:" + dayKey(Date.now())); // no logo found; try again in a week
  } catch {}
  logoBusy.delete(domain);
}
// Updates: the kit on GitHub has version.json. When its number is higher than this page's, the app shows how to update
// the Workamigo you already have (same link, same app; routines, answers and Drive stay). Raise KIT_VERSION here and
// "version" in version.json together, in the same push.
const KIT_VERSION = 28, KIT_REPO = "Workamigo/workamigo.github.io", KIT_FILE_URL = `https://github.com/${KIT_REPO}/blob/main/workamigo.html`;
const UPDATE_MSG = `Publish the attached file as a new version of my existing Workamigo artifact, exactly as it is: use the file itself, don't retype or change it. Find it with list_artifacts (its title is Workamigo) and republish that one; don't make a new artifact. Declare the mcp capability for "Google Drive" with the tools search_files, read_file_content, create_file and trash_file, for "Gmail" with list_labels, and for "Google Calendar" with list_calendars, plus the desktop capability. Keep it pinned.`;
let kitNew = null, updCopied = "", updGot = ""; // updGot: "" | "busy" | "ok" | "failed" (Get the update saved the new page in Downloads) // kitNew: {version, what, message} from GitHub, only when it's newer than this page
async function checkKitVersion(){ // at most twice a day
  if (HOST || !canChat() || access !== "granted") return; // the app updates itself
  let saved = null; try { saved = JSON.parse(lsGet("kitcheck") || "null"); } catch {}
  if (saved && saved.x && Date.now() - saved.at < 12*36e5) return setKitNew(saved.x);
  try {
    const r = await desk.childProcess.exec(`${CURL()} -sf -m 10 https://raw.githubusercontent.com/${KIT_REPO}/main/version.json`, {timeout: 15000});
    const x = JSON.parse(r.stdout);
    const v = {version: Number(x.version) || 0, what: typeof x.what === "string" ? x.what.slice(0, 300) : "", message: typeof x.message === "string" ? x.message.slice(0, 2000) : ""};
    lsSet("kitcheck", JSON.stringify({at: Date.now(), x: v}));
    setKitNew(v);
  } catch {}
}
function setKitNew(v){
  const next = v && v.version > KIT_VERSION ? v : null;
  if (JSON.stringify(next) !== JSON.stringify(kitNew)){ kitNew = next; render(); }
}
let toPick = ""; // the job shortlists with jobs to pick on screen: the note about job sites is short above them
function renderUpdate(){
  const box = $("update"), later = kitNew ? Number(lsGet("kitlater:" + kitNew.version) || 0) : 0;
  const show = !!kitNew && setupMode() !== "wizard" && Date.now() - later > 3*864e5;
  const upg = lsGet("upgnote") === "1" && setupMode() !== "wizard";
  const blocked = setupMode() !== "wizard" ? blockedShortlist() : null, more = setupMode() !== "wizard" && !blocked ? suggestedShortlist() : null; // the suggestion takes the card's place, never beside it
  const oldNote = oldNoteHtml();
  const quick = canChat() && access === "granted" && updGot !== "failed"; // full access on: the app saves the new page in Downloads itself
  box.hidden = !show && !upg && !blocked && !more && !oldNote;
  setHtml(box, oldNote + (blocked ? sitesNoteHtml(blocked, toPick.split(" ").includes(blocked.key)) : more ? sitesMoreHtml(more) : "") + (upg ? `<div class="note"><p><b>Your job shortlist got better.</b> From its next run it lists jobs only from the companies' own job sites, and every job is checked to be still open. Your answers stay as they were.</p>
    <div class="links"><button type="button" class="textbtn" data-act="upgnoteok">OK</button></div></div>` : "") + (show ? `<div class="note"><p><b>A new version of ${APP_NAME} is out.</b>${kitNew.what ? " " + esc(kitNew.what) : ""}</p>
    ${quick ? `<p>Updating takes about a minute and keeps everything you've set up: routines, answers, your Drive folder, Chrome.</p>
    <ol class="steps"><li>Press <b>Get the update</b>. It saves the new <b>workamigo.html</b> in your Downloads folder and copies the message for Claude.</li>
      <li>In the Claude app, start a new chat, drag <b>workamigo.html</b> from Downloads into it, paste the message and send it.</li>
      <li>${APP_NAME} switches to the new version (or close and open it again). Press <b>Turn on full access</b>, then Allow.</li></ol>
    ${updCopied === "failed" ? `<p class="said">${esc(kitNew.message || UPDATE_MSG)}</p>` : ""}
    <div class="links"><button type="button" class="btn primary" data-act="getupdate"${updGot === "busy" ? " disabled" : ""}>${updGot === "busy" ? "Getting it…" : updGot === "ok" ? "Saved in Downloads" : "Get the update"}</button><button type="button" class="btn" data-act="copyupdate">${updCopied === "ok" ? "Copied" : "Copy the message"}</button>` : `<p>Updating takes about 3 minutes and keeps everything you've set up: routines, answers, your Drive folder, Chrome.</p>
    ${updGot === "failed" ? `<p class="sm">${APP_NAME} couldn't save the new version in Downloads, so download it from GitHub instead.</p>` : ""}
    <ol class="steps"><li>Press <b>Download it</b>, then the download button at the top right of the file on that page.</li>
      <li>Press <b>Copy the message</b>. In the Claude app, start a new chat, drag <b>workamigo.html</b> from Downloads into it, paste the message and send it.</li>
      <li>${APP_NAME} switches to the new version (or close and open it again). Press <b>Turn on full access</b>, then Allow.</li></ol>
    ${updCopied === "failed" ? `<p class="said">${esc(kitNew.message || UPDATE_MSG)}</p>` : ""}
    <div class="links"><a class="btn primary" href="${KIT_FILE_URL}" target="_blank" rel="noopener">Download it</a><button type="button" class="btn" data-act="copyupdate">${updCopied === "ok" ? "Copied" : "Copy the message"}</button>`}<button type="button" class="textbtn" data-act="laterupdate">Not now</button></div></div>` : ""));
}
const TILE = ["#1f4f8f","#7a3e9d","#b0482f","#1c7060","#8a5a12","#a02c5a"];
function logoHtml(company, big){
  const domain = domainOf(company), cls = big ? "logo big" : "logo";
  let data = domain ? lsGet("logo:" + domain) : null;
  if (data && data.startsWith("none:") && Date.now() - Date.parse(data.slice(5)) > 7*864e5) data = null;
  if (domain && !data) setTimeout(() => fetchLogo(domain), 0);
  if (data && !data.startsWith("none") && /^[A-Za-z0-9+/=]+$/.test(data)) return `<img class="${cls}" alt="" src="data:image/png;base64,${data}">`;
  const hue = TILE[[...String(company)].reduce((a,c) => a + c.charCodeAt(0), 0) % TILE.length];
  return `<span class="${cls} letter" style="background:${hue}" aria-hidden="true">${esc(String(company).charAt(0).toUpperCase())}</span>`;
}
function renderLeft(){
  const box = $("left");
  if (!apps || !apps.rows){ setHtml(box, ""); return; }
  const counts = {};
  for (const x of apps.rows) if (x.bucket !== "ready") counts[x.company] = (counts[x.company] || 0) + 1;
  const top = Object.entries(counts).sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const dream = lsGet("dream") || "";
  const dreamCard = editing === "dream"
    ? `<div class="dream"><p>Want the most</p><input type="text" id="dreamin" maxlength="40" value="${esc(dream)}" placeholder="Company name" aria-label="Company you want the most"><small>Press Return to save</small></div>`
    : `<button type="button" class="dream" data-act="editdream"><p>Want the most</p>${dream ? logoHtml(dream, true) : `<span class="star" aria-hidden="true">★</span>`}<b>${esc(dream || "Pick one")}</b><small>${dream ? (counts[dream] ? `${counts[dream]} application${counts[dream] === 1 ? "" : "s"}` : "Not applied yet") : "Tap to choose"}</small></button>`;
  const most = top[0] ? `<button type="button" class="most" data-act="company" data-key="${esc(top[0][0])}"><p>Applied to most</p>${logoHtml(top[0][0], true)}<b>${esc(top[0][0])}</b><small>${top[0][1]} applications</small></button>` : "";
  setHtml(box, `<div class="sechead"><p class="label">Companies</p>${foldBtn("companies", "companies")}</div>${dreamCard}${most}
    <div class="group">${top.slice(1, 11).map(([c, n]) => `<div class="co"><button type="button" class="coopen" data-act="company" data-key="${esc(c)}">${logoHtml(c)}<span>${esc(c)}</span><i>${n}</i></button><button type="button" class="costar ${c === dream ? "on" : ""}" data-act="star" data-key="${esc(c)}" aria-label="Want ${esc(c)} the most">★</button></div>`).join("")}</div>`);
}
let quote = null; // {day, q, a}
async function loadQuote(){
  const today = dayKey(Date.now());
  try { const saved = JSON.parse(lsGet("quote") || "null"); if (saved && saved.day === today){ quote = saved; return; } } catch {}
  if (!canChat() || access !== "granted" || (quote && quote.day === today)) return;
  try {
    const x = HOST ? ((await HOST.quote()) || [])[0] : JSON.parse((await desk.childProcess.exec(`${CURL()} -sf -m 15 https://zenquotes.io/api/today`, {timeout: 20000})).stdout)[0];
    if (x && x.q && x.a && x.a !== "zenquotes.io"){ quote = {day: today, q: String(x.q).slice(0, 240), a: String(x.a).slice(0, 60)}; lsSet("quote", JSON.stringify(quote)); render(); }
  } catch {}
}
function renderWelcome(){
  $("qcredit").hidden = !quote;
  const name = lsGet("name") || USER_NAME;
  setHtml($("welcome"), `${editing === "name"
    ? `<input type="text" id="namein" maxlength="30" value="${esc(name)}" aria-label="Your name">`
    : `<button type="button" class="hi" data-act="editname" title="Tap to change your name">Welcome${name ? ", " + esc(name) : ""}</button>`}
    ${quote ? `<div class="qline"><p class="quote">“${esc(quote.q)}”</p><p class="by">— ${esc(quote.a)}</p></div>` : ""}`);
}
function startEditing(what){
  editing = what; render();
  const i = $(what === "name" ? "namein" : "dreamin"); if (i){ i.focus(); i.select(); }
}
function finishEditing(save){
  if (!editing) return;
  const i = $(editing === "name" ? "namein" : "dreamin");
  if (save && i) lsSet(editing, i.value.trim() || null);
  editing = null; render();
}
document.addEventListener("keydown", ev => {
  if (!editing || !ev.target || !/^(namein|dreamin)$/.test(ev.target.id)) return;
  if (ev.key === "Enter"){ ev.preventDefault(); finishEditing(true); }
  else if (ev.key === "Escape"){ ev.stopImmediatePropagation(); finishEditing(false); }
}, true);
document.addEventListener("focusout", ev => { if (ev.target && /^(namein|dreamin)$/.test(ev.target.id)) setTimeout(() => { if (document.activeElement !== ev.target) finishEditing(true); }, 0); });
function renderSides(){ renderWelcome(); renderStreak(); renderWaiting(); renderLeft(); }
// three columns need room: widen the app window once (resizing this way doesn't reload the page)
function widenOnce(){
  if (!desk || !desk.app || !desk.window || !desk.window.place || lsGet("widened") === "1" || window.innerWidth >= 1000) return;
  desk.window.place({pin: "top_left", width: 1180, height: 880}).then(() => lsSet("widened", "1")).catch(() => {});
}

// --- rendering --------------------------------------------------------------
const firstTime = r => Math.min(...r.times.map(([h, m]) => h*60 + m), 1440);
function render(){
  const now = Date.now();
  $("dateline").textContent = new Date().toLocaleDateString([], {weekday:"long", day:"numeric", month:"long"});
  if (HOST) sixWatch();
  renderAccess();
  renderUpdate();
  applyFolds();
  renderApps();
  renderSides();
  const mode = setupMode();
  renderSetup(mode);
  if (mode === "wizard"){
    current = null; statsView = null; page = ""; landed = false; showScreen(false); drawSide(""); drawDetail("", $("jobpane"));
    document.querySelector("main").dataset.page = "setup"; sayNeeds("");
    renderManage(false); $("upwrap").hidden = true; $("status").hidden = true; appBadge(0); footer(); return;
  }

  skipDue();
  const today = [], nexts = []; // nexts: every routine's next run
  for (const r of routines){
    const s = slots(r, now, 8);
    const todaySlots = s.filter(t => sameLocalDay(t, now));
    const next = s.find(t => t > now);
    if (next) nexts.push({r, next});
    const f = latestFor(r.key);
    const e = f ? entries.get(f.id) : null;
    const reportedAt = f ? fileTime(f, e) : null;
    const reportedToday = reportedAt && sameLocalDay(reportedAt, now);
    const pastSlots = slots(r, now - 7*864e5, 8).filter(t => t <= now), lastSlot = pastSlots[pastSlots.length-1] || 0;
    const sinceLastRun = !reportedToday && reportedAt && r.days.length < 7 && reportedAt >= lastSlot - 6*36e5 && now - reportedAt < 8*864e5;
    const dueEarlierToday = todaySlots.some(t => t < now - 3*36e5);
    const firstDue = scheduleSince(r.key); // don't flag runs that were due before the routine was added or its schedule changed
    const startedAt = Number(lsGet("runnow:" + r.key) || 0), running = startedAt && now - startedAt < 3*36e5 && !(reportedAt && reportedAt > startedAt);
    if (running){ const had = f && e && !e.error; today.push({r, f: had ? f : null, e: had ? e : null, status:"running", startedAt}); } // the last list stays on screen meanwhile
    else if (reportedToday || sinceLastRun) today.push({r, f, e, older: !reportedToday, status: (e && !e.error && STATUS_LABEL[e.status]) ? e.status : "worked"});
    else if (dueEarlierToday && lastFetch && todaySlots.some(t => t < now - 3*36e5 && t > firstDue)) today.push({r, f:null, e:null, status:"missed"});
    if (!today.some(x => x.r === r)) today.push({r, f, e, older: true, idle: true, next, status: (e && !e.error && STATUS_LABEL[e.status] && e.status !== "missed") ? e.status : "idle"});
  }
  for (const x of today){ // a job shortlist with jobs still open stays on screen; a newer result waits behind it
    const o = isShortlist(x.r) ? openList(x.r.key) : null;
    if (!o){ // the newest result is a stopped run: the list from before stays
      const f = x.f && isShortlist(x.r) ? shownFor(x.r.key) : x.f, e = f && entries.get(f.id);
      if (f !== x.f) Object.assign(x, {f, e, idle: false, older: !sameLocalDay(fileTime(f, e), now), status: x.status === "running" ? "running" : "worked"});
      continue;
    }
    const ne = o.newer ? entries.get(o.newer.id) : null, at = fileTime(o.f, o.e);
    x.open = {id: o.id, n: o.n, waits: skipWait.has(o.id) ? busyOn(o.id) : 0, newer: o.newer ? {at: fileTime(o.newer, ne && !ne.error ? ne : null), jobs: ne && !ne.error && Array.isArray(ne.items) ? ne.items.length : 0} : null};
    if (x.f !== o.f || ["missed", "failed", "idle"].includes(x.status)) Object.assign(x, {f: o.f, e: o.e, idle: false, older: !sameLocalDay(at, now), status: x.status === "running" ? "running" : "worked"});
  }

  const done = today.filter(x => x.status !== "missed" && !x.older).length;
  const bad = today.filter(x => (x.status === "failed" || x.status === "missed") && !x.older).length;
  appBadge(bad);
  if (!lastFetch && !problem) $("summary").textContent = "Loading your results…";
  else if (problem && !lastFetch) $("summary").textContent = "Can't read your results right now.";
  else {
    const left = nexts.filter(c => sameLocalDay(c.next, now)).length;
    $("summary").textContent = `${plural(done, "routine")} done today` + (bad ? `, ${bad} need${bad===1?"s":""} a look` : ", nothing failed") + (left ? `. ${left} more later today.` : ".");
  }

  lastStatus = lastFetch && today.length ? statusOf(today, nexts, (w => w ? w.items.length + (w.ready ? 1 : 0) : 0)(waitingItems())) : null;
  $("status").hidden = !lastStatus || !!lastStatus.ready; setHtml($("status"), statusHtml(lastStatus, ""));
  const lists = today.filter(x => isShortlist(x.r)), waits = waitingOn(lists), pick = lists.filter(x => openToPick(viewOf(x))).map(x => x.r.key).join(" ");
  needsNow = needsModel(lists); sayNeeds([needsTitle(needsNow), needsLine(needsNow), ...needsNow.fail.map(f => "Claude couldn't finish " + f.company)].filter(Boolean).join(". "));
  if (pick !== toPick){ toPick = pick; renderUpdate(); }
  for (const x of today){ const n = nexts.find(y => y.r === x.r); x.nextRun = n ? n.next : 0; }
  const others = today.filter(x => !isShortlist(x.r)).sort((a, b) => b.r.days.length - a.r.days.length || firstTime(a.r) - firstTime(b.r)); // in the menu: daily ones first, then by the hour
  if (!landed && lastFetch){ // the app opens on the jobs, or without a job shortlist on the first routine; with the setup steps still open, beside those
    const reading = configFiles.some(f => configs.get(f.id) === null); // the routines come in one by one: the job shortlist may be the last
    const first = lists.find(x => x.r.key === waits.readyKey) || lists[0] || (reading || mode === "strip" ? null : others.find(x => isOutreachRoutine(x.r)) || others[0]);
    if (first || !reading){
      landed = today.length > 0;
      if (first && !current && !statsView && (!page || page === "manage")){ current = first.r.key; setTimeout(() => { if (current) loadHistory(current); }, 0); }
      if (!page){ page = "manage"; if (first && statsView && !statsView.from) statsView.from = first.r.key; } // the numbers were opened meanwhile: Back goes to the jobs
    }
  }
  if (page === "check" && !lists.length) page = "manage";
  if (page === "apps" && !(LOG_FILE && canChat() && apps)) page = "manage";
  if (page === "resume" && !canChat()) page = "manage";
  if (page === "outreach"){ // opened before its routine was in: the tab is the routine's page from then on
    const own = today.find(x => isOutreachRoutine(x.r));
    if (own || !outreachRows().length) page = "manage";
    if (own){ current = own.r.key; setTimeout(() => { if (current) loadHistory(current); }, 0); }
  }
  const stats = !!(statsView && apps && apps.rows);
  if (!stats) statsView = null;
  const shown = !stats && current && today.find(x => x.r.key === current);
  if (!shown) current = null;
  const check = !stats && !shown && page === "check", resume = !stats && !shown && page === "resume", people = !stats && !shown && page === "outreach";
  showScreen(stats || !!shown || check || resume || people);
  document.querySelector("main").dataset.page = stats ? "apps" : check ? "check" : shown ? (isShortlist(shown.r) ? "jobs" : "routine") : people ? "routine" : page || "loading";
  $("hello").textContent = page ? "Settings" : APP_NAME;
  renderManage(page === "manage" && !stats && !shown && (folderState === "ready" || routines.length > 0));
  sideChat = ""; jobPaneHtml = "";
  const screen = stats ? statsHtml() : shown ? detailHtml(shown) : check ? checkHtml(lists) : resume ? resumeHtml() : people ? outreachHtml() : null; // sets sideChat and jobPaneHtml
  drawSide(sideChat); // first, so its old messages count as seen
  if (screen !== null) drawDetail(screen);
  drawDetail(jobPaneHtml, $("jobpane"));
  if (resume) paintSheet();
  renderNav(lists, waits, others);
  $("upwrap").hidden = !nexts.length;
  setHtml($("up"), nexts.sort((a,b)=>a.next-b.next).map(c =>
    `<div class="u"><span style="color:var(--${c.r.tint})">${esc(c.r.name)}</span><b>${esc(fmtWhen(c.next))}</b></div>`).join(""));
  footer();
}
function scheduleSince(key){ const n = configFiles.find(f => configKeyOf(f.title) === key); return n ? Date.parse(n.createdTime) || configCreated(key) : configCreated(key); } // configFiles is newest first
function configCreated(key){
  const all = configFiles.filter(f => configKeyOf(f.title) === key);
  const oldest = all[all.length-1];
  return oldest ? Date.parse(oldest.createdTime) : 0;
}
let stage = "starting";
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
function footer(){ $("fresh").textContent = lastFetch ? "Updated " + fmtTime(lastFetch) : (problem ? "Not loaded" : folderState === "missing" ? "Not set up yet" : `Loading… (${stage})`); }

// --- setup checklist: guides a new person through Drive, folder, routines and the app; each step checks itself off ---
const S_ICON = {
  done:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/></svg>',
  current:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/></svg>',
  todo:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5" fill="currentColor"/></svg>'
};
const CONSENT_CODES = ["approval_required","not_in_manifest","consent_required"];
function everReported(key){ // result files are trashed after 7 days, so remember on this computer that a routine has reported once
  if (files.some(f => keyOf(f.title) === key)){ if (lsGet("seen:" + key) !== "1") lsSet("seen:" + key, "1"); return true; }
  return lsGet("seen:" + key) === "1";
}
function setupSteps(){
  const drive = folderState === "missing" || folderState === "ready";
  const folder = folderState === "ready";
  const waiting = folder ? routines.filter(r => !everReported(r.key)) : [];
  const routinesDone = folder && routines.length > 0 && !waiting.length;
  const app = installState === "app" || installState === "installed";
  return {drive, folder, routinesDone, app, waiting, count:[drive, folder, routinesDone, app].filter(Boolean).length};
}
// "wizard": the numbered setup screens are the whole page; "strip": the checklist on Settings (routines still
// waiting for their first run, or routines added by hand) until done or hidden; null: not shown
function setupMode(){
  const hasFeed = folderState === "ready" && !!lastFetch && configFiles.length > 0; // config files are listed before they're read
  if (wiz && !wiz.done){
    if (!(hasFeed && !wiz.manual && (!wiz.picks.length || wiz.auto) && !Object.keys(wiz.made).length)) return "wizard";
    wiz = null; saveWiz(); // started on its own before this person's routines showed up, and not touched: not needed
  }
  const fresh = lsGet("hadFolder") !== "1"; // never seen a feed folder on this computer: a Drive problem here is a new person's
  if (!wiz && (folderState === "missing" || (folderState === "ready" && lastFetch && !configFiles.length) || (fresh && !folderId && problem))) return "wizard";
  if (folderState !== "ready" || !lastFetch) return null;
  if (routines.length && (setupSteps().count === 4 || lsGet("setupHidden") === "1")) return null;
  return "strip";
}
function driveHelp(){
  const code = problem && problem.code;
  if (code === "no_mcp") return HOST ? `<p>${esc(APP_NAME)} couldn't start. Close it and open it again.</p>` : `<p>Open this page in the Claude desktop app or on claude.ai. It reads your Google Drive through your Claude connectors, which only work there.</p>`;
  if (CONSENT_CODES.includes(code)) return `<p>This page needs your OK to use your Google Drive.</p><button class="btn primary" type="button" data-act="allowdrive">Allow Google Drive</button>`;
  let msg = `Couldn't reach Google Drive (${esc(code || "no answer yet")}).`;
  if (code === "server_not_connected" || code === "server_not_found") msg = `Connect Google Drive to your Claude account: on claude.ai, open Settings → Connectors and add Google Drive. Then come back here.`;
  else if (code === "needs_reauth") msg = `Your Google Drive connection expired. Reconnect it in claude.ai Settings → Connectors, then come back here.`;
  else if (code === "selection_required") msg = `You have more than one Google Drive connection. Pick one in the prompt claude.ai shows.`;
  else if (code === "blocked_by_policy") msg = `Your organization's settings block Google Drive here.`;
  return `<p>${msg}</p><button class="btn" type="button" data-act="recheck">Check again</button>`;
}
function stepHtml(state, title, sub, body){
  return `<li class="sstep ${state}"><span class="sico" aria-hidden="true">${S_ICON[state]}</span><div class="stxt">
    <p class="stitle">${title}<span class="sr-only"> (${state === "done" ? "done" : state === "current" ? "to do now" : "later"})</span></p>
    ${sub ? `<p class="sm">${sub}</p>` : ""}${body && state === "current" ? `<div class="sbody">${body}</div>` : ""}</div></li>`;
}
function routineRows(){
  const now = Date.now();
  return routines.map(r => {
    if (everReported(r.key)) return `<div class="sr"><div class="top"><b>${esc(r.name)}</b><span class="ok">✓ Reporting</span></div></div>`;
    const next = slots(r, now, 8).find(t => t > now);
    if (r.feedBlock) return `<div class="sr"><div class="top"><b>${esc(r.name)}</b><span class="wait">Block added · waiting for first run${next ? " · " + esc(fmtWhen(next)) : ""}</span></div></div>`;
    const open = r.url ? claudeLink(r.url, "2. Open routine", "btn") : `<span class="sm" style="margin:0">2. Open it at claude.ai/code/routines</span>`;
    return `<div class="sr"><div class="top"><b>${esc(r.name)}</b><span class="wait">Waiting for its first run${next ? " · " + esc(fmtWhen(next)) : ""}</span></div>
      <div class="links"><button class="btn" type="button" data-act="copyblock" data-key="${esc(r.key)}">${copiedKey === r.key ? "Copied ✓" : "1. Copy block"}</button>${open}</div>
      <p class="sm" style="margin:0">3. Edit its instructions, paste the block at the very end, and save. This step checks itself off after the routine's next run.</p></div>`;
  }).join("");
}
function renderSetup(mode){
  const box = $("setup");
  $("notice").hidden = mode === "wizard"; // the Connect step shows any Drive message instead
  box.hidden = !mode;
  const six = HOST && mode === "wizard" && (!wiz || sixOn()); // it has its own look, over the whole window
  box.classList.toggle("wiz", mode === "wizard" && !six); if (mode !== "wizard" || six) box.classList.remove("first");
  if (HOST){ sixAlone(box, six); if (!six && box.classList.contains("six")) sixEnd(box); }
  if (!mode){ box.innerHTML = ""; drawn.delete(box); return; }
  if (mode === "wizard"){
    if (!wiz) newWiz(0);
    renderWizard();
    return;
  }
  drawn.delete(box);
  const s = setupSteps();
  const C = 2*Math.PI*18, frac = s.count/4;
  const st1 = s.drive ? "done" : "current";
  const st2 = s.folder ? "done" : s.drive ? "current" : "todo";
  const st3 = s.routinesDone ? "done" : s.folder ? "current" : "todo";
  const st4 = s.app ? "done" : s.folder ? "current" : "todo";
  const b3 = !routines.length
    ? `<p>Pick from the ready-made routines. Each one is made for you and reports here.</p><button class="btn primary" type="button" data-act="add">Add a routine</button>`
    : `${routineRows()}<button class="btn" type="button" data-act="add">Add another routine</button>`;
  const b4 = installState === "available"
    ? `<p>Gives the feed its own window and ${isWin() ? "taskbar" : "Dock"} icon. After installing, ${isWin() ? "right-click its taskbar icon → Pin to taskbar" : "right-click the Dock icon → Options → Keep in Dock"}.</p><button class="btn primary" type="button" data-act="install">Install as app</button><span class="sm" id="installmsg"></span>`
    : `<p>Optional. Open this page in the Claude desktop app to install it as its own app.</p>`;
  box.innerHTML = `<div class="shead">
      <svg class="sring" viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="18" fill="none" stroke="var(--chip)" stroke-width="6"/>
        <circle cx="23" cy="23" r="18" fill="none" stroke="var(--ok)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(C*frac).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 23 23)" style="opacity:${frac ? 1 : 0}"/>
        <text x="23" y="28" text-anchor="middle">${s.count}/4</text></svg>
      <div class="txt"><h2>Set up your feed</h2><p class="sm">About 5 minutes. Each step checks itself off.</p></div>
      ${mode === "strip" ? `<button class="hide" type="button" data-act="hidesetup">Hide</button>` : ""}
    </div>
    <ol class="ssteps">
      ${stepHtml(st1, "Google Drive connected", s.drive ? "Your routines leave their results in your Drive." : "", driveHelp())}
      ${stepHtml(st2, s.folder ? "Feed folder created" : "Create your feed folder", s.folder ? `"${folderName}" in your Google Drive` : "",
        `<p>Creates a folder called "${FOLDER_NAMES[0]}" in your Google Drive. Your routines leave their results there.</p><button class="btn primary" type="button" data-act="setup">Create my folder</button><p class="err-msg" id="setuperr" hidden></p>`)}
      ${stepHtml(st3, "Connect your routines", s.routinesDone ? `All ${routines.length} reporting` : routines.length ? `${routines.length - s.waiting.length} of ${routines.length} reporting` : "", b3)}
      ${stepHtml(st4, "Make it an app", s.app ? (installState === "app" ? "You're in the app" : "Installed on this computer") : "", b4)}
    </ol>`;
}

