
const ICONS = {
  mail:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  book:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/></svg>',
  bag:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18"/></svg>',
  chart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V4M4 20h16"/><path d="m8 15 4-4 3 3 5-6"/></svg>',
  send:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/></svg>',
  bell:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  star:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'
};
const TINTS = ["blue","violet","green","amber","pink","teal"];
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const STATUS_LABEL = {worked:"Worked", nothing_new:"Nothing new", failed:"Failed", missed:"Didn't run", running:"Running", idle:"No result yet"};

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeUrl = u => (typeof u === "string" && /^https:\/\/[^\s]+$/i.test(u)) ? u : null;
// A job board's data address (API link) becomes the job's page, so a click opens the job and not raw data
const jobPageUrl = u => { if (!u) return u; let m = /^https:\/\/boards-api(?:\.eu)?\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9_-]+)\/jobs\/(\d+)\/?$/.exec(u); if (m) return `https://job-boards.greenhouse.io/${m[1]}/jobs/${m[2]}`; m = /^https:\/\/api(\.eu)?\.lever\.co\/v0\/postings\/([A-Za-z0-9_.-]+)\/([0-9a-f-]{36})\/?$/.exec(u); if (m) return `https://jobs${m[1] || ""}.lever.co/${m[2]}/${m[3]}`; return u; };
const slug = s => String(s||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,30);

// --- time helpers --------------------------------------------------------
function tzOffset(ts, tz){
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:tz,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).formatToParts(ts).map(x=>[x.type,x.value]));
  return Date.UTC(+p.year, +p.month-1, +p.day, +p.hour, +p.minute, +p.second) - ts;
}
function zoned(y,m,d,h,mi,tz){ // wall-clock time in tz -> epoch ms (two passes settle DST edges)
  const wall = Date.UTC(y,m,d,h,mi);
  const first = wall - tzOffset(wall, tz);
  return wall - tzOffset(first, tz);
}
function validTz(tz){ try { new Intl.DateTimeFormat("en-US",{timeZone:tz}); return true; } catch { return false; } }
function slots(r, fromTs, days){
  const out = [];
  if (!validTz(r.tz) || !Array.isArray(r.days) || !Array.isArray(r.times)) return out;
  for (let i = -1; i <= days; i++){
    const base = new Date(fromTs + i*864e5);
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:r.tz,year:"numeric",month:"2-digit",day:"2-digit",weekday:"short"}).formatToParts(base).map(x=>[x.type,x.value]));
    if (!r.days.includes(DAYS.indexOf(p.weekday))) continue;
    for (const t of r.times) if (Array.isArray(t)) out.push(zoned(+p.year, +p.month-1, +p.day, +t[0], +t[1], r.tz));
  }
  return [...new Set(out)].sort((a,b)=>a-b);
}
const sameLocalDay = (a,b) => new Date(a).toDateString() === new Date(b).toDateString();
const fmtTime = t => new Date(t).toLocaleTimeString([], {hour:"numeric", minute:"2-digit"});
function fmtWhen(t){
  const now = Date.now();
  if (sameLocalDay(t, now)) return "Today " + fmtTime(t);
  if (sameLocalDay(t, now + 864e5)) return "Tomorrow " + fmtTime(t);
  return new Date(t).toLocaleDateString([], {weekday:"short"}) + " " + fmtTime(t);
}
function describeSchedule(r){
  const d = r.days.length === 7 ? "Daily" : (r.days.join() === "1,2,3,4,5" ? "Weekdays" : r.days.map(i=>DAYS[i]).join(", "));
  const t = r.times.map(([h,m]) => `${((h+11)%12)+1}:${String(m).padStart(2,"0")} ${h<12?"AM":"PM"}`).join(" and ");
  return `${d} ${t} (${r.tz})`;
}

// --- parsing --------------------------------------------------------------
// Drive's text reader puts a backslash before punctuation, backslashes included, so in its text a backslash is never
// followed by a letter. If one is, the text wasn't changed: use it as it is (same logic as proof/parse.mjs).
const DRIVE_MARK = /\\([\\`*_{}\[\]()#+\-.!|>~<&$%',:;=?@^])/g;
function parseJsonText(s){
  if (typeof s !== "string") return null;
  const tryJson = x => { try { const o = JSON.parse(x.trim()); return o && typeof o === "object" ? o : null; } catch { return null; } };
  const plain = s.replace(DRIVE_MARK, "$1"), changed = !s.replace(DRIVE_MARK, "").includes("\\");
  return changed ? tryJson(plain) || tryJson(s) : tryJson(s) || tryJson(plain);
}
function keyOf(title){ const t = String(title||""); const i = t.indexOf("__"); return i > 0 && !t.startsWith("config__") && !t.startsWith("reply__") && !t.startsWith("answers__") && !t.startsWith("logcopy__") && !t.startsWith("logedit__") && !t.startsWith("applying__") ? t.slice(0,i) : null; }
function configKeyOf(title){ const m = /^config__([a-z0-9-]+)__/.exec(String(title||"")); return m ? m[1] : null; }
function cleanConfig(c){
  if (!c || typeof c !== "object" || !/^[a-z0-9-]{1,30}$/.test(c.key||"")) return null;
  const r = {
    key:c.key, name:String(c.name||c.key).slice(0,40), icon:ICONS[c.icon]?c.icon:"bell", tint:TINTS.includes(c.tint)?c.tint:"blue",
    tz: validTz(c.tz)?c.tz:"UTC",
    days:(Array.isArray(c.days)?c.days:[]).map(Number).filter(n=>n>=0&&n<=6),
    times:(Array.isArray(c.times)?c.times:[]).filter(t=>Array.isArray(t)&&t.length===2).map(([h,m])=>[Math.min(23,Math.max(0,+h|0)),Math.min(59,Math.max(0,+m|0))]),
    url:safeUrl(c.routine_url), cta:null,
    feedBlock: c.feed_block === true,                                // made by setup with the feed block already in its prompt
    action: ["cover_letters", "fill"].includes(c.action) ? c.action : "apply" // what the shortlist button does
  };
  if (c.cta && safeUrl(c.cta.url) && c.cta.label) r.cta = {label:String(c.cta.label).slice(0,24), url:c.cta.url, hint:String(c.cta.hint||"").slice(0,120)};
  return r;
}

// --- state -----------------------------------------------------------------
let desk = null; // desktop-app namespace (set by desktopSetup); declared up here because render() uses it on first paint
let mcp = null, folderId = null, folderState = "loading"; // loading | missing | ready | error
let files = [];             // result files, newest first
let configFiles = [];       // config files, newest first
let replyFiles = [];        // replies that runs saved for messages sent from this page, newest first
let routines = [];          // cleaned configs
const entries = new Map();  // fileId -> parsed | {error} | null (loading)
const configs = new Map();  // fileId -> cleaned config | {error}
let current = null;           // routine key whose screen is open, or null for another page
let menuOpen = false;         // the "…" menu on a routine's screen
let listScroll = 0;           // where the page before was scrolled when a routine was opened
const showAll = new Set();    // result-file ids whose full job list is showing
const JOBS_SHOWN = 5;
function picksFor(id){ try { return new Set(JSON.parse(localStorage.getItem("picks:" + id) || "[]")); } catch { return new Set(); } }
function savePicks(id, set){ try { localStorage.setItem("picks:" + id, JSON.stringify([...set])); } catch {} }
function oneLine(v, n){ return String(v || "").replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, n); } // a stranger's words are one plain line
function itemsOf(e){
  if (!e || e.error || !Array.isArray(e.items)) return [];
  return e.items.slice(0, 60).map((it, i) => {
    const note = oneLine(it && it.note, 400);
    return {
      n: Number.isInteger(it && it.n) ? it.n : i + 1,
      company: oneLine(it && it.company, 60), role: oneLine(it && it.role, 90),
      location: oneLine(it && it.location, 60), note: note.slice(0, 120),
      fit: oneLine(it && it.fit, 140), url: jobPageUrl(it && typeof it.url === "string" && it.url.length <= 2000 ? safeUrl(it.url) : null),
      status: String((it && it.status) || "").toLowerCase().replace(/[^a-z_]/g, "").slice(0, 20),
      question: oneLine((it && it.question) || (/^needs:\s*(.+)/i.exec(note) || [])[1], 240)
    };
  }).filter(it => it.company || it.role);
}
let justWritten = [];       // config files written moments ago, kept until Drive's search lists them
let lastFetch = null, problem = null, formState = null; // formState: {editing:key|null, block:null|string}
let installState = HOST ? "app" : null;    // desktop install: "app" (running as the app) | "installed" | "available" | "unavailable" | null (unknown)
let copiedKey = null;       // routine whose paste block was just copied from the setup checklist
function lsGet(k){ try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v){ try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }

// When a result really arrived: the run's own finished_at, but never later than the file's Drive time (runs sometimes guess the clock wrong)
function fileTime(f, e){ const made = Date.parse(f.createdTime) || 0, said = e && !e.error ? Date.parse(e.finished_at) : NaN; return said && said < made ? said : made; }
function latestFor(key){ return files.find(f => keyOf(f.title) === key) || null; }
// A job search that found job sites blocked stops before it searches, and saves a result without jobs (step 3 of its
// instructions). That says something about job sites (sitesResult in 04-job-links.js) and that the routine ran, and nothing
// about jobs: it never hides the list from before, waits behind it as a new one, or counts among a run's files.
const stoppedRun = e => !!e && !e.error && e.blocked === true && !(Array.isArray(e.items) && e.items.length);
const resultsOf = key => files.filter(f => keyOf(f.title) === key && !stoppedRun(entries.get(f.id))); // newest first
function shownFor(key){ // the result to show: the newest, or when that one was stopped, the newest list with jobs (while it is being read, the file itself)
  const newest = latestFor(key);
  if (!newest || !stoppedRun(entries.get(newest.id))) return newest;
  return resultsOf(key).slice(0, 7).find(f => { const e = entries.get(f.id); return e === null || (e && !e.error && jobsFor(key, f, e, runSidOf(e)).length); }) || newest;
}

