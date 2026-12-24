// Checks the app's update line (src/js/23-app-update.js, the app only) with stand-ins for the app's door, the page's helpers and the
// clock, and a small made-up page.   node tests/app-update-check.mjs
import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url";
const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "js", "23-app-update.js"), "utf8");
let bad = 0; const check = async (name, fn) => { try { await fn(); console.log("PASS " + name); } catch (e){ bad++; console.log("FAIL " + name + ": " + String(e && e.stack || e).slice(0, 500)); } };
const must = (ok, msg) => { if (!ok) throw new Error(msg); }, same = (a, b, msg) => must(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const nap = ms => new Promise(r => setTimeout(r, ms));

function world({state = {status: "none", version: null, waiting: false}, six = false, host = true, name = "Workamigo", now = {ok: true}} = {}){
  const w = {state, six, calls: [], presses: 0, on: {}, win: {}, timers: [], sets: 0, active: null, renders: 0, now};
  const el = id => { // the one place the line goes into, and what the page has around it
    const e = {id, attrs: {}, hidden: false, _html: "", parent: null, btn: null,
      get innerHTML(){ return this._html; }, set innerHTML(h){ w.sets++; this._html = h; this.btn = /data-appupd/.test(h) ? {dataset: {appupd: "1"}, isBtn: true, focus(){ w.active = this; }, closest: sel => /appupd/.test(sel) ? this.btn : null} : null; if (this.btn) this.btn.closest = sel => /appupd/.test(sel) ? this.btn : null; },
      setAttribute(k, v){ this.attrs[k] = v; }, getAttribute(k){ return this.attrs[k]; }, focus(){ w.active = this; }, contains(x){ return x === this || (!!this.btn && x === this.btn); },
      querySelector(sel){ return /appupd/.test(sel) ? this.btn : null; }};
    return e;
  };
  const notice = el("notice"), page = {children: [notice], insertBefore(n, ref){ w.box = n; n.parent = this; this.children.splice(this.children.indexOf(ref), 0, n); }};
  notice.parentNode = page;
  const doc = {createElement: () => el(""), getElementById: id => id === "notice" ? notice : null, addEventListener: (k, f) => (w.on[k] ||= []).push(f), get activeElement(){ return w.active; }};
  const HOST = host ? {name, updateState: async () => { w.calls.push("state"); if (w.state instanceof Error) throw w.state; return w.state; }, updateNow: async (...a) => { w.presses++; w.args = a; return typeof w.now === "function" ? w.now() : w.now; }} : null;
  const env = {HOST, APP_NAME: name, document: doc, window: {addEventListener: (k, f) => (w.win[k] ||= []).push(f)}, $: id => doc.getElementById(id), esc: s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])),
    filling: w.filling = new Map(), prechecking: new Set(), upNext: [], sixOn: () => w.six, render: () => { w.renders++; },
    setTimeout: (f, ms) => { w.timers.push({f, ms, once: true}); return w.timers.length; }, setInterval: (f, ms) => { w.timers.push({f, ms}); return w.timers.length; }, clearTimeout(){}, clearInterval(){}};
  new Function(...Object.keys(env), src)(...Object.values(env));
  w.fire = ms => { for (const t of w.timers.filter(t => t.ms === ms)) t.f(); };
  w.first = () => { for (const t of w.timers.filter(t => t.once && t.ms === 0)) t.f(); };
  w.text = () => w.box ? w.box.innerHTML.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
  w.click = () => { const b = w.box && w.box.btn; must(b, "no button"); for (const f of w.on.click || []) f({target: b}); };
  w.settle = async () => { await nap(5); await nap(5); };
  return w;
}
const READY = {status: "ready", version: "1.2.3", waiting: false};

await check("Nothing to do: nothing on screen (none, downloading)", async () => {
  for (const s of ["none", "downloading"]){
    const w = world({state: {status: s, version: s === "none" ? null : "1.2.3", waiting: false}}); w.first(); await w.settle();
    must(w.text() === "" && (!w.box || w.box.hidden || !w.box.innerHTML), s + " showed something: " + w.text());
  }
});
await check("Ready: one line with one button, in plain words; a screen reader hears it once", async () => {
  const w = world({state: READY}); w.first(); await w.settle();
  same(w.text(), "Workamigo 1.2.3 is ready. Restart to update", "text"); must(w.box.attrs.role === "status", "no role=status");
  must(/<button[^>]*type="button"/.test(w.box.innerHTML) && (w.box.innerHTML.match(/<button/g) || []).length === 1, "not exactly one button"); must(!w.box.hidden, "hidden");
  must(w.box.parent && w.box.parent.children.indexOf(w.box) < w.box.parent.children.indexOf(w.box.parent.children.find(c => c.id === "notice")), "not before the first note of the list area");
});
await check("Waiting for a form to end: only the explanation, no button", async () => {
  const w = world({state: {...READY, waiting: true}}); w.first(); await w.settle();
  same(w.text(), "It updates when Claude finishes the form it is on.", "text"); must(!w.box.btn, "has a button");
});
await check("Unsigned Mac: here + Get it. Failed: tries again later, no button", async () => {
  let w = world({state: {status: "manual", version: "2.0.0", waiting: false}}); w.first(); await w.settle();
  same(w.text(), "Workamigo 2.0.0 is here. Get it", "manual");
  w = world({state: {status: "failed", version: "2.0.0", waiting: false}}); w.first(); await w.settle();
  same(w.text(), "The update didn't arrive. Workamigo tries again later.", "failed"); must(!w.box.btn, "failed has a button");
});
await check("The name comes from APP_NAME, never written in the file", async () => {
  const w = world({state: READY, name: "Zed"}); w.first(); await w.settle(); same(w.text(), "Zed 1.2.3 is ready. Restart to update", "name");
  must(!/Workamigo/.test(src.split("\n").filter(l => !/^\s*\/\//.test(l)).map(l => l.replace(/\/\/ .*$/, "")).join("\n")), "the name is written in the file's code");
});
await check("Only plain version numbers and known states are shown, whatever arrives", async () => {
  for (const s of [{status: "ready", version: "1.2.3<img src=x onerror=alert(1)>"}, {status: "ready", version: "1.2"}, {status: "ready", version: "<b>"}, {status: "ready", version: 7}, {status: "exploded", version: "1.2.3"}, {status: "manual", version: null}, null, "ready", 5]){
    const w = world({state: s}); w.first(); await w.settle(); must(w.text() === "" && !(w.box && /<img|<b>/.test(w.box.innerHTML)), "showed " + JSON.stringify(s) + ": " + (w.box && w.box.innerHTML));
  }
  const w = world({state: {status: "ready", version: "1.2.3", waiting: false, notes: "<script>x</script>", url: "https://evil.example"}}); w.first(); await w.settle();
  must(!/script|evil/.test(w.box.innerHTML), "extra fields reached the page");
});
await check("Not during the first setup screens; it comes when they are over, without a redraw of the page", async () => {
  const w = world({state: READY, six: true}); w.first(); await w.settle(); must(w.text() === "", "shown during setup");
  w.six = false; w.fire(2000); must(w.text() === "Workamigo 1.2.3 is ready. Restart to update", "didn't show after setup"); must(w.renders === 0, "the page was redrawn");
  w.six = true; w.fire(2000); must(w.text() === "", "didn't hide when setup came back");
});
await check("Asks after start, every 10 minutes and when the window gets the focus", async () => {
  const w = world(); w.first(); await w.settle(); same(w.calls.length, 1, "after start");
  w.fire(600000); await w.settle(); same(w.calls.length, 2, "after 10 minutes");
  for (const f of w.win.focus || []) f(); await w.settle(); same(w.calls.length, 3, "on focus"); must((w.win.focus || []).length === 1, "focus listener count");
  w.state = READY; w.fire(600000); await w.settle(); same(w.text(), "Workamigo 1.2.3 is ready. Restart to update", "it picks up the change");
});
await check("The door failing changes nothing and throws nothing", async () => {
  const w = world({state: READY}); w.first(); await w.settle(); const before = w.box.innerHTML;
  w.state = new Error("door closed"); w.fire(600000); await w.settle(); same(w.box.innerHTML, before, "the line changed after a failed question");
});
await check("The button asks for the update once, with no arguments; a second press is ignored", async () => {
  let go; const w = world({state: READY, now: () => new Promise(r => { go = r; })}); w.first(); await w.settle();
  w.click(); w.click(); await w.settle(); same(w.presses, 1, "presses"); same(w.args, [], "arguments");
  go({ok: true}); await w.settle(); must(w.presses === 1, "pressed again"); must(!/<button/.test(w.box.innerHTML), "button left after the app started restarting");
});
await check("While a form is being filled: the line changes to the waiting words", async () => {
  const w = world({state: READY, now: {waiting: true}}); w.first(); await w.settle(); w.click(); await w.settle();
  same(w.text(), "It updates when Claude finishes the form it is on.", "after the press"); must(!w.box.btn, "button still there");
});
await check("Between two steps of an application no program runs: the press still waits, and goes on by itself afterwards", async () => {
  const w = world({state: READY}); w.first(); await w.settle(); w.filling.set("list", [1, 2]); w.click(); await w.settle(); same(w.presses, 0, "asked the app in the middle of an application");
  same(w.text(), "It updates when Claude finishes the form it is on.", "text"); w.fire(2000); await w.settle(); same(w.presses, 0, "too early"); w.filling.clear(); w.fire(2000); await w.settle(); same(w.presses, 1, "after the application");
});
await check("A press that fails leaves the button, and no error text reaches the page", async () => {
  const w = world({state: READY, now: () => { throw new Error("/Users/me/secret"); }}); w.first(); await w.settle(); w.click(); await w.settle();
  must(w.box.btn && !/secret|Users/.test(w.box.innerHTML), "wrong after a failed press: " + w.box.innerHTML);
  w.click(); await w.settle(); must(w.presses === 2, "can't try again");
});
await check("The same state again is not drawn again, so a focused button keeps its focus", async () => {
  const w = world({state: READY}); w.first(); await w.settle(); const sets = w.sets; w.box.btn.focus(); const btn = w.box.btn;
  w.fire(600000); await w.settle(); w.state = {...READY}; w.fire(600000); await w.settle();
  must(w.sets === sets, "drawn again " + (w.sets - sets) + " times"); must(w.active === btn && w.box.btn === btn, "focus lost");
});
await check("A button that goes away gives its focus to the line, not to nowhere", async () => {
  const w = world({state: READY}); w.first(); await w.settle(); w.box.btn.focus();
  w.state = {...READY, waiting: true}; w.fire(600000); await w.settle(); must(w.active === w.box, "focus is " + (w.active && (w.active.id || "button")));
});
await check("A button that is drawn again (a changed text) keeps the focus on the new button", async () => {
  const w = world({state: {status: "manual", version: "2.0.0", waiting: false}}); w.first(); await w.settle(); w.box.btn.focus();
  w.state = {status: "manual", version: "2.0.1", waiting: false}; w.fire(600000); await w.settle();
  must(w.active === w.box.btn && w.box.btn.isBtn, "focus not on the new button"); must(/2\.0\.1/.test(w.text()), "text not new");
});
await check("It never redraws the page and is silent in the browser (no app)", async () => {
  let w = world({state: READY}); w.first(); await w.settle(); w.click(); await w.settle(); must(w.renders === 0, "render was called");
  w = world({host: false}); must(!w.timers.length && !(w.on.click || []).length && !(w.win.focus || []).length && !w.box, "something was started without the app");
});

console.log(bad ? `\n${bad} FAILED` : "\nall ok"); process.exit(bad ? 1 : 0);
