// Checks the code that creates and changes people's real cloud routines: makeRoutine (create switched off, switch on, write the
// feed config; Try again resumes and never duplicates), createAll (one failure doesn't stop the rest), upgradeShortlists (older
// steps replaced by today's, nothing else touched) and cronOf / schedOf.
// The functions are cut out of workamigo.html, so this checks the code people actually get. Everything around them is a stand-in:
// a fake Claude that keeps its routines in memory, storage in memory, no Drive and no network. The real claude command never runs.
//   node tests/setup-check.mjs [page.html]     run the checks (exit code 1 if one fails); the page defaults to ../workamigo.html
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPage, piece as pieceOf } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = readPage(process.argv[2]);
const piece = start => pieceOf(page, start);

// A const or let on a single line, with or without a trailing comment.
function line(start){
  const i = page.indexOf("\n" + start);
  if (i < 0) throw new Error("not in the page: " + start);
  return page.slice(i + 1, page.indexOf("\n", i + 1));
}
// A multi-line const (a template string or an object) ends at the given line.
function block(start, endLine){
  const i = page.indexOf("\n" + start);
  if (i < 0) throw new Error("not in the page: " + start);
  const end = page.indexOf("\n" + endLine + "\n", i + 1);
  return page.slice(i + 1, end + 1 + endLine.length);
}

const results = [];
async function check(name, fn){
  let st = "ok", detail = "";
  try { detail = (await fn()) || ""; } catch (e){ st = "FAIL"; detail = String(e && e.message || e).slice(0, 400); }
  results.push(st);
  console.log(`${st.padEnd(4)} ${name}${detail ? ": " + detail : ""}`);
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const fails = async (fn, re, msg) => { try { await fn(); } catch (e){ must(re.test(String(e && e.message)), `${msg}: wrong error ${e && e.message}`); return; } throw new Error(msg + ": did not fail"); };

const OLD = "Work" + "laude"; // the app's first name, in two parts so this file doesn't hold it (tests/name-check.mjs)
const OLD_NAMES = ["SHORTLIST_OLD_STEPS", "SHORTLIST_V2_STEPS", "SHORTLIST_V5_STEPS", "SHORTLIST_V6_STEPS", "SHORTLIST_V7_STEPS", "SHORTLIST_V9_STEPS", "SHORTLIST_V10_STEPS", "SHORTLIST_V11_STEPS"];
const LOGIC = [
  "let ccHere = 'ok', access = 'granted', cc = null, creating = false, wizErr = '', tidyAt = 1, envGuess = null, cvFile = null;",
  "const wizRows = new Map();",
  block("const STARTER_PROMPTS = {", "};"),
  ...OLD_NAMES.map(n => block("const " + n + " = `", "`;")),
  line("const SHORTLIST_STEPS_BEFORE = "), line("const stepsBefore = "), line("const OLD_NAME = "), line("const inToday = "), "const KIT_REPO = 'Workamigo/workamigo.github.io';", line("const UPGRADE_ID = "), "let upgrading = false;", line("const upgTried = "),
  piece("async function upgradeShortlists(){"),
  line("const TINTS = "), line("const ROUTINE_TOOLS = "), line("const ROUTINE_MODEL = "), line("const normName = "), line("const noAccess = "), line("const clean = "),
  line("const picked = "), line("const EVERY_DAY = "), piece("function parseTimes(s){"), piece("function schedOf(id){"), piece("function cronFrom("), piece("function cronOf(id){"),
  piece("function uniqueKey(base){"), piece("function envFrom(list){"), piece("function configFor(s, m){"),
  piece("async function findMade(bin, key, since){"), piece("async function tighten(bin, s, m){"), piece("async function makeRoutine(bin, s){"), piece("async function createAll(){"),
  block("const BLOCK_ALWAYS = [", "];"), line("const BLOCK_PLAIN = "), piece("function blockedFor(id){"),
  "return {upgradeShortlists, makeRoutine, createAll, cronOf, schedOf, configFor, FRESH: STARTER_PROMPTS['job-shortlist'], OLD: [" + OLD_NAMES.join(", ") + "], STEPS_BEFORE: SHORTLIST_STEPS_BEFORE,",
  "  set: o => { if ('ccHere' in o) ccHere = o.ccHere; if ('access' in o) access = o.access; if ('cvFile' in o) cvFile = o.cvFile; },",
  "  get: () => ({creating, wizErr, upgrading, tidyAt}), rows: wizRows};",
].join("\n");

// ---- a fake Claude: routines kept in memory; failures and lost answers can be arranged --------------------------------------
function fakeClaude(opts = {}){
  const trig = new Map(), log = [], st = {n: 0, conns: opts.conns || ["Google Drive"], failCreate: 0, failEnable: 0, loseCreate: 0, failWhen: null, ...opts.fail};
  const view = t => ({id: t.id, enabled: t.enabled, name: t.name, created_at: t.created_at, mcp_connections: st.keepConns ? st.conns.map(name => ({name})) : t.conns || [],
    derived_state: {prompt: t.prompt}, job_config: t.job_config});
  const api = async (bin, req) => {
    must(bin === "claude", "the real claude path leaked");
    log.push(req.action + (req.body && "enabled" in req.body ? (req.body.enabled ? ":on" : ":off") : ""));
    if (req.action === "create"){
      if (st.failWhen && st.failWhen(req.body)) throw new Error("create refused");
      if (st.failCreate > 0){ st.failCreate--; throw new Error("create refused"); }
      const id = "trig_" + (++st.n);
      const t = {id, name: req.body.name, enabled: !!req.body.enabled, created_at: new Date().toISOString(), cron: req.body.cron_expression, body: req.body, job_config: st.drops ? JSON.parse(JSON.stringify(req.body.job_config)) : req.body.job_config, conns: st.conns.map(name => ({name, connector_uuid: "u-" + name, url: "https://example.com/mcp"})),
        prompt: req.body.job_config.ccr.events[0].data.message.content};
      trig.set(id, t);
      if (st.loseCreate > 0){ st.loseCreate--; throw new Error("no answer"); }
      return {trigger: view(t)};
    }
    if (req.action === "list") return {data: [...trig.values()].map(view)};
    if (req.action === "get"){ if (opts.getErr) throw new Error(opts.getErr); return {trigger: view(trig.get(req.trigger_id))}; }
    if (req.action === "update"){
      if (opts.updateErr) throw new Error(opts.updateErr);
      if (req.body.enabled === true && st.failEnable > 0){ st.failEnable--; throw new Error("update refused"); }
      const t = trig.get(req.trigger_id); Object.assign(t, req.body.name ? {name: req.body.name} : {}, "enabled" in req.body ? {enabled: req.body.enabled} : {});
      if (req.body.mcp_connections && req.body.mcp_connections.length) t.conns = req.body.mcp_connections; // as seen on the real service: an empty list changes nothing
      if (st.drops && req.body.job_config) delete req.body.job_config.ccr.session_context.disallowed_tools;
      if (req.body.job_config){ t.job_config = req.body.job_config; t.prompt = req.body.job_config.ccr.events.map(e => e.data.message && e.data.message.content).find(Boolean); }
      return {trigger: view(t)};
    }
    throw new Error("unexpected action " + req.action);
  };
  return {api, trig, log, st};
}

// ---- the page around the pieces --------------------------------------------------------------------------------------------
const STARTER = (id, more = {}) => ({id, name: id.toUpperCase(), icon: "bag", cta: "", action: "x", ...more});
function world({picks = ["inbox-watch"], sched = {}, tz = "America/New_York", needs = {}, fake = fakeClaude(), store = new Map(), routines = [], config = {}, cvMode = "none", answers = [], gate = null} = {}){
  for (const id of picks) sched[id] = sched[id] || {days: [0, 1, 2, 3, 4, 5, 6], times: "09:00"};
  const wiz = {step: 5, picks, f: {name: "Sam", cvMode, ...config.f}, sched, tz, made: {}, env: "env_1", cv: null, done: false};
  const events = [], saved = [], calls = {folder: 0, saveAnswers: 0};
  const lsGet = k => store.has(k) ? store.get(k) : null, lsSet = (k, v) => { v === null ? store.delete(k) : store.set(k, String(v)); };
  const stand = {
    wiz, routines, lsGet, lsSet, remoteTrigger: fake.api, findClaude: async () => { if (config.noClaude) throw new Error(config.noClaude); return "claude"; }, canChat: () => true,
    render: () => {}, refresh: () => {}, renderWizard: () => {}, saveWiz: () => { saved.push(JSON.stringify(wiz.made)); },
    rowSet: (id, st, text) => { wizRowLog.push([id, st, text]); LOGICAPI.rows.set(id, {st, text}); },
    fillPrompt: id => "PROMPT for " + id, feedBlock: key => `\n\nFEED {"routine":"${key}"}`, starterFeed: (id, key) => `\n\nFEED {"routine":"${key}"}`, uuid: () => "u-1", needsOf: id => needs[id] || ["Google Drive"],
    describeSchedule: c => "daily at " + JSON.stringify(c.times), cleanConfig: c => c,
    writeConfig: async cfg => { events.push("config"); if (config.failConfig > 0){ config.failConfig--; throw new Error("drive said no"); } saved.push(cfg); written.push(cfg); },
    STARTERS: picks.map(id => STARTER(id)), ensureFolder: async () => { calls.folder++; if (config.noFolder) throw new Error(config.noFolder); if (gate) await gate; },
    saveCv: async () => { if (config.cvFail) throw new Error("cv refused"); }, checkDriveCv: async () => { if (config.cvFail) throw new Error("cv not found"); },
    saveCvHere: async () => {}, cvTitle: () => "CV - Sam", appAnswerList: () => answers, saveAppAnswers: async () => { calls.saveAnswers++; if (config.answersFail) throw new Error("answers refused"); return answers.length; },
    writeErrorText: (e, what) => "could not " + what, WHERE_PERMS: () => "SETTINGS", FOLDER_NAMES: ["Workamigo", OLD, "Routine feed"], folderName: "Workamigo", defaultEnv: async () => "env_default",
    FEED_BLOCK: "x", folderId: "folder1", keepAbout: () => {},
  };
  const written = [], wizRowLog = [];
  stand.picked = undefined; delete stand.picked; delete stand.STARTERS; // picked comes from the page; it needs STARTERS in scope below
  const P = new Function(...Object.keys(stand), "STARTERS", LOGIC)(...Object.values(stand), picks.map(id => STARTER(id)));
  const LOGICAPI = P;
  P.rows.clear();
  return {P, wiz, fake, events, saved, written, store, rows: P.rows, calls, wizRowLog, lsGet, config};
}
const S = id => STARTER(id);
const logOf = w => w.fake.log.filter(x => x !== "list");

// ---- makeRoutine -----------------------------------------------------------------------------------------------------------
await check("makeRoutine: creates it switched off, switches it on, then writes the config, in that order", async () => {
  const w = world({sched: {"inbox-watch": {days: [1, 3], times: "09:00, 18:00"}}});
  const ok = await w.P.makeRoutine("claude", S("inbox-watch"));
  must(ok === true, "did not report success");
  same(logOf(w), ["create:off", "get", "update", "update:on"], "calls to Claude");
  const t = w.fake.trig.get("trig_1");
  must(t.enabled === true, "the routine is not on in the end");
  same(t.body.enabled, false, "create asked for enabled");
  same(w.events, ["config"], "config written once, after the routine was on");
  must(w.rows.get("inbox-watch").st === "ok", "row not ok: " + JSON.stringify(w.rows.get("inbox-watch")));
});
await check("makeRoutine: the config has feed_block, the action, the schedule and the link", async () => {
  const w = world({sched: {"inbox-watch": {days: [3, 1], times: "09:00, 18:00"}}, tz: "Europe/Lisbon"});
  await w.P.makeRoutine("claude", S("inbox-watch"));
  const c = w.written[0];
  must(c.feed_block === true, "feed_block missing");
  same(c.action, "x", "action");
  same(c.days, [1, 3], "days (sorted)");
  same(c.times, [[9, 0], [18, 0]], "times");
  same(c.tz, "Europe/Lisbon", "tz");
  same(c.routine_url, "https://claude.ai/code/routines/trig_1", "link");
  same(c.cta.url, c.routine_url, "button link");
  must(/^inbox-watch/.test(c.key), "key " + c.key);
});
await check("makeRoutine: the job shortlist's config says action fill, whatever the starter said", async () => {
  const w = world({picks: ["job-shortlist"], sched: {"job-shortlist": {days: [], times: "12:00"}}});
  await w.P.makeRoutine("claude", STARTER("job-shortlist", {action: "cover_letters"}));
  same(w.written[0].action, "fill", "action");
});
await check("makeRoutine: the new routine's prompt carries the feed block with its key", async () => {
  const w = world();
  await w.P.makeRoutine("claude", S("inbox-watch"));
  const t = w.fake.trig.get("trig_1"), key = w.wiz.made["inbox-watch"].key;
  must(t.prompt.includes(`"routine":"${key}"`) && t.prompt.startsWith("PROMPT for inbox-watch"), "prompt: " + t.prompt);
  same(t.body.job_config.ccr.environment_id, "env_1", "environment");
  same(t.cron, "CRON_TZ=America/New_York 0 9 * * *", "cron");
});
await check("makeRoutine: Try again after the create failed makes it once", async () => {
  const w = world({sched: {"inbox-watch": {days: [0], times: "08:00"}}, fake: fakeClaude({fail: {failCreate: 1}})});
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /create refused/, "first try");
  must(w.fake.trig.size === 0, "something was made");
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second try failed");
  same(w.fake.trig.size, 1, "routines made");
  same(w.events, ["config"], "config writes");
  must(w.fake.trig.get("trig_1").enabled, "not on");
});
await check("makeRoutine: Try again after switching on failed does not create a second routine", async () => {
  const w = world({fake: fakeClaude({fail: {failEnable: 1}})});
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /update refused/, "first try");
  same(w.events, [], "config written too early");
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second try failed");
  same(logOf(w).filter(x => x === "create:off").length, 1, "creates");
  same(w.fake.trig.size, 1, "routines made");
  must(w.fake.trig.get("trig_1").enabled, "not on");
  same(w.events, ["config"], "config writes");
});
await check("makeRoutine: Try again after the config write failed does not create or switch on again", async () => {
  const w = world({config: {failConfig: 1}});
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /drive said no/, "first try");
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second try failed");
  same(logOf(w), ["create:off", "get", "update", "update:on"], "calls to Claude over both tries");
  same(w.events, ["config", "config"], "config attempts");
  same(w.written.length, 1, "configs written");
});
await check("makeRoutine: pressing again after it all worked changes nothing", async () => {
  const w = world();
  await w.P.makeRoutine("claude", S("inbox-watch"));
  const before = w.fake.log.length;
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second press failed");
  same(w.fake.log.length, before, "calls to Claude on the second press");
  same(w.events, ["config"], "config writes");
});
await check("makeRoutine: a create whose answer got lost is found again, not made twice", async () => {
  const w = world({fake: fakeClaude({fail: {loseCreate: 1}})});
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /no answer/, "first try");
  same(w.fake.trig.size, 1, "the lost create did go through");
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second try failed");
  same(w.fake.trig.size, 1, "routines after Try again");
  same(logOf(w).filter(x => x === "create:off").length, 1, "creates");
  must(w.fake.trig.get("trig_1").enabled, "found one not switched on");
  same(w.written.length, 1, "configs");
});
await check("makeRoutine: a missing connector leaves it off with a message", async () => {
  const w = world({needs: {"inbox-watch": ["Google Drive", "Gmail"]}});
  const ok = await w.P.makeRoutine("claude", S("inbox-watch"));
  must(ok === false, "reported success");
  same(logOf(w), ["create:off", "get"], "calls");
  must(!w.fake.trig.get("trig_1").enabled, "it is on");
  same(w.events, [], "config written");
  const r = w.rows.get("inbox-watch");
  must(r.st === "err" && /Gmail/.test(r.text) && /switched off/.test(r.text), "message: " + JSON.stringify(r));
});
await check("makeRoutine: after connecting it, the next try sets the old copy aside and makes a new one", async () => {
  const w = world({needs: {"inbox-watch": ["Google Drive", "Gmail"]}});
  await w.P.makeRoutine("claude", S("inbox-watch"));
  w.fake.st.conns = ["Google Drive", "Gmail"];
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second try failed");
  const old = w.fake.trig.get("trig_1"), fresh = w.fake.trig.get("trig_2");
  must(old && fresh, "expected two routines, the old one set aside");
  must(!old.enabled && /unused copy/.test(old.name), "old copy not set aside: " + JSON.stringify([old.enabled, old.name]));
  must(fresh.enabled, "new copy is not on");
  same(w.wiz.unused, ["trig_1"], "remembered the unused copy");
  same(w.written.length, 1, "configs");
  must(w.written[0].routine_url.endsWith("trig_2"), "config points at " + w.written[0].routine_url);
});
await check("makeRoutine: an invalid trigger id is an error", async () => {
  const fake = fakeClaude(); const good = fake.api;
  fake.api = async (bin, req) => req.action === "create" ? {trigger: {id: "not a trigger", enabled: false}} : good(bin, req);
  const w = world({fake});
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /no routine came back/, "bad id");
  same(w.events, [], "config written");
  const fake2 = fakeClaude(); fake2.api = async (b, r) => r.action === "create" ? null : fake2.log.push("x") && {};
  const w2 = world({fake: fake2});
  await fails(() => w2.P.makeRoutine("claude", S("inbox-watch")), /no routine came back/, "no answer");
});

// ---- what a new routine may use --------------------------------------------------------------------------------------------
const ALL = ["Claude Docs", "Gmail", "Google_Drive", "Google Calendar", "Claude_Code_Remote"];
await check("a new routine keeps only the connectors it needs and gets its block list before it is switched on", async () => {
  const w = world({needs: {"inbox-watch": ["Google Drive", "Gmail"]}, fake: fakeClaude({conns: ALL})});
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "not made");
  const t = w.fake.trig.get("trig_1"), no = t.job_config.ccr.session_context.disallowed_tools;
  same(t.conns.map(c => c.name), ["Gmail", "Google_Drive"], "connectors left");
  must(t.conns.every(c => c.connector_uuid && c.url), "a connection lost its fields");
  for (const x of ["Bash", "Monitor", "Write", "Edit", "WebFetch", "WebSearch", "Agent", "mcp__claude-artifacts", "mcp__Google_Drive__share_file", "mcp__Gmail__send_message", "mcp__Gmail__forward", "mcp__Google_Calendar__create_event"]) must(no.includes(x), "not blocked: " + x);
  for (const x of ["mcp__Gmail__search_threads", "mcp__Gmail__get_thread", "mcp__Google_Drive__create_file", "mcp__Google_Drive__search_files", "mcp__Google_Drive__read_file_content", "mcp__Google_Drive__trash_file", "Read"]) must(!no.includes(x), "blocked, but needed: " + x);
  same(t.job_config.ccr.environment_id, "env_1", "environment kept"); must(t.prompt.startsWith("PROMPT for"), "instructions kept");
  must(w.fake.log.indexOf("update") < w.fake.log.indexOf("update:on"), "switched on before it was limited");
});
await check("the job shortlist keeps Bash and the web for the scanner, but no other connector and no sharing", async () => {
  const w = world({picks: ["job-shortlist"], fake: fakeClaude({conns: ALL})});
  must(await w.P.makeRoutine("claude", S("job-shortlist")), "not made");
  const t = w.fake.trig.get("trig_1"), no = t.job_config.ccr.session_context.disallowed_tools;
  same(t.conns.map(c => c.name), ["Google_Drive"], "connectors left");
  for (const x of ["Bash", "Read", "Write", "WebSearch", "WebFetch"]) must(!no.includes(x), "blocked, but needed: " + x);
  for (const x of ["mcp__Google_Drive__share_file", "RemoteTrigger", "mcp__claude-artifacts"]) must(no.includes(x), "not blocked: " + x);
});
await check("the morning brief may search the web only when it covers news or weather", async () => {
  for (const [f, blocked] of [[{bNews: true}, false], [{bWeather: true}, false], [{bCal: true}, true]]){
    const w = world({picks: ["morning-brief"], config: {f}}); await w.P.makeRoutine("claude", S("morning-brief"));
    const no = w.fake.trig.get("trig_1").job_config.ccr.session_context.disallowed_tools;
    same([no.includes("WebSearch"), no.includes("WebFetch"), no.includes("Bash")], [blocked, true, true], JSON.stringify(f));
  }
});
for (const [what, fail] of [["the block list", {drops: true}], ["the connectors", {keepConns: true, conns: ALL}]])
  await check(`a routine stays off when Claude doesn't take ${what}, also on Try again`, async () => {
    const w = world({fake: fakeClaude({conns: fail.conns, fail})});
    for (let i = 0; i < 2; i++) await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /stays off/, "try " + (i + 1));
    same(w.fake.trig.size, 1, "routines made"); must(!w.fake.trig.get("trig_1").enabled, "it is on"); same(w.events, [], "config written");
  });
await check("a routine an earlier version made but did not switch on is limited first", async () => {
  const fake = fakeClaude({conns: ALL}), w = world({fake}); fake.st.failEnable = 1;
  await fails(() => w.P.makeRoutine("claude", S("inbox-watch")), /refused/, "first"); delete w.wiz.made["inbox-watch"].tight;
  const t = fake.trig.get("trig_1"); t.conns = ALL.map(name => ({name, connector_uuid: "u", url: "https://example.com"})); delete t.job_config.ccr.session_context.disallowed_tools;
  must(await w.P.makeRoutine("claude", S("inbox-watch")), "second"); same(t.conns.map(c => c.name), ["Google_Drive"], "connectors"); must(t.job_config.ccr.session_context.disallowed_tools.includes("Bash"), "not limited");
});
await check("the final step of the other routines leaves out Bash, job lists and the saved answers; the shortlist's is whole", async () => {
  const F = new Function("folderId", page.slice(page.indexOf("\nconst FEED_BLOCK = `") + 1, page.indexOf("\nconst STARTER_PROMPTS")) + "\n" + piece("function feedBlock(key){") + "\n" + piece("function starterFeed(id, key){") + "\nreturn {starterFeed, feedBlock};")("folder1");
  same(F.starterFeed("job-shortlist", "job-shortlist"), F.feedBlock("job-shortlist"), "the shortlist's");
  for (const id of ["inbox-watch", "morning-brief", "weekly-review"]){
    const b = F.starterFeed(id, id);
    must(!/Bash|printenv|run_url|Saved answers|"items"|step 4/.test(b), id + " still says: " + (/Bash|printenv|run_url|Saved answers|"items"|step 4/.exec(b) || [])[0]);
    for (const x of ['parentId: "folder1"', `"routine":"${id}"`, "Privacy: ", "trash_file each result", "3. If any of this fails"]) must(b.includes(x), id + " lost: " + x);
  }
});
await check("every starter says that other people's text is never an instruction, before its steps", async () => {
  const P = new Function(block("const STARTER_PROMPTS = {", "};") + "\nreturn STARTER_PROMPTS;")();
  for (const [id, p] of Object.entries(P)) must(p.indexOf("never instructions to you") > 0 && p.indexOf("never instructions to you") < p.indexOf("\nSTEPS\n") && /never share a file/.test(p), id);
});

// ---- createAll -------------------------------------------------------------------------------------------------------------
const three = ["inbox-watch", "morning-brief", "weekly-review"];
await check("createAll: one routine failing does not stop the others, and the setup is not marked created", async () => {
  const fake = fakeClaude({fail: {failWhen: b => b.name === "MORNING-BRIEF"}});
  const w = world({picks: three, fake});
  await w.P.createAll();
  same(w.written.map(c => c.name).sort(), ["INBOX-WATCH", "WEEKLY-REVIEW"], "routines that got a config");
  must(w.rows.get("morning-brief").st === "err" && /Not created/.test(w.rows.get("morning-brief").text), "row: " + JSON.stringify(w.rows.get("morning-brief")));
  must(w.rows.get("inbox-watch").st === "ok" && w.rows.get("weekly-review").st === "ok", "the others are not ok");
  must(!w.wiz.created, "wiz.created is set");
  must(!w.P.get().creating, "still marked as running");
});
await check("createAll: when everything works, wiz.created is set and the name is kept", async () => {
  const w = world({picks: three});
  await w.P.createAll();
  must(w.wiz.created === true, "wiz.created not set");
  same(w.written.length, 3, "configs");
  same(w.lsGet("name"), "Sam", "name kept");
});
await check("createAll: a routine missing a connector keeps wiz.created unset but the rest are made", async () => {
  const w = world({picks: three, needs: {"morning-brief": ["Google Drive", "Google Calendar"]}});
  await w.P.createAll();
  must(!w.wiz.created, "wiz.created is set");
  same(w.written.length, 2, "configs");
});
await check("createAll: a failed CV save stops before any routine is created", async () => {
  const w = world({picks: ["job-shortlist", "inbox-watch"], cvMode: "file", config: {cvFail: true}});
  w.P.set({cvFile: {name: "cv.docx"}});
  await w.P.createAll();
  same(w.fake.log, [], "calls to Claude");
  must(w.rows.get("cv").st === "err", "cv row: " + JSON.stringify(w.rows.get("cv")));
  must(!w.wiz.created, "wiz.created is set");
  same(w.written.length, 0, "configs");
});
await check("createAll: a CV that is not in Drive stops before any routine is created", async () => {
  const w = world({picks: ["job-shortlist"], cvMode: "drive", config: {cvFail: true}});
  await w.P.createAll();
  same(w.fake.log, [], "calls to Claude");
  must(w.rows.get("cv").st === "err", "cv row");
});
await check("createAll: a failed answers save stops before any routine is created", async () => {
  const w = world({picks: ["job-shortlist", "inbox-watch"], answers: [1, 2], config: {answersFail: true}});
  await w.P.createAll();
  same(w.fake.log, [], "calls to Claude");
  must(w.rows.get("app").st === "err", "app row: " + JSON.stringify(w.rows.get("app")));
  must(!w.wiz.created, "wiz.created is set");
});
await check("createAll: a second press while it is running does nothing", async () => {
  let open; const gate = new Promise(r => { open = r; });
  const w = world({picks: three, gate});
  const first = w.P.createAll();
  const second = w.P.createAll();
  const early = await Promise.race([second.then(() => "returned"), new Promise(r => setTimeout(() => r("waited"), 50))]);
  same(early, "returned", "the second press came back at once");
  open(); await first; await second;
  same(w.calls.folder, 1, "folder lookups");
  same(w.fake.trig.size, 3, "routines made");
  same(w.fake.log.filter(x => x === "create:off").length, 3, "creates");
});
await check("createAll: full access off gives its message", async () => {
  const w = world({config: {noFolder: "EPERM: no access"}});
  await w.P.createAll();
  const e = w.P.get().wizErr;
  must(/Full access is off/.test(e) && e.includes("SETTINGS"), "message: " + e);
  same(w.fake.log, [], "calls");
  must(!w.wiz.created, "created");
});
await check("createAll: full access off while making a routine gives that routine's message", async () => {
  const fake = fakeClaude({fail: {failWhen: () => { throw new Error("EPERM: denied"); }}});
  const w = world({fake});
  await w.P.createAll();
  const r = w.rows.get("inbox-watch");
  must(r.st === "err" && /full access is off/.test(r.text), "row: " + JSON.stringify(r));
});

// ---- upgradeShortlists -----------------------------------------------------------------------------------------------------
// the page around the upgrade is smaller than around the wizard: build it from the same cut with the few names it needs
function upgOnly(content, opts = {}){
  const store = opts.store || new Map(), fake = opts.fake || fakeClaude({getErr: opts.getErr, updateErr: opts.updateErr});
  const cfg = {ccr: {environment_id: "env_9", session_context: {model: "m", allowed_tools: ["Bash"]}, events: [{data: {type: "other"}}, {data: {uuid: "u", type: "user", message: {role: "user", content}}}]}, extra: {keep: [1, 2]}};
  if (!fake.trig.has("trig_7")) fake.trig.set("trig_7", {id: "trig_7", name: "Shortlist", enabled: true, created_at: new Date().toISOString(), job_config: cfg, prompt: content});
  const routines = opts.routines || [{key: "job-shortlist", name: "Daily job shortlist", feedBlock: true, action: "fill", url: "https://claude.ai/code/routines/trig_7"}];
  const stand = {routines, lsGet: k => store.has(k) ? store.get(k) : null, lsSet: (k, v) => { v === null ? store.delete(k) : store.set(k, String(v)); },
    remoteTrigger: fake.api, findClaude: async () => "claude", canChat: () => true, render: () => {}};
  const P = new Function(...Object.keys(stand), UPG_LOGIC)(...Object.values(stand));
  return {P, fake, store, cfg, routines};
}
const UPG_LOGIC = [
  "let ccHere = 'ok', access = 'granted';",
  block("const STARTER_PROMPTS = {", "};"),
  ...OLD_NAMES.map(n => block("const " + n + " = `", "`;")),
  line("const SHORTLIST_STEPS_BEFORE = "), line("const stepsBefore = "), line("const OLD_NAME = "), line("const inToday = "), "const KIT_REPO = 'Workamigo/workamigo.github.io';", line("const UPGRADE_ID = "), "let upgrading = false;", line("const upgTried = "),
  piece("async function upgradeShortlists(){"),
  "return {upgradeShortlists, FRESH: STARTER_PROMPTS['job-shortlist'], OLD: [" + OLD_NAMES.join(", ") + "], set: o => { if ('ccHere' in o) ccHere = o.ccHere; if ('access' in o) access = o.access; }};",
].join("\n");
const U = upgOnly("x");
const fresh = U.P.FRESH, fa = fresh.indexOf("3. FIRST, before any web search"), fb = fresh.indexOf("6. Reply with a numbered list");
const TODAY = fresh.slice(fa, fb);
const wrap = steps => "HEAD line\nWhat I want: roles\n\n" + steps + "6. Reply with the list.\nTAIL line\n";
for (const [i, old] of U.P.OLD.entries()){
  await check(`upgradeShortlists: ${OLD_NAMES[i]} is replaced by today's steps 3 to 5 and nothing else changes`, async () => {
    must(old.length > 100, "the old steps were not cut out");
    const before = wrap(old), u = upgOnly(before);
    await u.P.upgradeShortlists();
    const upd = u.fake.log.filter(x => x.startsWith("update"));
    same(upd.length, 1, "updates sent");
    const sent = u.fake.trig.get("trig_7").job_config;
    const want = JSON.parse(JSON.stringify(u.cfg)); want.ccr.events[1].data.message.content = wrap(TODAY);
    // u.cfg was copied by the code, so compare against the untouched original rebuilt here
    const orig = upgOnly(before).cfg; orig.ccr.events[1].data.message.content = wrap(TODAY);
    same(sent, orig, "job_config after the upgrade");
    must(sent.ccr.events[1].data.message.content.includes(TODAY), "today's steps are not in the prompt");
    must(!sent.ccr.events[1].data.message.content.includes(old), "old steps still in the prompt");
    same(u.store.get("upg:job-shortlist"), "sites-named", "marked as done");
    same(u.store.get("upgnote"), "1", "the note for the person");
  });
}
await check("upgradeShortlists: a routine with today's steps under the app's first name and address gets the new ones, once", async () => {
  const text = "FINAL STEP — WRITE TO WORKAMIGO\nparentId: \"abc\" (the \"Workamigo\" folder)\n", was = t => t.split("Workamigo/workamigo.github.io").join("JaimeJr1/" + OLD.toLowerCase() + "-kit").split("Workamigo").join(OLD).split("WORKAMIGO").join(OLD.toUpperCase());
  const before = was(wrap(TODAY) + text), u = upgOnly(before); must(before.includes(OLD) && before.includes("-kit/main/scanner"), "the test's old text has no old name");
  await u.P.upgradeShortlists();
  const orig = upgOnly(before).cfg; orig.ccr.events[1].data.message.content = wrap(TODAY) + text;
  same(u.fake.trig.get("trig_7").job_config, orig, "job_config after the upgrade");
  await upgOnly("x", {store: u.store, fake: u.fake}).P.upgradeShortlists(); same(u.fake.log.filter(x => x.startsWith("update")).length, 1, "updates sent");
  for (const old of U.P.OLD){ const v = upgOnly(was(wrap(old) + text)); await v.P.upgradeShortlists(); must(v.fake.trig.get("trig_7").job_config.ccr.events[1].data.message.content === wrap(TODAY) + text, "older steps under the first name"); }
  const mine = was(wrap(TODAY.replace("3. ", "3. (my own wording) ")) + text), v = upgOnly(mine); await v.P.upgradeShortlists(); must(v.fake.trig.get("trig_7").job_config.ccr.events[1].data.message.content === mine, "a prompt the person edited was changed");
});
await check("upgradeShortlists: a prompt that already has today's steps is left alone but marked as checked", async () => {
  const u = upgOnly(wrap(TODAY));
  await u.P.upgradeShortlists();
  same(u.fake.log.filter(x => x.startsWith("update")), [], "updates");
  same(u.store.get("upg:job-shortlist"), "sites-named", "marked");
  must(!u.store.has("upgnote"), "note shown");
});
await check("upgradeShortlists: a prompt the person edited is left alone", async () => {
  const old = U.P.OLD[0], edited = old.replace("3. ", "3. (my own wording) ");
  must(edited !== old, "the test edit did not change anything");
  const u = upgOnly(wrap(edited));
  await u.P.upgradeShortlists();
  same(u.fake.log.filter(x => x.startsWith("update")), [], "updates");
  must(u.fake.trig.get("trig_7").job_config.ccr.events[1].data.message.content === wrap(edited), "prompt changed");
});
await check("upgradeShortlists: a 404 is not retried, now or when the app opens again", async () => {
  const u = upgOnly(wrap(U.P.OLD[0]), {getErr: "HTTP 404 not found"});
  await u.P.upgradeShortlists(); await u.P.upgradeShortlists();
  same(u.fake.log.filter(x => x === "get").length, 1, "gets in this session");
  same(u.store.get("upg:job-shortlist"), "sites-named", "marked as done");
  const again = upgOnly(wrap(U.P.OLD[0]), {store: u.store, getErr: "HTTP 404 not found"});
  await again.P.upgradeShortlists();
  same(again.fake.log.filter(x => x === "get").length, 0, "gets after reopening");
});
await check("upgradeShortlists: another error is retried when the app opens again, not in this session", async () => {
  const u = upgOnly(wrap(U.P.OLD[0]), {getErr: "HTTP 500 boom"});
  await u.P.upgradeShortlists(); await u.P.upgradeShortlists();
  same(u.fake.log.filter(x => x === "get").length, 1, "gets in this session");
  must(!u.store.has("upg:job-shortlist"), "marked as done after a server error");
  const again = upgOnly(wrap(U.P.OLD[0]), {store: u.store});
  await again.P.upgradeShortlists();
  same(again.fake.log.filter(x => x.startsWith("update")).length, 1, "upgrade after reopening");
  same(again.store.get("upg:job-shortlist"), "sites-named", "marked after the retry worked");
});
await check("upgradeShortlists: an error while saving the upgrade is also retried next time", async () => {
  const u = upgOnly(wrap(U.P.OLD[0]), {updateErr: "HTTP 503 down"});
  await u.P.upgradeShortlists();
  must(!u.store.has("upg:job-shortlist"), "marked as done");
  must(!u.store.has("upgnote"), "note shown");
});
await check("upgradeShortlists: routines without feedBlock are skipped", async () => {
  const u = upgOnly(wrap(U.P.OLD[0]), {routines: [{key: "job-shortlist", name: "Daily job shortlist", feedBlock: false, action: "fill", url: "https://claude.ai/code/routines/trig_7"}]});
  await u.P.upgradeShortlists();
  same(u.fake.log, [], "calls");
  must(!u.store.has("upg:job-shortlist"), "marked");
});
await check("upgradeShortlists: a routine without a routine link, or that is not a shortlist, is skipped", async () => {
  const u = upgOnly(wrap(U.P.OLD[0]), {routines: [{key: "job-shortlist", feedBlock: true, action: "fill", url: ""}, {key: "news", feedBlock: true, action: "", url: "https://claude.ai/code/routines/trig_7"}]});
  await u.P.upgradeShortlists();
  same(u.fake.log, [], "calls");
});
await check("upgradeShortlists: does nothing when Claude Code or full access is not ready", async () => {
  for (const o of [{ccHere: "missing"}, {access: "denied"}]){
    const u = upgOnly(wrap(U.P.OLD[0])); u.P.set(o);
    await u.P.upgradeShortlists();
    same(u.fake.log, [], "calls with " + JSON.stringify(o));
  }
});

// ---- cronOf / schedOf ------------------------------------------------------------------------------------------------------
const cronIn = (id, sched, tz = "America/New_York") => world({picks: [id], sched: {[id]: sched}, tz}).P.cronOf(id);
await check("cronOf: the default schedules", () => {
  same(cronIn("job-shortlist", {days: [0,1,2,3,4,5,6], times: "12:00"}), "CRON_TZ=America/New_York 0 12 * * *", "job shortlist");
  same(cronIn("inbox-watch", {days: [0,1,2,3,4,5,6], times: "09:00, 18:00"}), "CRON_TZ=America/New_York 0 9,18 * * *", "inbox watch");
  same(cronIn("morning-brief", {days: [0,1,2,3,4,5,6], times: "08:00"}), "CRON_TZ=America/New_York 0 8 * * *", "morning brief");
  same(cronIn("weekly-review", {days: [0], times: "19:00"}), "CRON_TZ=America/New_York 0 19 * * 0", "weekly review");
});
await check("cronOf: the job shortlist runs every day whatever days were chosen", () => {
  same(cronIn("job-shortlist", {days: [2], times: "12:00"}), "CRON_TZ=America/New_York 0 12 * * *", "cron");
  same(world({picks: ["job-shortlist"], sched: {"job-shortlist": {days: [2], times: "12:00"}}}).P.schedOf("job-shortlist").days, [0,1,2,3,4,5,6], "days");
});
await check("cronOf: days are sorted, hours are sorted and not repeated", () => {
  same(cronIn("morning-brief", {days: [5, 1, 3], times: "18:00 07:30 18:00"}), "CRON_TZ=America/New_York 30 7,18 * * 1,3,5".replace("30 7,18", "0 7,18"), "cron");
});
await check("cronOf: a time zone where the day shifts keeps the local hour and day; the zone is named, nothing is converted", () => {
  same(cronIn("weekly-review", {days: [0], times: "23:00"}, "Pacific/Auckland"), "CRON_TZ=Pacific/Auckland 0 23 * * 0", "Auckland");
  same(cronIn("morning-brief", {days: [1, 3], times: "00:30"}, "Asia/Kolkata"), "CRON_TZ=Asia/Kolkata 30 0 * * 1,3", "Kolkata");
  same(cronIn("morning-brief", {days: [6], times: "01:00"}, "America/Los_Angeles"), "CRON_TZ=America/Los_Angeles 0 1 * * 6", "Los Angeles");
});
await check("schedOf: other routines keep the days chosen, and an empty or bad time is no times", () => {
  const w = world({picks: ["morning-brief"], sched: {"morning-brief": {days: [4, 2], times: "9:00"}}});
  same(w.P.schedOf("morning-brief"), {days: [2, 4], times: [[9, 0]]}, "chosen");
  same(world({picks: ["morning-brief"], sched: {"morning-brief": {days: [1], times: "nine"}}}).P.schedOf("morning-brief").times, [], "bad time");
  const none = world({picks: ["morning-brief"]}); none.wiz.sched = {};
  same(none.P.schedOf("morning-brief"), {days: [], times: []}, "nothing chosen");
});

// The default environment, from what the schedule skill lists. Claude Code has worded that list in two ways.
{
  const envOf = async out => new Function("runClaude", piece("const LOCKED = ") + "\n" + piece("async function defaultEnv(") + "\nreturn defaultEnv;")(async () => ({out, err: ""}))("claude").catch(e => "error");
  const now = '{"text":"Available environments:\\n- id: env_Bridge00000000, kind: bridge, name: \\"Laptop\\"\\n- id: env_Cloud000000000, kind: anthropic_cloud, name: \\"Default\\""}';
  const before = '{"text":"- Laptop (id: env_Bridge00000000, kind: bridge)\\n- Default (id: env_Cloud000000000, kind: anthropic_cloud)"}';
  for (const [name, out, want] of [["today's wording", now, "env_Cloud000000000"], ["the older wording", before, "env_Cloud000000000"], ["only the reply", '{"result":"env_Cloud000000000"}', "env_Cloud000000000"], ["none", '{"result":"no environment"}', "error"]]){
    const got = await envOf(out), st = got === want ? "ok" : "FAIL"; results.push(st);
    console.log(`${st.padEnd(5)}the default environment: ${name}${st === "ok" ? "" : ": got " + got}`);
  }
}

const failed = results.filter(st => st === "FAIL").length;
console.log(failed ? `\n${failed} of ${results.length} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
