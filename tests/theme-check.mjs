// Checks the light and dark button: what a press does, what is remembered, and when it follows the computer again.
//   node tests/theme-check.mjs        (exit code 1 if a check fails)
import fs from "node:fs";
const page = fs.readFileSync(new URL("../workamigo.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const a = page.indexOf("let theme = lsGet("), b = page.indexOf("// The menu's tabs go where", a); if (a < 0 || b < 0) throw new Error("not in the page: the theme code");
const make = new Function("store", "root", "sys", "MutationObserver", `const lsGet = k => store[k] ?? null, lsSet = (k, v) => { if (v == null) delete store[k]; else store[k] = v; },
getComputedStyle = () => ({getPropertyValue: () => (root.dataset.theme || sys.now) === "dark" ? " block" : " none"});
${page.slice(a, b)}
return {press: switchTheme, look: () => isDark() ? "dark" : "light"};`);
function open(store, sys, host = ""){ // the first line of the page puts their choice in place before the rest runs
  const root = {dataset: {}}; if (host) root.dataset.theme = host; if (store.theme) root.dataset.theme = store.theme;
  let seen = null; class Obs { constructor(f){ seen = f; } observe(){} }
  const P = make(store, root, sys, Obs); return {...P, attr: () => root.dataset.theme || "", host: t => { if (t) root.dataset.theme = t; else delete root.dataset.theme; seen(); }};
}
let bad = 0;
const is = (name, got, want) => { const yes = JSON.stringify(got) === JSON.stringify(want); console.log((yes ? "ok   " : "FAIL ") + name + (yes ? "" : "  got " + JSON.stringify(got))); if (!yes) bad++; };
let store = {}, sys = {now: "light"}, P = open(store, sys);
is("not pressed: like the computer", [P.look(), store], ["light", {}]);
sys.now = "dark"; is("the computer goes dark: so does the page", P.look(), "dark"); sys.now = "light";
P.press(); is("a press: dark, and remembered", [P.look(), store.theme], ["dark", "dark"]);
P = open(store, sys); is("still dark after opening it again", P.look(), "dark");
P.press(); is("back to the computer's look: nothing to remember", [P.look(), P.attr(), store], ["light", "", {}]);
sys.now = "dark"; is("and it follows the computer again", P.look(), "dark");
P.press(); is("light on a dark computer", [P.look(), store.theme], ["light", "light"]);
P.host("dark"); is("Claude's page around it can't undo their choice", P.look(), "light");
store = {}; P = open(store, {now: "light"}, "dark"); is("no choice: like Claude's page around it", P.look(), "dark");
P.press(); is("a press there", [P.look(), store.theme], ["light", "light"]); P.press(); is("and back", [P.look(), P.attr(), store], ["dark", "dark", {}]);
is("their choice is in place before the page is drawn", page.indexOf('localStorage.getItem("theme")') > 0 && page.indexOf('localStorage.getItem("theme")') < page.indexOf("<style>"), true);
process.exit(bad ? 1 : 0);
