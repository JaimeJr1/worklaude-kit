const chatMin = () => lsGet("chatMin") === "1";
function newestReply(sid){ const r = thread(sid).filter(m => !m.me); return r.length ? r[r.length-1].t : 0; }
const unread = sid => newestReply(sid) > Number(lsGet("read:" + sid) || 0);
// On wide windows a screen's Updates go in the right-hand column, in place of the streak; narrower, they stay under the list.
const WIDE = window.matchMedia ? window.matchMedia("(min-width:960px)") : null;
if (WIDE && WIDE.addEventListener) WIDE.addEventListener("change", () => render());
let sideChat = ""; // the open screen's Updates, when they go in the column
const wide = () => !!(WIDE && WIDE.matches);
function drawSide(html){
  const box = $("updates");
  document.querySelector("main").classList.toggle("side-updates", !!html);
  if (drawn.get(box) === html) return;
  const old = box.querySelector(".ulist"), top = old ? old.scrollTop : 0;
  setHtml(box, html);
  const m = box.querySelector(".ulist"); if (m) m.scrollTop = top;
  popNewBubbles();
}
// Updates are kept as the lines fillLine and the shortlist wrote. Here each line becomes one row: who, what happened, and
// only the part of the line that says something new (the steps to take are under the job and on Check and submit).
const UPDATE_SAYS = [ // [how the line starts, what the row says, its dot, what is left of the line]
  [/^submitted ✓\s*/, "Submitted", "ok"],
  [/^filled in Chrome, not submitted\.( Check its tab, press Submit on the form yourself, then press I submitted it under the job\.)?\s*/, "Ready for you to submit", "you"],
  [/^needs your (resume|cover letter|resume and cover letter) on the form\.( Drag it onto the form's box in its Chrome tab, then press [\w ,]+ under the job\.)?\s*/, m => "Needs your " + m[1], "you"],
  [/^needs your sign-in( on .+?)?\.(?= |$)( Sign in in its Chrome tab, then press I signed in under the job\.)?\s*/, m => "Needs your sign-in" + (m[1] || ""), "you"],
  [/^its tab is still on the sign-in page\.( Sign in there, then press I signed in under the job\.)?\s*/, "Still on the sign-in page", "you"],
  [/^stopped at a bot check, which Claude never does\.\s*/, "Stopped at a bot check", "you"],
  [/^crossed off\.\s*/, "Crossed off", ""],
  [/^left out\.\s*/, "Left out", ""],
  [/^not done\.\s*/, "Not done", "bad"],
  [/^Claude didn't say\.\s*/, "Claude didn't say what happened", "bad"],
  [/^needs /, "Has a question for you", "you"],
];
// What you pressed was saved with the jobs' numbers, which the list no longer shows: say how many instead.
const yourWords = text => text.replace(/\b(Apply to|Draft cover letters for|I applied to) (\d+(?:, \d+)*)\./g, (_, what, ns) => { const n = ns.split(",").length; return `${what} ${n} job${n === 1 ? "" : "s"}.`; })
  .replace(/ instead of \d+(?:, \d+)*\./, " instead.").replace(/^I haven't submitted \d+\.$/, "I haven't submitted that one.");
function updateRows(m){ // one saved message -> its rows, in the order they were written
  if (!m.me && !m.own) return [{text:m.text}]; // what a run wrote in its own words
  return m.text.split(/\n{2,}/).map(x => x.trim()).filter(Boolean).map(text => {
    const x = /^\d+\. (.+?): ([\s\S]+)$/.exec(text);
    if (!x) return {text:m.me ? yourWords(text) : text, me:m.me};
    if (m.me) return {who:x[1], says:"You answered", tone:"", more:x[2]};
    for (const [re, says, tone] of UPDATE_SAYS){
      const hit = re.exec(x[2]);
      if (hit) return {who:x[1], says:typeof says === "string" ? says : says(hit), tone, more:x[2].slice(hit[0].length).trim()};
    }
    return {who:x[1], says:"", tone:"", more:x[2]};
  });
}
function dayTime(t){ // "Today, 2:14 PM"
  const day = d => new Date(d).toDateString(), at = fmtTime(t);
  return `${day(t) === day(Date.now()) ? "Today" : day(t) === day(Date.now() - 864e5) ? "Yesterday" : new Date(t).toLocaleDateString([], {month:"short", day:"numeric"})}, ${at}`;
}
const UPDATES_SHOWN = 6;
let allUpdates = false; // "Show all" was pressed on this screen
const CHEV = `<svg class="uchev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function chatHtml(sid){ // no chat box: only what happened after a button press, read-only, newest first
  if (!canChat()) return "";
  const list = thread(sid);
  const busy = sending.has(sid), since = waitingSince(sid), min = chatMin();
  const wait = fillingKey === sid ? `${FILL_WAIT[fillPhase] || "Applying on this computer."} Keep ${APP_NAME} open. If Chrome asks to let Claude use a site, choose Allow only when it's the job's own site.${upNext.length ? ` Next in line: the ${upNext.length === 1 ? "job" : upNext.length + " jobs"} you answered or signed in for.` : ""}` : busy ? "Sending…" : since ? (Date.now() - since < REPLY_WAIT ? "Waiting for Claude…" : "No update saved yet. Open the run from the ••• menu.") : "";
  const err = chatError.has(sid) ? `<p class="err-msg">${esc(chatError.get(sid))}</p>` : "";
  const perms = ([NO_ACCESS, WINDOW_HIDDEN].includes(chatError.get(sid)) || ACCESS_RETRY.test(chatError.get(sid) || "")) ?`<div class="links"><button type="button" class="btn" data-act="perms" data-key="${sid}">Turn on full access</button></div>` : "";
  if (!list.length && !wait && !err) return "";
  const rows = list.slice().reverse().flatMap(m => updateRows(m).map((u, i) => ({...u, id:`${m.me ? "m" : "t"}${m.t}-${i}`, at:dayTime(m.t)})));
  const last = rows[0], brief = wait ? wait.split(". ")[0].replace(/\.$/, "") : last ? last.who ? `${last.who}: ${last.says || last.more}` : last.text : "";
  const bar = `<button type="button" class="chatbar" data-act="chatmin" aria-expanded="${!min}"><b>Updates</b><span>${min ? esc(brief) : ""}</span>${min && unread(sid) ? `<i class="dotnew" aria-label="New update"></i>` : ""}${CHEV}</button>`;
  if (min) return `<div class="chat min">${bar}${err}${perms}</div>`;
  if (newestReply(sid)) lsSet("read:" + sid, String(newestReply(sid)));
  const shown = allUpdates ? rows : rows.slice(0, UPDATES_SHOWN), [now, ...rest] = wait.split(/(?<=[.…]) /);
  const row = u => `<li class="upd" data-id="${u.id}">${u.who ? `${logoHtml(u.who)}<div><p class="uwho">${esc(u.who)}</p>${u.says ? `<p class="usays${u.tone ? " " + u.tone : ""}">${esc(u.says)}</p>` : ""}${u.more ? `<p class="umore">${esc(u.more)}</p>` : ""}</div>`
    : `<div><p class="utext">${u.me ? "You: " : ""}${esc(u.text)}</p></div>`}</li>`;
  return `<div class="chat">${bar}${err}${perms}
    <div class="ulist">${wait ? `<div class="unow"><span class="spin" aria-hidden="true"></span><div><p class="uwho">${esc(now)}</p>${rest.length ? `<p class="umore">${esc(rest.join(" "))}</p>` : ""}</div></div>` : ""}
    ${shown.map((u, i) => `${i && shown[i-1].at === u.at ? "" : `${i ? "</ul>" : ""}<p class="uwhen">${esc(u.at)}</p><ul>`}${row(u)}`).join("")}${shown.length ? "</ul>" : ""}
    ${rows.length > shown.length ? `<button type="button" class="textbtn umoreb" data-act="allupdates">Show ${rows.length - shown.length} earlier</button>` : ""}</div>
  </div>`;
}
window.addEventListener("pagehide", () => { alsoKeep(); }); // closing within the 10 seconds: what was typed is still kept
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAccess(); if (!document.hidden && mcp && lastFetch && Date.now() - lastFetch > 3e4) refresh(); });
let refreshing = false;
async function refreshNow(){
  if (refreshing) return;
  refreshing = true; render();
  await refresh();
  await loadApps(true);
  await loadOutreach(true);
  refreshing = false; render();
}
document.addEventListener("input", ev => { const i = ev.target; if (i && i.dataset && i.dataset.draft) drafts.set(i.dataset.draft, i.value); });
document.addEventListener("keydown", ev => {
  const i = ev.target;
  if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing && i && i.dataset && i.dataset.draft === "resume"){ ev.preventDefault(); tellResume(i.value); return; }
  if (ev.key === "Enter" && !ev.isComposing && i && i.tagName === "INPUT" && i.dataset && i.dataset.draft){ ev.preventDefault(); if (i.dataset.draft === "also") saveAlso(); else sendToRun(i.dataset.draft, i.value); }
});
// Redraws happen often as data arrives. Leaving unchanged parts alone stops flicker and lost scroll positions.
const drawn = new WeakMap();
function setHtml(el, html){ if (drawn.get(el) === html) return false; drawn.set(el, html); el.innerHTML = html; return true; }
const EASE = "cubic-bezier(.32,.72,0,1)";
const calm = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
function anim(el, frames, ms){ if (el && el.animate && !calm()) el.animate(frames, {duration:ms, easing:EASE}); }
const pop = el => anim(el, [{transform:"scale(.6)"}, {transform:"scale(1.14)", offset:.6}, {transform:"scale(1)"}], 320);
let seenBubbles = null; // updates already on screen; null right after a screen opens, so old ones don't animate
function popNewBubbles(){
  const now = new Set();
  for (const b of document.querySelectorAll("#detail .upd, #updates .upd")){
    const id = b.dataset.id; now.add(id);
    if (seenBubbles && !seenBubbles.has(id)) anim(b, [{opacity:0, transform:"translateY(-6px)"}, {opacity:1, transform:"none"}], 340);
  }
  seenBubbles = now;
}
// iPhone-style push and pop between a page and a screen
function navigate(direction, update){
  if (!document.startViewTransition || calm() || wide()){ update(); return; } // beside the menu only the page changes; the menu stays still
  document.documentElement.dataset.nav = direction;
  const move = document.startViewTransition(update);
  move.ready.catch(() => {}); // rejects when a newer tap skips this animation; the screen still changes
  move.finished.finally(() => { delete document.documentElement.dataset.nav; });
}
// the screen is redrawn as data arrives, so keep the cursor in the message box and the chat's scroll position
function drawDetail(html, box = $("detail")){ // the open screen, or the picked job beside it: what is being typed there stays as it was
  if (drawn.get(box) === html) return;
  const a = document.activeElement, sid = a && a.dataset && box.contains(a) ? a.dataset.draft : null;
  const from = sid ? a.selectionStart : 0, to = sid ? a.selectionEnd : 0;
  const old = box.querySelector(".ulist"), top = old ? old.scrollTop : 0;
  setHtml(box, html);
  const m = box.querySelector(".ulist"); if (m) m.scrollTop = top;
  popNewBubbles();
  if (!sid) return;
  const n = document.querySelector(`[data-draft="${sid}"]`);
  if (n){ n.focus({preventScroll:true}); try { n.setSelectionRange(from, to); } catch {} }
}
const MARK = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="var(--accent)"/><path d="M5 8l3 8 4-7 4 7 3-8" fill="none" stroke="var(--onaccent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Everything with a page of its own is here once, in three sections: jobs, outreach, routines. The settings are behind the gear. A dot says which routine to look at.
function renderNav(lists, w, rest = []){ // lists: the job shortlists on screen. w: what waits for you on them. rest: the other routines
  const here = k => (current ? "jobs:" + current : statsView ? "apps" : page) === k;
  const own = rest.find(x => isOutreachRoutine(x.r)), people = outreachRows(), write = people.filter(stillNeeded).length;
  const out = own ? ["jobs:" + own.r.key, "Outreach", write, write ? wentWrong(own) : looksAt(own)] : people.length ? ["outreach", "Outreach", write] : null; // its routine's page when there is one
  const inv = waitingItems(), days = streakLength(openedDays()), log = LOG_FILE && canChat() && apps, order = tabOrder();
  const jobs = [...lists.map(x => ["jobs:" + x.r.key, lists.length > 1 ? x.r.name : "Jobs", openToPick(viewOf(x)), wentWrong(x)]),
    lists.length && ["check", "Check and submit", w.forms + w.asks + w.signins + w.files], log && ["apps", "Applications", inv ? inv.items.length : 0],
    canChat() && ["resume", "Resume", resumeDraft().steps.length ? 1 : 0]].filter(Boolean);
  const others = rest.filter(x => x !== own).map(x => ["jobs:" + x.r.key, x.r.name, 0, looksAt(x)]);
  const tab = ([key, name, n, dot], i, all) => `<button type="button" class="navbtn" data-act="page" data-key="${esc(key)}" data-tab="${esc(key)}"${all.length > 1 ? ` title="Drag to move it" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"` : ""}${here(key) ? ` aria-current="page"` : ""}>${esc(name)}${n ? `<b>${n}</b>` : ""}${dot ? `<i class="dotnew" role="img" aria-label="${esc(dot)}"></i>` : ""}</button>`;
  const section = (name, tabs) => tabs.length ? `<div class="navsec" role="group" aria-label="${name}">${inOrder(tabs, order).map(tab).join("")}</div>` : "";
  const gear = `<button type="button" class="gear" data-act="page" data-key="manage" aria-label="Settings" title="Settings"${here("manage") ? ` aria-current="page"` : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/></svg></button>`;
  if (navDrag && navDrag.on) return; // a tab is being moved: drawn again when it's let go
  setHtml($("nav"), `<div class="brand">${HOST ? sixMark : MARK}${APP_NAME}</div>
    ${section("Jobs", jobs)}${section("Outreach", out ? [out] : [])}${section("Routines", others)}
    <div class="navfoot">${gear}<button type="button" class="navbtn streakline" data-act="page" data-key="${log ? "apps" : "manage"}">${days === 1 ? "1 day" : days + " days"} in a row</button></div>
    <span class="navtools">${gear}${document.querySelector(".themebtn.solo").outerHTML.replace(" solo", "")}</span>`); // a small window has the gear and the sun and moon here
}
// Light and dark: as the computer has it until you press the sun or moon. Back on the computer's own look, it follows the computer again.
const root = document.documentElement;
let theme = lsGet("theme"), hostTheme = theme && root.dataset.theme === theme ? "" : root.dataset.theme || ""; // hostTheme: what Claude's own page around this one asks for, if anything
const isDark = () => getComputedStyle(root).getPropertyValue("--sun").trim() === "block";
function putTheme(t){ if (t) root.dataset.theme = t; else delete root.dataset.theme; }
function switchTheme(){
  const want = isDark() ? "light" : "dark";
  theme = null; putTheme(hostTheme); if ((isDark() ? "dark" : "light") !== want) theme = want;
  putTheme(theme || hostTheme); lsSet("theme", theme);
}
new MutationObserver(() => { const now = root.dataset.theme || ""; if (now === (theme || hostTheme)) return; hostTheme = now; if (theme) putTheme(theme); }).observe(root, {attributes: true, attributeFilter: ["data-theme"]});
// The menu's tabs go where you drag them, each inside its own section (or Alt and an arrow key moves the one you're on). Kept on this computer.
let navDrag = null; // {el, x, y, on}
function tabOrder(){ try { const a = JSON.parse(lsGet("tabs") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
function inOrder(tabs, order){ // a tab the order doesn't know yet comes right after the one it normally follows
  const out = order.map(k => tabs.find(t => t[0] === k)).filter((t, i, a) => t && a.indexOf(t) === i);
  tabs.forEach((t, i) => { if (!out.includes(t)) out.splice(i ? out.indexOf(tabs[i - 1]) + 1 : 0, 0, t); });
  return out;
}
const navTabs = (box = $("nav")) => [...box.querySelectorAll("[data-tab]")];
function keepTabs(){ // a tab that isn't on screen now (no job list today, say) keeps its place after the one before it
  const now = navTabs().map(b => b.dataset.tab), was = tabOrder();
  was.forEach((k, i) => { if (!now.includes(k)) now.splice(i ? now.indexOf(was[i - 1]) + 1 : 0, 0, k); });
  lsSet("tabs", JSON.stringify(now)); render();
}
document.addEventListener("pointerdown", ev => { const el = ev.button === 0 && ev.target.closest && ev.target.closest("[data-tab]"); navDrag = el ? {el, x: ev.clientX, y: ev.clientY, on: false} : null; });
document.addEventListener("pointermove", ev => {
  const d = navDrag; if (!d) return;
  if (!ev.buttons){ dropTab(true); return; } // let go outside the window
  if (!d.on){
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return; // still a press
    if (!d.el.isConnected){ navDrag = null; return; }
    d.on = true; try { $("nav").setPointerCapture(ev.pointerId); } catch {} // still follows outside the window
    d.el.classList.add("moving"); document.documentElement.classList.add("movingtab");
  }
  const side = getComputedStyle($("nav")).flexDirection === "row", at = side ? ev.clientX : ev.clientY, mid = b => { const r = b.getBoundingClientRect(); return side ? r.left + r.width/2 : r.top + r.height/2; };
  const mine = d.el.parentElement, rest = navTabs(mine).filter(b => b !== d.el), next = rest.find(b => at < mid(b)), was = navTabs(mine).indexOf(d.el), old = rest.map(b => b.getBoundingClientRect());
  if (next) next.before(d.el); else rest[rest.length - 1]?.after(d.el);
  if (navTabs(mine).indexOf(d.el) !== was) rest.forEach((b, i) => { const r = b.getBoundingClientRect(), x = old[i].left - r.left, y = old[i].top - r.top; if (x || y) anim(b, [{transform: `translate(${x}px,${y}px)`}, {transform: "none"}], 140); }); // the others slide out of the way
});
function dropTab(keep){
  const d = navDrag; navDrag = null; if (!d || !d.on) return;
  d.el.classList.remove("moving"); document.documentElement.classList.remove("movingtab");
  document.addEventListener("click", stopPress, {capture: true, once: true}); setTimeout(() => document.removeEventListener("click", stopPress, true), 0); // letting go isn't a press
  drawn.delete($("nav")); if (keep) keepTabs(); else render();
}
function stopPress(ev){ ev.stopPropagation(); ev.preventDefault(); }
document.addEventListener("pointerup", () => dropTab(true));
document.addEventListener("pointercancel", () => dropTab(false));
document.addEventListener("keydown", ev => {
  if (ev.key === "Escape" && navDrag && navDrag.on){ dropTab(false); return; }
  const el = ev.altKey && /^Arrow(Up|Down|Left|Right)$/.test(ev.key) && ev.target.closest && ev.target.closest("[data-tab]"); if (!el) return;
  ev.preventDefault();
  const all = navTabs(el.parentElement), i = all.indexOf(el), j = i + (/Up|Left/.test(ev.key) ? -1 : 1), key = el.dataset.tab; if (!all[j]) return;
  if (j < i) all[j].before(el); else all[j].after(el);
  drawn.delete($("nav")); keepTabs(); const again = navTabs().find(b => b.dataset.tab === key); if (again) again.focus();
});
function showTab(){ // a small window's menu scrolls sideways: the open tab comes out from under the gear and the moon
  const nav = $("nav"), t = nav.querySelector("[data-tab][aria-current=page]"); if (!t || wide()) return;
  const n = nav.getBoundingClientRect(), r = t.getBoundingClientRect(), over = r.right - (n.right - 104), under = r.left - (n.left + 12);
  if (under < 0) nav.scrollLeft += under; else if (over > 0) nav.scrollLeft += Math.min(over, under);
}
// The card on Jobs and the system alert lead here. Nothing opens by itself: only a press does.
function goCheck(at){ // Check and submit, with that job open
  landed = true; statsView = null; menuOpen = false; formState = null; seenBubbles = null; allUpdates = false; current = null; page = "check"; sel = at ? {id: at.id, n: at.n} : null;
  render(); window.scrollTo(0, 0); showTab();
}
function seeWhy(id, n, rk){ // the failed job, picked in Jobs: it stays where it is in the list
  landed = true; statsView = null; menuOpen = false; formState = null; seenBubbles = null; allUpdates = false; page = "manage"; current = rk; sel = {id, n};
  loadHistory(rk); render(); showTab();
  const row = document.querySelector(".job.on"); if (row && row.scrollIntoView) row.scrollIntoView({block: "nearest"});
}
function failOkSet(id, n){ const o = failOk(id), s = fillState(id)[n]; o[n] = (s && s.at) || 0; lsSet("failok:" + id, JSON.stringify(o)); render(); }
function openNeeds(){ // the person pressed the system alert: Check and submit, or the failed job in Jobs when that is all that was new
  const a = lastAlert;
  if (a && !a.check && a.failed) return seeWhy(a.failed.id, a.failed.n, a.failed.rk);
  goCheck(needsNow.need[0]);
}
let saidNeeds = "";
function sayNeeds(t){ if (t === saidNeeds) return; saidNeeds = t; const l = $("live"); if (l) l.textContent = t; } // the spoken line: it never takes focus or opens anything
function openPage(key){ // a press in the menu
  const typed = $("nav").contains(document.activeElement);
  landed = true; // a press before the feed is in: the app no longer opens on the jobs by itself
  statsView = null; menuOpen = false; formState = null; seenBubbles = null; allUpdates = false; sel = null;
  if (key.startsWith("jobs:")){ page = "manage"; current = key.slice(5); loadHistory(current); }
  else { current = null; page = key; }
  render(); window.scrollTo(0, 0);
  if (key === "manage") tidyRoutines(true);
  showTab();
  if (typed) [...$("nav").querySelectorAll("[aria-current=page]")].find(b => b.offsetParent)?.focus({preventScroll: true});
}
function showScreen(detail){
  $("detail").hidden = !detail;
  document.querySelector("main").classList.toggle("in-detail", detail);
}

