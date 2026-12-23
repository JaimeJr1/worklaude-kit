// Builds the demo: the setup screens (index.html) and the real app (app.html) with made-up jobs and stand-ins for Claude, Drive and this computer.
import fs from "node:fs"; // run from this folder; writes demo/ here (not committed)
const D = "../../../../../"; fs.mkdirSync("demo", {recursive: true});
let page = fs.readFileSync(D + "worklaude.html", "utf8"); const test = fs.readFileSync(D + "tests/browser-check.mjs", "utf8");
const cut = (a, b) => { const i = test.indexOf(a), j = test.indexOf(b, i); if (i < 0 || j < 0) throw Error("not found: " + a); return test.slice(i, j); };
const swap = (a, b, n = 1) => { const c = page.split(a).length - 1; if (n ? c !== n : !c) throw Error(`${a}: ${c}`); page = page.split(a).join(b); };
const NEEDS = /const NEEDS_COL = "([^"]+)"/.exec(page)[1];
const standIn = cut("function standIn(world){", "\n// --- the checks").replace("window.claude = {use", "window.demoClaude = {use").replace(/window\.__t/g, "window.demoT");
const world = `(() => { const at = h => new Date(Date.now() - h * 36e5).toISOString(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin", EVERY = [0, 1, 2, 3, 4, 5, 6];
const config = (key, name, icon, days, times, more = {}) => ({id: "c-" + key, parentId: "folder", title: "config__" + key + "__1.json", createdTime: at(500), text: JSON.stringify({key, name, icon, tint: "blue", tz, days, times, routine_url: "https://claude.ai/code/routines/trig_" + key.replace(/-/g, ""), feed_block: true, ...more})});
const result = (key, h, body) => ({id: "r-" + key + h, parentId: "folder", title: key + "__" + at(h).replace(/[:.]/g, "-") + ".json", createdTime: at(h), text: JSON.stringify({routine: key, status: "worked", finished_at: at(h), ...body})});
const job = (n, company, role, location, fit, note) => ({n, company, role, location, fit, note, url: "https://jobs.example.com/" + n});
const day = d => new Date(Date.now() - d * 864e5).toLocaleDateString("en-CA"), row = (d, c, r, l, st, needs = "") => [day(d), c, r, l, "https://jobs.example.com/a" + d, "", "", "", st, needs, "", day(d)].map(x => '"' + x + '"').join(",");
return {drive: [{id: "folder", title: "Worklaude", mimeType: "application/vnd.google-apps.folder", createdTime: at(900)},
  config("job-shortlist", "Daily job shortlist", "bag", EVERY, [[12, 0]], {action: "fill"}), config("morning-brief", "Morning brief", "calendar", EVERY, [[8, 0]]), config("inbox-watch", "Inbox watch", "mail", EVERY, [[9, 0], [18, 0]]),
  result("job-shortlist", .6, {headline: "8 new internships", chips: ["8 jobs"], details: "Looked through today's postings and kept the 8 that fit best.", items: [
    job(1, "Example Robotics", "Software Engineering Intern", "Berlin", "Python and your drone project match what the team builds.", "Posted yesterday"),
    job(2, "Made-up Cloud", "Backend Intern", "Remote", "Asks for APIs and databases, both in your CV.", "Posted 2 days ago"),
    job(3, "Sample Motors", "Firmware Intern", "Munich", "Your flight controller in C fits well.", "Posted today"),
    job(4, "Fake Finance", "Web Intern", "Berlin", "JavaScript and React from your class project.", "Posted 3 days ago"),
    job(5, "Pretend Health", "Data Intern", "Remote", "Python and statistics courses match.", "Posted today"),
    job(6, "Invented Games", "Gameplay Intern", "Hamburg", "C++ and maths fit. They like personal projects.", "Posted yesterday"),
    job(7, "Dummy Energy", "Embedded Intern", "Berlin", "Works on sensors, like your drone.", "Posted 4 days ago"),
    job(8, "Placeholder Labs", "Research Intern", "Remote", "Open to third-year students.", "Posted 2 days ago")]}),
  result("morning-brief", 2, {headline: "Two classes and an interview today", chips: ["3 events"], details: "Calendar: class at 10:00, interview with Demo Systems at 14:00, class at 16:00. Weather: sunny, 21 degrees. News: three robotics stories worth reading."}),
  result("inbox-watch", 3, {headline: "2 emails need you", chips: ["2 replies"], details: "Replies: Demo Systems confirmed your interview for today at 14:00. Trial Software asks for your transcript. Skipped: 6 newsletters."}),
  {id: "ans", parentId: "folder", title: "answers__1.json", createdTime: at(100), text: JSON.stringify({answers: [{q: "Phone", a: "+1 555 0100"}, {q: "Need a visa sponsor?", a: "No"}]})}],
 triggers: ["job-shortlist", "morning-brief", "inbox-watch"].map(k => ({id: "trig_" + k.replace(/-/g, ""), name: k, enabled: true, cron_expression: "0 12 * * *", created_at: at(500), mcp_connections: [], job_config: {ccr: {environment_id: "env_demo", events: [{data: {message: {content: "Demo"}}}]}}})),
 files: {"/Users/test/.worklaude/applications.csv": ["date,company,role,location,job_url,application_url,base_resume,tailored_resume,status,${NEEDS},notes,applied_date", row(1, "Mock Mobility", "Software Intern", "Berlin", "Submitted"), row(2, "Trial Software", "Backend Intern", "Remote", "Submitted"), row(3, "Imaginary Air", "Avionics Intern", "Hamburg", "Submitted"), row(5, "Demo Systems", "Embedded Intern", "Berlin", "Interview"), row(8, "Testing Tools", "QA Intern", "Remote", "Online assessment"), row(12, "Nowhere Media", "Web Intern", "Cologne", "Rejected")].join("\\n") + "\\n"}}; })()`;
const before = `<script>
// Demo: nothing here reaches Claude, Google Drive, this computer or a job site. What you press is forgotten when it closes.
window.demoStore = (m => ({getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => void m.set(k, String(v)), removeItem: k => void m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length(){ return m.size; }}))(new Map([["theme", /dark|light/.exec(location.hash)?.[0] || ""]]));
(${standIn})(${world});
</script>`;
const after = `<style>#demosay{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);max-width:min(440px,calc(100vw - 32px));background:var(--fg);color:var(--bg);border-radius:12px;padding:12px 18px;font:500 15px/1.4 var(--body);z-index:99;box-shadow:0 10px 30px #0006}#demosay[hidden]{display:none}#nav [data-key="resume"]{display:none!important}</style><div id="demosay" role="status" hidden></div>
<script>
{ // the parts that would start Claude or Chrome, played out with made-up results. Everything around them is the real app.
const box = document.getElementById("demosay"); let hide = 0;
const say = t => { box.textContent = t; box.hidden = false; clearTimeout(hide); hide = setTimeout(() => { box.hidden = true; }, 4200); }, nap = ms => new Promise(r => setTimeout(r, ms));
hasChrome = async () => true; checkChromeHere = async () => { if (chromeHere !== "ok"){ chromeHere = "ok"; render(); } };
cvHere = async () => ({path: "/Users/test/.worklaude/Sam_Lee_CV.pdf", name: "Sam_Lee_CV.pdf"}); resumeMode = () => "asis"; toPdf = async () => {}; recheckPicked = async () => {};
openPath = async () => say("The real app opens this file on your computer.");
sendToRun = async () => { say("This is a demo, so it can't talk to Claude. In the real app Claude answers here."); return false; };
packetToDrive = () => {};
const ABOUT = [["€2,100 a month", 1, 12, "Write and test software that helps small robots find their way around a warehouse.", ["Python", "Some experience with Git", "Third year or later"]], ["€1,900 a month", 2, 20, "Build and test parts of a service that thousands of developers use every day.", ["APIs", "Databases", "Clear writing"]], ["€2,000 a month", 0, 9, "Work on the software inside an electric scooter, from sensors to brakes.", ["C", "Reading data sheets", "A project you can show"]], ["€2,300 a month", 3, 15, "Make the pages customers use to manage their savings.", ["JavaScript", "React"]], ["€1,800 a month", 0, 25, "Clean and study health data with a small research team.", ["Python", "Statistics"]], ["€1,700 a month", 1, 18, "Add new moves and levels to a puzzle game.", ["C++", "Maths", "Love of games"]], ["€2,000 a month", 4, 11, "Write software for sensors that measure solar panels.", ["C or C++", "Basic electronics"]], ["€1,900 a month", 2, 30, "Help a research team run experiments and write up what they find.", ["Curiosity", "Any programming language"]]];
checkLink = async u => { await nap(200); const f = ABOUT[Number(/(\\d+)$/.exec(u)?.[1]) - 1], day = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10); if (f) saveFacts(curlUrl(u), {pay: f[0], posted: day(-f[1]), due: day(f[2]), about: f[3], asks: f[4]}); return "open"; };
translatePostings = async () => {};
claudeRun = async (file, text, o) => {
  const [list, nums] = [...filling][0], fill = file === "fill.md", again = nums.length === 1 && Object.keys(fillState(list)).length > 0;
  await nap(fill ? 3200 : 2600);
  const jobs = nums.map(n => fill ? {n, status: "review", note: "", form_url: "https://jobs.example.com/" + n, written: [{q: "Why do you want this internship?", a: "I built a small drone for a class and wrote its flight controller in C. Your team works on the same kind of problem, and I would like to learn how it is done in a real product."}]}
    : n === 3 && !again ? {n, status: "signin", site: "its careers page", form_url: "https://jobs.example.com/3"}
    : n === 5 && !again ? {n, status: "question", questions: [{q: "When can you start?", file: false}]} : {n, status: "ready", form_url: "https://jobs.example.com/" + n});
  return {res: {jobs}, sid: "demo"};
};
document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("a[href]"); if (a && !a.getAttribute("href").startsWith("#")){ e.preventDefault(); say(/example\\.com/.test(a.href) ? "The real app opens the job's page here. This company is made up." : "Links are switched off in this demo."); } }, true);
}
</script>`;
swap("window.claude", "window.demoClaude", 0); swap("localStorage", "window.demoStore", 0);
page = page.replace(/<script type="application\/json" id="claude-artifacts-manifest">[\s\S]*?<\/script>\n?/, ""); if (/full-access/.test(page.slice(0, page.indexOf("<main")))) throw Error("manifest left");
page = page.replace(/<title>[^<]*<\/title>/, "<title>Demo app</title>");
const head = page.search(/<script>try \{ const t = window\.demoStore/); if (head < 0) throw Error("no theme line"); page = page.slice(0, head) + before + "\n" + page.slice(head);
const end = page.lastIndexOf("</script>") + 9; page = page.slice(0, end) + "\n" + after + page.slice(end);
const named = t => t.replaceAll("Worklaude", "Workamigo"); // the app's new name; the real page keeps its old one for now
fs.writeFileSync("demo/app.html", named(page));
// the setup screens, with the app behind the last button
let s = fs.readFileSync("../setup-screens.html", "utf8"); const r = (a, b) => { if (s.split(a).length !== 2) throw Error("index: " + a.slice(0, 60)); s = s.replace(a, () => b); };
r(".say{text-align", "#app{position:fixed;inset:0;background:var(--bg);display:grid;grid-template-rows:auto minmax(0,1fr);z-index:9}#app[hidden]{display:none}#app>div{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:4px 14px;background:var(--acc);color:var(--bg);font-size:14px;font-weight:600}#app button{border:0;background:none;min-height:44px;font-weight:700;text-decoration:underline;text-underline-offset:3px;flex:none}#app iframe{border:0;width:100%;height:100%}\n.say button{border:0;background:none;color:var(--acc);font-weight:600;min-height:44px;padding:0 4px;text-decoration:underline;text-underline-offset:3px}\n.say{text-align");
r("Nothing is signed in, sent or saved.</p>", "Nothing is signed in, sent or saved. <button id=\"skip\">Skip to the app</button></p>\n<section id=\"app\" hidden aria-label=\"The app\"><div><span>Demo with made-up jobs. Press anything.</span><button id=\"again\">Back to setup</button></div></section>");
r("to(S.i === SCR.length - 1 ? 0 : S.i + 1);", "S.i === SCR.length - 1 ? app(true) : to(S.i + 1);");
r("const b = e.target.closest(\"button\"); if (!b) return;", "const b = e.target.closest(\"button\"); if (!b) return; if (b.id === \"skip\") return app(true); if (b.id === \"again\") return app(false);");
r("document.addEventListener(\"click\", e => {", `function app(on){ // the real app, with stand-ins, in a frame of its own
  clearTimeout(timer); $("app").hidden = !on; $("app").querySelector("iframe")?.remove(); if (!on) return to(0);
  const f = document.createElement("iframe"); f.title = "The app, with made-up jobs"; f.src = "app.html#" + (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")); $("app").append(f); S.i = 9; }
document.addEventListener("click", e => {`);
r("to(h >= 0 ? h : d?.i | 0); };", "if (location.hash === \"#app\" || h < 0 && d?.i === 9) app(true); else to(h >= 0 ? h : d?.i | 0); };");
s = s.replace(/<title>[^<]*<\/title>/, "<title>Worklaude demo</title>").replace(/(<meta name="claude:search" content=")[^"]*/, "$1A demo of a desktop app that finds internships and fills in the forms. Tap through six animated setup screens with a progress percentage, then use the app itself with made-up jobs: pick jobs, press Apply, answer a question and mark forms as submitted. A clickable product demo with sample data.");
fs.writeFileSync("demo/index.html", named(s)); console.log("built", page.length, s.length);
