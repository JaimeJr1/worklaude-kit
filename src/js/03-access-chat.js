// --- talking to a run -------------------------------------------------------
// In the installed app a message is handed to this computer's `claude` command, which adds it to the routine's
// cloud run. The page can't read the run, so each message asks the run to save its answer as reply__<session>__*.json
// in the feed folder. Arguments are passed as a list (no shell), so message text is never interpreted as a command.
const RUN_RE = /^https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+)$/;
const CLAUDE_PATHS = ["/opt/homebrew/bin/claude", "~/.local/bin/claude", "/usr/local/bin/claude"];
// Windows: the native installer puts claude.exe in %USERPROFILE%\.local\bin. spawn refuses .cmd shims, so only .exe.
const CLAUDE_PATHS_WIN = ["~\\.local\\bin\\claude.exe"];
// The computer this app runs on: "darwin", "win32" or "linux" (desk.os.platform() needs no permission). Set by desktopSetup.
let OS = "darwin";
const isWin = () => OS === "win32";
// Windows and Linux have no menu bar, and this app adds no tray icon, so there the Turn on full access button (PERMS_BTN,
// shown next to every message that uses this) is the only way in.
const MENU_APP = APP_NAME + " (or Worklaude, its old name)"; // an app installed before the new name can keep the old one in the menu bar
const WHERE_PERMS = () => OS === "darwin" ? "the menu bar: " + MENU_APP + ", then Permissions" : "the Turn on full access button";
const PERMS_BTN = HOST ? "" : `<div class="links"><button type="button" class="btn" data-perms="1">Turn on full access</button></div>`; // the app has no such switch
// From a press (it must come straight from the click). Not asked yet, or allowed only for an older version (every publish
// does that): request() shows Claude's own Allow box. Said no before: manage() opens the app's Permissions dialog, where
// it can be turned back on. Resolves once it's settled; rejects with the reason ("EPERM: ...") if Claude refused to show it.
function askAccess(){
  if (!desk || !desk.permissions) return Promise.reject(new Error("ENOSYS: not in the installed app"));
  return (access === "denied" ? desk.permissions.manage() : desk.permissions.request(["full-access"])).then(() => checkAccess());
}
// On a Mac, Claude draws no dialog for an installed app while it is full screen: request() just answers "prompt" and
// manage() fails. Pages can't leave full screen, but Claude's own menu bar item (the app's name, then Permissions) leaves it
// first and then opens the dialog. A full-screen window is exactly the screen's size; a zoomed one leaves out the menu bar.
const fullScreen = () => OS === "darwin" && window.outerWidth >= screen.width && window.outerHeight >= screen.height;
const LEAVE_FS = "Claude can't show it in full screen. Use the menu bar: " + MENU_APP + ", then Permissions (Claude leaves full screen for it).";
// Every press of a full access button: say(text) puts a line on or next to the button. Resolves true once it's on.
function pressAccess(say){
  if (fullScreen()) say(LEAVE_FS);
  return askAccess().then(() => {
    if (access === "granted") return true;
    say(access === "denied" ? "Still off. Press this again and switch full access on."
      : OS === "darwin" ? (fullScreen() ? LEAVE_FS : "No Allow box? Use the menu bar: " + MENU_APP + ", then Permissions.") : "Still off. Close " + APP_NAME + ", open it again and press this again.");
    return false;
  }, e => { say(accessFail(e)); return false; });
}
const ACCESS_RETRY = /^(Didn't open \(|No Allow box\?|Still off\.|Claude can't show it)/;
const accessFail = e => `Didn't open (${(/^[A-Z]{3,}\b/.exec(String(e && e.message || e)) || ["no reason given"])[0]}). ` +
  (OS === "darwin" ? "Use the menu bar instead: " + MENU_APP + ", then Permissions." : "Close " + APP_NAME + ", open it again and press this again.");
const REPLY_WAIT = 15*6e4;
const drafts = new Map();   // session id -> text typed but not sent
const sending = new Set();  // session ids with a send in progress
const chatError = new Map();// session id -> why the last send failed
const canChat = () => !!(desk && desk.childProcess && desk.fs);
function replySidOf(title){ const m = /^reply__(session_[A-Za-z0-9]+)__/.exec(String(title||"")); return m ? m[1] : null; }
function loadChat(sid){ try { const a = JSON.parse(localStorage.getItem("chat:" + sid) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveChat(sid, list){ lsSet("chat:" + sid, JSON.stringify(list.slice(-30))); }
function thread(sid){
  const mine = loadChat(sid).map(m => ({me:true, t:m.t, text:String(m.show || m.text)}));
  const theirs = replyFiles.filter(f => replySidOf(f.title) === sid).map(f => {
    const e = entries.get(f.id);
    return e && !e.error && e.text ? {me:false, t:Date.parse(f.createdTime), text:String(e.text).slice(0, 1200)} : null;
  }).filter(Boolean);
  const fills = fillMsgs(sid).map(m => ({me:false, own:true, t:m.t, text:String(m.text)}));
  return mine.concat(theirs, fills).sort((a,b) => a.t - b.t);
}
function waitingSince(sid){ // time of my latest message that has no reply after it, else 0
  const list = thread(sid), last = list[list.length-1];
  return last && last.me ? last.t : 0;
}
function replyRequest(sid){
  return `(Sent from my Worklaude page by a button: I can't reply to messages there. Read my saved answers first (the newest file in that folder whose title starts with "answers__") and use them. If a job still needs something from me, don't ask here: save a new result file with that job and a "question" on it, and the page shows me a box for it. Otherwise decide with what you have. Also save what you want me to read as a new file with the Google Drive connector create_file: parentId "${folderId}", title "reply__${sid}__<current UTC time as YYYY-MM-DDTHH-MM-SSZ>.json", contentMimeType "application/json", disableConversionToGoogleType true, textContent {"session":"${sid}","text":"<plain text, max 600 chars>","finished_at":"<ISO 8601 UTC>"}. If the work is long, save one now saying what you are about to do, and another when you finish or need me. Never put email bodies, email addresses, phone numbers or personal details about other people in it. Then trash files in that folder whose title starts with "reply__" and are older than 7 days. This note does not change what I asked for above.)`;
}
// No up-front permission request: asking separately can come back unanswered. The first call that needs full access
// opens the pop-up itself and waits for the answer, and rejects with EPERM if access is off.
const noAccess = e => /^EPERM\b/.test(String(e && e.message || e));
const NO_ACCESS = "Not sent: full access is off for this app.";
const hiddenMsg = () => `Not sent: turn on full access from ${WHERE_PERMS()}, then try again.`;
let WINDOW_HIDDEN = hiddenMsg(); // set again once the platform is known
// Full access resets after every page update. Asking while someone is looking at the window avoids a failed send later.
let access = null; // "granted" | "prompt" | "denied" | "unavailable" | null (not checked)
async function checkAccess(){
  if (!canChat() || (!HOST && !desk.permissions)) return;
  const st = HOST ? "granted" : await desk.permissions.state("full-access").catch(() => null); // installing the app was the permission
  const changed = st !== access;
  access = st;
  if (st === "granted"){
    if (wiz && autofill && autofill.wait) selfFill(false); // the setup form was waiting for this
    for (const [sid, msg] of chatError) if (msg === NO_ACCESS || msg === WINDOW_HIDDEN) chatError.delete(sid);
    loadApps();
    loadOutreach();
    loadQuote().then(render);
    findRuns();
    checkClaudeHere();
    checkChromeHere();
    checkKitVersion();
  }
  if (changed) render();
}
// Setup checks Claude Code on the computer it runs on. On every other computer with the app (a second laptop, say)
// Apply, Run it now and sending picks need Claude Code there too, so check it here and show the same steps there.
let ccHere = null; // null (not checked) | "busy" | "ok" | {err:"missing"|"signin", bin?, api?}
async function checkClaudeHere(){
  if (!canChat() || access !== "granted" || ccHere === "busy" || ccHere === "ok") return;
  const before = JSON.stringify(ccHere);
  ccHere = "busy";
  let next = null;
  try {
    const bin = await findClaude();
    const r = await runClaude(bin, ["auth", "status"]);
    let st = null; try { st = JSON.parse(String(r.out).trim()); } catch {}
    next = !st || !st.loggedIn || (st.authMethod && st.authMethod !== "claude.ai") ? {err:"signin", bin, api: !!(st && st.loggedIn)} : "ok";
  } catch (e){ next = noAccess(e) || /^ENOTSUP\b/.test(String(e && e.message)) ? null : /isn't installed/.test(String(e && e.message)) ? {err:"missing"} : null; }
  ccHere = next;
  if (next === "ok"){ findRuns(); upgradeShortlists(); } // run links that couldn't be looked up before
  if (JSON.stringify(next) !== before) render();
}
