// --- application log ----------------------------------------------------------
// Read straight from this computer when full access is already on. The computer that has the log also keeps a compressed
// copy in the feed folder (in your Google Drive) so Workamigo on your other computers can show it; see "the log on other computers".
const APPLICATIONS_CSV = `~/${dataDir}/applications.csv`; // your application log: Apply adds a row for every job. Point it at your own CSV log if you keep one; "" turns this section off
const LOG_FILE = hostSet("applicationsCsv", APPLICATIONS_CSV); // what the page reads: the app's chosen file, or the line above
const NEEDS_COL = "needs_from_you"; // the log's column for "what the job needs from you"
const BUCKETS = [["interview","Interview","var(--violet)"], ["oa","Online assessment","var(--green)"], ["ready","Ready to submit","var(--amber)"], ["waiting","No response","var(--idle)"], ["rejected","Rejected","var(--bad)"]];
const ROLE_NAMES = {swe:"SWE", systems:"Systems", embedded:"Embedded", quant_dev:"Quant dev", ml:"ML"};
const LIST_SHOWN = 40;
let apps = null;          // {rows} | {error} | null (not read yet)
let appsReadAt = 0;
let page = "";            // what the menu shows when no routine is open: "manage" | "check" | "apps" | "resume" | "outreach"; "" until the app knows where to open
let landed = false;       // the app opens on the jobs, once: after that the person decides
let sel = null;           // {id: list, n}: the job whose details are open
let jobPaneHtml = "";     // those details, when they go in the column on the right
let statsView = null;     // null, or {filter: bucket key | null, all: bool, from: the routine it was opened from}
// A cell from a stranger's posting that starts like a spreadsheet formula (= + - @ tab or carriage return) is written
// with an apostrophe in front; reading takes exactly that apostrophe off again.
const csvRead = c => /^'[=+\-@\t\r]/.test(c) ? c.slice(1) : c;
function parseCsv(text){
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (quoted){ if (c === '"'){ if (text[i+1] === '"'){ cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ","){ row.push(cell); cell = ""; }
    else if (c === "\n"){ row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length){ row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.replace(/^﻿/, "").trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, csvRead(r[i] || "").trim()])));
}
function bucketOf(x){
  const st = String(x.status || "").toLowerCase();
  if (st.startsWith("skipped") || st.startsWith("needs") || st === "posting closed" || st.startsWith("withdrawn")) return null;
  if (st.startsWith("rejected")) return "rejected";
  if (/interview|offer/.test(st)) return "interview";
  if (/assessment/.test(st)) return "oa";
  if (st === "ready for review") return "ready";
  return (st === "submitted" || st === "received" || x.applied_date) ? "waiting" : null;
}
async function loadApps(force){
  if (!LOG_FILE || !canChat() || access !== "granted" || (!force && Date.now() - appsReadAt < 3e4)) return;
  appsReadAt = Date.now();
  let next;
  try {
    next = {rows: toAppRows(await desk.fs.readFile(fsPath(LOG_FILE), "utf8"))};
    logHere = true;
  } catch (e){ // a missing file is normal on a second computer (the copy from Drive is used) or before the first application
    const m = String(e && e.message || e);
    if (/ENOENT|no such file/i.test(m)){
      logHere = false;
      if (logCopy && logCopy.files){ useLogCopy(); return; }
      next = {missing:true}; readLogCopy();
    } else next = {error: m.slice(0, 200)};
  }
  apps = next; render();
  if (logHere) applyLogEdits(); // then saves the copy
}
const toAppRows = text => parseCsv(text).map(x => ({...x, bucket: bucketOf(x)})).filter(x => x.bucket && x.company);
function csvGrid(text){
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (quoted){ if (c === '"'){ if (text[i+1] === '"'){ cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ","){ row.push(cell); cell = ""; }
    else if (c === "\n"){ row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length){ row.push(cell); rows.push(row); }
  return rows.map(r => r.map(csvRead));
}
const csvCell = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
let logBusy = false, logNote = "";
// The same file with the rows that match(row) changed by change(row) (it returns the fields to set)
function editText(text, match, change){
  const bom = text.startsWith("﻿") ? "﻿" : "", eol = text.includes("\r\n") ? "\r\n" : "\n";
  const grid = csvGrid(bom ? text.slice(1) : text);
  if (!grid.length) return {changed: 0, text};
  const head = grid[0].map(h => h.trim());
  let changed = 0;
  for (let i = 1; i < grid.length; i++){
    const obj = Object.fromEntries(head.map((h, j) => [h, (grid[i][j] || "").trim()]));
    if (grid[i].length < 2 || !match(obj)) continue;
    for (const [k, v] of Object.entries(change(obj))){ const j = head.indexOf(k); if (j >= 0){ grid[i][j] = v; changed++; } }
  }
  return {changed, text: bom + grid.map(r => r.map(csvCell).join(",")).join(eol) + (text.endsWith("\n") ? eol : "")};
}
// spec: {file, match, change, done}. A dated backup is kept the first time each day. quiet: a change sent from another computer.
async function editLog(spec, quiet){
  const file = spec && spec.file && fsPath(spec.file);
  if (logBusy || !file || access !== "granted") return false;
  logBusy = true; if (!quiet) logNote = ""; render();
  let ok = false;
  try {
    const there = !spec.add || await desk.fs.exists(file);
    const text = there ? await desk.fs.readFile(file, "utf8") : "";   // read fresh: routines also write this file
    const out = applySpec(text, spec);
    if (!out.changed) throw new Error("that row wasn't found; the log may have changed. Refresh and try again");
    const backup = file.replace(/\.csv$/, `.backup-${dayKey(Date.now())}-feed.csv`);
    if (!there) await desk.fs.mkdir(file.replace(/[\\/][^\\/]*$/, ""), {recursive:true}); // the first application: the log starts here
    else if (!(await desk.fs.exists(backup))) await desk.fs.copyFile(file, backup);
    await desk.fs.writeFile(file, out.text, "utf8");
    ok = true; if (!quiet) logNote = spec.done || "Saved to your log.";
  } catch (e){ if (!quiet) logNote = "Not saved: " + String(e && e.message || e).replace(/^\w+: /, "").slice(0, 140); }
  logBusy = false;
  await loadApps(true); await loadOutreach(true); render();
  return ok;
}
const noteOf = x => { const n = (x[NEEDS_COL] || "").trim(); return n && n.toLowerCase() !== "none" ? n : ""; };
const LOG_HEAD = () => ["date", "company", "role", "location", "job_url", "application_url", "base_resume", "tailored_resume", "status", NEEDS_COL, "notes", "applied_date"].join(",");
function applySpec(text, spec){ // changes matching rows; spec.add is a new row, used when none match
  const out = text ? editText(text, spec.match, spec.change) : {changed: 0, text};
  if (out.changed || !spec.add) return out;
  const eol = text.includes("\r\n") ? "\r\n" : "\n", body = text || LOG_HEAD() + eol;
  const head = (csvGrid(body.replace(/^\uFEFF/, ""))[0] || []).map(h => h.trim());
  return {changed: 1, text: body.replace(/(\r?\n)*$/, eol) + head.map(h => csvCell(String(spec.add[h] == null ? "" : spec.add[h]))).join(",") + eol};
}
let HOME = ""; // this computer's home folder, for paths that start with ~
const fsPath = q => { const p = q.replace(/^~[\\/]\.workamigo(?=[\\/])/, () => "~/" + dataDir); return HOME && /^~[\\/]/.test(p) ? HOME + p.slice(1).replace(/[\\/]/g, isWin() ? "\\" : "/") : p; };
const addNote = (x, what, day) => [x.notes, `${what} (marked in ${APP_NAME} ${day})`].filter(Boolean).join(" | ");
// What each button changes in the log. The arguments are plain text (the day last) so another computer can send them.
const LOG_OPS = {
  add(json, day){ // a new application, from Apply on any computer; a row for the same job is updated instead
    const row = JSON.parse(json), same = x => x.company === row.company && !!row.job_url && x.job_url === row.job_url;
    return {file: LOG_FILE, add: row, match: same, done: `${row.company}: in your log.`,
      change: () => Object.fromEntries(["status", NEEDS_COL, "applied_date", "tailored_resume", "application_url"].filter(k => row[k]).map(k => [k, row[k]]))};
  },
  oa(company, kind, how, day){ // how: "done" | "missed"
    const what = kind === "interview" ? (how === "done" ? "Interview done" : "Interview missed") : (how === "done" ? "OA taken" : "OA missed");
    return {file: LOG_FILE, match: x => x.company === company && bucketOf(x) === kind && !!noteOf(x),
      change: x => ({[NEEDS_COL]: "None", notes: addNote(x, what, day)}), done: `${company}: ${what}.`};
  },
  form(company, url, how, day){ // how: "submitted" | "skipped"
    return {file: LOG_FILE, match: x => x.company === company && (x.job_url === url || x.application_url === url) && bucketOf(x) === "ready",
      change: x => how === "submitted"
        ? {status: "submitted", applied_date: x.applied_date || day, [NEEDS_COL]: "None", notes: addNote(x, "Submitted", day)}
        : {status: `skipped: chose not to submit (${APP_NAME})`, [NEEDS_COL]: "None", notes: addNote(x, "Skipped", day)},
      done: `${company}: ${how}.`};
  },
  note(company, day){
    return {file: LOG_FILE, match: x => x.company === company && bucketOf(x) === "waiting" && !!noteOf(x) && !/submit/i.test(noteOf(x)),
      change: x => ({[NEEDS_COL]: "None", notes: addNote(x, "Done", day)}), done: `${company}: done.`};
  },
  outreach(url, status, day){
    return {file: OUTREACH_CSV, match: x => (x.profile_url || "").replace(/\/+$/, "") === url.replace(/\/+$/, ""),
      change: () => status === "sent" ? {status: "sent", sent_date: day} : {status},
      done: status === "sent" ? "Marked sent. A follow-up is drafted after 7 days with no reply." : `Marked ${status}.`};
  }
};
const isLogOp = op => Object.prototype.hasOwnProperty.call(LOG_OPS, op);
function logOp(op, ...args){ // here when the log is on this computer; otherwise sent to the computer that has it
  args.push(dayKey(Date.now()));
  return logHere === false ? sendLogEdit(op, args) : editLog(LOG_OPS[op](...args));
}
const fixOA = (company, kind, how) => logOp("oa", company, kind, how);
const fixForm = (company, url, how) => logOp("form", company, url, how);
const fixNote = company => logOp("note", company);
function inviteSearch(company, kind){
  const words = kind === "interview" ? "interview" : "(hackerrank OR codesignal OR assessment OR test)";
  return "https://mail.google.com/mail/u/0/#search/" + encodeURIComponent(`"${company}" ${words} newer_than:60d`);
}
// dismissed items: hidden from Waiting on you only; the log is not touched. A new due date brings an item back.
function dismissed(){ try { const a = JSON.parse(lsGet("dismissed") || "[]"); return new Set(Array.isArray(a) ? a : []); } catch { return new Set(); } }
let lastDismissed = null, undoTimer = null;
function dismiss(id){
  const d = dismissed(); d.add(id); lsSet("dismissed", JSON.stringify([...d].slice(-200)));
  lastDismissed = id; clearTimeout(undoTimer); undoTimer = setTimeout(() => { lastDismissed = null; render(); }, 6000); render();
}
function undismiss(id){ const d = dismissed(); if (id) d.delete(id); else d.clear(); lsSet("dismissed", d.size ? JSON.stringify([...d]) : null); lastDismissed = null; render(); }
const OUTREACH_CSV = LOG_FILE ? LOG_FILE.replace(/[^/\\]*$/, "outreach.csv") : "";
const OUTREACH_MD = LOG_FILE ? LOG_FILE.replace(/[^/\\]*$/, "outreach_messages.md") : "";
const OUTREACH_PHOTOS = LOG_FILE ? LOG_FILE.replace(/[^/\\]*$/, "outreach_photos") : "";
let outreach = null, outreachReadAt = 0, photos = {};
const vanityOf = u => (/linkedin\.com\/in\/([A-Za-z0-9_%-]+)/.exec(String(u || "")) || [])[1] || "";
const stillNeeded = x => /drafted/.test(x.status) && !dismissed().has("out|" + x.profile_url);
async function loadPhotos(rows){ // a photo is kept only while that person still has a message waiting; then the file is deleted
  if (!OUTREACH_PHOTOS || !(await desk.fs.exists(OUTREACH_PHOTOS))) return;
  const need = new Set(rows.filter(stillNeeded).map(x => vanityOf(x.profile_url)).filter(Boolean)), next = {};
  for (const ent of await desk.fs.readdir(OUTREACH_PHOTOS)){
    const name = typeof ent === "string" ? ent : ent.name, id = String(name).replace(/\.jpe?g$/i, "");
    if (!/\.jpe?g$/i.test(name)) continue;
    const path = OUTREACH_PHOTOS + "/" + name;
    if (!need.has(id)){ try { await desk.fs.rm(path); } catch {} continue; }
    try { next[id] = photos[id] || "data:image/jpeg;base64," + await desk.fs.readFile(path, "base64"); } catch {}
  }
  photos = next;
}
function parseOutreachMd(text){ // "### Company — Role" sections with "- Profile:", "- Why this person:", then fenced note and message blocks
  const out = {};
  for (const part of String(text || "").split(/\n(?=### )/)){
    const url = (/^- Profile:\s*(\S+)/m.exec(part) || [])[1];
    if (!url) continue;
    const block = label => { const m = new RegExp("^" + label + "[^\\n]*:\\s*\\n+```[^\\n]*\\n([\\s\\S]*?)\\n```", "m").exec(part); return m ? m[1].trim() : ""; };
    out[url.replace(/\/+$/, "")] = {note: block("Connection note"), message: block("Direct message"), why: ((/^- Why this person:\s*(.+)$/m.exec(part) || [])[1] || "").trim()};
  }
  return out;
}
const toOutreachRows = (csv, md) => { const msgs = md ? parseOutreachMd(md) : {};
  return parseCsv(csv).filter(x => x.company && x.contact_name).map(x => ({...x, ...(msgs[String(x.profile_url || "").replace(/\/+$/, "")] || {})})); };
async function loadOutreach(force){
  if (!OUTREACH_CSV || !canChat() || access !== "granted" || logHere === false || (!force && Date.now() - outreachReadAt < 3e4)) return;
  outreachReadAt = Date.now();
  try {
    if (!(await desk.fs.exists(fsPath(OUTREACH_CSV)))){ outreach = {rows: []}; render(); return; }
    const md = (await desk.fs.exists(fsPath(OUTREACH_MD))) ? await desk.fs.readFile(fsPath(OUTREACH_MD), "utf8") : "";
    outreach = {rows: toOutreachRows(await desk.fs.readFile(fsPath(OUTREACH_CSV), "utf8"), md)};
    try { await loadPhotos(outreach.rows); } catch {}
  } catch (e){ outreach = {error: String(e && e.message || e).slice(0, 120)}; }
  render();
}
// --- the log on other computers ----------------------------------------------------
// The log lives on one computer. Workamigo there keeps a compressed copy of it (and the outreach files) in the feed folder
// as logcopy__<time>__<fingerprint>.json, newest only. Workamigo on your other computers shows that copy. Their buttons
// that change the log save the change as logedit__<time>.json; the computer with the log makes it and trashes the file.
let logHere = null;      // true: the log is on this computer; false: it isn't, so the copy is used; null: not known yet
let logCopy = null;      // {id, savedAt, files:{log, outreach, messages}}: the copy read from Drive
let logCopyFiles = [], logEditFiles = [], logListed = false; // from the feed folder's list: copies newest first, changes oldest first
let copyBusy = false, copySentAt = 0, copyTimer = null, copyReading = null, applyingEdits = false;
async function sha256(text){ const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function gzipB64(text){
  const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function gunzipB64(b64){
  const bin = atob(String(b64 || "")), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
const driveText = res => { const p = res && res.payload; return p && typeof p === "object" ? p.fileContent : p; };
// On the computer with the log: a new copy when the files changed, at most once a minute unless changes sent from other
// computers were just made. The copy names those changes (applied), so the other computers know it has them.
async function saveLogCopy(now){
  if (logHere !== true || !folderId || !mcp || !logListed || copyBusy || applyingEdits || access !== "granted") return;
  const wait = copySentAt + 6e4 - Date.now();
  if (wait > 0 && !now){ clearTimeout(copyTimer); copyTimer = setTimeout(saveLogCopy, wait + 500); return; }
  copyBusy = true;
  try {
    const files = {};
    for (const [k, path] of [["log", LOG_FILE], ["outreach", OUTREACH_CSV], ["messages", OUTREACH_MD]])
      if (path && await desk.fs.exists(fsPath(path))) files[k] = await desk.fs.readFile(fsPath(path), "utf8");
    const body = JSON.stringify({files, applied: [...doneEdits()]}), h = (await sha256(body)).slice(0, 16);
    if (logCopyFiles.some(f => String(f.title).endsWith(`__${h}.json`))) return; // that copy is there already
    const at = new Date().toISOString(), title = `logcopy__${at.replace(/[:.]/g, "-")}__${h}.json`;
    const res = await mcp.callTool(DRIVE, "create_file", {title, parentId:folderId, contentMimeType:"application/json", disableConversionToGoogleType:true,
      textContent:JSON.stringify({kind:"Workamigo log copy", about:"A compressed copy of your application log for Workamigo on your other computers.", saved_at:at, sha:h, gz:await gzipB64(body)})});
    const id = res && res.payload && res.payload.id;
    copySentAt = Date.now();
    if (id){
      for (const o of logCopyFiles) mcp.callTool(DRIVE, "trash_file", {fileId:o.id}).catch(() => {});
      logCopyFiles = [{id, title, createdTime:at}];
    }
  } catch {} // Drive didn't answer: the next read of the log tries again
  finally { copyBusy = false; }
}
async function readLogCopy(){ // on a computer without the log: the newest copy, read once
  const f = logCopyFiles[0];
  if (logHere !== false || !f || !mcp || copyReading === f.id || (logCopy && logCopy.id === f.id)) return;
  copyReading = f.id;
  try {
    const doc = parseJsonText(driveText(await mcp.callTool(DRIVE, "read_file_content", {fileId:f.id}, {cache:{staleTime:6048e5, gcTime:6048e5}})));
    const body = await gunzipB64(doc && doc.gz);
    if ((await sha256(body)).slice(0, 16) !== doc.sha) throw new Error("the copy is damaged");
    const got = JSON.parse(body);
    logCopy = {id:f.id, savedAt:String(doc.saved_at || f.createdTime), files:got.files || {}, applied:new Set(Array.isArray(got.applied) ? got.applied : [])};
    useLogCopy();
  } catch {} // unreadable: the note about the missing log stays until a newer copy comes
  copyReading = null;
}
function pendingEdits(){ try { const a = JSON.parse(lsGet("logedits") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
function useLogCopy(){ // the copy, plus this computer's changes the other computer hasn't saved into it yet
  const all = pendingEdits(), pend = all.filter(e => !logCopy.applied.has(e.id) && Date.now() - Date.parse(e.at) < 30 * 864e5); // a month: given up on
  if (pend.length !== all.length) lsSet("logedits", pend.length ? JSON.stringify(pend) : null);
  const f = {...logCopy.files}, keyOfPath = p => p === LOG_FILE ? "log" : p === OUTREACH_CSV ? "outreach" : "";
  for (const e of pend){
    if (!isLogOp(e.op) || !Array.isArray(e.args)) continue;
    const spec = LOG_OPS[e.op](...e.args), k = keyOfPath(spec.file);
    if (k && (f[k] || spec.add)) f[k] = applySpec(f[k] || "", spec).text;
  }
  apps = f.log ? {rows: toAppRows(f.log), copy: logCopy.savedAt} : {missing:true};
  outreach = {rows: f.outreach ? toOutreachRows(f.outreach, f.messages) : []};
  render();
}
async function sendLogEdit(op, args){ // from a computer without the log: saved in the feed folder for the one that has it
  const spec = isLogOp(op) ? LOG_OPS[op](...args) : null;
  if (logBusy || !folderId || !mcp) return false;
  logBusy = true; if (spec) logNote = ""; render();
  let ok = false;
  try {
    const at = new Date().toISOString();
    const res = await mcp.callTool(DRIVE, "create_file", {title:`logedit__${at.replace(/[:.]/g, "-")}.json`, parentId:folderId, contentMimeType:"application/json", disableConversionToGoogleType:true,
      textContent:JSON.stringify({kind:"Workamigo log change", op, args, at})});
    const id = res && res.payload && res.payload.id;
    if (!id) throw new Error("Google Drive didn't save it");
    lsSet("logedits", JSON.stringify(pendingEdits().concat({id, op, args, at}).slice(-100)));
    ok = true; if (spec) logNote = `${spec.done} Your log gets it the next time ${APP_NAME} is open on the computer that has it.`;
  } catch (e){ if (spec) logNote = "Not saved: " + String(e && e.message || e).replace(/^\w+: /, "").slice(0, 140); }
  logBusy = false;
  if (logCopy && logCopy.files) useLogCopy(); else render();
  return ok;
}
function doneEdits(){ try { return new Set(JSON.parse(lsGet("logeditsdone") || "[]")); } catch { return new Set(); } }
async function applyLogEdits(){ // on the computer with the log: make the changes sent from other computers, oldest first
  if (logHere !== true || applyingEdits || logBusy || !mcp || access !== "granted") return;
  if (!logEditFiles.length) return saveLogCopy();
  applyingEdits = true;
  let made = 0;
  try {
    for (const f of logEditFiles.slice()){
      const done = doneEdits();
      if (!done.has(f.id)){
        const e = parseJsonText(driveText(await mcp.callTool(DRIVE, "read_file_content", {fileId:f.id}, {cache:false})));
        if (logBusy) break; // a button here is saving: the rest wait for the next check
        if (e && Array.isArray(e.args)){
          if (e.op === "dislike" && dislikesPath()) await addDislikes(String(e.args[0] || "")).catch(() => {});
          else if (isLogOp(e.op)) await editLog(LOG_OPS[e.op](...e.args.map(String)), true);
        }
        done.add(f.id); lsSet("logeditsdone", JSON.stringify([...done].slice(-200))); made++;
      }
      await mcp.callTool(DRIVE, "trash_file", {fileId:f.id}).catch(() => {});
      logEditFiles = logEditFiles.filter(x => x.id !== f.id);
    }
  } catch {} // Drive didn't answer: the rest wait for the next check
  applyingEdits = false;
  saveLogCopy(made > 0); // right away when changes from other computers were just made
}
function onLogFiles(list){ // every time the feed folder is listed
  if (!LOG_FILE) return;
  const t = f => String(f.title || ""), at = f => Date.parse(f.createdTime) || 0;
  logCopyFiles = list.filter(f => t(f).startsWith("logcopy__")).sort((a, b) => at(b) - at(a));
  logEditFiles = list.filter(f => t(f).startsWith("logedit__")).sort((a, b) => at(a) - at(b));
  logListed = true;
  if (logHere === true) applyLogEdits(); // then saves the copy
  if (logHere === false){ if (logCopy && logCopy.files && logCopyFiles[0] && logCopyFiles[0].id === logCopy.id) useLogCopy(); else readLogCopy(); }
}
const unsure = x => /not confirmed|could not be opened|none found/i.test((x.common_ground || "") + " " + (x.notes || ""));
function markOutreach(url, status){
  return logOp("outreach", url, status).then(ok => { outreachNote = logNote; logNote = ""; render(); return ok; });
}
const outreachRows = () => OUTREACH_CSV && canChat() && outreach && !outreach.error ? outreach.rows : [];
const outreachSums = () => { const n = k => outreachRows().filter(x => x.status === k).length; return `${n("sent")} sent · ${n("replied")} replied`; };
function outreachHtml(){ // the Outreach tab of someone with an outreach list and no routine for it
  return `<div class="pagehead"><div class="txt"><h1 class="title">Outreach</h1><p>${outreachSums()}</p></div></div>${outreachPeopleHtml()}`;
}
function personCard(x){
    const url = safeUrl(x.profile_url), first = String(x.contact_name).split(" ")[0];
    const common = String(x.common_ground || "").replace(/^(LIKELY, NOT CONFIRMED|none found — work-based)\s*[-—.:]*\s*/i, "");
    const follow = x.status === "follow_up_drafted", vid = vanityOf(x.profile_url);
    const send = vid && x.message ? `https://www.linkedin.com/messaging/compose/?recipient=${encodeURIComponent(vid)}&body=${encodeURIComponent(inmailText(x.message))}` : "";
    const pic = photos[vid];
    return `<div class="person">
      <div class="ptop">${pic ? `<span class="avatar photo" aria-hidden="true" style="background-image:url('${pic}')"></span>` : `<span class="avatar" aria-hidden="true">${esc(String(x.contact_name).split(" ").map(w => w[0]).slice(0,2).join(""))}</span>`}
        <div class="pwho"><b>${esc(x.contact_name)}</b><small>${esc(x.contact_title || "")}${x.contact_title ? " · " : ""}${esc(x.company)}</small></div>
        ${logoHtml(x.company)}<button type="button" class="wx dim" data-act="dismiss" data-key="${esc("out|" + x.profile_url)}" aria-label="Dismiss ${esc(x.contact_name)}">✕</button></div>
      <p class="prole">For: ${esc(x.role || "")}${follow ? ` · <b>follow-up ready</b>` : ""}</p>
      ${x.why ? `<p class="pline"><em>Why ${esc(first)}:</em> ${esc(x.why)}</p>` : ""}
      ${common ? `<p class="pline"><em>In common:</em> ${unsure(x) ? `<span class="check">Check first</span> ` : ""}${esc(common.slice(0, 220))}${common.length > 220 ? "…" : ""}</p>` : ""}
      <div class="pacts">
        ${send ? `<a class="pbtn main" href="${esc(send)}" target="_blank" rel="noopener">Send message</a>` : ""}
        ${url && x.note ? `<a class="pbtn${send ? "" : " main"}" href="${esc(url)}" target="_blank" rel="noopener" data-outcopy="${esc(x.note)}">Copy note &amp; connect</a>` : url && !send ? `<a class="pbtn main" href="${esc(url)}" target="_blank" rel="noopener">Open profile</a>` : ""}
        ${url ? `<button type="button" class="pbtn" data-act="outsent" data-key="${esc(x.profile_url)}" ${logBusy ? "disabled" : ""}>Mark sent</button>` : ""}
      </div>
      ${send ? `<p class="phint">Opens LinkedIn with the message typed in. You press Send. Uses 1 InMail credit if you're not connected.</p>` : ""}
    </div>`;
}
// drafts are written for after a connection; a direct message goes before one, so drop the thank-you
const inmailText = m => String(m || "").replace(/^(Hi [^,\n]+,)\s*thanks for connecting\.\s*/i, "$1 ");
const isOutreachRoutine = r => !!r && /outreach/i.test((r.name || "") + " " + (r.key || ""));
function outreachPeopleHtml(){ // the people to write to, on the Outreach tab
  if (!OUTREACH_CSV) return "";
  if (!outreach) return canChat() && access === "granted" ? `<p class="sm">Loading the people…</p>` : `<p class="sm">Turn on full access (${WHERE_PERMS()}) to see the people here.</p>${canChat() ? PERMS_BTN : ""}`;
  if (outreach.error) return `<p class="sm">Couldn't read the outreach list: ${esc(outreach.error)}</p>`;
  const todo = outreach.rows.filter(stillNeeded);
  return todo.length ? `<div class="people">${todo.map(personCard).join("")}</div>${outreachNote ? `<p class="sm">${esc(outreachNote)}</p>` : ""}` : `<div class="note"><p>No messages waiting. New ones arrive after Monday's run.</p></div>`;
}
let outreachNote = "";
document.addEventListener("click", ev => { // copy first, then the link opens the profile in the browser
  const a = ev.target.closest && ev.target.closest("a[data-outcopy]");
  if (!a) return;
  try { navigator.clipboard.writeText(a.dataset.outcopy).catch(() => {}); } catch {}
  outreachNote = "Note copied. Paste it into LinkedIn's “Add a note” box when you connect.";
  setTimeout(render, 0);
}, true);
// any section can be folded away; the choice is kept on this computer
const FOLDS = ["up","companies","waiting","streak"];
const isFolded = name => lsGet("fold:" + name) === "1";
const foldBtn = (name, what) => `<button type="button" class="foldbtn" data-act="fold" data-key="${name}" aria-expanded="${!isFolded(name)}" aria-label="${isFolded(name) ? "Show" : "Hide"} ${what}">${isFolded(name) ? "Show" : "Hide"}</button>`;
function applyFolds(){
  const m = document.querySelector("main");
  for (const n of FOLDS) m.classList.toggle("fold-" + n, isFolded(n));
  setHtml($("uphead"), `<p class="label">Coming up</p>${foldBtn("up", "coming up")}`);
}
const countOf = (rows, key) => rows.filter(x => x.bucket === key).length;
function renderApps(){
  const box = $("apps"), show = !!LOG_FILE && canChat() && !!apps;
  box.hidden = !show;
  if (!show){ setHtml(box, ""); return; }
  if (apps.missing && logListed && !logCopyFiles.length){ setHtml(box, `<p class="label">Applications</p><div class="note"><p>No applications yet. Each job you apply to from a shortlist shows up here.</p></div>`); return; }
  if (apps.missing){ setHtml(box, `<p class="label">Applications</p><div class="note"><p><b>Your application log isn't on this computer.</b> Open ${APP_NAME} once on the computer that has it (at ${esc(LOG_FILE)}). It saves a copy to your Google Drive, and your applications show up here too.</p></div>`); return; }
  if (apps.error){ setHtml(box, `<p class="label">Applications</p><div class="note"><p>Couldn't read your application log (${esc(apps.error)}).</p></div>`); return; }
  const sent = apps.rows.filter(x => x.bucket !== "ready"), total = sent.length;
  const waiting = countOf(sent, "waiting"), rejected = countOf(sent, "rejected"), positive = sent.filter(x => x.bucket === "interview" || x.bucket === "oa");
  const oa = countOf(sent, "oa"), interviews = countOf(sent, "interview");
  const pct = n => total ? (n / total * 100).toFixed(1) : 0;
  const roles = {};
  for (const x of sent){ const k = x.role_type || "other"; (roles[k] ||= []).push(x); }
  const list = Object.entries(roles).sort((a,b) => b[1].length - a[1].length);
  const most = list.length ? list[0][1].length : 1;
  const byCompany = {}; positive.forEach(x => byCompany[x.company] = (byCompany[x.company] || 0) + 1);
  const top = Math.max(0, ...Object.values(byCompany));
  const caution = positive.length < 15 ? `Too early to rank: only ${positive.length} positive repl${positive.length === 1 ? "y" : "ies"} so far${top > 1 && top * 2 >= positive.length ? `, ${top === positive.length ? "all" : top} of them from one company` : ""}.` : "";
  setHtml(box, `<div class="sechead"><p class="label">Applications</p></div>
    ${apps.copy ? `<p class="sm">From your other computer's log, as of ${esc(fmtTime(apps.copy))}${dayKey(Date.parse(apps.copy)) === dayKey(Date.now()) ? "" : " on " + esc(new Date(apps.copy).toLocaleDateString([], {month:"short", day:"numeric"}))}.</p>` : ""}
    <div class="overview">
      <p><b>${total}</b> sent</p>
      <div class="bar" aria-hidden="true"><span style="width:${pct(waiting)}%;background:var(--idle)"></span><span style="width:${pct(rejected)}%;background:var(--bad)"></span><span style="width:${pct(oa)}%;background:var(--green)"></span><span style="width:${pct(interviews)}%;background:var(--violet)"></span></div>
      <p class="sm">${waiting} no response · ${rejected} rejected · ${oa} OA · ${interviews} interview${interviews === 1 ? "" : "s"}</p>
    </div>
    <div class="group">${BUCKETS.map(([key, name, color]) => `<button type="button" class="row stat" data-act="stats" data-key="${key}"><i class="swatch" style="background:${color}"></i><span class="txt">${name}</span><span class="count">${countOf(apps.rows, key)}</span><em class="chev" aria-hidden="true">›</em></button>`).join("")}</div>
    ${list.length ? `<p class="label">By role type</p>
    <div class="roles">${list.map(([k, xs]) => {
      const o = countOf(xs, "oa"), iv = countOf(xs, "interview"), r = countOf(xs, "rejected");
      return `<div><div class="rl"><span>${esc(ROLE_NAMES[k] || k)}, ${xs.length}</span><span>${o || iv || r ? [iv ? `${iv} interview${iv === 1 ? "" : "s"}` : "", o ? `${o} OA` : "", r ? `${r} rejected` : ""].filter(Boolean).join(" · ") : "no replies"}</span></div><i style="width:${Math.max(3, xs.length / most * 100).toFixed(0)}%"></i></div>`;
    }).join("")}</div>` : ""}
    ${caution ? `<p class="sm caution">${esc(caution)}</p>` : ""}`);
}
function statsHtml(){ // the companies behind one line of the Applications list
  const only = statsView.company;
  const bucket = only ? [null, only] : BUCKETS.find(b => b[0] === statsView.filter) || BUCKETS[0], f = bucket[0];
  const items = apps.rows.filter(x => only ? x.company === only : x.bucket === f).sort((a,b) => String(b.applied_date || b.date).localeCompare(String(a.applied_date || a.date)));
  const shown = statsView.all ? items : items.slice(0, LIST_SHOWN);
  return `<div class="nav"><button type="button" class="textbtn back" data-act="back">‹ Back</button><button type="button" class="textbtn" data-act="refresh">${refreshing ? "Refreshing…" : "Refresh"}</button></div>
    <h2 class="title">${esc(bucket[1])}</h2>
    <p class="label">${items.length} application${items.length === 1 ? "" : "s"}</p>
    <div class="group">${shown.map(x => {
      const url = safeUrl(x.job_url) || safeUrl(x.application_url);
      const note = (x.bucket === "interview" || x.bucket === "oa" || x.bucket === "ready") && x[NEEDS_COL] && x[NEEDS_COL].toLowerCase() !== "none" ? x[NEEDS_COL] : "";
      const state = (BUCKETS.find(b => b[0] === x.bucket) || [])[1];
      const body = `<span class="txt"><span class="pt">${esc(only ? x.role || x.company : x.company)}</span><span class="pm">${esc([only ? state : x.role, x.applied_date || x.date].filter(Boolean).join(" · "))}</span>${note ? `<span class="pf" title="${esc(note)}">${esc(note)}</span>` : ""}</span>`;
      const formUrl = safeUrl(x.application_url) || url;
      const fix = !only && f === "ready" && formUrl ? `<div class="wacts dark"><a class="fixbtn" href="${esc(formUrl)}" target="_blank" rel="noopener">Open form</a><button type="button" class="fixbtn" data-act="fixform" data-key="${esc(x.company)}" data-url="${esc(x.job_url || x.application_url)}" data-how="submitted" ${logBusy ? "disabled" : ""}>Submitted ✓</button><button type="button" class="fixbtn" data-act="fixform" data-key="${esc(x.company)}" data-url="${esc(x.job_url || x.application_url)}" data-how="skipped" ${logBusy ? "disabled" : ""}>Skip</button></div>` : "";
      return `<div class="job${fix ? " withfix" : ""}">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${body}<em class="chev" aria-hidden="true">›</em></a>` : `<div>${body}</div>`}${fix}</div>`;
    }).join("") || `<p class="sm" style="padding:12px 0">None yet.</p>`}
    ${f === "ready" && logNote ? `<p class="sm">${esc(logNote)}</p>` : ""}${shown.length < items.length ? `<button type="button" class="showall" data-act="statsall">Show all ${items.length}</button>` : ""}</div>`;
}

