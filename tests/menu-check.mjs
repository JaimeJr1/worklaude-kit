// Checks the menu: everything with a page of its own is in it once, in three sections (jobs, outreach, routines), and a tab never leaves its section.
//   node tests/menu-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
const page = fs.readFileSync(new URL("../worklaude.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function piece(start){
  const i = page.indexOf("\n" + start); if (i < 0) throw new Error("not in the page: " + start);
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  return line.split("{").length === line.split("}").length ? line : page.slice(i + 1, page.indexOf("\n}\n", i + 1) + 2);
}
const W = {people: [], order: null, chat: true}, nav = {}, solo = {outerHTML: ""};
const P = new Function("nav", "solo", "W", `const esc = s => String(s), MARK = "", APPLICATIONS_CSV = "x", apps = {}, canChat = () => W.chat, statsView = null, navDrag = null, drawn = new Map(), document = {querySelector: () => solo},
STATUS_LABEL = {failed: "Failed", missed: "Didn't run", running: "Running"}, viewOf = x => ({r: x.r, status: x.status, headline: x.head || "", when: "", needsYou: !!x.needs}), openToPick = () => 6, waitingItems = () => null, streakLength = () => 3, openedDays = () => [], resumeDraft = () => ({steps: []}),
lsGet = k => k === "tabs" && W.order ? JSON.stringify(W.order) : null, isOutreachRoutine = r => /outreach/i.test(r.name), outreachRows = () => W.people, stillNeeded = x => x === "drafted", fmtWhen = () => "", $ = () => nav, setHtml = (el, h) => { el.html = h; };
let current = null, page = "manage";
${["function tabOrder(){", "function inOrder(tabs, order){", "function renderNav(", "const wentWrong", "const looksAt"].map(piece).join("\n")}
return {renderNav, open: (k, p) => { current = k; page = p || "manage"; }};`)(nav, solo, W);
let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got))); if (!yes) bad++; };
const x = (key, name, more) => ({r: {key, name}, status: "worked", ...more}), jobs = x("job-shortlist", "Daily job shortlist"), none = {forms: 0, asks: 0, signins: 0};
const keys = () => [...nav.html.matchAll(/data-tab="([^"]+)"/g)].map(m => m[1]), dots = () => [...nav.html.matchAll(/data-tab="([^"]+)"(?:(?!<\/button>).)*?dotnew(?:(?!<\/button>).)*?aria-label="([^"]+)"/g)].map(m => [m[1], m[2]]);
const secs = () => [...nav.html.matchAll(/<div class="navsec" role="group" aria-label="([^"]+)">([\s\S]*?)<\/div>/g)].map(m => [m[1], [...m[2].matchAll(/<button[^>]*data-key="([^"]+)"/g)].map(b => b[1])]); // [name, its buttons], top to bottom
const lit = () => [...nav.html.matchAll(/<button[^>]*>/g)].map(m => m[0]).filter(b => b.includes('aria-current="page"')).map(b => b.match(/data-key="([^"]+)"/)[1]);
const JOBS = ["jobs:job-shortlist", "check", "apps", "resume"], inbox = x("inbox", "Inbox watch"), brief = x("brief", "Morning brief"), drafts = x("recruiters", "Weekly recruiter outreach drafts");
P.renderNav([jobs], none, [x("inbox", "Inbox watch", {needs: true}), x("brief", "Morning brief", {status: "failed"}), x("week", "Weekly review", {status: "missed", older: true})]);
is("jobs, then routines; nothing for outreach, so no section for it", secs(), [["Jobs", JOBS], ["Routines", ["jobs:inbox", "jobs:brief", "jobs:week"]]]);
is("every tab is in a section, once", keys(), [...JOBS, "jobs:inbox", "jobs:brief", "jobs:week"]);
is("no Today tab", /data-key="today"|>Today</.test(nav.html), false);
is("a dot on the ones to look at", dots(), [["jobs:inbox", "Waiting for you"], ["jobs:brief", "Failed"]]);
const gears = () => (nav.html.match(/<button[^>]*class="gear" data-act="page" data-key="manage" aria-label="Settings"(?![^>]*data-tab)[^>]*><svg/g) || []).length; // at the bottom of the menu, and beside the sun and moon in a small window
is("the settings are a gear with a name, and it can't be dragged", [gears(), nav.html.includes("Manage routines")], [2, false]);
P.open(null); P.renderNav([jobs], none, [inbox]); is("on Settings, only the gear is marked", [...new Set(lit())], ["manage"]);
P.open("inbox"); P.renderNav([jobs], none, [inbox]); is("a routine's page: only its tab is marked", lit(), ["jobs:inbox"]);
P.open(null, "check"); P.renderNav([jobs], none, [inbox]); is("Check and submit: only its tab is marked", lit(), ["check"]);
P.open(null); P.renderNav([], none, [inbox]);
is("no job shortlist", secs(), [["Jobs", ["apps", "resume"]], ["Routines", ["jobs:inbox"]]]);
W.people = ["drafted", "sent", "drafted"]; P.renderNav([jobs], none, [inbox, drafts]);
is("the outreach routine is the Outreach tab, in its own section, once", [secs(), /data-tab="jobs:recruiters"(?:(?!<\/button>).)*>Outreach<b>2<\/b>/.test(nav.html), nav.html.includes("Weekly recruiter")], [[["Jobs", JOBS], ["Outreach", ["jobs:recruiters"]], ["Routines", ["jobs:inbox"]]], true, false]);
P.renderNav([jobs], none, []); is("a list of people and no routine: still a tab", secs(), [["Jobs", JOBS], ["Outreach", ["outreach"]]]);
W.people = []; P.renderNav([jobs], none, [drafts]); is("an outreach routine and nobody on the list yet: still a tab", secs()[1], ["Outreach", ["jobs:recruiters"]]);
P.renderNav([jobs], none, []); is("no other routine: no section for them, the gear is still there", [secs(), gears()], [[["Jobs", JOBS]], 2]);
// a saved order counts inside each section only
W.order = ["jobs:inbox", "today", "resume", "jobs:job-shortlist"]; P.renderNav([jobs], none, [brief, inbox]);
is("an old order that mixes sections: each tab stays in its own", secs(), [["Jobs", ["resume", "jobs:job-shortlist", "check", "apps"]], ["Routines", ["jobs:brief", "jobs:inbox"]]]);
W.order = ["jobs:inbox", "jobs:recruiters", "jobs:brief", "apps", "manage", "check"]; P.renderNav([jobs], none, [brief, inbox, drafts]);
is("moved in both sections; Outreach stays between them", secs(), [["Jobs", ["jobs:job-shortlist", "apps", "resume", "check"]], ["Outreach", ["jobs:recruiters"]], ["Routines", ["jobs:inbox", "jobs:brief"]]]);
W.order = null; W.chat = false; P.renderNav([], none, []);
is("nothing set up: only the gear", [secs(), gears()], [[], 2]);
// a count never hides a run that went wrong
W.people = ["drafted"]; P.open(null); P.renderNav([{...jobs, status: "failed"}], none, [x("recruiters", "Recruiter outreach", {status: "failed", needs: true})]);
is("a failed shortlist and a failed outreach run show it beside their count", [dots(), (nav.html.match(/<b>\d+<\/b><i class="dotnew"/g) || []).length], [[["jobs:job-shortlist", "Failed"], ["jobs:recruiters", "Failed"]], 2]);
W.people = [];
process.exit(bad ? 1 : 0);
