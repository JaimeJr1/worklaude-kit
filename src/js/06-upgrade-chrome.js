const UPGRADE_ID = "sites-named";
let upgrading = false;
const upgTried = new Set(); // tried since the app opened: Drive refreshes every few minutes and must not retry each time
async function upgradeShortlists(){
  if (upgrading || ccHere !== "ok" || access !== "granted" || !canChat()) return;
  const todo = routines.filter(r => r.feedBlock && (r.action === "fill" || r.action === "cover_letters" || /shortlist/.test(r.key)) && /\/routines\/trig_[A-Za-z0-9]+$/.test(r.url || "") && lsGet("upg:" + r.key) !== UPGRADE_ID && !upgTried.has(r.key));
  const fresh = STARTER_PROMPTS["job-shortlist"], a = fresh.indexOf("3. FIRST, before any web search"), b = fresh.indexOf("6. Reply with a numbered list");
  if (!todo.length || a < 0 || b < a) return;
  const today = fresh.slice(a, b), better = c => { // the same text with today's name, address and steps; "" when there's nothing to change or it isn't one of ours
    const n = inToday(c), old = stepsBefore(n);
    return old ? n.replace(old, () => today) : n !== c && n.includes(today) ? n : "";
  };
  upgrading = true;
  try {
    const bin = await findClaude();
    for (const r of todo){
      const id = r.url.split("/").pop();
      upgTried.add(r.key);
      try {
        const g = await remoteTrigger(bin, {action:"get", trigger_id:id}), t = g && (g.trigger || g);
        const cfg = t && t.job_config ? JSON.parse(JSON.stringify(t.job_config)) : null;
        const ev = cfg && cfg.ccr && (cfg.ccr.events || []).find(e => e && e.data && e.data.message && typeof e.data.message.content === "string" && better(e.data.message.content));
        if (ev){
          ev.data.message.content = better(ev.data.message.content);
          await remoteTrigger(bin, {action:"update", trigger_id:id, body:{job_config:cfg}});
          lsSet("upgnote", "1");
        }
        lsSet("upg:" + r.key, UPGRADE_ID); // checked: upgraded now, or not one of ours
      } catch (err){ if (/HTTP 404/.test(String(err && err.message))) lsSet("upg:" + r.key, UPGRADE_ID); } // deleted: nothing to do; else tried again the next time the app opens
    }
  } catch {}
  upgrading = false;
  render();
}
// Applying. A shortlist's Apply runs on the computer where it was pressed: this computer's Claude Code tailors your resume,
// then drives this computer's Chrome through Claude's Chrome extension to fill each form and submit it. Forms where
// Claude wrote answers of its own (or a cover letter) wait for you to check them and press Submit. It uses your saved
// answers and profile.md from your Drive folder and the CV picked on this computer. Nothing goes to another computer;
// each person's account, Drive and computer are their own.
const CLAUDE_EXT = "fcoeoabgfenejglbffodgkkbkcdhcgfn"; // "Claude" in the Chrome Web Store
const CLAUDE_EXT_URL = "https://chromewebstore.google.com/detail/" + CLAUDE_EXT, CHROME_URL = "https://www.google.com/chrome/";
// Shortlists made by setup ("fill"; "cover_letters" from older setups) apply here, and so does any routine with OPEN_CHROME_ON_PICKS.
const fillsHere = r => !!r && (isShortlist(r) || PICKS_OPEN); // every job shortlist, whatever version of setup made it
let chromeHere = null; // null (not checked) | "ok" | {err:"nochrome"|"noext"|"nocv"|"nolink"} | {err:"resume", made}
let chromeChecking = false; // a check is running; the note keeps showing the last result meanwhile, so a picker in it stays put
async function hasChrome(){
  if (HOST) return !!(await HOST.has("chrome"));
  if (isWin()) return (await desk.childProcess.exec(WIN_HAS_CHROME, {timeout: 10000})).code === 0;
  if (OS === "darwin") return (await desk.fs.exists("/Applications/Google Chrome.app")) || desk.fs.exists("~/Applications/Google Chrome.app");
  return true; // Linux: not checked
}
async function hasClaudeExt(){ // in any Chrome profile on this computer
  if (HOST) return !!(await HOST.hasClaudeExt());
  const home = await desk.os.homedir(), sep = isWin() ? "\\" : "/";
  const data = isWin() ? home + "\\AppData\\Local\\Google\\Chrome\\User Data" : OS === "darwin" ? home + "/Library/Application Support/Google/Chrome" : home + "/.config/google-chrome";
  const profiles = (await desk.fs.readdir(data).catch(() => [])).filter(e => e.isDirectory && /^(Default|Profile \d+)$/.test(e.name));
  for (const pr of profiles) if (await desk.fs.exists([data, pr.name, "Extensions", CLAUDE_EXT].join(sep))) return true;
  return false;
}
// This computer's own folder for applying (.workamigo in your home folder; one made under the app's first name is used as it is): the CV forms get, and each run's instructions.
let dirPrivate = false, dirFound = !!HOST, dataDir = hostSet("folder", ".workamigo"); // the app says which folder it is
async function findDir(){ // asked once full access is on, before anything in the folder is read
  if (dirFound || !canChat()) return dataDir;
  const old = "." + OLD_NAME.toLowerCase();
  try { if (!(await desk.fs.exists("~/.workamigo")) && await desk.fs.exists("~/" + old)) dataDir = old; dirFound = true; } catch {}
  return dataDir;
}
async function workDir(){
  const sep = isWin() ? "\\" : "/", dir = String(await desk.os.homedir()).replace(/[\\/]+$/, "") + sep + await findDir();
  await desk.fs.mkdir(dir, {recursive:true});
  if (!HOST && !dirPrivate && !isWin()){ dirPrivate = true; desk.childProcess.exec("chmod 700 ~/" + dataDir, {timeout: 10000}).catch(() => {}); } // only this person's account may look inside (the app does it itself)
  return {dir, sep};
}
const cvName = () => String(lsGet("cvHere") || ""); // this computer's CV (the app keeps separate storage on each computer)
async function cvHere(){
  const n = cvName(); if (!n) return null;
  const {dir, sep} = await workDir(), path = dir + sep + n;
  return (await desk.fs.exists(path)) ? {name:n, path} : null;
}
async function saveCvHere(file){
  const {dir, sep} = await workDir();
  const n = (String(file && file.name || "").replace(/[^\w .()-]+/g, "_").replace(/^[.\s]+/, "").slice(-80)) || "CV.pdf";
  await desk.fs.writeFile(dir + sep + n, new Uint8Array(await file.arrayBuffer()));
  const old = cvName(); if (old && old !== n) await desk.fs.rm(dir + sep + old).catch(() => {});
  lsSet("cvHere", n); lsSet("cvSha", await shaOf(await file.arrayBuffer()));
  if (!makerOn) resumeMaking = null; // a copy is being made for the CV before this one: it is dealt with when it ends
}
const shaOf = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
async function cvSha(cv){ // which CV this is, so a resume copy made from it on another computer is used here too
  let h = lsGet("cvSha");
  if (!h && cv){ h = await shaOf(Uint8Array.from(atob(await desk.fs.readFile(cv.path, "base64")), c => c.charCodeAt(0))); lsSet("cvSha", h); }
  return h || "";
}
// Chrome turns a page into a PDF (resumes, cover letters) with no extra software. It uses its own profile in .workamigo,
// so the Chrome you have open isn't touched.
async function chromeBin(){
  if (HOST) return (await HOST.has("chrome")) ? "chrome" : "";
  if (isWin()){
    for (const hive of ["HKCU", "HKLM"]){
      const r = await desk.childProcess.exec(`reg query "${hive}\\${CHROME_KEY}" /ve`, {timeout: 10000}).catch(() => null);
      const m = r && r.code === 0 && /REG_SZ\s+(.+?\.exe)/i.exec(String(r.stdout || ""));
      if (m) return m[1].trim().replace(/^"|"$/g, "");
    }
    return "";
  }
  if (OS === "darwin"){
    for (const p of ["/Applications", String(await desk.os.homedir()).replace(/\/+$/, "") + "/Applications"])
      if (await desk.fs.exists(p + "/Google Chrome.app")) return p + "/Google Chrome.app/Contents/MacOS/Google Chrome";
    return "";
  }
  return "google-chrome";
}
// What Chrome prints was written by Claude after reading a stranger's job ad, so it is printed as paper only: the first lines
// switch off scripts, frames, pictures from elsewhere and every address, whatever the rest says. (app/lib/rules.mjs has the same.)
const PRINT_HEAD = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">\n`;
const printSafe = html => PRINT_HEAD + String(html).replace(/^\uFEFF/, "").replace(/http-equiv/gi, "data-off").replace(/<link/gi, "<x-link");
async function toPdf(html, pdf){
  const bin = await chromeBin(); if (!bin) throw new Error("Chrome isn't installed");
  const {dir, sep} = await workDir(), copy = `${dir}${sep}print-${Math.random().toString(36).slice(2, 10)}.html`, path = copy.replace(/\\/g, "/");
  await desk.fs.rm(pdf, {force:true}).catch(() => {});
  await desk.fs.writeFile(copy, printSafe(await desk.fs.readFile(html, "utf8")), "utf8");
  await runClaude(bin, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${dir}${sep}chrome-pdf`,
    "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, "file://" + (path.startsWith("/") ? "" : "/") + encodeURI(path)], null, 6e4).catch(() => null);
  await desk.fs.rm(copy, {force:true}).catch(() => {});
  if (!(await desk.fs.exists(pdf))) throw new Error("Chrome didn't make the PDF");
}
async function pdfPages(pdf){ // Chrome's PDFs say how many pages they have in plain text
  const t = atob(await desk.fs.readFile(pdf, "base64"));
  return Math.max(1, ...[...t.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map(m => Number(m[1] || m[2])));
}
// The copy of a CV has to have as many pages as the CV. One that runs over is made a little smaller, all of it alike, until it fits.
async function fitPages(html, limit, base, floor = .8){ // writes base.html and base.pdf; {html, pages}, or null when it still doesn't fit
  const bare = html.replace(/<style data-fit="[\d.]+">[^<]*<\/style>/g, ""), from = Number((/<style data-fit="([\d.]+)"/.exec(html) || [])[1]) || 1;
  for (let x = from; x > floor - .001; x = Math.round(x*100 - 3)/100){
    const css = `<style data-fit="${x}">body{zoom:${x};width:calc(8.5in / ${x})!important;min-height:0!important}</style>`, h = x === 1 ? bare : /<\/head>/i.test(bare) ? bare.replace(/<\/head>/i, () => css + "</head>") : css + bare;
    await desk.fs.writeFile(base + ".html", h, "utf8"); await toPdf(base + ".html", base + ".pdf");
    const pages = await pdfPages(base + ".pdf"); if (pages <= limit) return {html: h, pages};
  }
  return null;
}
async function cvPages(path){ // 0: this PDF doesn't say it in plain text
  return /\/Type\s*\/Pages\b[^>]*?\/Count\s+\d|\/Count\s+\d+[^>]*?\/Type\s*\/Pages\b/.test(atob(await desk.fs.readFile(path, "base64"))) ? pdfPages(path) : 0;
}
async function fitCopy(cv){ // base-resume.html and .pdf, as many pages as the CV they were made from
  const {dir, sep} = await workDir(), base = dir + sep + "base-resume", tmp = dir + sep + "resume-draft", html = String(await desk.fs.readFile(base + ".html", "utf8")), pages = await pdfPages(base + ".pdf"), want = await cvPages(cv.path).catch(() => 0);
  if (!want || pages <= want) return {html, pages};
  const f = await fitPages(html, want, tmp).catch(() => null);
  if (f){ await desk.fs.writeFile(base + ".html", f.html, "utf8"); await toPdf(base + ".html", base + ".pdf"); }
  for (const x of [".html", ".pdf"]) await desk.fs.rm(tmp + x, {force:true}).catch(() => {});
  return f || {html, pages};
}
async function openPath(path){ // opens a file in this computer's own app for it (a PDF viewer, say)
  if (HOST){ if ((await HOST.openFile(path)) === false) throw new Error("it didn't open"); return; }
  const q = isWin() ? `"${String(path).replace(/"/g, "")}"` : "'" + String(path).replace(/'/g, "'\\''") + "'";
  const r = await desk.childProcess.exec((isWin() ? 'start "" ' : OS === "linux" ? "xdg-open " : "/usr/bin/open ") + q, {timeout: 10000});
  if (r.code !== 0) throw new Error("it didn't open");
}
// Your resume for forms. Claude makes an editable copy of your CV once (base-resume.html); you check it; each job then
// gets a copy tailored to it. Once you say it looks right, it's kept in your Workamigo folder in Drive, so your other
// computers use it too (it's named after the CV it came from). Or forms get your CV as it is.
let resumeMaking = null; // null | "busy" | why it wasn't made
function resumeMode(){ const [h, m] = String(lsGet("resumeMode") || "").split(":"); return h && h === lsGet("cvSha") ? m : ""; } // "" | "tailor" | "asis"
// Every Claude run on this computer that does a job starts like this: without the person's own settings (an allow rule there
// would count here too), without their connectors, and with "no" for everything that isn't listed. --tools says which built-in
// tools exist at all. Tried with the real Claude Code (2026-12-24): a run can't write a file that isn't named, or read
// outside its folder. app/lib/rules.mjs holds the app to the same.
const LOCKED = ["--setting-sources=", "--strict-mcp-config", "--permission-mode", "dontAsk"];
const chromeTools = l => l.map(t => "mcp__claude-in-chrome__" + t);
const CHROME_LOOK = chromeTools(["tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "navigate", "computer", "find", "read_page", "get_page_text", "list_connected_browsers", "select_browser", "switch_browser"]);
const CHROME_FILL = CHROME_LOOK.concat(chromeTools(["form_input", "file_upload", "browser_batch"]));
const CHROME_NEVER = chromeTools(["javascript_tool", "upload_image", "gif_creator", "read_console_messages", "read_network_requests"]);
async function driveResume(h){
  if (!folderId || !mcp || !h) return null;
  const r = await mcp.callTool(DRIVE, "search_files", {query:`parentId = '${folderId}' and title = 'base-resume__${h}.html' and trashed = false`, excludeContentSnippets:true, pageSize:1}, {cache:false});
  return ((r.payload && r.payload.files) || [])[0] || null;
}
// A copy that is already approved: in this computer's .workamigo folder (base-resume.json says which CV and which html it is, no text
// of the resume; today's Workamigo writes no such note, so only the app does), or in Drive. Used instead of making a new one.
const htmlSha = async html => shaOf(new TextEncoder().encode(String(html)));
async function resumeNote(h, ok){ // the app only
  if (!HOST || !h) return;
  const {dir, sep} = await workDir(), base = dir + sep + "base-resume";
  await desk.fs.writeFile(base + ".json", JSON.stringify({v: 1, cv: h, html: await htmlSha(await desk.fs.readFile(base + ".html", "utf8")), ok: !!ok}), "utf8");
}
async function noteState(h){ // "approved" | "made" | "": the copy here is for this CV and its html is as it was written
  if (!HOST || !h) return "";
  try {
    const {dir, sep} = await workDir(), base = dir + sep + "base-resume", note = JSON.parse(String(await desk.fs.readFile(base + ".json", "utf8")));
    if (!note || note.cv !== h || typeof note.html !== "string" || !(await desk.fs.exists(base + ".html"))) return "";
    if (note.html !== await htmlSha(await desk.fs.readFile(base + ".html", "utf8"))) return "";
    return note.ok === true ? "approved" : "made";
  } catch { return ""; }
}
// Drive's text reader puts a backslash before < > * _ ` ~ and doubles backslashes. When every backslash in the text is one of its
// marks, they are taken out again. What comes back must be a whole html page, or it is not used.
const driveHtml = pl => {
  let t = String(pl && typeof pl === "object" ? (pl.fileContent || pl.content || "") : pl || "").replace(/^\uFEFF/, "").trim();
  if (!t.replace(DRIVE_MARK, "").includes("\\")) t = t.replace(DRIVE_MARK, "$1");
  return t.startsWith("<") && /<body|<html/i.test(t) && !/\\</.test(t) ? t : "";
};
async function adoptCopy(h){ // "approved" | "made" | "": nothing to make when it says so
  const st = await noteState(h), {dir, sep} = await workDir(), base = dir + sep + "base-resume.html", pdf = dir + sep + "base-resume.pdf";
  const pdfBack = async () => { if (!(await desk.fs.exists(pdf))) await toPdf(base, pdf).catch(() => {}); };
  if (st === "approved" && !resumeMode()) lsSet("resumeMode", h + ":tailor");
  if (st === "approved"){ lsSet("resumeFor", h); await pdfBack(); return "approved"; }
  let html = "";
  try {
    const hit = await driveResume(h);
    if (hit){ // checked on another computer
      const c = await mcp.callTool(DRIVE, "read_file_content", {fileId:hit.id}, {cache:false});
      html = driveHtml(c.payload);
    }
  } catch (e){ if (!HOST) throw e; } // the app: Drive didn't answer, so go on as if it had none
  if (html){
    await desk.fs.writeFile(base, html, "utf8"); await toPdf(base, pdf);
    lsSet("resumeFor", h); lsSet("resumeMode", h + ":tailor"); await resumeNote(h, true).catch(() => {}); return "approved";
  }
  if (st === "made"){ lsSet("resumeFor", h); await pdfBack(); return "made"; } // made, not approved yet: shown for approval, not made again
  if (HOST && !st && !makerOn && (await desk.fs.exists(base)) && !(await desk.fs.exists(dir + sep + "base-resume.json"))){ // today's Workamigo left it: nothing says whose it is, so it is shown for approval
    resumeFound = h; lsSet("resumeFor", h); await pdfBack(); return "made";
  }
  return "";
}
async function resumeReady(cv){ // true when forms can go: your CV as it is, or a checked copy to tailor
  if (await newerResume()) cv = await cvHere(); // changed on another computer
  const h = await cvSha(cv), mode = resumeMode(), {dir, sep} = await workDir(), base = dir + sep + "base-resume.html";
  if (mode === "asis") return true;
  if (mode === "tailor" && lsGet("resumeFor") === h && await desk.fs.exists(base)) return true;
  if ((await adoptCopy(h)) === "approved") return true;
  if (mode) lsSet("resumeMode", null);
  return false;
}
const resumeMade = async () => { const {dir, sep} = await workDir(); return lsGet("resumeFor") === lsGet("cvSha") && desk.fs.exists(dir + sep + "base-resume.pdf"); };
let resumeStart = 0, makeTimer = null, makerOn = false, resumeFound = "", resumeSay = ""; // when the copy was started; the clock under it (the app only: the page keeps its one line)
const makeTime = ms => { const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60); return m ? `${m} min${s % 60 ? ` ${s % 60} s` : ""}` : `${s} s`; };
const makingHtml = () => `<div class="making" data-mk="${resumeStart}" style="margin:10px 0"><div aria-hidden="true" style="height:8px;border-radius:4px;overflow:hidden;background:rgba(127,127,127,.25)"><i data-mk-bar style="display:block;height:100%;width:0;background:var(--accent,#d97757)"></i></div>
  <p class="sm"><span data-mk-time></span> so far. It's usually 2 to 3 minutes. You can keep using ${esc(APP_NAME)} meanwhile.</p></div>`;
function makingTick(){ // updates what is on screen in place: no redraw, so nothing loses focus
  if (resumeMaking !== "busy"){ clearInterval(makeTimer); makeTimer = null; return; }
  const ms = Date.now() - resumeStart;
  for (const el of document.querySelectorAll("[data-mk-time]")) el.textContent = makeTime(ms);
  for (const el of document.querySelectorAll("[data-mk-bar]")){ // with reduced motion the bar stands still, full and pale
    el.style.transition = calm() ? "none" : "width 1s linear"; el.style.width = calm() ? "100%" : Math.min(95, ms / 18e4 * 100).toFixed(1) + "%"; el.style.opacity = calm() ? ".3" : "1";
  }
}
function makingStart(){ resumeStart = Date.now(); clearInterval(makeTimer); makeTimer = setInterval(makingTick, 1000); setTimeout(makingTick, 0); }
function resumeBrief(cv){
  return `# Make an editable copy of a resume

1. Read the file "${cv.name}" in the current folder. It's the resume of the person using this computer.
2. Write a file named "base-resume.html" in the current folder: an HTML copy of that resume that looks as close to it as you can make it.
   - The exact same text, word for word, in the same sections and order. Don't fix, add, drop or reword anything.
   - The same layout: alignment, bold and italics, bullets, lines between sections, dates on the right, and similar fonts (only fonts every computer has, like Arial, Calibri, Georgia or Times New Roman), sizes and spacing.
   - One US Letter page. Put @page { size: Letter; margin: 0 } in the CSS and set the page margins as padding on body.
   - All CSS in one <style> tag. No scripts, images, links to other files or web fonts.
   - Give each bullet point class="b" and put each section in a <section>, so it can be reworded later without changing the look.
3. End your reply with exactly one line: RESULT: {"ok":true}
   If the file can't be read, end with: RESULT: {"error":"unreadable"}
`;
}
async function makeResume(){
  if (resumeMaking === "busy" || makerOn) return; // never two makers at once: they would write the same file
  makerOn = true; resumeMaking = "busy"; resumeFound = ""; if (HOST) makingStart(); render();
  let h = "", again = false;
  const stale = () => !!h && lsGet("cvSha") !== h; // another CV was chosen meanwhile: what this run made is of the old one
  try {
    if (HOST && !(await hasChrome())) throw new Error("NOCHROME"); // before Claude starts on anything
    const cv = await cvHere(); if (!cv) throw new Error("pick your CV first");
    h = await cvSha(cv); const {dir, sep} = await workDir();
    for (const f of ["base-resume.html", "base-resume.pdf", "base-resume.json"]) await desk.fs.rm(dir + sep + f, {force:true}).catch(() => {});
    const r = await claudeRun("resume.md", resumeBrief(cv), {files:["base-resume.html"], ms:10*6e4});
    if (stale()) again = true;
    else {
      if (!(await desk.fs.exists(dir + sep + "base-resume.html"))) throw new Error(r.res && r.res.error === "unreadable" ? "Claude couldn't read your CV. Choose a PDF of it" : "Claude didn't finish the copy");
      await toPdf(dir + sep + "base-resume.html", dir + sep + "base-resume.pdf");
      await fitCopy(cv);
      if (stale()) again = true;
      else { await resumeNote(h, false).catch(() => {}); // made, not approved: shown for approval again, but not made again
        lsSet("resumeFor", h); resumeMaking = null; }
    }
  } catch (e){
    const raw = String(e && e.message || e);
    if (stale()) again = true;
    else resumeMaking = HOST && /^NOCHROME$|^Chrome isn't installed/.test(raw) ? "Google Chrome isn't installed yet. Install it, then press Try again." : /isn't installed/.test(raw) ? "Claude Code isn't set up on this computer yet." : noAccess(e) ? NO_ACCESS : "Not made: " + raw.replace(/^\w+: /, "").slice(0, 160) + ".";
  }
  clearInterval(makeTimer); makeTimer = null; makerOn = false; resumeSay = "";
  if (again){ // start again for the new CV; the old one's copy is thrown away
    const {dir, sep} = await workDir();
    for (const f of ["base-resume.html", "base-resume.pdf", "base-resume.json"]) await desk.fs.rm(dir + sep + f, {force:true}).catch(() => {});
    resumeMaking = null; if (resumeMode() !== "asis") return makeResume(); // the new CV goes as it is: it needs no copy
  }
  chromeHere = null; render(); checkChromeHere();
}
async function approveResume(){
  const h = lsGet("cvSha"), {dir, sep} = await workDir();
  if (HOST && !(await noteState(h)) && resumeFound !== h){ // not the copy that was made for this CV: it is made again
    resumeSay = "That copy wasn't made for your CV, so Claude is making a new one."; resumeMaking = null; chromeHere = null; makeResume(); return;
  }
  await resumeNote(h, true).catch(() => {});
  lsSet("resumeMode", h + ":tailor"); chromeHere = null; render(); checkChromeHere();
  if (!folderId || !mcp) return;
  try { // for your other computers; older copies (from another CV) go
    const html = await desk.fs.readFile(dir + sep + "base-resume.html", "utf8");
    const res = await mcp.callTool(DRIVE, "create_file", {title:`base-resume__${h}.html`, parentId:folderId, contentMimeType:"text/html", disableConversionToGoogleType:true, textContent:html});
    const id = res && res.payload && res.payload.id;
    const r = await mcp.callTool(DRIVE, "search_files", {query:`parentId = '${folderId}' and title contains 'base-resume__' and trashed = false`, excludeContentSnippets:true, pageSize:20}, {cache:false});
    for (const f of (r.payload && r.payload.files) || []) if (f.id !== id) mcp.callTool(DRIVE, "trash_file", {fileId:f.id}).catch(() => {});
  } catch {}
}
function useCvAsIs(){ lsSet("resumeMode", lsGet("cvSha") + ":asis"); chromeHere = null; render(); checkChromeHere(); }
async function checkChromeHere(){
  if (HOST && lsGet("applyAsked") !== "1") return; // nothing about Chrome or the resume copy until Apply was pressed once
  if (!canChat() || access !== "granted" || chromeChecking || chromeHere === "ok" || !routines.some(fillsHere)) return;
  if (chromeHere && chromeHere.err === "nolink") return; // only a fill can tell it's connected again; Check again clears it
  if (HOST && chromeHere && chromeHere.err === "resume" && resumeMaking === "busy") return; // being made: nothing to look at
  const before = JSON.stringify(chromeHere);
  chromeChecking = true;
  let next = null;
  try {
    const cv = !(await hasChrome()) ? (next = {err:"nochrome"}, null) : !(await hasClaudeExt()) ? (next = {err:"noext"}, null) : await cvHere();
    if (!next) next = !cv ? {err:"nocv"} : (await resumeReady(cv)) ? "ok" : {err:"resume", made: !!(await resumeMade()), ...(resumeFound && resumeFound === lsGet("cvSha") ? {found: true} : {})};
  } catch { next = null; }
  chromeChecking = false;
  chromeHere = next;
  if (JSON.stringify(next) !== before) render();
  if (next && next.err === "resume" && !next.made && resumeMaking === null) makeResume(); // about 2 minutes, while you do other things
  if (HOST) goApply(); // all three rows done: the press that started this goes on
}
// --- Before the first form (the app only): Chrome, Claude's extension and your resume copy, as one checklist shown after the first press of Apply ---
const APPLY_ROWS = [["chrome", "Google Chrome"], ["ext", "Claude's Chrome extension"], ["resume", "Your resume copy"]];
function applySetup(){ // null: forms can go now. Else {checking, rows: [{key, title, st: "ok" | "now" | "later", text}]}
  if (chromeHere === "ok") return null;
  const e = chromeHere && chromeHere.err, at = !chromeHere ? -1 : e === "nochrome" ? 0 : e === "noext" || e === "nolink" ? 1 : 2;
  const said = {
    chrome: {ok: "It's installed.", now: "It isn't installed yet.", later: "Looked at first."},
    ext: {ok: "It's added to Chrome.", now: e === "nolink" ? "Chrome isn't connected to Claude yet." : "It isn't added to Chrome yet.", later: "Add it to Chrome, then sign in."},
    resume: {ok: "It's ready.", now: e === "nocv" ? "Pick your CV, as a PDF." : chromeHere && chromeHere.found ? "Is this your resume?" : chromeHere && chromeHere.made ? "Check the copy Claude made." : resumeMaking === "busy" || resumeMaking === null ? "Claude is making it." : "It wasn't made.", later: cvName() ? "Claude makes a copy of your CV, and you check it." : "It needs your CV, as a PDF."}};
  return {checking: at < 0, rows: APPLY_ROWS.map(([key, title], i) => { const st = i < at ? "ok" : i === at ? "now" : "later"; return {key, title, st, text: said[key][st]}; })};
}
function applyOpen(e){ // [what to say, steps and the one main button] for the row that is open now
  const again = `<li>Come back to this window. ${esc(APP_NAME)} looks again by itself.</li>`;
  if (e === "nochrome") return ["Install it, about 5 minutes.", `<ol class="steps"><li>Press <b>Get Chrome</b>. Download it, open the file and follow the installer.</li>${again}</ol>
    <div class="links"><a class="btn primary" href="${CHROME_URL}" target="_blank" rel="noopener">Get Chrome</a></div>`];
  if (e === "noext") return ["Add it in about 2 minutes.", `<ol class="steps"><li>Press <b>Add the Claude extension</b>. It opens in Chrome: choose <b>Add to Chrome</b>, then <b>Add extension</b>.</li>${SIGN_IN_EXT}${again}</ol>
    <div class="links"><button type="button" class="btn primary" data-wiz="chromeext">Add the Claude extension</button></div>`];
  if (e === "nolink") return ["Chrome isn't connected to Claude yet. It takes about a minute.", `<ol class="steps"><li>Press <b>Open Chrome</b>.</li>${SIGN_IN_EXT}<li>Come back to this window and press <b>Check again</b>.</li></ol>
    <div class="links"><button type="button" class="btn primary" data-wiz="chromeopen">Open Chrome</button><button type="button" class="btn" data-wiz="chromehere">Check again</button></div>`];
  if (e === "nocv") return [cvErr ? esc(cvErr) : "Claude tailors it for each job. It stays on this computer. In Word: File, Save As, PDF.", `<div class="links">${CV_PICK().replace('class="btn"', 'class="btn primary"')}</div>`];
  if (resumeMaking === "busy" || resumeMaking === null && !(chromeHere && chromeHere.made)) return [`${resumeSay ? esc(resumeSay) + " " : ""}Claude is copying your CV so it can tailor it for each job.`, makingHtml()];
  if (chromeHere && chromeHere.found) return [`Is this your resume? It was made earlier. Each job gets a tailored version of it, so it should be yours. Press Open it.`, `<div class="links"><button type="button" class="btn" data-wiz="resumeopen">Open it</button><button type="button" class="btn primary" data-wiz="resumeok">Yes, it is</button><button type="button" class="btn" data-wiz="resumeasis">Use my CV as it is</button></div>`];
  if (chromeHere && chromeHere.made) return ["Each job gets a tailored version of it, so it should look like yours. Press Open it.", `<div class="links"><button type="button" class="btn" data-wiz="resumeopen">Open it</button><button type="button" class="btn primary" data-wiz="resumeok">Looks right</button><button type="button" class="btn" data-wiz="resumeasis">Use my CV as it is</button></div>`];
  return [esc(resumeMaking || "It wasn't made."), `<div class="links"><button type="button" class="btn primary" data-wiz="resumemake">Try again</button><button type="button" class="btn" data-wiz="resumeasis">Use my CV as it is</button></div>`];
}
function applyCardHtml(){ // "" when there is nothing to say
  const s = applySetup(), p = pressGet(), n = p ? p.nums.length : 0;
  if (!s){ // it only promises what can happen: the list has to be on screen, and no other fill running
    if (!p) return "";
    const when = !(lastView && lastView.listId === p.list) ? "as soon as you open the list you pressed it on" : filling.size ? "when the one that is running now is done" : "now";
    return `<div class="note applycard" data-apply="1"><p><b>All set</b></p><p>Apply goes on by itself ${when}, for the ${plural(n, "job")} you picked.</p></div>`;
  }
  if (s.checking) return applyLooking || p ? `<div class="note applycard" data-apply="1"><p><b>Before the first form</b></p><p>Checking…</p></div>` : "";
  const e = chromeHere.err, state = {ok: "done", now: "now", later: "later"};
  return `<div class="note applycard" data-apply="1"><p><b>Before the first form</b></p>
    <p>Three quick things, so ${esc(APP_NAME)} can fill in forms for you.${p ? ` When they are done, Apply goes on by itself for the ${plural(n, "job")} you picked.` : ""}</p>
    ${s.rows.map(r => { const [say, extra] = r.st === "now" ? applyOpen(e) : [r.text, ""], busy = r.key === "resume" && /Claude is copying/.test(say);
      return wrow(r.st === "ok" ? "ok" : r.st === "later" ? "idle" : busy ? "busy" : "err", `${esc(r.title)} <span class="sm">(${state[r.st]})</span>`, say, extra); }).join("")}</div>`;
}
let applyCard = false, applyTimer = null; // a card is on screen; the clock that looks again while it is
function applyWatch(on){
  if (on && !applyTimer) applyTimer = setInterval(applyTick, 5000);
  else if (!on && applyTimer){ clearInterval(applyTimer); applyTimer = null; }
}
function applyTick(){ // only cheap looks: is Chrome there, is the extension's folder there, is there a CV
  if (!applyCard){ applyWatch(false); return; }
  const e = chromeHere && chromeHere.err;
  if (e === "nochrome" || e === "noext" || e === "nocv") checkChromeHere();
  goApply();
}
if (HOST) window.addEventListener("focus", () => { if (applyCard) applyTick(); });
async function openInChrome(url){ // the extension's page has to open in Chrome, not in the default browser
  if (HOST){ if ((await HOST.openInChrome(String(url))) === false) throw new Error("Chrome didn't open"); return; }
  const u = String(url).replace(/"/g, ""), q = u ? ` "${u}"` : "";
  const cmd = isWin() ? `${WIN_HAS_CHROME} && start "" chrome${q}` : OS === "linux" ? `google-chrome${q}` : `/usr/bin/open -a "Google Chrome"${q}`;
  const r = await desk.childProcess.exec(cmd, {timeout: 10000});
  if (r.code !== 0) throw new Error("Chrome didn't open");
}
