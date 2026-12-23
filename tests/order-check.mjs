// Checks the menu's order: dragged tabs stay where they were put, and one that comes or goes doesn't upset the rest.
//   node tests/order-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
const page = fs.readFileSync(new URL("../worklaude.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function piece(start){
  const i = page.indexOf("\n" + start); if (i < 0) throw new Error("not in the page: " + start);
  const line = page.slice(i + 1, page.indexOf("\n", i + 1));
  return line.split("{").length === line.split("}").length ? line : page.slice(i + 1, page.indexOf("\n}\n", i + 1) + 2);
}
const make = new Function("store", "screen", `const lsGet = k => store[k] ?? null, lsSet = (k, v) => { store[k] = v; }, render = () => {}, navTabs = () => screen.now.map(k => ({dataset: {tab: k}}));
${["function tabOrder(){", "function inOrder(tabs, order){", "function keepTabs(){"].map(piece).join("\n")}
return {tabOrder, inOrder, keepTabs};`);
let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got))); if (!yes) bad++; };
const store = {}, screen = {now: []}, P = make(store, screen), T = s => s.split(" ").map(k => [k, k, 0]), show = s => P.inOrder(T(s), P.tabOrder()).map(t => t[0]).join(" ");
const ALL = "jobs check apps resume today";
is("nothing moved: the usual order", show(ALL), ALL);
screen.now = "today resume jobs check apps".split(" "); P.keepTabs();
is("the order they chose", show(ALL), "today resume jobs check apps");
is("no job list today: the rest keep their order", show("resume today"), "today resume");
screen.now = ["resume", "today"]; P.keepTabs();
is("moved while some tabs were away: those come back where they were", show(ALL), "resume jobs check apps today");
is("a new tab comes after the one it normally follows", show("jobs jobs2 check apps resume today"), "resume jobs jobs2 check apps today");
is("a new tab that is normally first", P.inOrder(T("new a b"), ["b", "a"]).map(t => t[0]), ["new", "b", "a"]);
is("a tab named twice shows once", P.inOrder(T("a b"), ["b", "b", "a"]).map(t => t[0]), ["b", "a"]);
store.tabs = '["inbox","today","resume","jobs"]'; screen.now = "check resume jobs apps inbox brief".split(" "); P.keepTabs();
is("moved with an old order saved, Today and mixed sections in it: each section shows what was on screen", [show("jobs check apps resume"), show("brief inbox")], ["check resume jobs apps", "inbox brief"]);
for (const x of ["{", "null", '{"a":1}', "[1,null]"]){ store.tabs = x; is("unreadable order " + x + ": the usual one", show(ALL), ALL); }
process.exit(bad ? 1 : 0);
