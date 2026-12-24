// Job links: every shortlist link is opened from this computer before the job shows, and jobs that have closed are
// hidden. Greenhouse, Lever, Workday and SmartRecruiters say through their public job APIs whether a job is still open.
// Any other link is opened and read: a missing page (Ashby's answer 404 once a job is gone), a jump to an error page or
// to a general jobs page, a SAP SuccessFactors job page without its job, or words like "job not found" in English,
// German, French, Spanish, Italian, Dutch or Portuguese. A page that can't be read (blocked, or drawn by script) is
// marked "Not checked" instead. Only the link itself is sent, to the site it points at.
const LINK_OK_RE = /^https:\/\/[A-Za-z0-9.-]+([\/?#][\x21-\x7E]*)?$/; // curl gets it as one argument, with no shell in between
const CLOSED_RE = /no longer (accepting|available|active|open|listed)|(job|position|posting|page) (was )?not found|(position|job|role) (has been )?(filled|closed)|this (job|position|posting|role) (has )?(closed|expired|been (removed|taken down))|this (job|position|posting|role|vacancy|listing|opportunity)( posting| listing)? has (closed|expired|been (removed|taken down|filled))|there are currently no open positions? matching your search|job (has )?expired|may have been taken down|(job|position|posting|vacancy) you('re| are) looking for (is no longer|could not be found|was not found|does not exist|doesn't exist)|\b(diese|die) (stelle|stellenanzeige|stellenangebot|stellenausschreibung|ausschreibung|anzeige|position|vakanz|jobanzeige)\b[^.!?,;:]{0,40}\bnicht (mehr )?(verfügbar|anzeigen|aktiv|online|ausgeschrieben)|\b(stelle|position|vakanz) (ist|wurde) (bereits |schon )?(besetzt|vergeben)|bewerbungsfrist (ist )?(abgelaufen|beendet)|\b(cette|l['’]) ?(offre|annonce)[^.!?,;:]{0,40}(n['’]est plus|a été pourvue|est pourvue|a expiré|est expirée|n['’]existe plus)|\b(ce|le) poste[^.!?,;:]{0,40}(n['’]est plus|a été pourvu|est pourvu|n['’]existe plus)|\b(esta|la) (oferta|vacante|posici[oó]n)( de (empleo|trabajo))?[^.!?,;:]{0,40}(ya no (est[aá]|se encuentra) (disponible|activa)|no est[aá] disponible|ha (expirado|caducado|finalizado|sido cubierta|sido cerrada)|ya no existe|est[aá] cerrada)|\b(este|el) (puesto|empleo|anuncio)[^.!?,;:]{0,40}(ya no (est[aá]|se encuentra) disponible|ha (expirado|caducado|sido cubierto|sido cerrado)|ya no existe)|\b(questa|quest['’]|l['’]) ?(offerta|posizione|annuncio)[^.!?,;:]{0,40}(non (è|e) più (disponibile|attiv[ao]|valid[ao])|(è|e) (scadut[ao]|chius[ao]))|\b(deze|de) vacature[^.!?,;:]{0,40}(niet meer (beschikbaar|actief|online)|is (gesloten|vervuld|verlopen))|\b(esta|a) (vaga|oferta)[^.!?,;:]{0,40}(não está (mais )?disponível|já não está disponível|foi encerrada|está encerrada|expirou|foi preenchida)/i;
const ENTITIES = {nbsp:" ", amp:"&", apos:"'", quot:'"', rsquo:"’", lsquo:"‘", auml:"ä", ouml:"ö", uuml:"ü", szlig:"ß", eacute:"é", egrave:"è", ecirc:"ê", agrave:"à", acirc:"â", ccedil:"ç", ocirc:"ô", ucirc:"û", icirc:"î", aacute:"á", iacute:"í", oacute:"ó", uacute:"ú", ntilde:"ñ", ograve:"ò", igrave:"ì", ugrave:"ù", atilde:"ã", otilde:"õ"};
function pageText(h){ // the words a person sees: no scripts, styles or tags, and &uuml; read as ü
  return String(h).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (s, n) => { const c = /^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+);/gi, (s, n) => ENTITIES[n.toLowerCase()] || s).replace(/\s+/g, " ").trim();
}
function curlUrl(u){ try { return String(u).trim().replace(/[^\x21-\x7E]+/g, s => encodeURI(s)); } catch { return ""; } } // é or a space as %XX, like a browser sends it
let jobLinks = null; // url -> {s:"open"|"dead"|"unknown", at}
const linkBusy = new Set(), linkQueue = [];
let draining = false;
function linksMap(){ if (!jobLinks){ try { jobLinks = JSON.parse(lsGet("joblinks") || "{}") || {}; } catch { jobLinks = {}; } } return jobLinks; }
const linkOk = u => { const c = curlUrl(u); if (c.length > 2000 || !LINK_OK_RE.test(c)) return false; const h = c.slice(8).split(/[\/?#]/)[0].toLowerCase(); return /\.([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(h) && !/(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h); }; // a named site, never this computer or its network
const isShortlist = r => !!r && (r.action === "fill" || r.action === "cover_letters" || /shortlist/.test(r.key || ""));
function jobGone(it){ const x = it && it.url && linksMap()[it.url]; return !!x && x.s === "dead"; }
function jobUnchecked(it){ const x = it && it.url && canChat() && access === "granted" && linksMap()[it.url]; return !!x && x.s === "unknown"; }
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
    linkBusy.add(it.url); linkQueue.push(it.url); jobTitles.set(curlUrl(it.url), it.role || "");
  }
  if (mark) lsSet("joblinks", JSON.stringify(m));
  if (linkQueue.length && !draining) setTimeout(drainLinks, 0);
}
async function drainLinks(){
  if (draining) return;
  draining = true;
  while (linkQueue.length){
    const batch = linkQueue.splice(0, 4), res = await Promise.all(batch.map(u => checkLink(u).catch(() => null)));
    const m = linksMap();
    batch.forEach((u, i) => { linkBusy.delete(u); m[u] = {s: res[i] || "unknown", at: Date.now()}; });
    const keep = Object.entries(m).sort((a, b) => b[1].at - a[1].at).slice(0, 400); jobLinks = Object.fromEntries(keep);
    lsSet("joblinks", JSON.stringify(jobLinks));
    render();
  }
  draining = false;
  translatePostings();
}
function curlGet(url){ // curl gets the link as one argument, with no shell in between, so no character in it is special
  return new Promise(resolve => {
    let head = "", tail = "", done = false, child = null, timer = null;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer);
      const out = head + tail, i = out.lastIndexOf("\n"), [code, last] = out.slice(i + 1).split(" ");
      resolve({code: Number(code) || 0, last: last || url, text: out.slice(0, Math.max(0, i))});
    };
    timer = setTimeout(() => { if (child) child.kill().catch(() => {}); finish(); }, 20000);
    try { child = desk.childProcess.spawn(CURL(), ["-sL", "-m", "15", "--max-redirs", "6", "--proto", "=https", "--proto-redir", "=https", "-A", "Mozilla/5.0", "-w", "\\n%{http_code} %{url_effective}", url]); }
    catch { return finish(); }
    child.stdout.on("data", c => { if (head.length < 3e6) head += c; else tail = (tail + c).slice(-600); });
    child.on("error", finish);
    child.on("close", finish);
    child.stdin.end().catch(() => {});
  });
}
async function checkLink(u){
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
  if (m) return api(`https://api.smartrecruiters.com/v1/companies/${m[1]}/postings/${m[2]}`);
  m = /[?&]gh_jid=(\d+)/.exec(u); // a company's own page for a Greenhouse job: its Greenhouse board usually has the company's name
  const brand = m && (/^https:\/\/(?:[a-z0-9-]+\.)*?([a-z0-9-]+)\.(?:com|io|ai|co|org|net|dev|app|tech|co\.uk|de|fr|es|it|nl|eu)(?:[\/?#]|$)/i.exec(u) || [])[1];
  if (brand && (await api(`https://boards-api.greenhouse.io/v1/boards/${brand.toLowerCase()}/jobs/${m[1]}?pay_transparency=true`)) === "open") return "open";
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
// Routines run in a Claude cloud environment, and the Default one blocks job sites. The shortlist says so in its result
// ("blocked"), and the page shows how to allow them once: Limited network access plus these job-board domains.
const JOB_SITES = ["*.greenhouse.io", "*.lever.co", "*.ashbyhq.com", "*.myworkdayjobs.com", "*.myworkdaysite.com", "*.smartrecruiters.com", "*.workable.com", "*.jobvite.com", "*.icims.com", "*.recruitee.com", "*.teamtailor.com", "*.personio.de", "*.personio.com", "*.bamboohr.com", "*.breezy.hr", "*.applytojob.com", "*.rippling.com", "*.successfactors.com", "*.successfactors.eu"];
let sitesCopied = "";
function blockedShortlist(){ // the shortlist whose newest result says job sites are blocked
  return routines.find(r => { const f = latestFor(r.key), e = f && entries.get(f.id); return e && !e.error && e.blocked === true; }) || null;
}
function sitesNoteHtml(r){
  return `<div class="note"><p><b>Let your job shortlist open job sites.</b> Claude's cloud blocks job sites until you allow them, so your shortlist can't check that its jobs are still open.${canChat() ? ` ${APP_NAME} hides the closed ones meanwhile.` : ""} Allowing them takes 2 minutes, once:</p>
    <ol class="steps"><li>Press <b>Open the routine</b>. On its page, open the menu next to its name and choose <b>Edit</b>.</li>
      <li>Under Trigger, click the cloud icon with your environment's name (for example Default). Not there? Look under Advanced settings, then General.</li>
      <li>Hover over that environment in the list and click the settings icon on its right.</li>
      <li>Under Network access, choose <b>Limited</b> and keep <b>Allow package managers</b> ticked. Press <b>Copy the job sites</b> here and paste them into <b>Allowed domains</b>.</li>
      <li>Press <b>Save changes</b>, then close the Edit box. Its next run can open job sites.</li></ol>
    ${sitesCopied === "failed" ? `<p class="said">${JOB_SITES.join("<br>")}</p>` : ""}
    <div class="links">${r.url ? claudeLink(r.url, "Open the routine", "btn primary") : ""}<button type="button" class="btn" data-act="copysites">${sitesCopied === "ok" ? "Copied" : "Copy the job sites"}</button></div></div>`;
}
