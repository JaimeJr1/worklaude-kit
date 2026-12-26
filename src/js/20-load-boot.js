// --- connector errors (reads) -----------------------------------------------------
const DRIVE_FIX = ["connect", "Connect Google Drive"], FIXES = { // the app's own buttons: it has no page to load again
  server_not_connected: ["Google Drive isn't connected in Claude.", ...DRIVE_FIX], server_not_found: ["Google Drive isn't connected in Claude.", ...DRIVE_FIX],
  needs_reauth: ["Your Google Drive connection ran out.", ...DRIVE_FIX], signed_out: ["You're signed out of Claude.", "signin", "Sign in"]};
async function fixIt(b){
  if (b.dataset.fix === "connect") return void HOST.openConnectors().catch(() => {});
  b.disabled = true; b.textContent = b.dataset.fix === "signin" ? "Waiting for you in the browser…" : "Checking…";
  if (b.dataset.fix === "signin") await HOST.signIn().catch(() => {});
  $("notice").innerHTML = ""; problem = null; boot2();
}
function showProblem(err){
  problem = err;
  const code = err && err.code;
  let html;
  if (HOST && FIXES[code]) html = `${FIXES[code][0]} <button class="btn primary" type="button" data-fix="${FIXES[code][1]}">${FIXES[code][2]}</button> <button class="btn" type="button" data-fix="again">Check again</button>`;
  else if (code === "server_not_connected" || code === "server_not_found") html = `Google Drive isn't connected. Add it in claude.ai Settings → Connectors, then reload this page.`;
  else if (code === "needs_reauth") html = `Your Google Drive connection expired. Reconnect it in claude.ai Settings → Connectors, then reload.`;
  else if (code === "selection_required") html = `You have more than one Google Drive connection. Choose one in the prompt claude.ai shows, then reload.`;
  else if (code === "approval_required" || code === "not_in_manifest" || code === "consent_required") html = `This page needs your OK to read your Google Drive. <button class="btn" type="button" id="allow">Allow Google Drive</button>`;
  else if (code === "blocked_by_policy") html = `Your organization's settings block Google Drive here.`;
  else if (HOST && code === "server_unavailable" && lastFetch) html = `Offline. Showing what was here at ${esc(fmtTime(lastFetch))}.`; // the jobs stay; this refreshes on its own
  else if (code === "server_unavailable" || code === "rate_limited") html = `Google Drive isn't answering right now. This refreshes on its own.`;
  else html = `Couldn't read your feed (${esc(code || "unknown error")}). ${HOST ? `<button class="btn" type="button" data-fix="again">Check again</button>` : "Try reloading the page."}`;
  $("notice").innerHTML = `<div class="note err"><p>${html}</p></div>`;
  for (const f of HOST ? $("notice").querySelectorAll("[data-fix]") : []) f.onclick = () => fixIt(f);
  const b = $("allow"); if (b) b.onclick = async () => {
    const perms = window.claude && window.claude.use ? await window.claude.use("permissions").catch(() => null) : null;
    if (perms) await perms.request(["mcp:" + DRIVE]).catch(() => {});
    $("notice").innerHTML = ""; problem = null; boot2();
  };
  render();
}
function clearProblem(){ if (problem){ problem = null; $("notice").innerHTML = ""; } }

// --- data loading ---------------------------------------------------------------
const rememberFolder = () => { if (HOST && folderId){ lsSet("folderId", folderId); lsSet("folderName", folderName); } }; // the app opens with the kept list before Drive answers
async function findFolder(){ // by its name, the newest name first; a folder with an older name goes on being used
  const found = (await Promise.all(FOLDER_NAMES.map(async name => {
    const res = await mcp.callTool(DRIVE, "search_files", {query:`title = '${name}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and owner = 'me'`, excludeContentSnippets:true, pageSize:10}, {cache:false});
    const list = (res.payload && Array.isArray(res.payload.files)) ? res.payload.files : [];
    list.sort((a,b) => Date.parse(a.createdTime) - Date.parse(b.createdTime)); // oldest = the original
    return list[0] ? {id: list[0].id, name} : null;
  }))).filter(Boolean);
  let at = found[0];
  if (found.length > 1) for (const f of found){ // more than one: the first with settings of a routine in it, so an empty folder never hides somebody's results
    const res = await mcp.callTool(DRIVE, "search_files", {query:`parentId = '${f.id}' and title contains 'config__' and trashed = false`, excludeContentSnippets:true, pageSize:5}, {cache:false});
    if (((res.payload && res.payload.files) || []).length){ at = f; break; }
  }
  if (at) folderName = at.name;
  return at ? at.id : null;
}
const listInput = () => ({query:`parentId = '${folderId}' and trashed = false`, orderBy:"modifiedTime desc", pageSize:100, excludeContentSnippets:true});

function onList(result){
  const p = result && result.payload;
  const list = (p && Array.isArray(p.files)) ? p.files : [];
  const byNew = (a,b) => Date.parse(b.createdTime) - Date.parse(a.createdTime);
  configFiles = list.filter(f => configKeyOf(f.title)).sort(byNew);
  justWritten = justWritten.filter(j => j.until > Date.now() && !configFiles.some(f => f.title === j.file.title));
  if (justWritten.length) configFiles = justWritten.map(j => j.file).concat(configFiles).sort(byNew);
  files = list.filter(f => keyOf(f.title)).sort(byNew);
  onAnswerFiles(list.filter(f => String(f.title || "").startsWith("answers__")).sort(byNew));
  replyFiles = list.filter(f => replySidOf(f.title)).sort(byNew);
  onLogFiles(list);
  onClaimFiles(list);
  for (const f of replyFiles) if (loadChat(replySidOf(f.title)).length) readEntry(f);
  lastFetch = (result.cache && result.cache.storedAt) || Date.now();
  clearProblem();
  if (HOST && result.cache && result.cache.offline) showProblem({code:"server_unavailable"}); // the kept copy, no internet: "Offline. Showing what was here at ..."
  for (const f of configFiles) if (!configs.has(f.id)) readConfig(f);
  rebuildRoutines();
  for (const r of routines){ const f = latestFor(r.key); if (f) readEntry(f); }
  for (const r of routines) if (isShortlist(r)) loadHistory(r.key); // an earlier list may still have open jobs
  render();
  syncPause(); tidyRoutines();
}
function rebuildRoutines(){
  const seen = new Set(), out = [];
  for (const f of configFiles){
    const k = configKeyOf(f.title); if (seen.has(k)) continue;
    const c = configs.get(f.id); if (!c || c.error) continue;
    seen.add(k); out.push(c);
  }
  routines = out;
  if (ccHere === "ok") upgradeShortlists();
}
async function readConfig(f){
  configs.set(f.id, null);
  try {
    const res = await mcp.callTool(DRIVE, "read_file_content", {fileId:f.id}, {cache:{staleTime:6048e5, gcTime:6048e5}});
    const p = res.payload;
    configs.set(f.id, cleanConfig(parseJsonText(p && typeof p === "object" ? p.fileContent : p)) || {error:"unreadable"});
  } catch { configs.delete(f.id); }
  rebuildRoutines();
  for (const r of routines){ const lf = latestFor(r.key); if (lf) readEntry(lf); }
  render();
}
async function readEntry(f){
  if (entries.has(f.id)) return;
  entries.set(f.id, null);
  try {
    const res = await mcp.callTool(DRIVE, "read_file_content", {fileId:f.id}, {cache:{staleTime:6048e5, gcTime:6048e5}});
    const p = res.payload;
    const got = withRunUrl(f, parseJsonText(p && typeof p === "object" ? p.fileContent : p) || {error:"unreadable"});
    entries.set(f.id, got);
    const k = keyOf(f.title);
    if (k && latestFor(k) === f && Array.isArray(got.items) && runSidOf(got)) loadHistory(k);
    if (k && stoppedRun(got)) loadHistory(k); // the list from before is what is shown
    if (k && shownFor(k) === f) findRun(f);
    if (chromeHere === null) checkChromeHere();
  } catch (err){
    entries.delete(f.id);
    if (err && ["needs_reauth","server_not_connected","approval_required","not_in_manifest"].includes(err.code)) showProblem(err);
  }
  render();
}
function loadHistory(key){ resultsOf(key).slice(0,7).forEach(readEntry); } // stopped runs come on top of the 7

let unwatch = null;
function startWatch(){
  if (unwatch || !folderId) return;
  unwatch = mcp.watchTool(DRIVE, "search_files", listInput(), ev => {
    if (ev.type === "data") onList(ev.result);
    else {
      const c = ev.error && ev.error.code;
      if (["needs_reauth","server_not_connected","blocked_by_policy","approval_required","not_in_manifest","consent_required"].includes(c)){ files = []; replyFiles = []; entries.clear(); }
      showProblem(ev.error);
    }
  }, {cache:{staleTime:6e4, gcTime:36e5}, refetchInterval:3e5});
}
async function refresh(){
  if (!folderId) return;
  try { onList(await mcp.callTool(DRIVE, "search_files", listInput(), {cache:{refresh:true, staleTime:0, gcTime:36e5}})); } catch {}
}

// Ask for Google Drive with a button (a click shows the consent dialog in this window),
// instead of letting the first call wait on a prompt that may be hidden (e.g. in the desktop app).
async function driveGate(){
  stage = "checking Drive permission"; footer();
  const perms = window.claude && window.claude.use ? await withTimeout(window.claude.use("permissions").catch(() => null), 5000, null) : null;
  const st = perms ? await withTimeout(perms.state("mcp:" + DRIVE).catch(() => "unavailable"), 5000, "timeout") : "no permissions api";
  stage = "Drive permission: " + st; footer();
  if (st === "prompt" || st === "denied" || st === "timeout"){ askDrive(perms, st === "timeout" ? "prompt" : st); return; }
  boot2();
}
function askDrive(perms, st){
  problem = {code:"consent_required"};
  $("notice").innerHTML = `<div class="note err"><p>This page needs your OK to read your Google Drive. <button class="btn primary" type="button" id="allow">Allow Google Drive</button></p></div>`;
  $("allow").onclick = async () => {
    let now = st;
    if (perms){
      if (st === "denied") await perms.manage().catch(() => {});
      else await perms.request(["mcp:" + DRIVE]).catch(() => {});
      now = await perms.state("mcp:" + DRIVE).catch(() => "unavailable");
    }
    if (now === "denied"){ askDrive(perms, "denied"); return; }
    $("notice").innerHTML = ""; problem = null; boot2();
  };
  render();
}
let watchdog = null, bootRun = 0;
async function checkFolder(run){ // in the background: is the remembered folder still the one Drive means? Offline or failing: keep what is shown
  try {
    const id = await findFolder();
    if (run !== bootRun || id === folderId) return;
    folderId = id; lsSet("folderId", id); if (id) rememberFolder(); folderState = id ? "ready" : "missing"; unwatch && unwatch(); unwatch = null; files = []; replyFiles = []; configFiles = []; routines = []; entries.clear();
    startWatch(); render();
  } catch {}
}
async function boot2(){
  const run = ++bootRun; // a newer boot (after Allow) wins over a call that was stuck
  clearTimeout(watchdog);
  folderState = "loading";
  watchdog = setTimeout(async () => { // still nothing after 20 s: offer the Allow button instead of spinning
    if (run !== bootRun || folderState !== "loading") return;
    const perms = window.claude && window.claude.use ? await window.claude.use("permissions").catch(() => null) : null;
    askDrive(perms, "prompt");
  }, 20000);
  const kept = HOST ? lsGet("folderId") : null; if (kept && FOLDER_NAMES.includes(lsGet("folderName"))) folderName = lsGet("folderName");
  if (kept && !folderId){ // the kept list shows at once; Drive then says what is new, or that there is no internet
    folderId = kept; folderState = "ready"; clearTimeout(watchdog);
    stage = "reading results"; footer(); startWatch(); render();
    checkFolder(run);
    return;
  }
  try {
    stage = "finding your folder in Google Drive"; footer();
    const id = await findFolder();
    if (run !== bootRun) return;
    folderId = id;
    folderState = folderId ? "ready" : "missing";
    if (folderId){ lsSet("hadFolder", "1"); rememberFolder(); }
    clearTimeout(watchdog);
    if (folderId){ stage = "reading results"; footer(); await refresh(); startWatch(); }
    if (run !== bootRun) return;
    clearProblem(); render();
  } catch (err){ if (run !== bootRun) return; clearTimeout(watchdog); folderState = "error"; showProblem(err); }
}

(async function boot(){
  render();
  stage = "connecting"; footer();
  mcp = window.claude && window.claude.use ? await withTimeout(window.claude.use("mcp").catch(() => null), 12000, null) : null;
  if (!mcp){
    $("notice").innerHTML = HOST ? `<div class="note err"><p>${esc(APP_NAME)} couldn't start. Close it and open it again.</p></div>`
      : `<div class="note err"><p>Open this page on claude.ai to see your routines. It reads your Google Drive through your Claude connectors, which only work there.</p></div>`;
    problem = {code:"no_mcp"}; render(); return;
  }
  await driveGate();
  setInterval(render, 6e4);
})();

// --- desktop app: install button in the browser panel; icon, window size and Dock badge inside the app ---
function appBadge(n){ if (desk && desk.app) desk.app.dock.setBadge(n ? String(n) : "").catch(() => {}); }
function drawIcon(){
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#1b1e24"; g.beginPath(); g.roundRect(20, 20, 216, 216, 50); g.fill();
  g.lineWidth = 26; g.lineCap = "round";
  g.strokeStyle = "#2b2f37"; g.beginPath(); g.arc(128, 128, 64, 0, 2*Math.PI); g.stroke();
  g.strokeStyle = "#4fcf93"; g.beginPath(); g.arc(128, 128, 64, -Math.PI/2, Math.PI); g.stroke();
  g.fillStyle = "#4fcf93"; g.beginPath(); g.arc(128, 128, 16, 0, 2*Math.PI); g.fill();
  return c.toDataURL("image/png");
}
if (HOST){ document.title = APP_NAME; const nav = $("nav"); if (nav) nav.setAttribute("aria-label", APP_NAME); }
OS = (HOST && HOST.platform) || (/Windows/i.test(navigator.userAgent) ? "win32" : /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent) ? "linux" : "darwin");
(async function desktopSetup(){
  desk = window.claude && window.claude.use ? await window.claude.use("desktop").catch(() => null) : null;
  if (!desk) return;
  if (desk.os && desk.os.platform){ OS = await desk.os.platform().catch(() => OS) || OS; WINDOW_HIDDEN = hiddenMsg(); render(); }
  if (desk.os && desk.os.homedir) HOME = String(await desk.os.homedir().catch(() => "") || "").replace(/[\\/]+$/, "");
  if (desk.app || HOST){ // running as the installed app
    installState = "app";
    pollSoon();
    checkAccess();
    widenOnce();
    if (desk.app && !HOST) desk.app.dock.setIcon(drawIcon()).catch(() => {});
    render();
    return;
  }
  const state = await desk.install.state().catch(() => "unavailable");
  installState = state; render();
  if (state !== "available") return;
  const b = $("installbtn"); b.hidden = false;
  b.onclick = () => {
    desk.install.request().then(r => { if (r === "installed") b.hidden = true; }).catch(() => {});
  };
})();
if (HOST && typeof HOST.onOpenNeeds === "function") try { HOST.onOpenNeeds(openNeeds); } catch {} // an older app has none: the card is still there
