// --- a routine's result (brief, inbox, weekly review): one paragraph from Claude; the page shows its parts apart ---
const isReview = r => /weekly.?review/i.test(`${r.key} ${r.name}`);
const NEXT_RE = /^(next week|next steps?|next|to.?dos?|do next)$/i, WRONG_RE = /^(failed|failures?|problems?|errors?)$/i;
function briefParts(details){ // "Rejections: a, b. Next week: c." -> [{label, lines}]; text before the first label has the label ""
  const t = String(details || "").trim(), marks = [];
  const re = /(^|[.;!?]\s+|\n\s*)([A-Z][A-Za-z]*(?: [A-Za-z]+){0,2}):\s+/g;
  for (let m; (m = re.exec(t)); ){ marks.push({at: m.index + m[1].length, from: re.lastIndex, label: m[2]}); re.lastIndex--; }
  const lines = x => x.split(/\n+|(?<=[a-z0-9)][.;])\s+(?=[A-Z0-9])/).map(l => l.trim().replace(/^[-•]\s+/, "").replace(/[;.]$/, "").replace(/^[a-z]+(?=[\s,]|$)/, w => w[0].toUpperCase() + w.slice(1))).filter(Boolean);
  const join = a => a.reduce((o, l) => { if (o.length && /^no (reply|action)\b.{0,40}$/i.test(l)) o[o.length - 1] += ". " + l; else if (!/\bnot (requested|asked for|chosen)$/i.test(l)) o.push(l); return o; }, []);
  const parts = marks.map((m, i) => ({label: m.label, lines: join(lines(t.slice(m.from, i + 1 < marks.length ? marks[i + 1].at : t.length)))}));
  const first = join(lines(t.slice(0, marks.length ? marks[0].at : t.length)));
  return [...(first.length ? [{label: "", lines: first}] : []), ...parts].filter(p => p.lines.length);
}
function briefNumbers(chips){ // "6 rejections" is a number to show large, "Test due Dec 28" is a short note
  const nums = [], notes = [];
  for (const c of (Array.isArray(chips) ? chips : []).slice(0, 6)){ const m = /^([~≈+]?\d[\d,.]*[+%]?)\s+(\S.*)$/.exec(String(c).trim()); if (m) nums.push({n: m[1], what: m[2]}); else if (String(c).trim()) notes.push(String(c).trim()); }
  return {nums, notes};
}
function weekSpan(t, tz){ // the seven days that end on the day it ran, where the routine lives
  const at = d => new Intl.DateTimeFormat([], {month:"short", day:"numeric", timeZone: tz}).format(d);
  return `${at(t - 6 * 864e5)} to ${at(t)}`;
}
const PART_ICON = [ // the picture beside a part, by the first word that fits: [words, picture, color]
  [WRONG_RE, "bell", "pink"], [/reject|refus/i, "mail", "pink"], [/calendar|event|schedule|class|meeting|today/i, "calendar", "teal"], [/weather|forecast/i, "sun", "amber"],
  [/news|tech|politic|sport|business|world|stor(y|ies)|headline|market/i, "book", "violet"], [/pending|date|deadline|due|wait/i, "clock", "amber"], [/appl|job|interview/i, "bag", "blue"], [/mail|inbox|repl/i, "mail", "blue"]];
const MORE_ICONS = {sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>'};
const QUIET_RE = /^(skipped|ignored|checked)\b/i; // what Claude passed over: small print
const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const linksIn = e => (Array.isArray(e.links) ? e.links : []).filter(l => l && safeUrl(l.url) && !RUN_RE.test(l.url)).slice(0, 8);
function briefHtml(e, before, r){ // one result: what to do next, the numbers, its parts each with a picture, and what to read
  const {nums, notes} = briefNumbers(e.chips), old = before ? briefNumbers(before.chips).nums : [], tiles = nums.length > 1, parts = briefParts(e.details), links = linksIn(e);
  const text = a => a.length > 1 ? `<ul>${a.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : `<p>${esc(a[0])}</p>`;
  const pills = [...(tiles ? [] : nums.map(x => `${x.n} ${x.what}`)), ...notes];
  const quiet = parts.filter(p => !p.label).flatMap(p => p.lines.filter(l => QUIET_RE.test(l)));
  const loud = parts.map(p => p.label ? p : {...p, lines: p.lines.filter(l => !QUIET_RE.test(l))}).filter(p => p.lines.length), small = loud.length ? quiet : [], shown = loud.length ? loud : parts;
  const next = shown.filter(p => NEXT_RE.test(p.label)), rest = shown.filter(p => !NEXT_RE.test(p.label)).flatMap(p => p.label || r.icon !== "mail" ? [p] : p.lines.map(l => ({label: "", lines: [l]}))); // in a mail routine every line is an e-mail
  const row = p => { const [, icon, tint] = PART_ICON.find(x => p.label && x[0].test(p.label)) || [0, r.icon, r.tint]; return `<section class="bpart"><span class="ico" style="background:var(--${tint})" aria-hidden="true">${MORE_ICONS[icon] || ICONS[icon]}</span><div>${p.label ? `<h2>${esc(p.label)}</h2>` : ""}${text(p.lines)}</div></section>`; };
  return `${tiles ? `<dl class="bnums">${nums.map(x => { const o = old.find(y => y.what.toLowerCase() === x.what.toLowerCase()); return `<div><dt>${esc(x.what)}</dt><dd>${esc(x.n)}</dd>${o ? `<dd class="was">${esc(o.n)} the week before</dd>` : ""}</div>`; }).join("")}</dl>` : ""}
    ${pills.length ? `<ul class="bnotes">${pills.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
    ${next.map(p => `<section class="bnext"><h2>${esc(p.label)}</h2>${text(p.lines)}</section>`).join("")}
    ${rest.length ? `<div class="bparts">${rest.map(row).join("")}</div>` : ""}
    ${links.length ? `<section class="blinks"><h2>Read more</h2><div class="bparts">${links.map(l => { const site = siteOf(l.url), name = String(l.label || site); return `<a href="${esc(l.url)}" target="_blank" rel="noopener"><span class="logo letter" style="background:${TILE[[...site].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE.length]}" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><span class="txt"><b>${esc(name)}</b><span>${esc(site)}</span></span><em class="chev" aria-hidden="true">›</em></a>`; }).join("")}</div></section>` : ""}
    ${small.length ? `<p class="bsmall">${small.map(l => esc(l) + ".").join(" ")}</p>` : ""}`;
}
let oldRun = ""; // the earlier result that is open
function runsBefore(v){ return files.filter(g => keyOf(g.title) === v.r.key && g !== v.f).slice(0, isReview(v.r) ? 6 : 4).map(g => ({g, e: entries.get(g.id)})).filter(w => w.e && !w.e.error && w.e.status !== "failed"); }
function resultHtml(v, now){ // now: the latest result is in
  const week = isReview(v.r), runs = runsBefore(v), at = w => fileTime(w.g, w.e), mine = v.f && v.ok ? fileTime(v.f, v.e) : 0;
  const last = week && runs.find(w => mine - at(w) > 4 * 864e5 && mine - at(w) < 10 * 864e5); // only a real week before counts as one
  const day = w => week ? weekSpan(at(w), v.r.tz) : new Date(at(w)).toLocaleDateString([], {weekday:"short", month:"short", day:"numeric"}) + ", " + fmtTime(at(w));
  return `${now ? briefHtml(v.e, last && last.e, v.r) : ""}${runs.length ? `<section class="earlier"><h2>${week ? "Earlier weeks" : "Earlier"}</h2>${runs.map(w => { const on = oldRun === w.g.id; return `<div class="oldrun"><button type="button" data-act="oldrun" data-key="${esc(w.g.id)}" aria-expanded="${on}"><span class="txt"><b>${esc(day(w))}</b><span>${esc(w.e.headline || "")}</span></span><em class="chev" aria-hidden="true">›</em></button>${on ? `<div class="oldbody">${briefHtml(w.e, null, v.r)}</div>` : ""}</div>`; }).join("")}</section>` : ""}`;
}
function detailHtml(x){
  const v = viewOf(x), {r, status} = v;
  lastView = v;
  const cover = coverOf(v), thinHere = v.ok && status !== "running" && status !== "missed" && !(x.idle && !x.f) ? thinOf(v.e.details) : null;
  const details = x.idle && !x.f ? (x.next ? `Its next run is ${fmtWhen(x.next)}. Its result shows up here after that.` : "") : status === "running"
    ? (v.items.length ? `Looking for more jobs since ${fmtTime(x.startedAt)}. This list stays here until the new one is in.` : `Started from here at ${fmtTime(x.startedAt)}. Its result shows up here when it finishes, usually in 15 to 30 minutes.`)
    : status === "missed"
    ? "It was due earlier today. If it runs on your computer, the computer may have been asleep; it usually catches up when it wakes."
    : thinHere ? thinHere.rest : v.ok ? String(v.e.details || "") : "";
  const chat = v.sid || (fillsHere(r) && (fillMsgs(v.listId).length || filling.has(v.listId) || chatError.has(v.listId))) ? chatHtml(fillKey(v)) : null;
  sideChat = chat && wide() ? chat : "";
  const picks = picksHtml(v), pickHere = isShortlist(r) && picks.trim() ? `<div class="applybar">${picks}</div>` : ""; // the shortlist's Apply sits right under its jobs
  const dock = (isShortlist(r) ? "" : picks) + (chat !== null ? (sideChat ? "" : chat) : `${r.cta && status === "worked" ? claudeLink(r.cta.url, esc(r.cta.label), "cta wide") : ""}`);
  const jobs = isShortlist(r), n = jobs ? openToPick(v) : 0, more = `<span class="navr"><button type="button" class="textbtn" data-act="refresh">${refreshing ? "Refreshing…" : "Refresh"}</button><button type="button" class="textbtn more-btn" data-act="menu" aria-label="More" aria-expanded="${menuOpen}">•••</button></span>`;
  const list = jobsHtml(v); // before the line on top: it may open a job
  const state = status === "failed" || status === "missed" || status === "running" ? `<span class="st ${status}">${STATUS_LABEL[status]}</span>` : "";
  const brief = !jobs && !isOutreachRoutine(r), week = isReview(r), briefNow = brief && v.ok && status !== "running" && status !== "missed" && status !== "failed"; // drawn by resultHtml
  const out = isOutreachRoutine(r), title = out ? "Outreach" : !jobs ? esc(r.name) : n ? `${plural(n, "job")} for you` : busyOn(v.listId) ? `${plural(busyOn(v.listId), "job")} in progress` : v.items.length ? "No new jobs right now" : esc(v.headline);
  const sub = jobs ? [v.when && x.older ? `Found ${esc(v.when.replace(/^(Today|Tomorrow)/, w => w.toLowerCase()))}` : "", state, x.nextRun ? `Next search ${esc(fmtWhen(x.nextRun).replace(/^(Today|Tomorrow)/, w => w.toLowerCase()))}` : ""] : [out && outreachRows().length ? outreachSums() : "", briefNow && week ? esc(weekSpan(fileTime(v.f, v.e), r.tz)) : brief && v.f && sameLocalDay(fileTime(v.f, v.e), Date.now() - 864e5) ? `From yesterday ${fmtTime(fileTime(v.f, v.e))}` : v.when ? (out ? "Last run " + esc(v.when.replace(/^(Today|Tomorrow)/, w => w.toLowerCase())) : esc(v.when)) : "", state, x.nextRun && v.when ? `Next run ${esc(fmtWhen(x.nextRun).replace(/^(Today|Tomorrow)/, w => w.toLowerCase()))}` : ""];
  const fold = jobs && v.items.length > 0 && status !== "running"; // what the search looked through: at the end, for who wants it
  const quiet = !jobs && lastStatus && lastStatus.key === r.key && lastStatus.tone !== "busy" || lastStatus && lastStatus.tone === "idle" || jobs && lastStatus && lastStatus.ready && lastStatus.key === r.key || jobs && needsNow.need.length > 0 && lastStatus && lastStatus.tone === "you"; // the title says it already; so does the card
  return `<div class="pagehead"><div class="txt"><h1 class="title">${title}</h1><p>${sub.filter(Boolean).join(" · ")}</p></div>${more}</div>
    ${menuOpen ? menuHtml(v) : ""}
    ${jobs && setupMode() !== "wizard" ? needCardHtml(needsNow) : ""}
    ${brief && !quiet ? statusHtml(lastStatus, r.key) : ""}
    ${jobs ? "" : `<p class="head${briefNow ? " bhead" : ""}">${esc(week && x.idle && !x.f ? "Your first review isn't in yet" : v.headline)}</p>`}
    ${quiet || brief ? "" : `${statusHtml(jobs && (needsNow.need.length || needsNow.fail.length) ? calmStatus(lastStatus) : lastStatus, r.key)}`}
    ${openNoteHtml(x)}
    ${coverHtml(cover)}
    ${out ? outreachPeopleHtml() : ""}
    ${details && !fold && !briefNow ? `<p class="details">${esc(details)}</p>` : ""}
    ${status === "missed" || status === "failed" ? runNowHtml(r) : ""}
    ${brief ? resultHtml(v, briefNow) : ""}
    ${list}
    ${pickHere}
    ${nextHtml(v)}
    ${details && fold ? `<details class="foldline"><summary>About this search</summary><p class="details">${esc(details)}</p></details>` : ""}
    ${dock.trim() ? `<div class="dock${jobs ? " still" : ""}">${dock}</div>` : ""}`;
}

// --- manage panel ------------------------------------------------------------
// The app's own settings: the two files that used to be edited in the page, and the switch. After a change the app reloads the page.
// The routines run in Claude's cloud, so removing the app doesn't end them. This switches off every routine of this feed, and
// starts them again. What is on is what Claude's own list says; "stopped" only keeps which ones to start, and shows it offline.
let stopWork = "", stopErr = "";
function stoppedIds(){ try { const a = JSON.parse(lsGet("stopped") || "[]"); return Array.isArray(a) ? a.filter(x => /^trig_[A-Za-z0-9]+$/.test(x)) : []; } catch { return []; } }
function mineIn(list){ // this feed's routines in Claude, without old copies that were switched off for good
  const used = new Set(routines.map(trigOf).filter(Boolean));
  return list.filter(t => /^trig_[A-Za-z0-9]+$/.test(t.id || "") && (used.has(t.id) || feedKeyOf(t)) && (t.enabled !== false || !LEFT_RE.test(t.name || "")));
}
function seenRoutines(list){ // one is on: they aren't stopped. All are off, also from another computer: they can be started here
  const mine = mineIn(list), off = mine.filter(t => t.enabled === false).map(t => t.id), was = lsGet("stopped");
  lsSet("stopped", mine.length > off.length || !off.length ? null : JSON.stringify(off));
  if (lsGet("stopped") !== was) render();
}
function stopHtml(){
  const off = stoppedIds().length;
  return `<h2>Before you remove ${esc(APP_NAME)}</h2><div class="rrow"><div class="txt"><b>${off ? "Your routines are stopped" : "Stop your routines first"}</b>
    <p class="sm">${off ? `You can remove ${esc(APP_NAME)} now. Your results stay in the ${esc(folderName)} folder in your Google Drive, and your CV and application log in the ${esc(dataDir)} folder on this computer. Delete them too if you don't want them.` : "They run in Claude's cloud, also when this computer is off. If you only remove the app, they go on using your Claude plan."}</p>
    ${stopErr ? `<p class="err-msg" role="alert">${esc(stopErr)}</p>` : ""}</div>
    <div class="links"><button class="btn" type="button" data-stop="${off ? "start" : "stop"}"${stopWork ? " disabled" : ""}>${stopWork || (off ? "Start them again" : "Stop my routines")}</button></div></div>`;
}
async function stopRoutines(stop){
  if (stopWork) return;
  stopWork = stop ? "Stopping…" : "Starting…"; stopErr = ""; render();
  const PAGE = "claude.ai/code/routines";
  try {
    const bin = await findClaude(), look = async () => { const l = ((await remoteTrigger(bin, {action:"list"})) || {}).data; if (!Array.isArray(l)) throw new Error("no list"); return l; };
    const todo = mineIn(await look()).filter(t => (t.enabled !== false) === stop);
    if (!todo.length) stopErr = stop ? "" : `There is no routine to start. Look on ${PAGE}, or add one here.`;
    for (const t of todo) await remoteTrigger(bin, {action:"update", trigger_id:t.id, body:{enabled:!stop}}).catch(() => {}); // what counts is the list afterwards
    const now = await look(), left = todo.filter(t => now.some(n => n.id === t.id && (n.enabled !== false) === stop)).length;
    seenRoutines(now);
    if (stop && !stoppedIds().length && !left) stopErr = "None of your routines is running. You can remove the app.";
    if (left) stopErr = `Claude didn't ${stop ? "stop" : "start"} ${plural(left, "routine")}. Try again, or do it on ${PAGE}.`;
  } catch { stopErr = `Claude didn't answer, so it isn't sure what changed. Check your internet and try again, or look on ${PAGE}.`; }
  stopWork = ""; render();
}
function hostSettingsHtml(){
  if (!HOST) return "";
  const file = (kind, title, now, normal, note) => `<div class="rrow"><div class="txt"><b>${title}</b><p class="sm">${now && now !== normal ? esc(now) : normal ? "The normal one: " + esc(normal) : "None chosen"}</p>${note ? `<p class="sm">${note}</p>` : ""}</div>
    <div class="links"><button class="btn" type="button" data-host="choose:${kind}">Choose file</button>${now && now !== normal ? `<button class="btn" type="button" data-host="clear:${kind}">Use the normal one</button>` : ""}</div></div>`;
  return `<h2>Your files</h2>
    ${file("log", "Your application log", LOG_FILE, APPLICATIONS_CSV, "Apply adds a row for every job. Outreach files are looked for next to it.")}
    ${file("notes", "Notes about you", NOTES_PATH, NOTES_FILE, "A file with your own notes about yourself. The setup form reads it along with your CV.")}
    <div class="rrow"><div class="txt"><b>Apply on lists from routines you made yourself</b><p class="sm">Off: only job shortlists tailor your resume and fill forms here. On: any routine with a job list does.</p></div>
      <div class="links"><label class="sm"><input type="checkbox" id="s-picks" data-host-picks${PICKS_OPEN ? " checked" : ""}> ${PICKS_OPEN ? "On" : "Off"}</label></div></div>
    <p class="err-msg" id="hosterr" hidden></p>
    ${stopHtml()}`;
}
if (HOST){
  document.addEventListener("click", ev => { const b = ev.target.closest && ev.target.closest("[data-stop]"); if (b && !b.disabled) stopRoutines(b.dataset.stop === "stop"); });
  document.addEventListener("click", async ev => {
    const b = ev.target.closest && ev.target.closest("[data-host]"); if (!b) return;
    const [what, kind] = b.dataset.host.split(":"), e = $("hosterr");
    try { if (what === "choose") await HOST.chooseFile(kind); else await HOST.clearFile(kind); }
    catch (err){ if (e){ e.textContent = "Didn't change: " + String(err && err.message || err).slice(0, 160); e.hidden = false; } }
  });
  document.addEventListener("change", async ev => {
    const c = ev.target; if (!c || !c.hasAttribute || !c.hasAttribute("data-host-picks")) return;
    const e = $("hosterr");
    try { await HOST.setOpenChrome(c.checked); }
    catch (err){ c.checked = !c.checked; if (e){ e.textContent = "Didn't change: " + String(err && err.message || err).slice(0, 160); e.hidden = false; } }
  });
  // Links open in the normal browser, after the app has checked the address; the window itself never navigates
  document.addEventListener("click", ev => {
    const a = ev.target.closest && ev.target.closest("a[href]"); if (!a) return;
    const h = a.getAttribute("href") || ""; if (!/^[a-z][a-z0-9+.-]*:/i.test(h)) return;
    ev.preventDefault();
    if (/^https:/i.test(h)) Promise.resolve().then(() => HOST.openLink(h)).catch(() => {});
  }, true);
}
function renderManage(open){
  const p = $("manage");
  p.hidden = !(open || formState);
  if (p.hidden){ drawn.delete(p); return; }
  if (formState && formState.block){
    setHtml(p, `<h2>Paste this into "${esc(formState.name)}"</h2>
      <ol class="steps"><li>Copy the block below.</li><li>Open the routine${formState.url ? ` (<a href="${esc(formState.url)}" target="_blank" rel="noopener">open it</a>)` : " on claude.ai/code/routines"}, edit its instructions, paste the block at the very end, and save.</li><li>Its first result shows up here after its next run.</li></ol>
      <textarea class="block" id="blocktext" readonly>${esc(formState.block)}</textarea>
      <div class="links"><button class="btn primary" type="button" data-act="copy">Copy block</button><button class="btn" type="button" data-act="closeform">Done</button><span class="sm" id="copied"></span></div>`);
    return;
  }
  if (formState){
    const r = formState.editing ? routines.find(x => x.key === formState.editing) : null;
    const tz = r ? r.tz : (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    const times = r ? r.times.map(([h,m]) => `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`).join(", ") : "09:00";
    const days = r ? r.days : [1,2,3,4,5];
    if (!setHtml(p, `<h2>${r ? "Edit " + esc(r.name) : "Add a routine"}</h2>
    <form id="rform" novalidate>
      <div class="row2">
        <label class="field">Name shown on the card<input id="f-name" maxlength="40" value="${esc(r ? r.name : "")}" placeholder="Morning news digest"></label>
        <label class="field">Icon<select id="f-icon">${Object.keys(ICONS).map(k => `<option value="${k}" ${r && r.icon===k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
      </div>
      <div class="field">Days it runs<div class="days">${DAYS.map((d,i) => `<label><input type="checkbox" class="f-day" value="${i}" ${days.includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div></div>
      <div class="row2">
        <label class="field">Time(s), 24-hour, comma separated<input id="f-times" value="${esc(times)}" placeholder="08:00, 19:30"></label>
        <label class="field">Time zone the routine uses<input id="f-tz" value="${esc(tz)}" placeholder="America/New_York"></label>
      </div>
      <label class="field">Routine link (open the routine on claude.ai and copy the address)<input id="f-url" value="${esc(r && r.url ? r.url : "")}" placeholder="https://claude.ai/code/routines/trig_..."></label>
      <div class="row2">
        <label class="field">Optional button label<input id="f-ctal" maxlength="24" value="${esc(r && r.cta ? r.cta.label : "")}" placeholder="Pick jobs"></label>
        <label class="field">Optional button link<input id="f-ctau" value="${esc(r && r.cta ? r.cta.url : "")}" placeholder="https://..."></label>
      </div>
      <p class="err-msg" id="formerr" hidden></p>
      <div class="links"><button class="btn primary" type="submit" id="savebtn">${r ? "Save changes" : "Add routine"}</button><button class="btn" type="button" data-act="closeform">Cancel</button></div>
    </form>`)) return; // the same again: what is being typed in it stays
    $("rform").addEventListener("submit", saveRoutine);
    p.querySelectorAll("input").forEach(i => i.addEventListener("input", () => { $("formerr").hidden = true; }));
    return;
  }
  setHtml(p, `<h2>Your routines</h2>
    ${routines.map(r => `<div class="rrow"><div class="ico" style="background:var(--${r.tint})">${ICONS[r.icon]}</div>
      <div class="txt"><b>${esc(r.name)}</b><p class="sm">${esc(describeSchedule(r))}</p></div>
      <div class="links"><button class="btn" type="button" data-act="block" data-key="${esc(r.key)}">Paste block</button><button class="btn" type="button" data-act="edit" data-key="${esc(r.key)}">Edit</button><button class="btn danger" type="button" data-act="remove" data-key="${esc(r.key)}">Remove</button></div></div>`).join("") || `<p class="sm">No routines yet.</p>`}
    ${answers.length ? `<h2>Your saved answers</h2><p class="sm">Routines read these before they start, so they never ask the same thing twice.</p>
      ${answers.map((x, i) => `<div class="rrow"><div class="txt"><b>${esc(x.q)}</b><p class="sm">${esc(x.a)}</p></div><div class="links"><button class="btn danger" type="button" data-act="forget" data-key="${i}">Remove</button></div></div>`).join("")}` : ""}
    ${oldCopiesHtml()}
    ${hostSettingsHtml()}
    <div class="links"><button class="btn primary" type="button" data-act="add">Add a routine</button>${setupMode() === null && setupSteps().count < 4 ? `<button class="btn" type="button" data-act="showsetup">Setup checklist</button>` : ""}</div>
    <p class="err-msg" id="manageerr" hidden></p>`);
}

function feedBlock(key){ // the final step every routine needs, with this folder and key filled in
  return "\n\n" + FEED_BLOCK.split("{{FOLDER_ID}}").join(folderId).split("{{KEY}}").join(key);
}

// --- actions --------------------------------------------------------------------
// The page's frame drops claude:// links, so in the installed app the button asks macOS to open it (`open <link>`),
// which shows the run inside the Claude app. Only claude.ai run/routine links are ever opened this way.
function appNote(a, text){
  const row = a.closest(".pickbar, .links, .dock"); if (!row) return;
  let n = row.querySelector(".appnote");
  if (!n){ n = document.createElement("p"); n.className = "appnote sm"; n.style.cssText = "flex-basis:100%;margin:6px 0 0;color:var(--muted)"; row.appendChild(n); }
  n.textContent = text;
}
const APP_LINK_RE = /^claude:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+|routines\/trig_[A-Za-z0-9]+)$/;
document.addEventListener("click", ev => {
  const a = ev.target.closest && ev.target.closest("[data-copy]");
  if (a){ // copy the picks first; the open-in-app handler below (or the plain link) then opens the run
    const msg = a.dataset.copy, box = document.getElementById("picktext-" + a.dataset.file);
    try { navigator.clipboard.writeText(msg).catch(() => {}); } catch {}
    if (box){ box.focus(); box.select(); try { document.execCommand("copy"); } catch {} }
  }
}, true);
document.addEventListener("change", ev => {
  const c = ev.target.closest && ev.target.closest("input[data-pick]");
  if (!c) return;
  const id = c.dataset.file, set = picksFor(id), n = Number(c.dataset.pick);
  c.checked ? set.add(n) : set.delete(n); savePicks(id, set); render();
  if (set.has(n)) pop(document.querySelector(`input[data-pick="${n}"]`));
});
document.addEventListener("dragstart", ev => { // the file chip under a job that waits for its file: this computer's own drag, started by the app (the page can't hand over a file's path)
  const c = ev.target && ev.target.closest && ev.target.closest("[data-dragfile]"); if (!c) return;
  ev.preventDefault();
  const s = fillState(c.dataset.key)[Number(c.dataset.n)], cover = c.dataset.dragfile === "cover", path = s && (cover ? s.cover : s.resume);
  const bad = () => { const m = c.parentElement && c.parentElement.querySelector(".dragerr"); if (m) m.textContent = `It didn't work. Open the ${cover ? "cover letter" : "resume"} instead`; };
  if (!path || !HOST || typeof HOST.dragFile !== "function") return bad();
  try { Promise.resolve(HOST.dragFile(path)).catch(bad); } catch { bad(); }
});
document.addEventListener("click", async ev => {
  const a = ev.target.closest && ev.target.closest("button[data-app]");
  if (!a) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  if (HOST){ // the app has no Claude desktop app to hand it to: the same page opens on claude.ai, checked by the app
    if (!APP_LINK_RE.test(a.dataset.app)){ appNote(a, "Couldn't open this link."); return; }
    try { await HOST.openLink("https://claude.ai/" + a.dataset.app.slice("claude://claude.ai/".length)); appNote(a, "Opened in your browser."); }
    catch (err){ appNote(a, "Couldn't open it (" + String(err && err.message || err).slice(0, 120) + ")."); }
    return;
  }
  if (!desk || !desk.childProcess || !APP_LINK_RE.test(a.dataset.app)){ appNote(a, "Couldn't open this in the Claude app here."); return; }
  try {
    const link = a.dataset.app; // checked against APP_LINK_RE above: no quotes or spaces in it
    const r = await desk.childProcess.exec((isWin() ? 'start "" ' : OS === "linux" ? "xdg-open " : "/usr/bin/open ") + JSON.stringify(link), {timeout: 10000});
    if (r.code !== 0) throw new Error("open exited " + r.code + " " + String(r.stderr || "").slice(0, 80));
    appNote(a, "Opened in the Claude app.");
  } catch (err) {
    appNote(a, "Couldn't open it in the Claude app (" + String(err && err.message || err).slice(0, 120) + "). Nothing was opened in a browser.");
  }
}, true);
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act]");
  if (b){
    const act = b.dataset.act, key = b.dataset.key;
    if (act === "install"){ // must be called straight from the click
      if (!desk) return;
      desk.install.request().then(r => {
        if (r === "installed"){ installState = "installed"; render(); }
        else { const m = $("installmsg"); if (m) m.textContent = r === "cancelled" ? "Not installed." : "Couldn't install here."; }
      }).catch(() => { const m = $("installmsg"); if (m) m.textContent = "Couldn't install here."; });
      return;
    }
    if (act !== "appliedall") confirmAll = null;
    if (act === "refresh") return refreshNow();
    if (act === "applied") return markApplied(key, b.dataset.sid, b.dataset.nums.split(",").map(Number));
    if (act === "appliedall"){
      if (confirmAll !== key){ confirmAll = key; render(); return; }
      return markApplied(key, b.dataset.sid, b.dataset.nums.split(",").map(Number));
    }
    if (act === "unapply") return unmarkApplied(key, b.dataset.sid, Number(b.dataset.n));
    if (act === "tell") return tellLog(key, b.dataset.sid);
    if (act === "back") return closeRoutine();
    if (act === "page") return openPage(key);
    if (act === "theme") return switchTheme();
    if (act === "pickjob") return pickJob(key, Number(b.dataset.n));
    if (act === "seeneeds") return goCheck(needsNow.need[0]);
    if (act === "seewhy") return seeWhy(key, Number(b.dataset.n), b.dataset.rk);
    if (act === "failok") return failOkSet(key, Number(b.dataset.n));
    if (act === "runnow") return runNow(key);
    if (act === "savealso") return saveAlso();
    if (act === "resumesend") return tellResume(drafts.get("resume"));
    if (act === "resumeask") return tellResume(key);
    if (act === "resumeundo") return undoResume();
    if (act === "resumeuse") return useResume();
    if (act === "answersnew") return answersNewer && takeAnswers(answersNewer.id, answersNewer.list, answersNewer.at);
    if (act === "answerskeep") return keepMyAnswers();
    if (act === "resumenew") return useNewResume();
    if (act === "resumekeep") return keepMyResume();
    if (act === "resumelook") return lookAtNewResume();
    if (act === "resumeback") return resumeBack();
    if (act === "resumeagain"){ resumeErr = ""; if (resumeMaking !== "busy") resumeMaking = null; return render(); }
    if (act === "resumepdf"){ workDir().then(({dir, sep}) => openPath(dir + sep + "base-resume.pdf")).catch(() => { b.textContent = "It didn't open"; }); return; }
    if (act === "undoalso") return undoAlso();
    if (act === "stats"){ listScroll = window.scrollY; navigate("push", () => { statsView = {filter: key || null, all: false, from: statsView ? statsView.from : current}; current = null; render(); window.scrollTo(0, 0); }); return; }
    if (act === "company"){ listScroll = window.scrollY; navigate("push", () => { statsView = {company: key, all: false, from: statsView ? statsView.from : current}; current = null; render(); window.scrollTo(0, 0); }); return; }
    if (act === "fixoa") return fixOA(key, b.dataset.kind, b.dataset.how);
    if (act === "fixform") return fixForm(key, b.dataset.url, b.dataset.how);
    if (act === "fixnote") return fixNote(key);
    if (act === "outsent"){ outreachNote = ""; return markOutreach(key, "sent"); }
    if (act === "copymsg"){
      try { navigator.clipboard.writeText(b.dataset.msg).then(() => { outreachNote = "Message copied. Send it once they accept your connection."; render(); }, () => {}); } catch {}
      return;
    }
    if (act === "dismiss") return dismiss(key);
    if (act === "undismiss") return undismiss(key);
    if (act === "fold"){ lsSet("fold:" + key, isFolded(key) ? null : "1"); render(); return; }
    if (act === "month"){ showMonth = !showMonth; render(); return; }
    if (act === "editname") return startEditing("name");
    if (act === "editdream") return startEditing("dream");
    if (act === "copyupdate"){ // the text is shown instead when the clipboard isn't allowed
      try { await navigator.clipboard.writeText(kitNew && kitNew.message || UPDATE_MSG); updCopied = "ok"; setTimeout(() => { if (updCopied === "ok"){ updCopied = ""; render(); } }, 2500); }
      catch { updCopied = "failed"; }
      return render();
    }
    if (act === "getupdate"){ // saves the new page in Downloads and copies the message; on any trouble the Download it link comes back
      if (updGot === "busy") return;
      updGot = "busy"; render();
      const sep = isWin() ? "\\" : "/";
      let part = "";
      try {
        const dl = String(await desk.os.homedir()).replace(/[\\/]+$/, "") + sep + "Downloads";
        if (!(await desk.fs.exists(dl))) throw new Error("no Downloads folder");
        part = dl + sep + "workamigo.html.part";
        await desk.childProcess.exec(`${CURL()} -sfL -m 60 -o "${part}" https://raw.githubusercontent.com/${KIT_REPO}/main/workamigo.html`, {timeout: 70000});
        const page = String(await desk.fs.readFile(part, "utf8"));
        if (!/^<!DOCTYPE html>/i.test(page.trimStart()) || !page.includes("KIT_VERSION")) throw new Error("not the page");
        await desk.fs.writeFile(dl + sep + "workamigo.html", page, "utf8");
        updGot = "ok";
        try { await navigator.clipboard.writeText(kitNew && kitNew.message || UPDATE_MSG); updCopied = "ok"; } catch { updCopied = "failed"; }
      } catch { updGot = "failed"; }
      if (part) desk.fs.rm(part, {force:true}).catch(() => {});
      return render();
    }
    if (act === "sitesdone") return sitesGo(key, "allowed");
    if (act === "siteswithout") return sitesGo(key, "without");
    if (act === "sitesask") return sitesGo(key, "ask");
    if (act === "sitesmore") return void setTimeout(() => sitesMoreSay(key, "go"), 0); // after the link has opened: a page drawn again in the click would lose it
    if (act === "sitesnot") return sitesMoreSay(key, "not");
    if (act === "copysites"){ // the list is shown instead when the clipboard isn't allowed
      try { await navigator.clipboard.writeText(sitesHand(routines.find(x => x.key === key) || {}).join("\n")); sitesCopied = "ok"; setTimeout(() => { if (sitesCopied === "ok"){ sitesCopied = ""; render(); } }, 2500); }
      catch { sitesCopied = "failed"; }
      return render();
    }
    if (act === "upgnoteok"){ lsSet("upgnote", null); return render(); }
    if (act === "laterupdate"){ if (kitNew) lsSet("kitlater:" + kitNew.version, String(Date.now())); return render(); } // asks again in 3 days
    if (act === "star"){ lsSet("dream", lsGet("dream") === key ? null : key); render(); return; }
    if (act === "statsall"){ if (statsView) statsView.all = true; render(); return; }
    if (act === "oldrun"){ oldRun = oldRun === key ? "" : key; render(); [...document.querySelectorAll("[data-act=oldrun]")].find(b => b.dataset.key === key)?.focus({preventScroll: true}); return; }
    if (act === "menu"){ menuOpen = !menuOpen; render(); if (menuOpen) anim(document.querySelector("#detail .menu"), [{opacity:0, transform:"translateY(-8px) scale(.97)"}, {opacity:1, transform:"none"}], 240); return; }
    if (act === "showall"){ showAll.add(key); render(); return; }
    if (act === "nope") return toggleNope(key, Number(b.dataset.n));
    if (act === "binjob") return removeJob(key, Number(b.dataset.n));
    if (act === "putback") return putBack(key);
    if (act === "tick") return toggleTick(key, Number(b.dataset.n));
    if (act === "skipopen") return skipOpen(key);
    if (act === "oldnoteok"){ lsSet("oldnote", null); return render(); }
    if (act === "tickall"){ const v = lastView && lastView.listId === key ? lastView : null; if (v) tickAll(v, b.dataset.on === "1"); return; }
    if (act === "sendplan") return sendPlan(key);
    if (act === "whychip"){ const cur = whyOf(key), w = b.dataset.v; drafts.set("why:" + key, (cur.includes(w) ? cur.filter(x => x !== w) : cur.concat(w)).join(", ")); render(); return; }
    if (act === "answer") return answerJob(key, Number(b.dataset.n));
    if (act === "yn"){ drafts.set(key, b.dataset.v); render(); return; }
    if (act === "signedin") return pressContinue(key, Number(b.dataset.n));
    if (act === "skipjob") return settleJob(key, Number(b.dataset.n), "skipped");
    if (act === "selfsubmit") return settleJob(key, Number(b.dataset.n), "submitted");
    if (act === "openfile") return openFillFile(key, Number(b.dataset.n), b.dataset.what, b);
    if (act === "allupdates"){ allUpdates = true; seenBubbles = null; return render(); }
    if (act === "chatmin"){
      const was = document.querySelector("#detail .chat, #updates .chat"), from = was ? was.offsetHeight : 0;
      lsSet("chatMin", chatMin() ? null : "1"); seenBubbles = null; render();
      const now = document.querySelector("#detail .chat, #updates .chat");
      if (now && from) anim(now, [{height:from + "px"}, {height:now.offsetHeight + "px"}], 320);
      return;
    }
    if (act === "send") return sendToRun(key, drafts.get(key));
    if (act === "sendpicks") return sendToRun(key, b.dataset.msg);
    if (act === "perms"){ // must be called straight from the click
      pressAccess(t => { chatError.set(key, t); render(); }).then(ok => { if (ok){ chatError.delete(key); render(); } });
      return;
    }
    if (act === "setup") return createFolder(b);
    if (act === "hidesetup"){ lsSet("setupHidden", "1"); render(); return; }
    if (act === "showsetup"){ lsSet("setupHidden", null); render(); $("setup").scrollIntoView({behavior:"smooth", block:"start"}); return; }
    if (act === "recheck"){ problem = null; $("notice").innerHTML = ""; b.disabled = true; b.textContent = "Checking…"; if (mcp) boot2(); else location.reload(); return; }
    if (act === "allowdrive"){
      const perms = window.claude && window.claude.use ? await window.claude.use("permissions").catch(() => null) : null;
      if (perms){
        const st = await perms.state("mcp:" + DRIVE).catch(() => "");
        if (st === "denied") await perms.manage().catch(() => {}); else await perms.request(["mcp:" + DRIVE]).catch(() => {});
      }
      problem = null; $("notice").innerHTML = ""; boot2(); return;
    }
    if (act === "copyblock"){
      const r = routines.find(x => x.key === key); if (!r) return;
      let ok = false;
      try { await navigator.clipboard.writeText(feedBlock(key)); ok = true; } catch {}
      if (ok){ copiedKey = key; render(); }
      else { formState = {block:feedBlock(key), name:r.name, url:r.url}; render(); $("manage").scrollIntoView({behavior:"smooth", block:"start"}); }
      return;
    }
    if (act === "add"){ formState = null; newWiz(2); wiz.manual = true; saveWiz(); wizRows.clear(); cc = null; render(); window.scrollTo(0, 0); return; } // the ready-made routines (the Pick step)
    if (act === "edit"){ formState = {editing:key}; schedAck = ""; render(); return; }
    if (act === "block"){ const r = routines.find(x => x.key === key); formState = {block:feedBlock(key), name:r.name, url:r.url}; render(); return; }
    if (act === "closeform"){ formState = null; render(); return; }
    if (act === "forget") return forgetAnswer(Number(key));
    if (act === "remove") return removeRoutine(b, key);
    if (act === "copy"){
      const t = $("blocktext");
      try { await navigator.clipboard.writeText(t.value); $("copied").textContent = "Copied"; }
      catch { t.focus(); t.select(); $("copied").textContent = "Press Cmd+C (or Ctrl+C) to copy"; }
      return;
    }
  }
  const row = ev.target.closest(".row,.status");
  if (row && row.dataset.open) openRoutine(row.dataset.open);
});
function openRoutine(key){
  listScroll = window.scrollY;
  navigate("push", () => {
    current = key; menuOpen = false; formState = null; seenBubbles = null;
    loadHistory(key); render(); window.scrollTo(0, 0); showTab();
  });
}
function closeRoutine(){ navigate("pop", () => { current = statsView && statsView.from || null; statsView = null; menuOpen = false; render(); window.scrollTo(0, listScroll); showTab(); }); }
document.addEventListener("keydown", ev => { if (ev.key === "Escape" && statsView) closeRoutine(); });

async function createFolder(btn){
  btn.disabled = true; btn.textContent = "Creating…";
  const err = $("setuperr");
  try {
    const res = await mcp.callTool(DRIVE, "create_file", {title:FOLDER_NAMES[0], contentMimeType:"application/vnd.google-apps.folder"});
    const p = res.payload || {};
    if (!p.id) throw {code:"tool_error", message:"no folder id returned"};
    folderId = p.id; rememberFolder(); folderState = "ready"; files = []; replyFiles = []; configFiles = []; routines = []; lastFetch = Date.now();
    formState = {editing:null};
    startWatch(); render();
  } catch (e){
    btn.disabled = false; btn.textContent = "Create my folder";
    err.hidden = false; err.textContent = writeErrorText(e, "create the folder");
  }
}

function parseTimes(s){
  const out = [];
  for (const part of String(s).split(/[,\s]+/).filter(Boolean)){
    const m = /^(\d{1,2}):(\d{2})$/.exec(part); if (!m) return null;
    const h = +m[1], mi = +m[2]; if (h > 23 || mi > 59) return null; out.push([h, mi]);
  }
  return out.length ? out : null;
}

// The schedule (key + days + times + zone) the form last explained it could not change on claude.ai. Pressing Save
// again with the same schedule then saves it for this page only.
let schedAck = "";
const schedSig = (days, times, tz) => `${tz}|${[...new Set(days)].sort((a,b) => a-b).join(",")}|${[...new Set(times.map(t => t[0] * 60 + t[1]))].sort((a,b) => a-b).join(",")}`;
async function saveRoutine(ev){
  ev.preventDefault();
  const fail = msg => { const e = $("formerr"); e.textContent = msg; e.hidden = false; };
  const name = $("f-name").value.trim();
  const days = [...document.querySelectorAll(".f-day:checked")].map(i => +i.value);
  const times = parseTimes($("f-times").value);
  const tz = $("f-tz").value.trim();
  const url = $("f-url").value.trim();
  const ctal = $("f-ctal").value.trim(), ctau = $("f-ctau").value.trim();
  if (!name) return fail("Enter a name for the routine.");
  if (!days.length) return fail("Pick at least one day.");
  if (!times) return fail("Enter times like 08:00 or 08:00, 19:30.");
  if (!validTz(tz)) return fail("Enter a time zone like America/New_York or Europe/Berlin.");
  if (url && !safeUrl(url)) return fail("The routine link should start with https://");
  if ((ctal && !ctau) || (!ctal && ctau)) return fail("Fill in both the button label and its link, or leave both empty.");
  if (ctau && !safeUrl(ctau)) return fail("The button link should start with https://");
  const editing = formState.editing;
  let key = editing || slug(name) || "routine";
  if (!editing){ let k = key, n = 2; while (routines.some(r => r.key === k)) k = `${key}-${n++}`; key = k; }
  const cfg = {key, name, icon:$("f-icon").value, tint: editing ? routines.find(r=>r.key===editing).tint : TINTS[routines.length % TINTS.length],
    tz, days:days.sort(), times, routine_url:url || null, cta: ctal ? {label:ctal, url:ctau, hint:""} : null};
  const old = editing ? routines.find(r => r.key === editing) : null;
  if (old && old.cta && ctal === old.cta.label && ctau === old.cta.url) cfg.cta.hint = old.cta.hint;
  if (old){ if (old.feedBlock) cfg.feed_block = true; if (old.action && old.action !== "apply") cfg.action = old.action; } // an edit must not turn a shortlist into a plain routine
  const btn = $("savebtn"); btn.disabled = true; btn.textContent = "Saving…";
  try {
    const sig = schedSig(cfg.days, times, tz), trig = /\/routines\/(trig_[A-Za-z0-9]+)$/.exec(url);
    if (old && trig && sig !== schedSig(old.days, old.times, old.tz) && schedAck !== key + "|" + sig){
      const cron = cronFrom(cfg.days, times, tz), noReach = why => { schedAck = key + "|" + sig;
        return `The schedule on claude.ai was not changed, because ${why}. Nothing was saved. Change it on the routine's page on claude.ai${canChat() ? `, or turn on full access (${WHERE_PERMS()}) and press Save again` : ", or use the " + APP_NAME + " app with full access"}. If you already changed it there, press Save again to save this schedule here only.`; };
      let msg = "";
      if (!cron) msg = "One routine can't run at times with different minutes, like 08:00 and 19:30. Use the same minutes, like 08:00 and 19:00. The schedule was not changed and nothing was saved.";
      else if (!canChat()) msg = noReach("this page can't reach Claude Code here");
      else if (access !== "granted") msg = noReach("full access is off");
      else {
        try {
          const bin = await findClaude();
          await remoteTrigger(bin, {action:"update", trigger_id:trig[1], body:{cron_expression:cron}}); // only the schedule: never the prompt, name or on/off
        } catch (e){
          const raw = String(e && e.message || e);
          if (noAccess(e) || /^ENOTSUP\b/.test(raw) || /isn't installed/.test(raw)) msg = noReach(noAccess(e) || /^ENOTSUP\b/.test(raw) ? "full access is off" : "Claude Code isn't installed on this computer");
          else if (/may or may not/.test(raw)) msg = "Claude didn't answer in time, so the schedule on claude.ai may not have changed. Nothing was saved. Check the routine's page, then try again.";
          else msg = `The schedule on claude.ai was not changed (${raw.slice(0, 150)}). Nothing was saved. Try again in a moment.`;
        }
      }
      if (msg){ btn.disabled = false; btn.textContent = "Save changes"; return fail(msg); }
    }
    schedAck = "";
    const stamp = new Date().toISOString().replace(/[:.]/g,"-");
    const res = await mcp.callTool(DRIVE, "create_file", {title:`config__${key}__${stamp}.json`, parentId:folderId, contentMimeType:"application/json", disableConversionToGoogleType:true, textContent:JSON.stringify(cfg)});
    const p = res.payload || {};
    const olds = configFiles.filter(f => configKeyOf(f.title) === key);
    if (p.id){ configFiles.unshift({id:p.id, title:p.title || `config__${key}__${stamp}.json`, createdTime:p.createdTime || new Date().toISOString()}); configs.set(p.id, cleanConfig(cfg)); }
    rebuildRoutines();
    for (const o of olds) mcp.callTool(DRIVE, "trash_file", {fileId:o.id}).then(() => { configFiles = configFiles.filter(f => f.id !== o.id); }).catch(() => {});
    formState = editing ? null : {block:feedBlock(key), name, url:url || null};
    render(); refresh();
  } catch (e){
    btn.disabled = false; btn.textContent = editing ? "Save changes" : "Add routine";
    fail(writeErrorText(e, "save the routine"));
  }
}

async function removeRoutine(btn, key){
  if (btn.dataset.confirm !== "1"){ btn.dataset.confirm = "1"; btn.textContent = "Click again to remove"; return; }
  btn.disabled = true; btn.textContent = "Removing…";
  try {
    for (const f of configFiles.filter(f => configKeyOf(f.title) === key)) await mcp.callTool(DRIVE, "trash_file", {fileId:f.id});
    configFiles = configFiles.filter(f => configKeyOf(f.title) !== key);
    rebuildRoutines(); render(); refresh();
  } catch (e){
    const m = $("manageerr"); m.hidden = false; m.textContent = writeErrorText(e, "remove it");
    btn.disabled = false; btn.textContent = "Remove";
  }
}

function writeErrorText(e, what){
  const code = e && e.code;
  if (code === "approval_required" || code === "not_in_manifest" || code === "consent_required") return `This page needs your OK to ${what} in Google Drive. Try again and choose Allow.`;
  if (code === "needs_reauth") return "Your Google Drive connection expired. Reconnect it in claude.ai Settings → Connectors.";
  if (code === "server_not_connected") return "Google Drive isn't connected. Add it in claude.ai Settings → Connectors.";
  if (code === "server_unavailable" || code === "upstream_error") return `Google Drive didn't answer, so it's unclear whether it worked. ${HOST ? "Look in your Google Drive" : "Reload the page to check"} before trying again.`;
  return `Couldn't ${what} (${code || "unknown error"}). Try again in a moment.`;
}

