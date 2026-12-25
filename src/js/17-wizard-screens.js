// --- drawing the screens -----------------------------------------------------------------------------------------
// A row that isn't done yet gets a small dot. An open circle looks like a button to select the row.
const CHECK_ICON = S_ICON.done, DOT_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5" fill="currentColor"/></svg>', BUSY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3a9 9 0 1 1-9 9"/></svg>';
const WARN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>';
function wrow(st, title, text, extra){
  const icon = st === "ok" ? CHECK_ICON : st === "busy" ? BUSY_ICON : st === "err" ? WARN_ICON : DOT_ICON;
  return `<div class="wrow ${st}"><span class="sico" aria-hidden="true">${icon}</span><div class="txt"><b>${title}</b>${text ? `<p>${text}</p>` : ""}${extra || ""}</div></div>`;
}
function cmdHtml(cmd){ return `<div class="cmd"><code>${esc(cmd)}</code><button type="button" class="btn" data-wiz="copy" data-cmd="${esc(cmd)}">Copy</button></div>`; }
const field = (id, label, ph, hint) => `<label class="field">${label}<input type="text" id="w-${id}" data-f="${id}" value="${esc(wiz.f[id] || "")}" placeholder="${esc(ph || "")}" autocomplete="off"></label>${hint ? `<p class="hint">${hint}</p>` : ""}`;
const chk = (id, label, type, name, val) => type === "radio"
  ? `<label class="chk"><input type="radio" name="${name}" id="w-${id}-${val}" data-f="${id}" value="${val}" ${wiz.f[id] === val ? "checked" : ""}>${label}</label>`
  : `<label class="chk"><input type="checkbox" id="w-${id}" data-f="${id}" ${wiz.f[id] ? "checked" : ""}>${label}</label>`;
const legend = s => `<legend><span class="ico" style="background:var(--${TINTS[STARTERS.indexOf(s) % TINTS.length]}-bg);color:var(--${TINTS[STARTERS.indexOf(s) % TINTS.length]})">${ICONS[s.icon]}</span>${esc(s.name)}</legend>`;
const termName = () => isWin() ? "PowerShell" : "Terminal";
// Installing or signing in Claude Code, step by step. Used by setup and by the note on another computer.
function ccSteps(kind, bin, api){
  if (kind === "missing"){
    const cmd = isWin() ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";
    return `${wrow("err", "Claude Code isn't installed yet", "Install it in 5 steps, about 2 minutes:")}
      ${pasteSteps(cmd, "Wait until the text stops and a new line appears, about a minute. A note about PATH is fine: the app finds Claude Code anyway.")}`;
  }
  const cmd = isWin() ? `& "${bin}" auth login --claudeai` : `"${bin}" auth login --claudeai`;
  return `${wrow("err", api ? "Claude Code is signed in with an API key" : "Claude Code isn't signed in yet", "Sign it in to your Claude account in 5 steps:")}
    ${pasteSteps(cmd, "A browser page opens. Sign in with the same Claude account you use in this app and approve it. Then you can close the " + termName() + " window.")}`;
}
function pasteSteps(cmd, wait){ // for people who have never opened a terminal: every click spelled out
  return `${cmdHtml(cmd)}<ol class="steps">
    <li>Press <b>Copy</b> above.</li>
    <li>Press <b>Open ${termName()}</b> below. A window with a blinking cursor opens.</li>
    <li>Click inside that window, paste with ${isWin() ? "Ctrl+V (or right-click)" : "Cmd+V"}, and press ${isWin() ? "Enter" : "Return"}.</li>
    <li>${wait}</li>
    <li>Come back to this window and press <b>Check again</b>.</li></ol>
    <div class="links"><button type="button" class="btn" data-wiz="term">Open ${termName()}</button></div>`;
}

// The first screen says what Workamigo does before it asks for anything. In the browser it offers the app; in the app it
// asks for the CV and the three answers a search needs. Everything else can wait.
const SHOW_JOBS = [["Example Robotics","Software engineer intern","Austin"],["Made-up Cloud","Infrastructure intern","Remote"],["Sample Motors","Mechanical intern","Detroit"],["Fake Finance","Analyst intern","New York"]];
const tile = name => `<span class="logo letter" style="background:${TILE[[...name].reduce((a,c) => a + c.charCodeAt(0), 0) % TILE.length]}" aria-hidden="true">${name.split(" ").pop()[0]}</span>`;
function startAsk(){ // the CV, then the three answers
  const f = wiz.f, has = cvFile || wiz.cv, busy = autofill && autofill.busy;
  if (!has) return `<div class="drop"><div><h2>Start with your CV</h2><p class="sm">PDF, Word or text. It's saved in your own Google Drive.</p></div><label class="btn primary">Choose file<input type="file" id="w-cvFile" accept=".pdf,.docx,.txt,.md,application/pdf" hidden></label></div>`;
  const auth = `<label class="field">Where are you allowed to work?<input type="text" id="w-a-authc" data-app="authc" value="${esc((f.app || {}).authc || "")}" placeholder="EU (citizen)" autocomplete="off"></label>`;
  return `<p class="wok">✓ ${esc(cvFile ? cvFile.name : wiz.cv.title)}</p>
    <p>${busy ? "Reading your CV… about 20 seconds." : autofill && !autofill.wait && [f.roles, f.locations, (f.app || {}).authc].some(clean) ? "<b>Filled in from your CV.</b> Change anything that's wrong." : "<b>Three quick answers.</b> Leave one empty and Claude looks for it in your CV later."}</p>
    ${field("roles", "What are you looking for?", "Software engineering internship")}
    ${field("locations", "Where? Cities, countries, or remote", "Berlin or remote")}${auth}`;
}
const SCREENS = [
  function start(){
    const st = installState, app = st === "app", need = `<p class="sm">You need a paid Claude plan, and Chrome on a Mac or Windows laptop.</p>`;
    let ask = "", main;
    if (app){ ask = startAsk(); main = cvFile || wiz.cv ? ["Next", "next"] : null; }
    else if (st === "installed"){
      const can = desk && desk.install && desk.install.open;
      ask = `<p>It's installed on this computer. ${can ? "Open it and keep going there." : `Open ${APP_NAME} from ${isWin() ? "the Start menu" : "the Dock or Launchpad"} and keep going there.`}</p>`;
      main = can ? ["Open the app", "openapp"] : ["Check again", "recheckinstall"];
    } else if (st === "available"){
      ask = `<p>It installs in one click and gets its own window and icon.</p>`; main = ["Install " + APP_NAME, "install"];
    } else {
      ask = `<p>Open this page in the Claude desktop app (Mac or Windows). The install button shows up there.</p><p class="sm">Don't have the app? Get it free at <a href="https://claude.com/download" target="_blank" rel="noopener">claude.com/download</a>, sign in, then open this page again.</p>`;
      main = ["Check again", "recheckinstall"];
    }
    return {first: true, html: `<div class="start"><div class="brand">${HOST ? sixMark : MARK}${APP_NAME}</div>
      <h1>Internships that fit you, with the forms filled in</h1>
      <p class="lead">Every day it finds open internships that match your CV. You pick, Claude fills in each form, and you press Submit.</p>
      ${ask}
      <div class="startfoot">${main ? `<button type="button" class="btn primary" data-wiz="${main[1]}">${main[0]}</button>` : ""}${app && !main ? `<button type="button" class="textbtn" data-wiz="next">Skip for now</button>` : ""}</div>${need}</div>
      <div class="show" aria-hidden="true"><div class="showcard"><h2>A day looks like this</h2>${SHOW_JOBS.map(([c, role, at]) => `<div class="job">${tile(c)}<span class="txt"><span class="pt">${c}</span><span class="pm">${role}</span></span><span class="side">${at}</span></div>`).join("")}</div></div>`};
  },
  function claudeCode(){
    const title = "Claude Code", sub = "The app uses Claude Code on this computer to create your routines with your Claude account. It needs a paid Claude plan (Pro or higher).";
    if (!cc) return {title, sub, body:`<p>Press Check. If the app asks for full access, choose Allow: it lets the app run Claude Code and change files on this computer.</p>`, main:["Check", "cc"]};
    if (cc.busy) return {title, sub, body:wrow("busy", "Checking…", ""), main:["Checking…", "cc", true]};
    if (cc.ok) return {title, body:wrow("ok", "Claude Code is ready", "Installed and signed in to your Claude account."), main:["Next", "next"]};
    if (cc.err === "app") return {title, sub, body:`<p>This check runs in the installed app. Go back to the first step.</p>`, main:["Check again", "cc"]};
    if (cc.err === "access") return {title, sub, body:wrow("err", "Full access is off", `Turn it on from ${WHERE_PERMS()}. Then press Check again.`,
      `<div class="links"><button type="button" class="btn" data-wiz="perms">Turn on full access</button></div>`), main:["Check again", "cc"]};
    if (cc.err === "missing" || cc.err === "signin") return {title, sub, body:ccSteps(cc.err, cc.bin, cc.api), main:["Check again", "cc"]};
    return {title, sub, body:wrow("err", "Couldn't reach your routines", esc(cc.msg || "Unknown error.")), main:["Check again", "cc"]};
  },
  function pick(){ // the ready-made routines are the only way to add one: nothing about a routine is typed in
    const have = s => !wiz.made[s.id] && !!onFeed(s); // on the feed before this setup: it isn't made a second time
    if (wiz.picks.some(id => have(starterOf(id)))){ wiz.picks = wiz.picks.filter(id => !have(starterOf(id))); saveWiz(); }
    const left = STARTERS.some(s => !have(s));
    return {title: wiz.manual ? "Add a routine" : "Pick your routines",
      sub: !left ? "Every ready-made routine is already on your feed." : wiz.manual ? "Pick the ones you want. They run in the cloud on a schedule, so your computer can be off."
        : "They run in the cloud on a schedule, so your computer can be off. You can add more later.",
      body:STARTERS.map(s => have(s)
        ? `<div class="pick have"><span class="sico" aria-hidden="true">${CHECK_ICON}</span><span class="txt"><b>${esc(s.name)}</b><p>Already on your feed.</p></span></div>`
        : `<label class="pick ${wiz.picks.includes(s.id) ? "on" : ""}"><input type="checkbox" data-pick="${s.id}" id="w-pick-${s.id}" ${wiz.picks.includes(s.id) ? "checked" : ""}>
        <span class="txt"><b>${esc(s.name)}</b><p>${esc(s.desc)}</p></span></label>`).join(""),
      main:["Next", "next", !wiz.picks.length]};
  },
  function about(){
    const f = wiz.f, has = id => wiz.picks.includes(id), sec = [];
    if (has("job-shortlist")) sec.push(`<fieldset class="fs">${legend(starterOf("job-shortlist"))}
      ${field("roles", "What job are you applying for?", "software engineering internship", (wiz.sug && wiz.sug.roles ? "Worked out from your files: change it if it's wrong. " : "") + "Software and CS jobs get a ready set of application questions below. For any other job, the app looks up what those applications ask and adds those questions.")}
      ${field("locations", "Where? Cities, countries, or remote", "Berlin or remote")}
      ${field("companies", "Which employers do you want to work for? (optional)", "Airbus, Siemens, Deloitte", "Separate them with commas. Your shortlist looks at these employers first and tells you which ones it can't read.")}
      ${field("avoid", "Anything to avoid? (optional)", "unpaid roles, big consultancies")}
      <div class="field">Your CV<div class="chks">${chk("cvMode", "On this computer", "radio", "cv", "file")}${chk("cvMode", "In Google Drive", "radio", "cv", "drive")}${chk("cvMode", "None", "radio", "cv", "none")}</div></div>
      ${f.cvMode === "drive" ? field("cvName", "Its exact file name in Google Drive", "CV 2026") : ""}
      ${f.cvMode === "file" ? `<div class="field">PDF, Word or text file<div class="filepick"><label class="btn">${cvFile || wiz.cv ? "Choose another" : "Choose file"}<input type="file" id="w-cvFile" accept=".pdf,.docx,.txt,.md,application/pdf" hidden></label>
        <span>${cvFile ? "✓ " + esc(cvFile.name) : wiz.cv ? "✓ Saved earlier as " + esc(wiz.cv.title) : "No file chosen"}</span></div></div>${cvFile && accessOff() ? `<p class="sm"><b>Not read yet.</b> Full access is off.</p>${PERMS_BTN}` : ""}<p class="hint">It's saved to your Google Drive (in the feed folder) so the routine can read it.</p>` : ""}
    </fieldset>`, appFieldset());
    sec.push(`<fieldset class="fs"><legend>You</legend>${field("name", "Your first name (optional)", "Sam", "Shown on your feed." + (has("job-shortlist") ? " Your CV is saved under it if you pick a file above." : ""))}</fieldset>`);
    if (has("inbox-watch")) sec.push(`<fieldset class="fs">${legend(starterOf("inbox-watch"))}
      ${field("matters", "Which emails matter most?", "replies from companies I applied to")}
      ${field("ignore", "Anything to ignore? (optional)", "newsletters and promotions")}</fieldset>`);
    if (has("morning-brief")) sec.push(`<fieldset class="fs">${legend(starterOf("morning-brief"))}
      <div class="field">What should it cover?<div class="chks">${chk("bCal", "Today's calendar")}${chk("bNews", "News")}${chk("bWeather", "Weather")}</div></div>
      ${f.bNews ? field("topics", "News topics", "robotics, climate") : ""}
      ${f.bWeather ? field("city", "Weather for which city?", "Lisbon") : ""}</fieldset>`);
    if (has("weekly-review")) sec.push(`<fieldset class="fs">${legend(starterOf("weekly-review"))}
      <div class="field">What should it look at?<div class="chks">${chk("rRoutines", "What my routines found")}${chk("rCal", "My calendar")}${chk("rGoal", "A goal")}</div></div>
      ${f.rGoal ? field("goal", "Your goal", "land a summer internship") : ""}</fieldset>`);
    sec.push(`<fieldset class="fs"><legend>When they run</legend>
      ${picked().map(s => { const sc = wiz.sched[s.id]; return `<div class="sched"><b>${esc(s.name)}</b>
        ${EVERY_DAY.includes(s.id) ? `<p class="sm" id="w-days-${s.id}">Every day</p>` : `<div class="days" id="w-days-${s.id}">${DAYS.map((d, i) => `<label><input type="checkbox" data-day="${s.id}" value="${i}" ${sc.days.includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div>`}
        <label class="tline">at <input type="text" id="w-times-${s.id}" data-times="${s.id}" value="${esc(sc.times)}" aria-label="${esc(s.name)} times"> (24-hour)</label></div>`; }).join("")}
      <label class="field">Time zone (found on this computer)<input type="text" id="w-tz" data-tz="1" value="${esc(wiz.tz)}"></label></fieldset>`);
    return {title:"About you", sub:"The only form. It fills itself where it can; your routines are written from it.", body:(has("job-shortlist") ? autofillHtml() : "") + sec.join("") + (wizErr ? `<p class="werr" role="alert">${esc(wizErr)}</p>` : ""), main:["Next", "about"]};
  },
  function connect(){
    const rows = [];
    if (driveOk()) rows.push(wrow("ok", "Google Drive", "Connected. Your routines leave their results there."));
    else if (folderState === "loading" && !problem) rows.push(wrow("busy", "Google Drive", "Checking…"));
    else rows.push(wrow("err", "Google Drive", "", `<div class="sbody">${driveHelp()}</div>`));
    for (const n of extraNeeds()){
      const st = conn[n], why = n === "Gmail" ? "Inbox watch reads it." : "Your calendar parts read it.";
      if (!st) rows.push(wrow("todo", n, why + " Press Check to make sure it's connected."));
      else if (st === "busy") rows.push(wrow("busy", n, "Checking…"));
      else if (st === "ok") rows.push(wrow("ok", n, "Connected."));
      else if (st === "server_not_connected" || st === "server_not_found") rows.push(wrow("err", n, `Not connected. Add it at <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">claude.ai → Settings → Connectors</a>, then press Check again.`,
        `<div class="links"><button type="button" class="textbtn" data-wiz="skipconn" data-key="${esc(n)}">It is connected, continue</button></div>`));
      else if (st === "needs_reauth") rows.push(wrow("err", n, `The connection expired. Reconnect it at <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">claude.ai → Settings → Connectors</a>, then press Check again.`));
      else if (st === "selection_required") rows.push(wrow("err", n, "You have more than one connected. Choose one in the prompt Claude shows, then press Check again."));
      else if (CONN_BLOCKING.includes(st)) rows.push(wrow("err", n, "This page needs your OK to check it. Press Check again and choose Allow."));
      else if (st === "skipped") rows.push(wrow("ok", n, "You said it's connected. It's checked again when the routine is made."));
      else rows.push(wrow("ok", n, "Can't be checked from here. It's checked again when the routine is made."));
    }
    const ready = driveOk() && extraNeeds().every(connOk), checking = extraNeeds().some(n => conn[n] === "busy");
    return {title:"Connect your accounts", sub:"Your routines use these through your Claude connectors.",
      body:`<div class="wrows">${rows.join("")}</div>`, main: ready ? ["Next", "next"] : extraNeeds().length ? [checking ? "Checking…" : extraNeeds().some(n => conn[n]) ? "Check again" : "Check", "conn", checking || !driveOk()] : ["Next", "next", true]};
  },
  function create(){
    const rows = [], made = wiz.made, r = id => wizRows.get(id);
    const show = (id, title, idle, extra) => { const x = r(id); rows.push(wrow(x ? x.st : "todo", title, x ? esc(x.text) : idle, extra)); };
    show("folder", "Feed folder", `"${folderName}" in your Google Drive`);
    const refile = wiz.f.cvMode === "file" && r("cv") && r("cv").st === "err"; // the app was closed since the file was picked: pick it here
    if (wiz.picks.includes("job-shortlist") && wiz.f.cvMode !== "none") show("cv", "Your CV", wiz.f.cvMode === "file" ? "Saved to that folder" : `Uses "${esc(cvTitle())}"`,
      refile ? `<div class="links filepick"><label class="btn">Choose file<input type="file" id="w-cvFile" accept=".pdf,.docx,.txt,.md,application/pdf" hidden></label>${cvFile ? `<span>✓ ${esc(cvFile.name)}</span>` : ""}</div>` : "");
    if (wiz.picks.includes("job-shortlist") && appAnswerList().length) show("app", "Your application answers", `${appAnswerList().length} to save in that folder`);
    if (r("env")) show("env", "Where your routines run", "");
    for (const s of picked()){
      const m = made[s.id] || {}, x = r(s.id);
      if (!x && m.cfg) rows.push(wrow("ok", esc(s.name), "Runs " + esc(describeSchedule(cleanConfig({key:m.key || "x", tz:wiz.tz, ...schedOf(s.id)})))));
      else show(s.id, esc(s.name), "Runs " + esc(describeSchedule(cleanConfig({key:"x", tz:wiz.tz, ...schedOf(s.id)}))));
    }
    const done = picked().every(s => made[s.id] && made[s.id].cfg), started = wizRows.size > 0 || Object.keys(made).length > 0;
    return {title: done ? "Your routines are ready" : "Create your routines",
      sub: done ? "Each one has the feed step built in, so it reports here." : "Makes the folder and each routine, with its instructions written from your answers.",
      body:`<div class="wrows">${rows.join("")}</div>${wizErr ? `<p class="werr" role="alert">${esc(wizErr)}</p>` : ""}${[wizErr, ...[...wizRows.values()].map(x => x.text)].some(t => /full access is off/i.test(t || "")) ? PERMS_BTN : ""}`,
      main: done ? ["Next", "next"] : creating ? ["Creating…", "create", true] : [started ? "Try again" : "Create my routines", "create"], back: !creating};
  },
  function done(){
    const now = Date.now(), list = picked().map(s => routines.find(r => r.key === (wiz.made[s.id] || {}).key)).filter(Boolean);
    const nexts = list.map(r => slots(r, now, 8).find(t => t > now)).filter(Boolean).sort((a,b) => a-b);
    const sites = list.find(r => (runLock(r) || {}).why === "sites"); // its steps stand under the list, with the button that starts it
    const rows = list.map(r => {
      const next = slots(r, now, 8).find(t => t > now), st = runNowState.get(r.key), ask = r === sites, started = !ask && Number(lsGet("runnow:" + r.key) || 0) > now - 3*36e5;
      const btn = ask ? "" : started ? `<span class="wok">Started ✓</span>` : `<button type="button" class="btn runbtn" data-act="runnow" data-key="${esc(r.key)}" ${st === "starting" ? "disabled" : ""}>${st === "starting" ? "Starting…" : "Run it now"}</button>`;
      return `<div class="wrow ok"><span class="sico" aria-hidden="true">${CHECK_ICON}</span><div class="txt"><b>${esc(r.name)}</b><p>${next ? "Next run " + esc(fmtWhen(next)) : esc(describeSchedule(r))}${st && st !== "starting" ? " · " + esc(st) : ""}</p></div>${btn}</div>`;
    }).join("");
    const unused = (wiz.unused || []).length ? `<p class="sm">A switched-off copy made before a connector was ready is still in your routines list. Delete it at <a href="https://claude.ai/code/routines" target="_blank" rel="noopener">claude.ai/code/routines</a> (it's named "unused copy, delete me").</p>` : "";
    return {title:"You're set up", sub: (nexts.length ? `Next run: ${esc(fmtWhen(nexts[0]))}. ` : "") + "Results show here after each run.",
      body:`<div class="wrows">${rows}</div>${sites ? sitesNoteHtml(sites) : ""}${sites && list.length < 2 ? "" : `<p class="sm">Want to see ${sites ? "another" : "one"} now? Run it now starts it right away; its result shows up here in a few minutes.</p>`}${unused}`, main:["Open my feed", "finish"], back:false};
  }
];
const sixOn = () => !!HOST && !!wiz && !wiz.manual && !wiz.done; // the app's own setup (22-six-flow.js); Add a routine keeps these screens
function renderWizard(force){
  const box = $("setup");
  if (!wiz || box.hidden) return;
  if (sixOn()) return sixRender();
  const a = document.activeElement;
  if (!force && a && box.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; // don't redraw under someone's typing
  const i = wiz.step, scr = SCREENS[i]();
  if (SCREENS[i].name === "about" && wiz.picks.includes("job-shortlist")){
    if (!wiz.af && (!autofill || (autofill.wait && canRead()))) setTimeout(() => selfFill(false), 0); // once for each setup
    else if (!cvFile && !cvTried && !(autofill && autofill.busy)){ cvTried = true; useCvHere().then(() => { if (cvFile) renderWizard(true); }).catch(() => {}); } // after a reload
  }
  box.classList.toggle("first", !!scr.first);
  const [label, act, off] = scr.main || [];
  const html = scr.html || `<ol class="wdots" aria-label="Setup steps">${STEP_NAMES.map((n, j) => `<li class="${j < i ? "done" : j === i ? "now" : ""}"><button type="button" data-wiz="go" data-key="${j}" ${j < i && !creating ? "" : "disabled"} aria-label="Step ${j + 1}, ${n}${j < i ? ", done" : j === i ? ", current" : ""}">${j < i ? "✓" : j + 1}</button></li>`).join("")}</ol>
    <div class="whead"><p class="wstep">Step ${i + 1} of ${STEP_NAMES.length}</p><h2>${scr.title}</h2>${scr.sub ? `<p class="sub">${scr.sub}</p>` : ""}</div>
    <div class="wbody">${scr.body}</div>
    <div class="wzfoot">${i > 0 && scr.back !== false ? `<button type="button" class="textbtn" data-wiz="back">Back</button>` : ""}${wiz.manual && !creating && !Object.keys(wiz.made).length ? `<button type="button" class="textbtn" data-wiz="leave">Back to Settings</button>` : ""}<span class="grow"></span>
      <button type="button" class="btn primary" data-wiz="${act}" ${off ? "disabled" : ""}>${label}</button></div>`;
  const focusId = a && box.contains(a) ? a.id : null;
  if (setHtml(box, html) && focusId){ const el = document.getElementById(focusId); if (el){ el.focus(); if (el.setSelectionRange && el.type === "text") try { el.setSelectionRange(el.value.length, el.value.length); } catch {} } }
}
async function wizAct(act, b){
  if (act === "next" && wiz.step === 0 && !wiz.manual && !wiz.picks.length){ wiz.picks = ["job-shortlist"]; wiz.auto = 1; } // what the first screen promised; the Pick step shows it ticked
  if (act === "next" && SCREENS[wiz.step].name === "pick") delete wiz.auto;
  if (act === "next"){ // a new version turned full access off: ask now (it must come straight from this press), so the form can read by itself
    if (SCREENS[wiz.step].name === "pick" && wiz.picks.includes("job-shortlist") && canChat() && access === "prompt") pressAccess(() => {});
    return goStep(wiz.step + 1);
  }
  if (act === "back") return goStep(wiz.step - 1);
  if (act === "go") return goStep(Number(b.dataset.key));
  if (act === "install"){ // must be called straight from the click
    if (!desk || !desk.install) return;
    desk.install.request().then(r => { if (r === "installed"){ installState = "installed"; renderWizard(true); } }).catch(() => {});
    return;
  }
  if (act === "openapp"){ if (desk && desk.install && desk.install.open) desk.install.open().catch(() => {}); return; }
  if (act === "recheckinstall"){ location.reload(); return; }
  if (act === "cc") return checkClaudeCode();
  if (act === "chromehere"){ if (chromeHere && chromeHere.err) chromeHere = null; b.textContent = "Checking…"; return checkChromeHere().then(() => { b.textContent = "Check again"; }); }
  if (act === "chromeopen"){ openInChrome("").catch(() => { b.textContent = "Chrome didn't open. Open it yourself."; }); return; }
  if (act === "resumeopen"){ workDir().then(({dir, sep}) => openPath(dir + sep + "base-resume.pdf")).catch(() => { b.textContent = "It didn't open"; }); return; }
  if (act === "resumeok"){ b.textContent = "Saving…"; return approveResume(); }
  if (act === "resumeasis") return useCvAsIs();
  if (act === "resumemake"){ resumeMaking = null; return makeResume(); }
  if (act === "chromeext"){ openInChrome(CLAUDE_EXT_URL).catch(() => { b.textContent = "Chrome didn't open. Install it first, then press this again."; }); return; }
  if (act === "cchere"){ if (ccHere && ccHere.err) ccHere = null; b.textContent = "Checking…"; return checkClaudeHere().then(() => { b.textContent = "Check again"; }); }
  if (act === "perms"){ pressAccess(t => { b.textContent = t; }).then(() => checkClaudeCode()); return; }
  if (act === "term"){ // opens a terminal window so the command can be pasted; nothing is typed into it
    const cmd = isWin() ? 'start "" powershell' : OS === "linux" ? "x-terminal-emulator || gnome-terminal" : "/usr/bin/open -a Terminal";
    desk.childProcess.exec(cmd, {timeout:10000}).catch(() => {});
    return;
  }
  if (act === "copy"){
    const t = b.dataset.cmd;
    try { await navigator.clipboard.writeText(t); b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 2000); }
    catch { const c = b.previousElementSibling; const r = document.createRange(); r.selectNodeContents(c); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); b.textContent = isWin() ? "Press Ctrl+C" : "Press Cmd+C"; }
    return;
  }
  if (act === "about"){
    const p = formProblem();
    if (p){ // the message goes right under the answer it's about
      wizErr = ""; renderWizard(true);
      const el = document.getElementById("w-" + p[0]) || document.getElementById("w-" + p[0] + "-drive");
      const at = el && (el.closest(".sched") || el.closest(".field") || el);
      if (!at){ wizErr = p[1]; renderWizard(true); return; }
      at.insertAdjacentHTML("afterend", `<p class="werr" role="alert">${esc(p[1])}</p>`);
      if (el.focus) el.focus(); at.scrollIntoView({block:"center", behavior:"smooth"});
      return;
    }
    for (const n of extraNeeds()) if (conn[n] && conn[n] !== "ok") delete conn[n];
    return goStep(wiz.step + 1);
  }
  if (act === "conn") return checkConnectors();
  if (act === "tailor") return tailorQuestions(true);
  if (act === "autofill") return selfFill(true);
  if (act === "skipconn"){ conn[b.dataset.key] = "skipped"; renderWizard(true); return; }
  if (act === "leave"){ wiz.done = true; saveWiz(); wizRows.clear(); page = "manage"; landed = true; render(); window.scrollTo(0, 0); showTab(); return; } // nothing was made: the answers typed so far are kept for next time
  if (act === "create") return createAll();
  if (act === "finish"){ wiz.done = true; saveWiz(); render(); window.scrollTo(0, 0); return; }
}
document.addEventListener("toggle", ev => { const d = ev.target; if (d && d.dataset && d.dataset.grp) d.open ? openGrp.add(d.dataset.grp) : openGrp.delete(d.dataset.grp); }, true);
document.addEventListener("click", ev => {
  const b = ev.target.closest && ev.target.closest("[data-wiz]");
  if (!b || b.disabled || (!wiz && !["copy", "term", "cchere", "chromehere", "chromeext", "chromeopen", "resumeopen", "resumeok", "resumeasis", "resumemake"].includes(b.dataset.wiz))) return; // the notes on top of the page use these
  ev.preventDefault();
  wizAct(b.dataset.wiz, b);
});
document.addEventListener("input", ev => {
  const t = ev.target; if (!wiz || !t || !t.closest || !t.closest("#setup")) return;
  if (t.dataset.f && t.type === "text"){ wiz.f[t.dataset.f] = t.value; if (wiz.sug) delete wiz.sug[t.dataset.f]; }
  else if (t.dataset.times){ wiz.sched[t.dataset.times].times = t.value; }
  else if (t.dataset.tz){ wiz.tz = t.value.trim(); }
  else if (t.dataset.app){
    (wiz.f.app || (wiz.f.app = {}))[t.dataset.app] = t.value;
    const g = t.closest("details"), c = g && g.querySelector(".cnt");
    if (c){ const ins = [...g.querySelectorAll("input[data-app]")]; c.textContent = `${ins.filter(i => i.value.trim()).length} of ${ins.length}`; }
  }
  else return;
  wizErr = ""; document.querySelectorAll("#setup .werr").forEach(e => e.remove());
  saveWiz();
});
document.addEventListener("change", ev => {
  const t = ev.target; if (!wiz || !t || !t.closest || !t.closest("#setup")) return;
  if (t.dataset.f === "roles" && t.type === "text"){ tailorQuestions(); return; } // finished typing the job: look up its questions
  if (t.dataset.pick){ const set = new Set(wiz.picks); t.checked ? set.add(t.dataset.pick) : set.delete(t.dataset.pick); wiz.picks = STARTERS.map(s => s.id).filter(id => set.has(id)); }
  else if (t.dataset.day){ const sc = wiz.sched[t.dataset.day], d = Number(t.value); sc.days = t.checked ? [...new Set(sc.days.concat(d))] : sc.days.filter(x => x !== d); }
  else if (t.id === "w-cvFile"){ cvFile = t.files && t.files[0] || null; wiz.cv = null; if (cvFile){ wiz.f.cvMode = "file"; if (wiz.step || canRead()) setTimeout(() => selfFill(true), 0); } } // a CV was chosen: read it
  else if (t.dataset.f && t.type === "checkbox"){ wiz.f[t.dataset.f] = t.checked; }
  else if (t.dataset.f && t.type === "radio"){ wiz.f[t.dataset.f] = t.value; if (t.dataset.f === "cvMode") wiz.f.cvSet = 1; }
  else return;
  wizErr = ""; saveWiz(); document.querySelectorAll("#setup .werr").forEach(e => e.remove()); renderWizard(true);
});

