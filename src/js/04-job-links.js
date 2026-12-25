// Job links: shortlist links on the known job boards (JOB_SITES) are checked by themselves, before the job shows, and jobs
// that have closed are hidden. Greenhouse, Lever, Workday and SmartRecruiters say through their public job APIs whether
// a job is still open. A link on any other site comes from a cloud run that read strangers' pages, so it is not opened
// until the person opens that job or presses Apply (the row says "Not checked yet"); only a Greenhouse question for a
// gh_jid link is asked by itself, and that goes to Greenhouse. A page that is opened is read: a missing page (Ashby's
// answer 404 once a job is gone), a jump to an error page or to a general jobs page, a SAP SuccessFactors job page
// without its job, or words like "job not found" in English, German, French, Spanish, Italian, Dutch or Portuguese.
// A page that can't be read (blocked, or drawn by script) is marked "Not checked" instead.
const LINK_OK_RE = /^https:\/\/[A-Za-z0-9.-]+([\/?#][\x21-\x7E]*)?$/; // curl gets it as one argument, with no shell in between
const CLOSED_RE = /no longer (accepting|available|active|open|listed)|(job|position|posting|page) (was )?not found|(position|job|role) (has been )?(filled|closed)|this (job|position|posting|role) (has )?(closed|expired|been (removed|taken down))|this (job|position|posting|role|vacancy|listing|opportunity)( posting| listing)? has (closed|expired|been (removed|taken down|filled))|there are currently no open positions? matching your search|job (has )?expired|may have been taken down|(job|position|posting|vacancy) you('re| are) looking for (is no longer|could not be found|was not found|does not exist|doesn't exist)|\b(diese|die) (stelle|stellenanzeige|stellenangebot|stellenausschreibung|ausschreibung|anzeige|position|vakanz|jobanzeige)\b[^.!?,;:]{0,40}\bnicht (mehr )?(verfügbar|anzeigen|aktiv|online|ausgeschrieben)|\b(stelle|position|vakanz) (ist|wurde) (bereits |schon )?(besetzt|vergeben)|bewerbungsfrist (ist )?(abgelaufen|beendet)|\b(cette|l['’]) ?(offre|annonce)[^.!?,;:]{0,40}(n['’]est plus|a été pourvue|est pourvue|a expiré|est expirée|n['’]existe plus)|\b(ce|le) poste[^.!?,;:]{0,40}(n['’]est plus|a été pourvu|est pourvu|n['’]existe plus)|\b(esta|la) (oferta|vacante|posici[oó]n)( de (empleo|trabajo))?[^.!?,;:]{0,40}(ya no (est[aá]|se encuentra) (disponible|activa)|no est[aá] disponible|ha (expirado|caducado|finalizado|sido cubierta|sido cerrada)|ya no existe|est[aá] cerrada)|\b(este|el) (puesto|empleo|anuncio)[^.!?,;:]{0,40}(ya no (est[aá]|se encuentra) disponible|ha (expirado|caducado|sido cubierto|sido cerrado)|ya no existe)|\b(questa|quest['’]|l['’]) ?(offerta|posizione|annuncio)[^.!?,;:]{0,40}(non (è|e) più (disponibile|attiv[ao]|valid[ao])|(è|e) (scadut[ao]|chius[ao]))|\b(deze|de) vacature[^.!?,;:]{0,40}(niet meer (beschikbaar|actief|online)|is (gesloten|vervuld|verlopen))|\b(esta|a) (vaga|oferta)[^.!?,;:]{0,40}(não está (mais )?disponível|já não está disponível|foi encerrada|está encerrada|expirou|foi preenchida)/i;
const ENTITIES = {nbsp:" ", amp:"&", apos:"'", quot:'"', rsquo:"’", lsquo:"‘", auml:"ä", ouml:"ö", uuml:"ü", szlig:"ß", eacute:"é", egrave:"è", ecirc:"ê", agrave:"à", acirc:"â", ccedil:"ç", ocirc:"ô", ucirc:"û", icirc:"î", aacute:"á", iacute:"í", oacute:"ó", uacute:"ú", ntilde:"ñ", ograve:"ò", igrave:"ì", ugrave:"ù", atilde:"ã", otilde:"õ"};
function pageText(h){ // the words a person sees: no scripts, styles or tags, and &uuml; read as ü
  h = String(h).slice(0, 3e6);
  // scripts and styles are cut out by splitting, one pattern from start to end tag can take minutes on a broken page
  h = h.split(/<(?=\/?(?:script|style|noscript|template)\b)/i).map((p, i) => { if (!i) return p; if (p[0] !== "/") return ""; const k = p.indexOf(">"); return k < 0 ? "" : p.slice(k + 1); }).join(" ").slice(0, 5e5); // a page can hold megabytes of script before its first word, so the words are cut to size after that
  return h.replace(/<[^<>]*>/g, " ")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (s, n) => { const c = /^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+);/gi, (s, n) => ENTITIES[n.toLowerCase()] || s).replace(/\s+/g, " ").trim();
}
function curlUrl(u){ try { return String(u).trim().replace(/[^\x21-\x7E]+/g, s => encodeURI(s)); } catch { return ""; } } // é or a space as %XX, like a browser sends it
let jobLinks = null; // url -> {s:"open"|"dead"|"unknown", at}
const linkBusy = new Set(), linkQueue = [];
let draining = false;
function linksMap(){ if (!jobLinks){ try { jobLinks = JSON.parse(lsGet("joblinks") || "{}") || {}; } catch { jobLinks = {}; } } return jobLinks; }
const linkOk = u => { const c = curlUrl(u); if (c.length > 2000 || !LINK_OK_RE.test(c)) return false; const h = c.slice(8).split(/[\/?#]/)[0].toLowerCase(); return /\.([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(h) && !/(^|\.)(localhost|local|localdomain|internal|lan|home|corp|intranet|private|arpa|onion)$/.test(h); }; // a named site, never this computer or its network
const jobSiteHost = u => curlUrl(u).slice(8).split(/[\/?#]/)[0].toLowerCase();
const onJobSite = u => { const h = jobSiteHost(u); return JOB_SITES.some(d => { d = d.replace(/^\*\./, ""); return h === d || h.endsWith("." + d); }); };
const autoOk = u => linkOk(u) && onJobSite(u); // may be opened without a press
const ghAsk = u => linkOk(u) && /[?&]gh_jid=\d+/.test(u); // a company's page for a Greenhouse job: Greenhouse may be asked by itself
const isShortlist = r => !!r && (r.action === "fill" || r.action === "cover_letters" || /shortlist/.test(r.key || ""));
function jobGone(it){ const x = it && it.url && linksMap()[it.url]; return !!x && x.s === "dead"; }
function jobUnchecked(it){ const x = it && it.url && canChat() && access === "granted" && linksMap()[it.url]; return !!x && x.s === "unknown"; }
const jobNotAsked = it => { const x = it && it.url && linksMap()[it.url]; return !!x && x.s === "unknown" && x.ask === true; } // its page waits for the person to open the job
function uncheckedHere(v, it, done, asked){ // the job's row says "Not checked": nothing else is happening with it
  return isShortlist(v.r) && !done.has(it.n) && jobUnchecked(it) && it.status !== "review" && it.status !== "skipped" && it.status !== "signin" && !asked.has(it.n)
    && !(filling.get(v.listId) || []).includes(it.n) && !otherClaim(it);
}
function goneHere(v, it, done, asked){ // a closed job is hidden (even one Apply was pressed for), unless it's being filled, filled or waits for an answer
  return isShortlist(v.r) && !done.has(it.n) && jobGone(it) && it.status !== "review" && it.status !== "signin" && !it.question && !it.questions
    && !(filling.get(v.listId) || []).includes(it.n) && !numsIn("answered", v.listId).has(it.n) && !otherClaim(it);
}
function linkStale(u){ const x = linksMap()[u], f = factsMap()[curlUrl(u)]; return !x || (!!f && !!f.lang && !f.en && !toEnglish.has(curlUrl(u)) && Date.now() - f.at > 36e5) || (x.s === "open" && !factsMap()[curlUrl(u)]) || Date.now() - x.at > (x.s === "unknown" ? 6*36e5 : 864e5); } // "dead" too: a site that was down shows its job again
function queueLinks(items){
  if (!canChat() || access !== "granted") return;
  const m = linksMap();
  let mark = false;
  for (const it of items){
    if (!it.url || linkBusy.has(it.url) || !linkStale(it.url)) continue;
    if (!linkOk(it.url)){ m[it.url] = {s: "unknown", at: Date.now()}; mark = true; continue; } // not a link this computer opens: the job says "Not checked"
    if (!autoOk(it.url) && !ghAsk(it.url)){ m[it.url] = {s: "unknown", ask: true, at: Date.now()}; mark = true; continue; } // not a job board: opened when the person opens the job
    linkBusy.add(it.url); linkQueue.push(it.url); jobTitles.set(curlUrl(it.url), it.role || "");
    const was = m[it.url]; m[it.url] = was ? {...was, at: Date.now()} : {s: "unknown", ask: !autoOk(it.url) || undefined, at: Date.now()}; mark = true; // written before the page is read: one that hangs is not read again at the next start
  }
  if (mark) lsSet("joblinks", JSON.stringify(m));
  if (linkQueue.length && !draining) setTimeout(drainLinks, 0);
}
function saveLinkAnswer(u, s, ask){ const m = linksMap(); m[u] = ask ? {s: "unknown", ask: true, at: Date.now()} : {s: s || "unknown", at: Date.now()}; }
async function drainLinks(){
  if (draining) return;
  draining = true;
  while (linkQueue.length){
    const batch = linkQueue.splice(0, 4), res = await Promise.all(batch.map(u => checkLink(u).catch(() => null)));
    batch.forEach((u, i) => { linkBusy.delete(u); saveLinkAnswer(u, res[i], res[i] === "ask"); });
    const keep = Object.entries(linksMap()).sort((a, b) => b[1].at - a[1].at).slice(0, 400); jobLinks = Object.fromEntries(keep);
    lsSet("joblinks", JSON.stringify(jobLinks));
    render();
  }
  draining = false;
  translatePostings();
}
async function checkOnPress(it){ // the person opened this job: a link on any other site is read now
  const u = it && it.url;
  if (!u || !canChat() || access !== "granted" || !linkOk(u) || linkBusy.has(u) || autoOk(u)) return;
  const x = linksMap()[u];
  if (x && !(x.s === "unknown" && x.ask)) return; // checked already
  linkBusy.add(u); jobTitles.set(curlUrl(u), it.role || ""); render();
  try { saveLinkAnswer(u, await checkLink(u, true).catch(() => null)); } finally { linkBusy.delete(u); }
  lsSet("joblinks", JSON.stringify(linksMap()));
  render(); translatePostings();
}
function curlOnce(url, setChild){ // one request, no redirect followed: {code, next, text}
  return new Promise(resolve => {
    let head = "", tail = "", done = false, child = null;
    const finish = () => {
      if (done) return;
      done = true;
      const out = head + tail, i = out.lastIndexOf("\n"), [code, next] = out.slice(i + 1).split(" ");
      resolve({code: Number(code) || 0, next: next || "", text: out.slice(0, Math.max(0, i))});
    };
    try { child = desk.childProcess.spawn(CURL(), ["-g", "-s", "-m", "15", "--proto", "=https", "-A", "Mozilla/5.0", "-w", "\\n%{http_code} %{redirect_url}", url]); }
    catch { return finish(); }
    setChild(child);
    child.stdout.on("data", c => { if (head.length < 3e6) head += c; else tail = (tail + c).slice(-600); });
    child.on("error", finish);
    child.on("close", finish);
    child.stdin.end().catch(() => {});
  });
}
async function curlGet(url){ // curl gets the link as one argument, with no shell in between. Redirects are followed here, one by one: at most 6, each address checked like the first, 20 s in all
  let child = null, over = false, last = url;
  const timer = setTimeout(() => { over = true; if (child) try { child.kill().catch(() => {}); } catch {} }, 20000);
  try {
    for (let hop = 0; !over; hop++){
      const r = await curlOnce(url, c => { child = c; });
      if (over) break;
      last = url;
      if (r.code >= 300 && r.code < 400 && r.next){
        const next = curlUrl(r.next);
        if (hop >= 6 || !linkOk(next)) break; // too many, or somewhere this computer never opens: as if blocked
        url = next; continue;
      }
      return {code: r.code, last: url, text: r.text};
    }
    return {code: 0, last, text: ""};
  } finally { clearTimeout(timer); }
}
async function checkLink(u, byPerson){ // byPerson: the person opened this job or pressed Apply, so any site may be read
  u = curlUrl(u);
  const api = async url => {
    let r = await curlGet(url);
    if (r.code === 429){ await new Promise(res => setTimeout(res, 4000)); r = await curlGet(url); } // too many at once (Workday): once more, a moment later
    if (r.code === 200) keepFacts(u, r.text);
    return r.code === 200 ? "open" : r.code === 404 || r.code === 410 ? "dead" : null;
  };
  let m = /^https:\/\/(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/([A-Za-z0-9_-]+)\/jobs\/(\d+)/.exec(u); // EU boards too: the main API serves them
  if (m) return api(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}?pay_transparency=true`);
  m = /^https:\/\/jobs(\.eu)?\.lever\.co\/([A-Za-z0-9_.-]+)\/([0-9a-f-]{36})/.exec(u);
  if (m) return api(`https://api${m[1] || ""}.lever.co/v0/postings/${m[2]}/${m[3]}`);
  m = /^https:\/\/([A-Za-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)\/job\/([^?#]+?)(?:\/apply(?:\/[^?#]*)?)?\/?(?:[?#].*)?$/.exec(u);
  if (m) return api(`https://${m[1]}.${m[2]}.myworkdayjobs.com/wday/cxs/${m[1]}/${m[3]}/job/${m[4]}`);
  if (/^https:\/\/[^\/?#]*\.myworkday(jobs|site)\.com\//i.test(u)) return null; // Workday's other pages are drawn by script: nothing to read
  m = /^https:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)\/(\d{6,})/.exec(u);
  if (m){ // its data address is closed to scripts (robots.txt), so the job's own page is read. A closed job still shows all its text there: an end date in the past or a switched-off apply button gives it away
    const r = await curlGet(`https://jobs.smartrecruiters.com/${m[1]}/${m[2]}`), end = (/itemprop="validThrough"\s+content="([^"]{0,40})"/.exec(r.text) || [])[1], btn = (/<[^<>]{0,400}\bid="st-apply"[^<>]{0,200}>/.exec(r.text) || [])[0];
    if (r.code === 404 || r.code === 410) return "dead";
    if (r.code !== 200 || !r.text.includes("schema.org/JobPosting")) return null;
    if (Date.parse(end) < Date.now() || /\bdisabled\b/.test(btn || "")) return "dead";
    return btn ? (keepFacts(u, r.text), "open") : null;
  }
  m = /[?&]gh_jid=(\d+)/.exec(u); // a company's own page for a Greenhouse job: its Greenhouse board usually has the company's name
  const brand = m && (/^https:\/\/(?:[a-z0-9-]+\.)*?([a-z0-9-]+)\.(?:com|io|ai|co|org|net|dev|app|tech|co\.uk|de|fr|es|it|nl|eu)(?:[\/?#]|$)/i.exec(u) || [])[1];
  if (brand && (await api(`https://boards-api.greenhouse.io/v1/boards/${brand.toLowerCase()}/jobs/${m[1]}?pay_transparency=true`)) === "open") return "open";
  if (!byPerson && !autoOk(u)) return "ask"; // the company's own page is opened only when the person opens the job
  const r = await curlGet(u);
  if (r.code === 404 || r.code === 410) return "dead";
  const path = x => String(x).replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase(), errPage = /\/(errorpage|error|404|not-?found|job-?not-?found)(\/|$)/;
  if (path(r.last) !== path(u) && path(u).startsWith(path(r.last) + "/")) return "dead"; // sent up to a general jobs page
  if (r.code !== 200) return null; // blocked, busy or down: the job stays, marked "Not checked", and is checked again later
  if (/^https:\/\/jobs(\.eu)?\.ashbyhq\.com\//.test(u)) return r.text.includes('"posting":{') ? (keepFacts(u, r.text), "open") : r.text.includes('"posting":null') ? "dead" : null; // drawn by script, with the job's data in the page
  if (path(r.last) !== path(u) && errPage.test(path(r.last)) && !errPage.test(path(u))) return "dead"; // sent to an error page
  if (/\bj2w\./.test(r.text) && /\/job\//.test(path(r.last)) && !/itemprop=["']?title|schema\.org\/JobPosting/i.test(r.text)) return "dead"; // SAP SuccessFactors: its job page, without the job
  const t = pageText(r.text);
  if (CLOSED_RE.test(t)) return "dead";
  if (t.length < 600) return null; // a page drawn by script shows almost nothing here, so it can't be told
  keepFacts(u, r.text);
  return "open";
}
// Routines run in a Claude cloud environment, and the Default one blocks job sites. A search there finds little that is
// still open, so none is started until the person allows these job-board domains or chooses to search without them:
//   - the first search waits for it (sitesAsk "first"), and so does the next one after a result that says "blocked" ("again")
//   - the routine looks for itself before it does anything (step 3 of its instructions) and stops right there when it is
//     blocked. That costs next to nothing, so a "Done" that wasn't true is found out in a few minutes
// Nothing Claude Code offers can change an environment from here. What Claude does offer: a link that opens a new cloud
// session with a message written in it and the environment chosen, and in such a session Claude shows the change on a card
// that the person accepts (code.claude.com/docs/en/web-quickstart "Pre-fill sessions", .../cloud-environments "Set up an
// environment with Claude"). By hand, in the environment's settings, stays there as the other way.
const JOB_SITES = ["*.greenhouse.io", "*.lever.co", "*.ashbyhq.com", "*.myworkdayjobs.com", "*.myworkdaysite.com", "*.smartrecruiters.com", "*.workable.com", "*.jobvite.com", "*.icims.com", "*.recruitee.com", "*.teamtailor.com", "*.personio.de", "*.personio.com", "*.bamboohr.com", "*.breezy.hr", "*.applytojob.com", "*.rippling.com", "*.successfactors.com", "*.successfactors.eu"];
let sitesCopied = "";
const SITES_Q = "Search even when job sites are blocked (used by the job search)"; // a saved answer, "Yes": the routine reads it (step 3) and searches without job sites
const ENV_ID = /^env_[A-Za-z0-9]{6,64}$/;
const sitesEnv = new Map(); // routine key -> "busy" | its cloud environment's id | "none"
let sitesBusy = false, sitesErr = "";
const sitesWithout = () => answers.some(x => normQ(x.q) === normQ(SITES_Q) && /^yes\b/i.test(String(x.a).trim()));
function sitesResult(r){ // the newest result: null when there is none, else {at: when it said job sites are blocked (0: it didn't), none: it brought no jobs}
  const f = latestFor(r.key), e = f && entries.get(f.id);
  return !f ? null : {at: e && !e.error && e.blocked === true ? fileTime(f, e) : 0, none: !(e && Array.isArray(e.items) && e.items.length)};
}
const sitesOkAt = r => Number(lsGet("sitesok:" + r.key) || 0); // when the person last said they allowed them
function sitesAsk(r){ // must job sites be allowed before the next search? "" | "first" (made on this computer, nothing searched yet) | "again" (the last search was blocked)
  if (!isShortlist(r) || sitesWithout()) return "";
  const x = sitesResult(r);
  if (!x) return lsGet("sitesask:" + r.key) && !sitesOkAt(r) ? "first" : "";
  return x.at && sitesOkAt(r) <= x.at ? "again" : "";
}
function sitesNoWait(r){ // the last search was blocked and that is settled since, or it stopped before it searched: the next one needn't wait 30 minutes
  const x = sitesResult(r);
  return !!x && x.at > 0 && (x.none || sitesOkAt(r) > x.at);
}
const blockedShortlist = () => routines.find(r => sitesAsk(r) || (isShortlist(r) && sitesWithout() && (sitesResult(r) || {}).at)) || null; // the one the note on top of the page is about
// What Claude is asked to add. Its card takes exact addresses only, no "*." (seen on a real account), so these are the ones the
// scanner and the routine read most. Every Workday employer has an address of its own: the scanner names the ones that person's jobs are on (sitesMore below), or JOB_SITES by hand.
const SITES_ASK = ["boards-api.greenhouse.io", "job-boards.greenhouse.io", "boards.greenhouse.io", "job-boards.eu.greenhouse.io", "api.lever.co", "api.eu.lever.co", "jobs.lever.co", "jobs.eu.lever.co", "api.ashbyhq.com", "jobs.ashbyhq.com", "jobs.smartrecruiters.com", "apply.workable.com", "jobs.workable.com", "ats.rippling.com", "www.amazon.jobs", "lifeattiktok.com", "api.lifeattiktok.com", "jobs.apple.com"];
const SITES_MSG = `Please let my Workamigo job search open job sites from this cloud environment. Change this environment, not a new one, and show me one change with all of these so I can accept it:
- Network access: Limited, with these ${SITES_ASK.length} exact addresses added to its Allowed domains: ${SITES_ASK.join(", ")}
- Keep everything it already has: its other domains, package managers, variables, secrets and setup script.
Never choose Full. If it already has Full access or already allows all of these (a wildcard such as *.lever.co counts), change nothing and tell me so.
Then always test it, also when nothing had to change (if I accepted a change, wait a minute first). Run: for u in https://boards-api.greenhouse.io/v1/boards/stripe "https://api.lever.co/v0/postings/palantir?mode=json&limit=1" https://api.ashbyhq.com/posting-api/job-board/ashby; do curl -s -o /dev/null -w "%{http_code} " "$u"; done
If it prints 200 three times, end with: Job sites are open. Go back to Workamigo and press Done. If not, tell me which address doesn't open yet. Do nothing else.`;
function sitesUrl(r, msg = SITES_MSG){ // claude.ai with that message written, in the environment this routine runs in; "" while that isn't known (or the app would refuse a link this long)
  const env = sitesEnv.get(r.key), u = `https://claude.ai/code?environment=${env}&prompt=${encodeURIComponent(msg).replace(/'/g, "%27")}`;
  return ENV_ID.test(env || "") && u.length <= 4000 ? u : "";
}
async function findSitesEnv(r){ // asked in Claude each time: the person may have moved the routine to another environment
  if (sitesEnv.has(r.key) || !canChat() || access !== "granted" || !trigOf(r)) return;
  sitesEnv.set(r.key, "busy");
  let env = "";
  try { const g = await remoteTrigger(await findClaude(), {action:"get", trigger_id:trigOf(r)}), t = (g && (g.trigger || g)) || {}; env = ((t.job_config || {}).ccr || {}).environment_id || ""; } catch {}
  sitesEnv.set(r.key, ENV_ID.test(env) ? env : "none"); render();
}
const sitesWait = r => sitesEnv.get(r.key) === "busy" || (!sitesEnv.has(r.key) && canChat() && (access === null || access === "granted")); // its environment is being looked up, or will be in a moment
const grp = (id, name, html) => `<details class="grp" data-grp="${id}"${openGrp.has(id) ? " open" : ""}><summary><b>${name}</b></summary><div class="grpbody">${html}</div></details>`;
const sitesList = (l = SITES_ASK) => `<p class="said">${l.join("<br>")}</p>`;
function sitesHand(r){ // the list to copy: the job sites, and the addresses outside them that Claude would be asked for (Amazon, Apple...) or that are suggested now
  const open = h => JOB_SITES.some(d => h.endsWith(d.slice(1)));
  return [...JOB_SITES, ...new Set([...SITES_ASK, ...((sitesMore(r) || {}).list || []).map(x => x[0])].filter(h => !open(h)))];
}
function sitesByHand(r){
  return `<ol class="steps"><li>Press <b>Open the routine</b>. On its page, open the menu next to its name and choose <b>Edit</b>.</li>
      <li>Under Trigger, click the cloud icon with your environment's name (for example Default). Not there? Look under Advanced settings, then General.</li>
      <li>Hover over that environment in the list and click the settings icon on its right.</li>
      <li>Under Network access, choose <b>Limited</b> and keep <b>Allow package managers</b> ticked. Press <b>Copy the job sites</b> here and add them to <b>Allowed domains</b>.</li>
      <li>Press <b>Save changes</b>, then close the Edit box and come back here.</li></ol>
    ${sitesCopied === "failed" ? sitesList(sitesHand(r)) : ""}
    <div class="links">${r.url ? claudeLink(r.url, "Open the routine", "btn") : ""}<button type="button" class="btn" data-act="copysites" data-key="${esc(r.key)}">${sitesCopied === "ok" ? "Copied" : "Copy the job sites"}</button></div>`;
}
function sitesNoteHtml(r, brief){ // brief: there are jobs to pick under it, so it is one line and its buttons, and the rest opens on a press
  const ask = sitesAsk(r), n = SITES_ASK.length, key = esc(r.key), said = sitesErr ? `<p class="err-msg">${esc(sitesErr)}</p>` : "", off = sitesBusy ? " disabled" : "";
  if (!ask) return `<div class="note"><p><b>Your searches can't open job sites.</b> You chose to search without them, so they find fewer jobs and more of those are closed.</p>${said}
    <div class="links"><button type="button" class="btn" data-act="sitesask" data-key="${key}"${off}>Allow job sites</button></div></div>`;
  if (ask && !sitesEnv.has(r.key)) setTimeout(() => findSitesEnv(r), 0);
  const url = sitesUrl(r), wait = sitesWait(r), go = canChat() ? "Done, find jobs" : "Done";
  const top = ask === "first" ? `<b>One thing before the first search: let Claude open job sites.</b> Claude's cloud blocks them until you allow them, and a search without them finds mostly closed jobs.`
    : sitesOkAt(r) ? `<b>Job sites are still blocked.</b> The search looked first and stopped, so it used very little. Allow them, then search again:`
    : `<b>Let your job shortlist open job sites.</b> Claude's cloud blocks them until you allow them, so the last search ${(sitesResult(r) || {}).none ? "brought no new jobs" : "couldn't check its jobs"}. The next one waits until you do. It takes about a minute, once:`;
  const steps = !url && !wait ? sitesByHand(r) : `<ol class="steps"><li>Press <b>Allow job sites</b>. Claude opens in your browser with the message already written. Send it. If it asks for a repository, choose none.</li>
      <li>Claude shows a card with the change. Check that it only adds the ${n} addresses below, and accept it.</li>
      <li>Come back here and press <b>${go}</b>.</li></ol>`;
  const buttons = `<div class="links">${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">Allow job sites</a>` : wait ? `<button type="button" class="btn primary" disabled>Allow job sites</button>` : brief && r.url ? claudeLink(r.url, "Open the routine", "btn primary") : ""}<button type="button" class="btn" data-act="sitesdone" data-key="${key}"${off}>${go}</button><button type="button" class="textbtn" data-act="siteswithout" data-key="${key}"${off}>Search without them</button></div>`;
  if (brief) return `<div class="note sites"><p><b>${sitesOkAt(r) ? "Job sites are still blocked." : "The last search couldn't open job sites."}</b> Allow them for the next one.</p>${said}
    ${buttons}
    ${grp("sites-how", "How to allow them", `${steps}${url || wait ? `<p><b>The ${n} addresses</b></p>${sitesList()}<p><b>Do it by hand instead</b> (this also allows Workday and more)</p>${sitesByHand(r)}` : `<p><b>The ${sitesHand(r).length} job sites</b></p>${sitesList(sitesHand(r))}`}`)}</div>`;
  return `<div class="note sites"><p>${top}</p>
    ${steps}${said}
    ${buttons}
    ${url || wait ? grp("sites-list", `The ${n} addresses`, sitesList()) + grp("sites-hand", "Do it by hand instead (this also allows Workday and more)", sitesByHand(r)) : grp("sites-list", `The ${sitesHand(r).length} job sites`, sitesList(sitesHand(r)))}</div>`;
}
// Job sites that THIS person's jobs were on and the cloud refused: the scanner names them (its line "- SITES TO ALLOW:") and the routine
// copies them into the result as "sites": {host: how many jobs}. That is text from a run that read strangers' pages, so only a host that
// is on SITES_BY or SITES_ONE (the same lists the scanner holds) and a whole number of jobs from 1 to 9999 are believed, at most 12 hosts.
const SITES_BY = ["greenhouse.io", "lever.co", "ashbyhq.com", "myworkdayjobs.com", "myworkdaysite.com", "smartrecruiters.com", "workable.com", "jobvite.com", "icims.com", "recruitee.com", "teamtailor.com", "personio.de", "personio.com", "bamboohr.com", "breezy.hr", "applytojob.com", "rippling.com", "successfactors.com", "successfactors.eu", "oraclecloud.com", "eightfold.ai"];
const SITES_ONE = ["www.amazon.jobs", "amazon.jobs", "jobs.apple.com", "lifeattiktok.com", "api.lifeattiktok.com", "jobs.bytedance.com", "recruiting.paylocity.com", "recruiting.ultipro.com", "recruiting2.ultipro.com", "workforcenow.adp.com", "app.dover.io", "apply.careers.microsoft.com", "careers.skyworksinc.com", "lucidmotors.com", "seagatecareers.com", "careers.nintendo.com", "ursamajor.com", "www.equipmentshare.com"];
const SITES_NEVER = ["api.smartrecruiters.com", "www.metacareers.com", "careers.formlabs.com", "bmo.wd3.myworkdayjobs.com"]; // their robots.txt or a past test says no
const sitesHostOk = h => typeof h === "string" && h.length <= 100 && !SITES_NEVER.includes(h) && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && !h.includes("..") && (SITES_ONE.includes(h) || SITES_BY.some(d => h.endsWith("." + d)));
function sitesSeen(x){ // [[host, jobs]], most jobs first; anything that isn't believed is left out without an error
  if (!x || typeof x !== "object" || Array.isArray(x)) return [];
  const out = [];
  for (const h of Object.keys(x).slice(0, 200)){ const n = x[h]; if (sitesHostOk(h) && typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 9999) out.push([h, n]); }
  return out.sort((a, b) => b[1] - a[1]).slice(0, 12);
}
const sitesSet = k => { try { const v = JSON.parse(lsGet(k) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } }; // host -> when
function sitesMore(r){ // the suggestion for this shortlist: null, or {list: [[host, jobs]], jobs, still: some of them were allowed already and the search still met them}
  if (!isShortlist(r) || sitesAsk(r) || (sitesResult(r) || {}).at) return null; // the card for blocked job sites comes first; never both
  const f = latestFor(r.key), e = f && entries.get(f.id);
  if (!e || e.error || e.blocked === true) return null;
  const at = fileTime(f, e), no = sitesSet("sitesno:" + r.key), asked = sitesSet("sitesasked:" + r.key);
  const list = sitesSeen(e.sites).filter(([h]) => !Object.hasOwn(no, h) && !(Object.hasOwn(asked, h) && at <= Number(asked[h]))); // not now; asked for, and nothing newer yet
  return list.length ? {list, jobs: list.reduce((s, x) => s + x[1], 0), still: list.some(([h]) => Object.hasOwn(asked, h))} : null;
}
const suggestedShortlist = () => (blockedShortlist() ? null : routines.find(r => sitesMore(r)) || null);
function sitesMoreMsg(hosts){ // like SITES_MSG, for exactly these hosts; the test tells the cloud's own refusal (curl says "CONNECT tunnel failed") from a site's 403 or 429, which the site answers itself
  return `Please let my Workamigo job search open more job sites from this cloud environment. Change this environment, not a new one, and show me one change with all of these so I can accept it:
- Network access: Limited, with these ${hosts.length} exact addresses added to its Allowed domains: ${hosts.join(", ")}
- Keep everything it already has: its other domains, package managers, variables, secrets and setup script.
Never choose Full. If it already has Full access or already allows all of these (a wildcard such as *.lever.co counts), change nothing and tell me so.
Then always test it, also when nothing had to change (if I accepted a change, wait a minute first). Run: for h in ${hosts.join(" ")}; do echo "$h $(curl -sS -o /dev/null -m 20 -w "%{http_connect}" "https://$h/" 2>/dev/null)"; done
The number is the answer of this environment's network, not of the site: 200 means the address is open (the site itself may still answer 403 or 429 to a script, and that is fine), 403 (curl also says "CONNECT tunnel failed") means this environment still refuses it.
If every line says 200, end with: Job sites are open. Go back to Workamigo. If some say 403, tell me which address doesn't open yet. Do nothing else.`;
}
function sitesMoreHtml(r){
  const m = sitesMore(r); if (!m) return "";
  const key = esc(r.key), n = m.list.length, hosts = m.list.map(x => x[0]), url = sitesUrl(r, sitesMoreMsg(hosts)), wait = sitesWait(r);
  if (!sitesEnv.has(r.key)) setTimeout(() => findSitesEnv(r), 0);
  const word = plural(n, "site"), jobs = plural(m.jobs, "job");
  const go = url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener" data-act="sitesmore" data-key="${key}">Allow ${n === 1 ? "this site" : "these " + word}</a>` : wait ? `<button type="button" class="btn primary" disabled>Allow ${n === 1 ? "this site" : "these " + word}</button>` : r.url ? claudeLink(r.url, "Open the routine", "btn primary") : "";
  return `<div class="note sites more"><p><b>${m.still ? `${jobs} that ${m.jobs === 1 ? "fits you is" : "fit you are"} still on ${word} Claude can't open.` : `${jobs} that ${m.jobs === 1 ? "fits you is" : "fit you are"} on ${word} Claude can't open yet.`}</b> Allow ${n === 1 ? "it" : "them"} and your next search can check ${m.jobs === 1 ? "it" : "them"}. Nothing changes for this list.</p>
    <div class="links">${go}<button type="button" class="textbtn" data-act="sitesnot" data-key="${key}">Not now</button></div>
    ${grp("sites-more", "The sites and how to allow them by hand", `<p class="said">${m.list.map(([h, c]) => `${esc(h)} · ${plural(c, "job")}`).join("<br>")}</p><p>${go ? "Press the button above, send the message in Claude and accept the change it shows. " : ""}By hand, the list you copy holds these and all the other job sites:</p>${sitesByHand(r)}`)}</div>`;
}
function sitesMoreSay(key, how){ // "go": they were sent to Claude; "not": not now. Both are remembered per host, so only a new host brings it back
  const r = routines.find(x => x.key === key), m = r && sitesMore(r); if (!m) return;
  const k = (how === "go" ? "sitesasked:" : "sitesno:") + key, f = latestFor(key), e = f && entries.get(f.id), was = sitesSet(k), now = Math.max(Date.now(), (f && e ? fileTime(f, e) : 0) + 1);
  for (const [h] of m.list) was[h] = now;
  lsSet(k, JSON.stringify(Object.fromEntries(Object.entries(was).sort((a, b) => b[1] - a[1]).slice(0, 100))));
  render();
}
// What the person said about job sites. "allowed": they accepted the change. "without": search anyway; kept as a saved answer,
// because the routine has to know it too. "ask": back to the question. true: it is kept.
async function sitesSay(r, how){
  if (sitesBusy) return false;
  const n = normQ(SITES_Q), was = answers, x = sitesResult(r);
  sitesBusy = true; sitesErr = ""; render();
  try {
    if (how === "without" || sitesWithout()){
      await loadAnswersNow();
      answers = answers.filter(y => normQ(y.q) !== n).concat(how === "without" ? {q:SITES_Q, a:"Yes", at:new Date().toISOString()} : []);
      await saveAnswers();
    }
    if (how === "allowed") lsSet("sitesok:" + r.key, String(Math.max(Date.now(), ((x && x.at) || 0) + 1)));
    if (how === "ask"){ lsSet("sitesok:" + r.key, null); sitesEnv.delete(r.key); }
    return true;
  } catch { answers = was; lsSet("answers", JSON.stringify(answers)); sitesErr = "That couldn't be saved in your Google Drive, so nothing was started. Try again."; return false; } // without it the routine would stop again
  finally { sitesBusy = false; render(); }
}
async function sitesGo(key, how){ // the buttons of the note: say it, then search
  const r = routines.find(x => x.key === key), first = r && sitesAsk(r) === "first";
  if (!r || !(await sitesSay(r, how)) || how === "ask") return;
  await runNow(key);
  if (HOST && first && !runNowState.get(key)) lsSet("sixFirst", key); // the app says so when the first list arrives (sixWatch)
}
