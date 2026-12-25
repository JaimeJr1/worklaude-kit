// Checks what the six setup screens do (src/js/22-six-flow.js, the app only), with stand-ins for the app, Drive and
// Claude, and a clock that runs 100 times faster.   node tests/six-flow-check.mjs
import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url";
const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "js", "22-six-flow.js"), "utf8");
let bad = 0; const check = async (name, fn) => { try { await fn(); console.log("PASS " + name); } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e && e.stack || e).slice(0, 500)); } };
const must = (ok, msg) => { if (!ok) throw new Error(msg); }, same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const nap = ms => new Promise(r => setTimeout(r, ms));

function world({host = {}, wiz = {}, drive = true, made = true, read = 3, readFails = false, saveFails = false, routines = [], feed = false, sites = "", sitesFail = false} = {}){
  const w = {sites, calls: [], store: new Map(), v: null, on: {}, files: [], entries: new Map(), runs: 0};
  const say = (n, r) => async (...a) => { w.calls.push(n); const x = n in host ? host[n] : r; if (x instanceof Error) throw x; return typeof x === "function" ? x(...a) : x; };
  const W = {step: 0, picks: [], f: {app: {}}, made: {}, done: false, ...wiz};
  const env = {
    HOST: {claudeState: say("claudeState", {installed: true, signedIn: false}), installClaude: say("installClaude", true), signIn: say("signIn", "ok"), stopSignIn: say("stopSignIn"), signInOther: say("signInOther", true), driveState: say("driveState", "missing"), openConnectors: say("openConnectors"), notify: say("notify"), openLink: say("openLink")},
    APP_NAME: "Workamigo", clean: v => String(v ?? "").trim(), saveWiz: () => {}, runNowState: new Map(), wizRows: new Map(), plural: (n, s) => `${n} ${s}${n === 1 ? "" : "s"}`,
    $: () => ({innerHTML: ""}), window: {scrollTo(){}}, document: {addEventListener: (k, f) => (w.on[k] ||= []).push(f), getElementById: () => null}, setTimeout: (f, ms) => setTimeout(f, ms / 100), DRIVE: "D", mcp: {callTool: async (_s, t) => { w.calls.push(t); if (saveFails) throw Object.assign(new Error("x"), {code: "tool_error"}); return {payload: {id: "new"}}; }},
    lsGet: k => w.store.get(k) ?? null, lsSet: (k, v) => v === null ? w.store.delete(k) : w.store.set(k, v), sixDraw: (_b, v) => { w.v = v; w.seen = (w.seen || []).concat(JSON.stringify(v)); }, field: () => "", appFieldset: () => "", allAppQs: () => [["authc", "?"], ["email", "?"]],
    fmtWhen: () => "tomorrow, 12:00 PM", slots: () => [Date.now() + 1e6], sitesAsk: () => w.sites, sitesEnv: new Map([["job-shortlist", "env_1"]]), sitesWait: () => false, sitesUrl: () => "https://claude.ai/code?environment=env_1&prompt=x", JOB_SITES: ["*.a.com", "*.b.com"], SITES_ASK: ["x.a.com"], sitesList: () => "LIST", sitesByHand: () => "HAND", findSitesEnv: () => {}, sitesErr: "", sitesBusy: false,
    sitesSay: async (_r, how) => { w.calls.push("say:" + how); if (sitesFail) return false; w.sites = ""; return true; }, noAccess: () => false, writeErrorText: () => "Google Drive didn't take it", unreadable: f => /\.docx$/i.test(f.name), findInFolder: async () => null, cvUpload: async t => ({title: t}), saveCvHere: async () => { w.calls.push("saveCvHere"); },
    workDir: async () => ({dir: "d", sep: "/"}), desk: {os: {tmpdir: async () => "/tmp"}, fs: {mkdir: async () => {}, rm: async () => {}}}, fromSaved: () => 0, findClaude: async () => "claude", tailorQuestions: () => w.calls.push("tailor"), pollSoonFor: () => w.calls.push("poll"), refresh: () => {}, render: () => {},
    fillSources: async () => ({names: readFails ? [] : [{what: "CV", file: "cv.pdf"}]}), fillPass: async () => read, formProblem: () => !W.f.roles ? ["roles", "Which roles?"] : null, latestFor: () => w.files[0] || null, entries: w.entries, jobsFor: (_k, _f, e) => e.items || [],
  };
  const lets = `let problem = null, wizCode = "", cvFile = null, creating = false, wizErr = "", folderId = null, folderState = "error", cc = null, routines = [];
    const sixOn = () => !!wiz && !wiz.manual, driveOk = () => ["missing", "ready"].includes(folderState);
    const checkClaudeCode = async () => { w.calls.push("checkClaudeCode"); cc = opt.cc || {ok: true, bin: "c"}; }, boot2 = async () => { w.calls.push("boot2"); folderState = opt.drive ? "missing" : "error"; if (opt.feed) wiz = null; };
    const ensureFolder = async () => { folderId = "F"; folderState = "ready"; }, createAll = async () => { w.calls.push("createAll"); creating = true; sixRender(); await ensureFolder(); if (opt.made){ wiz.made["job-shortlist"] = {key: "job-shortlist", trig: "trig_1", cfg: true}; wizRows.set("job-shortlist", {st: "ok", text: ""}); routines = [{key: "job-shortlist"}]; } else wizRows.set("job-shortlist", {st: "err", text: "Not created: no answer"}); creating = false; };
    const runNow = async key => { w.runs++; lsSet("runnow:" + key, String(Date.now())); };\n`;
  const P = new Function("w", "wiz", "opt", ...Object.keys(env), lets + src + "\nreturn {sixRender, sixAct, sixCv, sixWatch, sixGot, get wiz(){ return wiz; }, six};")(w, W, {drive, made, feed, cc: host.cc}, ...Object.values(env));
  w.P = P; w.act = (a, d = {}) => P.sixAct(a, {dataset: d}); w.until = async (what, f) => { for (let i = 0; i < 300; i++){ if (f()) return; await nap(5); } throw new Error("waited for " + what + "; on screen: " + JSON.stringify(w.v)); };
  w.type = (k, v, app) => w.on.input[0]({target: {dataset: {sixF: k, ...(app ? {sixApp: "1"} : {})}, value: v}});
  P.sixRender(); return w;
}
const has = (w, st, re) => w.v.rows.some(r => r.st === st && re.test(r.title + " " + r.text));
const file = (name, size = 10) => ({name, size, arrayBuffer: async () => new ArrayBuffer(size)});

const w0 = {done: false};
await check("A new person goes through all six screens, and the % only goes up", async () => {
  let signed = false, conn = 0;
  const w = world({host: {claudeState: () => ({installed: signed || w0.done, signedIn: signed, email: "sam@example.com", plan: "pro"}), installClaude: () => { w0.done = true; return true; }, signIn: () => { signed = true; return "ok"; }, driveState: () => ++conn > 2 ? "connected" : "missing"}});
  same([w.v.screen, w.v.main.act], ["welcome", "next"], "first screen"); await w.act("next"); same(w.v.screen, "signin", "second"); await nap(20);
  w.act("signin"); await w.until("Drive", () => w.v.screen === "drive"); must(w.calls.includes("installClaude"), "it wasn't installed"); await nap(20);
  w.act("connect"); await w.until("CV", () => w.v.screen === "cv"); must(w.v.drop, "no place for the CV");
  w.P.sixCv(file("Sam Lee.pdf")); await w.until("answers", () => w.v.screen === "answers"); must(w.P.wiz.f.cvName === "CV - Sam Lee" && w.P.wiz.f.cvMode === "drive", "the CV's name");
  w.act("answers"); same([w.v.screen, w.v.err], ["answers", "Which roles?"], "it goes on without a role");
  w.type("roles", "Nurse"); w.type("authc", "EU", true); same([w.P.wiz.f.roles, w.P.wiz.f.app.authc, w.v.err], ["Nurse", "EU", ""], "what was typed");
  w.act("answers"); await w.until("the search", () => w.runs === 1 && has(w, "wait", /Searching/)); same(w.v.got, [1, 1, 1, 1, 1], "100% once the daily search is set up"); must(w.v.lock && !w.v.main.off && !w.v.quiet, "the last screen's buttons");
  const pct = w.seen.map(s => { const g = JSON.parse(s).got; return g.reduce((a, b) => a + b, 0); }); must(pct.every((p, i) => !i || p >= pct[i - 1] - 1e-9), "the % went down: " + pct);
  w.files.push({id: "r1"}); w.entries.set("r1", {status: "worked", items: [1, 2, 3]}); w.P.sixWatch(); w.P.sixWatch(); w.P.sixRender();
  same([w.v.pic, w.v.party, w.calls.filter(c => c === "notify").length], ["found", true, 1], "the first list"); must(/3 jobs/.test(w.v.sub), w.v.sub);
  w.act("finish"); must(w.P.wiz.done, "setup isn't over");
});
await check("Signed in already: it says so, and nothing signs in again", async () => {
  const w = world({host: {claudeState: {installed: true, signedIn: true, email: "sam@example.com", plan: "max"}}}); w.act("next"); await w.until("signed in", () => has(w, "ok", /sam@example/) && !w.v.main.off);
  same([w.v.screen, w.v.main.act], ["signin", "next"], "it waits for Continue"); must(!w.calls.includes("signIn"), "it signed in");
});
await check("The free plan and a sign-in that isn't approved are explained, twice failed offers the other way", async () => {
  const f = world({host: {claudeState: {installed: true, signedIn: true, email: "", plan: "free"}}}); f.act("next"); await f.until("free", () => /paid Claude plan/.test(f.v.err)); must(f.v.links.some(l => l.act === "plans") && f.P.wiz.six.got[0] < 1, "it goes on with a free plan");
  const w = world({host: {signIn: "timeout"}}); w.act("next"); await nap(10); w.act("signin"); await w.until("an error", () => /5 minutes/.test(w.v.err)); must(!w.v.links.some(l => l.act === "other"), "too early"); same(w.v.main.label, "Try again", "button");
  w.act("signin"); await w.until("the other way", () => w.v.links.some(l => l.act === "other"));
});
await check("No internet while installing is said in plain words", async () => {
  const w = world({host: {claudeState: {installed: false, signedIn: false}, installClaude: Object.assign(new Error("x"), {code: "offline"})}}); w.act("next"); await nap(10); w.act("signin"); await w.until("offline", () => /no internet/.test(w.v.err)); must(!w.calls.includes("signIn"), "it went on");
});
await check("Back while the browser is open stops the sign-in, and its late answer changes nothing", async () => {
  let end; const w = world({host: {signIn: () => new Promise(r => { end = r; })}}); w.act("next"); await nap(10); w.act("signin"); await w.until("waiting", () => has(w, "wait", /browser/)); w.act("back"); must(w.calls.includes("stopSignIn"), "still signing in");
  end("ok"); await nap(40); same([w.v.screen, w.v.err], ["welcome", ""], "screen");
});
await check("Somebody with a list in Drive already goes straight to it", async () => {
  const w = world({feed: true, host: {driveState: "connected"}, wiz: {six: {step: 2, got: [1, 0, 0, 0, 0], cv: "", found: 0}, picks: ["job-shortlist"]}}); await w.until("the list", () => w.P.wiz === null); must(!w.calls.includes("createAll"), "it made something");
});
await check("An expired Drive connection, and Drive that doesn't answer", async () => {
  const at = {six: {step: 2, got: [1, 0, 0, 0, 0], cv: "", found: 0}, picks: ["job-shortlist"]};
  const a = world({wiz: structuredClone(at), host: {driveState: "expired"}}); await a.until("expired", () => /ran out/.test(a.v.err));
  const b = world({wiz: structuredClone(at), drive: false, host: {driveState: "connected"}}); await b.until("no answer", () => /didn't answer/.test(b.v.err)); same(b.v.main.act, "connect", "a way on");
});
await check("The list of connections can't be read, but Drive answers: it goes on", async () => {
  const w = world({host: {driveState: "unknown"}, wiz: {six: {step: 2, got: [1, 0, 0, 0, 0], cv: "", found: 0}, picks: ["job-shortlist"]}}); await nap(10); w.act("connect"); await w.until("CV", () => w.v.screen === "cv");
});
const cvAt = () => ({six: {step: 3, got: [1, 1, 0, 0, 0], cv: "", found: 0}, picks: ["job-shortlist"]});
await check("A CV that can't be saved, can't be read, is of another kind, or is skipped", async () => {
  const a = world({wiz: cvAt(), saveFails: true}); await a.P.sixCv(file("a.pdf")); must(/^Not saved/.test(a.v.err) && a.v.drop && a.v.got[2] < 1, JSON.stringify(a.v));
  const b = world({wiz: cvAt(), readFails: true}); await b.P.sixCv(file("a.pdf")); must(b.v.screen === "cv" && has(b, "ok", /type your answers/) && b.v.main.act === "next", JSON.stringify(b.v.rows)); same(b.P.wiz.f.cvMode, "drive", "it is still used");
  const c = world({wiz: cvAt()}); await c.P.sixCv(file("photo.png")); must(/PDF, Word/.test(c.v.err) && !c.calls.includes("create_file"), "another kind of file was saved");
  const d = world({wiz: cvAt()}); d.act("skipcv"); same([d.v.screen, d.P.wiz.f.cvMode, d.v.got[2]], ["answers", "none", 1], "skipped");
});
await check("A search that couldn't be made says why, and Try again makes it once", async () => {
  const w = world({made: false, wiz: {six: {step: 5, got: [1, 1, 1, 1, 0], cv: "", found: 0}, picks: ["job-shortlist"], f: {roles: "x", app: {}}}}); await w.until("the error", () => /no answer/.test(w.v.err)); same(w.v.main.act, "make", "button"); same(w.runs, 0, "searches started"); must(w.v.got[4] < 1, "100% without a search");
});
const lastAt = () => ({wiz: {six: {step: 5, got: [1, 1, 1, 1, 0], cv: "", found: 0}, picks: ["job-shortlist"], f: {roles: "x", app: {}}}});
await check("Job sites come before the first search: nothing starts by itself, the page opens on the press, and Done starts one search", async () => {
  const w = world({...lastAt(), sites: "first"}); await w.until("the step", () => /let Claude open job sites/.test(w.v.title)); await nap(60);
  same([w.runs, w.v.main.act, w.v.main.label, w.v.quiet.act], [0, "sites", "Allow job sites", "finish"], "before"); must(w.v.got[4] < 1, "100% with a step left"); must(/LIST/.test(w.v.more) && /HAND/.test(w.v.more), "what is allowed isn't shown");
  w.act("sites"); same([w.calls.filter(c => c === "openLink").length, w.runs, w.v.main.act], [1, 0, "sitesdone"], "after the press"); w.act("sitesdone"); await w.until("the search", () => w.runs === 1 && has(w, "wait", /Searching/)); await nap(60);
  same([w.calls.filter(c => /^say/.test(c)), w.runs, w.v.got[4]], [["say:allowed"], 1, 1], "after Done");
});
await check("Going on without job sites is the person's own press, and a failed save starts nothing", async () => {
  const w = world({...lastAt(), sites: "first"}); await w.until("the step", () => w.v.links.some(l => l.act === "siteswithout")); w.act("siteswithout"); await w.until("the search", () => w.runs === 1); must(w.calls.includes("say:without"), "it isn't kept");
  const f = world({...lastAt(), sites: "first", sitesFail: true}); await f.until("the step", () => f.v.main.act === "sites"); f.act("siteswithout"); await nap(60); same([f.runs, f.v.main.act], [0, "sites"], "after the failure");
});
await check("The first search was blocked after all: the screen asks again and isn't called finished", async () => {
  const w = world({...lastAt(), sites: "first"}); await w.until("the step", () => w.v.main.act === "sites"); w.act("sites"); w.act("sitesdone"); await w.until("the search", () => w.runs === 1 && w.store.get("sixFirst"));
  w.files.push({id: "r1"}); w.entries.set("r1", {status: "nothing_new", blocked: true, items: []}); w.sites = "again"; w.P.sixWatch(); w.P.sixRender(); same([w.v.title, w.v.main.act, w.P.wiz.six.found, w.calls.includes("notify")], ["Job sites are still blocked", "sites", 0, false], "the screen");
  w.act("sites"); w.act("sitesdone"); await w.until("the second search", () => w.runs === 2);
});
await check("Closed and opened again after everything was made: the first search isn't started twice", async () => {
  const w = world({wiz: {six: {step: 5, got: [1, 1, 1, 1, 1], cv: "", found: 0}, picks: ["job-shortlist"], made: {"job-shortlist": {key: "job-shortlist", trig: "trig_1", cfg: true}}}}); w.store.set("sixFirst", "job-shortlist"); await nap(60); same(w.runs, 0, "searches started"); must(w.calls.includes("poll") && !w.calls.includes("createAll"), "it doesn't watch for the list");
});
console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
