// Checks how the six setup screens look and behave when drawn: src/css/05-six.css and src/js/21-six-look.js are loaded
// into a small page (with the page's own colours and basic helpers) in a real Chrome (headless), light and dark, wide and narrow.
// Checks: every screen draws without a script error or sideways scrolling; a redraw keeps focus, caret and typed text; an equal
// v changes nothing; text from outside stays text; the % for a given "got"; sixEnd leaves nothing behind; reduced motion; targets;
// text contrast; the buttons stay reachable in a low window. The page has no internet: Chrome can reach only this computer.
//   node tests/six-look-check.mjs        (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>; SHOTS=<folder> saves pictures)
import cp from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { piece } from "./piece.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = f => fs.readFileSync(path.join(here, "..", "src", f), "utf8").replace(/\r\n/g, "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")),
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && fs.existsSync(p));
if (!CHROME || typeof WebSocket === "undefined"){ console.log("SKIP six-look-check: " + (!CHROME ? "Google Chrome was not found (set CHROME to its path)" : "needs Node 22 or newer")); process.exit(0); }

// --- the page: the real css and script, with the helpers they expect from the rest of the page ---------------------------
const basics = src("js/02-basics.js"), shell = src("js/13-ui-shell.js");
const css = ["01-base", "02-screens", "03-jobs", "04-setup", "05-six"].map(f => src(`css/${f}.css`)).join("\n");
const page = `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>${css}</style><main data-page="setup"><nav id="nav"></nav><button type="button" id="behind">behind</button><button type="button" class="themebtn" id="theme" aria-label="theme"></button></main><div id="box"></div>
<script>
const APP_NAME = "Workamigo";
${piece(basics, "const esc = ")}
${piece(shell, "const calm = ")}
const timers = new Set(), st = window.setTimeout, ct = window.clearTimeout, raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame; // what is still waiting
window.setTimeout = (f, ms, ...a) => { const id = st(() => { timers.delete(id); f(...a); }, ms); timers.add(id); return id; };
window.clearTimeout = id => { timers.delete(id); ct(id); };
window.requestAnimationFrame = f => { const id = raf(t => { timers.delete("r" + id); f(t); }); timers.add("r" + id); return id; };
window.cancelAnimationFrame = id => { timers.delete("r" + id); caf(id); };
window.waiting = () => timers.size;
${src("js/21-six-look.js")}
window.sixDraw = sixDraw; window.sixEnd = sixEnd;
</script>`;
const server = http.createServer((q, s) => { s.writeHead(q.url === "/" ? 200 : 404, {"content-type": "text/html; charset=utf-8"}); s.end(q.url === "/" ? page : ""); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "six-look-"));
const chrome = cp.spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-gpu", "--no-sandbox", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "about:blank"], {stdio: "ignore"});
async function finish(code){
  const gone = new Promise(r => chrome.once("exit", r));
  chrome.kill(); await Promise.race([gone, sleep(5000)]);
  server.closeAllConnections?.(); server.close();
  try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch {}
  process.exit(code);
}
let port = "";
for (let i = 0; i < 300 && !port; i++){ await sleep(100); try { port = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch {} }
if (!port){ console.log("FAIL Chrome didn't start"); await finish(1); }

async function open({width = 1180, height = 880, dark = false, still = false} = {}){
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("no connection to Chrome")); });
  let id = 0, session; const wait = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, {ok, no, method}); ws.send(JSON.stringify({id: n, method, params, ...(session ? {sessionId: session} : {})})); });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id){ const w = wait.get(d.id); wait.delete(d.id); return d.error ? w.no(new Error(w.method + ": " + d.error.message)) : w.ok(d.result); }
    if (d.method === "Runtime.exceptionThrown"){ const e = d.params.exceptionDetails; errors.push(String(e.exception && e.exception.description || e.text).slice(0, 400)); }
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map(a => a.value || a.description).join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text.slice(0, 300));
  };
  const {browserContextId} = await send("Target.createBrowserContext");
  const {targetId} = await send("Target.createTarget", {url: "about:blank", browserContextId});
  session = (await send("Target.attachToTarget", {targetId, flatten: true})).sessionId;
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
  await send("Emulation.setEmulatedMedia", {features: [{name: "prefers-reduced-motion", value: still ? "reduce" : "no-preference"}]}); // always said: Windows on GitHub has animations switched off
  await send("Page.navigate", {url: URL_});
  const run = async expression => {
    const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 300));
    return r.result.value;
  };
  for (let i = 0; i < 100 && !(await run("typeof sixDraw").catch(() => "")).startsWith("function"); i++) await sleep(50);
  await run(`document.documentElement.dataset.theme = "${dark ? "dark" : "light"}"`); // the computer's own setting must not decide
  const key = async (k, code) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", {type, key: k, code, windowsVirtualKeyCode: code === "Tab" ? 9 : 0}); };
  const shot = async file => { const r = await send("Page.captureScreenshot", {format: "png"}); fs.writeFileSync(file, Buffer.from(r.data, "base64")); };
  const close = async () => { await send("Target.closeTarget", {targetId}).catch(() => {}); ws.close(); };
  return {run, key, shot, errors, close, send};
}

// --- the six screens, with plenty of text ---------------------------------------------------------------------------------
const GOT = [[0, 0, 0, 0, 0], [.5, 0, 0, 0, 0], [1, .5, 0, 0, 0], [1, 1, .5, 0, 0], [1, 1, 1, .75, 0], [1, 1, 1, 1, 1]];
const LONG = "Averyveryverylongwordwithoutanybreaksinitatallsothatitcouldpushthewindowwiderthanitis and then more words follow";
const FIELDS = [{id: "role", label: "What are you looking for?", value: "Software internship", ph: "Type here", app: true}, {id: "where", label: "Where? Cities, countries, or remote", value: "Berlin or remote", ph: "Type here", app: true},
  {id: "allowed", label: "Where are you allowed to work?", value: "", ph: "EU (citizen)", app: false}, {id: "visa", label: "Do you need a visa sponsor? Where?", value: "", ph: "No, or: yes, in the US", app: false}];
const V = {
  welcome: {screen: "welcome", got: GOT[0], title: "", sub: "", rows: [], pic: "welcome", main: {act: "start", label: "Get started"}},
  signin: {screen: "signin", got: GOT[1], rows: [{st: "wait", title: "Waiting for you in the browser", text: "This screen moves on by itself."}], links: [{act: "other", label: "Sign in another way"}], quiet: {act: "back", label: "Back"}, main: {act: "signin", label: "Sign in", off: true}, pic: "signin"},
  drive: {screen: "drive", got: GOT[2], rows: [{st: "err", title: "Google Drive is not connected yet", text: LONG}], err: "Something went wrong: " + LONG, links: [{act: "again", label: "Check again"}], quiet: {act: "back", label: "Back"}, main: {act: "connect", label: "Connect"}, pic: "drive"},
  cv: {screen: "cv", got: GOT[3], drop: true, quiet: {act: "skip", label: "Skip for now"}, pic: "cv"},
  answers: {screen: "answers", got: GOT[4], fields: FIELDS, more: "<p>Everything else is asked when a form needs it.</p>", moreTitle: "What else can I add?", vals: ["Software internship", "Berlin or remote", "", ""], quiet: {act: "back", label: "Back"}, main: {act: "ok", label: "Looks right"}, pic: "answers"},
  search: {screen: "search", got: [1, 1, 1, 1, .5], rows: [{st: "ok", title: "Folder made in your Google Drive", text: ""}, {st: "ok", title: "CV saved", text: ""}, {st: "wait", title: "Daily search set up", text: "Every day at 12:00"}, {st: "idle", title: "Searching job sites", text: ""}], quiet: {act: "back", label: "Back"}, main: {act: "x", label: "Open Workamigo", off: true}, pic: "search"},
  found: {screen: "search", got: GOT[5], title: "Your first internships are here", sub: "8 that fit you. The next search is tomorrow at 12:00.", rows: [{st: "ok", title: "Everything is set up", text: ""}], quiet: {act: "back", label: "Back"}, main: {act: "open", label: "See them"}, pic: "found", party: true},
};
const NAMES = Object.keys(V);

let bad = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + detail)); if (!ok) bad++; };
const draw = (P, v) => P.run(`sixDraw(document.getElementById("box"), ${JSON.stringify(v)})`);
const box = `document.getElementById("box")`;
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});

// in the page: anything wider than the window, and what can't be seen
const OVER = `(() => { const w = innerWidth, out = [], de = document.documentElement; if (de.scrollWidth > w) out.push("page " + de.scrollWidth);
  const b = ${box}; if (b.scrollWidth > b.clientWidth) out.push("box " + b.scrollWidth + ">" + b.clientWidth);
  for (const e of b.querySelectorAll("*")){ if (e.closest("svg") || e.closest("style") || e.closest(".six-pic")) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > w + 1 || r.left < -1)) out.push(e.tagName + "." + e.className + " " + Math.round(r.left) + ".." + Math.round(r.right)); }
  return out.slice(0, 4).join("; "); })()`;

// --- 1. every screen, light and dark, wide and narrow ----------------------------------------------------------------------
for (const [w, h] of [[1180, 880], [380, 700]]) for (const dark of [false, true]) {
  const P = await open({width: w, height: h, dark});
  let worst = "", n = 0;
  for (const k of NAMES){ await draw(P, V[k]); await sleep(120); const o = await P.run(OVER); if (o) worst += `${k}: ${o}  `; n += +await P.run(`${box}.querySelectorAll(".six-body > *:not([hidden])").length > 0`); }
  check(`all screens draw at ${w}x${h}, ${dark ? "dark" : "light"}: no sideways scrolling`, !worst, worst);
  check(`  ... and no script error at ${w}x${h}, ${dark ? "dark" : "light"}`, !P.errors.length, P.errors.join(" | "));
  if (SHOTS) for (const k of NAMES){ if (dark && k !== "answers" && w > 400) continue; if (w < 400 && !(dark ? k === "cv" : k === "answers" || k === "welcome")) continue; if (dark && w < 400) continue;
    await draw(P, V[k]); await sleep(1300); await P.shot(path.join(SHOTS, `${k}-${w < 400 ? "narrow" : dark ? "dark" : "light"}.png`)); }
  await P.close();
}

// --- 2. a redraw keeps focus, caret and typed text; an equal v changes nothing ------------------------------------------------
{
  const P = await open();
  await draw(P, V.answers);
  await P.run(`(() => { const e = document.getElementById("six-allowed"); e.focus(); e.value = "Spain, and a long text"; e.setSelectionRange(3, 9); })()`);
  await draw(P, {...V.answers, got: GOT[5], title: "Another title", err: "Oops", rows: [{st: "ok", title: "Hello", text: ""}], main: {act: "ok", label: "Looks right now"}, fields: FIELDS.map(f => ({...f, value: ""}))});
  const a = await P.run(`(e => ({id: document.activeElement.id, v: e.value, s: e.selectionStart, e: e.selectionEnd}))(document.getElementById("six-allowed"))`);
  check("a redraw keeps focus, caret and the text being typed", a.id === "six-allowed" && a.v === "Spain, and a long text" && a.s === 3 && a.e === 9, JSON.stringify(a));
  await draw(P, {...V.answers, fields: FIELDS.map(f => ({...f, label: f.label + " (changed)"}))});
  const b = await P.run(`(e => ({id: document.activeElement.id, v: e.value, s: e.selectionStart, e: e.selectionEnd}))(document.getElementById("six-allowed"))`);
  check("  ... also when the labels of the fields change", b.id === "six-allowed" && b.v === "Spain, and a long text" && b.s === 3 && b.e === 9, JSON.stringify(b));
  await draw(P, {...V.answers, fields: FIELDS.map(f => ({...f, value: f.id === "where" ? "Paris" : f.value}))});
  const c = await P.run(`document.getElementById("six-where").value`);
  check("  ... and a field nobody is typing in takes the new value", c === "Paris", c);
  await draw(P, V.signin);
  await P.run(`document.querySelector('[data-six="other"]').focus()`);
  await draw(P, {...V.signin, links: [{act: "other", label: "Sign in a different way"}]});
  check("a link that changes its words keeps the keyboard", await P.run(`document.activeElement.dataset.six === "other" && document.activeElement.textContent === "Sign in a different way"`));
  await draw(P, V.answers); await draw(P, V.signin);
  await P.run(`document.querySelector('[data-six="back"]').focus()`);
  await draw(P, {...V.signin, rows: [{st: "ok", title: "Signed in", text: "x@example.com"}], quiet: {act: "back", label: "Go back"}});
  check("a button that changes its words keeps the keyboard", await P.run(`document.activeElement.dataset.six === "back" && document.activeElement.textContent === "Go back"`));
  { const mv = (n, typed) => ({...V.answers, moreTitle: "More (" + n + ")", more: `<details data-grp="a"><summary>Group A</summary><input id="six-x" value="${typed}"></details><details data-grp="b"><summary>Group B</summary><p>${n}</p></details>`});
    await draw(P, mv(0, "")); await P.run(`${box}.querySelector(".six-more").open = true; ${box}.querySelector('[data-grp="a"]').open = true; window.__i = document.getElementById("six-x"); __i.focus()`);
    await P.send("Input.insertText", {text: "a"}); await draw(P, mv(1, "a")); await P.send("Input.insertText", {text: "b"}); await draw(P, mv(2, "ab"));
    const r = await P.run(`({same: document.getElementById("six-x") === __i, focus: document.activeElement === __i, v: __i.value, c: __i.selectionStart, t: ${box}.querySelector(".six-more summary").textContent, old: ${box}.querySelector('[data-grp="b"] p').textContent})`);
    check("typing in the More section while it is redrawn: same field, focus and caret kept, only the title moves", r.same && r.focus && r.v === "ab" && r.c === 2 && r.t === "More (2)" && r.old === "0", JSON.stringify(r));
    await P.run(`document.activeElement.blur()`); await sleep(100);
    const r2 = await P.run(`({p: ${box}.querySelector('[data-grp="b"] p').textContent, open: ${box}.querySelector(".six-more").open, a: ${box}.querySelector('[data-grp="a"]').open, b: ${box}.querySelector('[data-grp="b"]').open, v: document.getElementById("six-x").value})`);
    check("  ... after the keyboard leaves, the new content shows and what was open stays open", r2.p === "2" && r2.open && r2.a && !r2.b && r2.v === "ab", JSON.stringify(r2)); }
  check("  ... without script errors", !P.errors.length, P.errors.join(" | "));
  // an equal v: every node the same
  for (const k of NAMES){
    await draw(P, V[k]); // until the % has stopped counting and its +% is gone
    for (let i = 0; i < 100 && !(await P.run(`(p => !p || !p.querySelector(".six-plus") && p.querySelector("b").textContent === p.getAttribute("aria-valuenow") + "%")(${box}.querySelector("[aria-valuenow]"))`)); i++) await sleep(50);
    await sleep(60);
    await P.run(`window.__a = [...${box}.querySelectorAll("*")]; window.__h = ${box}.innerHTML`);
    await draw(P, JSON.parse(JSON.stringify(V[k])));
    const same = await P.run(`(() => { const n = [...${box}.querySelectorAll("*")]; return n.length === __a.length && n.every((e, i) => e === __a[i]) && ${box}.innerHTML === __h; })()`);
    check(`an equal v leaves every node as it was (${k})`, same);
  }
  // a different v: the parts that didn't change stay
  await draw(P, V.answers); await P.run(`window.__a = [...${box}.querySelectorAll(".six-h, .six-fields input, .six-pic svg, .six-pic g[data-ln], .six-brand svg, .six-steps button")]`);
  await draw(P, {...V.answers, err: "Please fill this in.", vals: ["Software internship", "Berlin or remote", "EU", ""], got: [1, 1, 1, .5, 0], main: {act: "ok", label: "Looks right", off: true}});
  check("a new error, picture lines, % and button state keep the heading, fields, picture and bar", await P.run(`__a.every(e => e.isConnected)`));
  check("  ... the answers picture shows the new line", await P.run(`${box}.querySelector('[data-ln="2"]').textContent.includes("EU")`));
  await P.close();
}

// --- 3. text from outside stays text ----------------------------------------------------------------------------------------
{
  const P = await open();
  const X = `<img src=x onerror="window.__x=1">`;
  const all = {screen: "answers", got: [.2, .2, .2, .2, .2], title: X, sub: X, rows: [{st: "ok", title: X, text: X}, {st: "err", title: X, text: X}], drop: true,
    fields: [0, 1, 2, 3].map(i => ({id: "f" + i, label: X, value: X, ph: X, app: i < 2})), moreTitle: X, err: X, links: [{act: "a", label: X}], quiet: {act: "q", label: X}, main: {act: "m", label: X}, vals: [X, X, X, X], pic: "answers"};
  await draw(P, all); await draw(P, {...all, vals: [X + "1", X, X, X]}); await sleep(300);
  const r = await P.run(`({x: window.__x === undefined, imgs: ${box}.querySelectorAll("img").length, text: ${box}.textContent.includes(${JSON.stringify(X)}), value: document.getElementById("six-f0").value === ${JSON.stringify(X)}, ph: document.getElementById("six-f2").placeholder === ${JSON.stringify(X)},
    pic: ${box}.querySelector(".six-pic").textContent.includes("<img src=x onerror=")})`);
  check("<img onerror> in every plain-text field stays text", r.x && r.imgs === 0 && r.text && r.value && r.ph && r.pic, JSON.stringify(r));
  const B = `"><b id="six-inj">x</b>`;
  await draw(P, {screen: "answers", fields: [{id: B, label: B, value: B, ph: B}], links: [{act: B, label: B}], main: {act: B, label: B}});
  check("quotes and tags in attributes stay inside them", await P.run(`!document.getElementById("six-inj") && !${box}.querySelector("b#six-inj")`));
  check("  ... without script errors", !P.errors.length, P.errors.join(" | "));
  await P.close();
}

// --- 4. the % ------------------------------------------------------------------------------------------------------------------
{
  const P = await open({still: true});
  const cases = [[[0, 0, 0, 0, 0], 0], [[1, 0, 0, 0, 0], 20], [[1, 1, .5, 0, 0], 50], [[.25, .25, .25, .25, .25], 25], [[1, 1, 1, .75, 0], 75], [[1, 1, 1, 1, 1], 100], [[2, -1, "x", null, .5], 30]];
  let msg = "";
  for (const [got, want] of cases){ await draw(P, {...V.cv, got}); const r = await P.run(`(e => [e.getAttribute("aria-valuenow"), e.querySelector("b").textContent, e.getAttribute("aria-valuemin"), e.getAttribute("aria-valuemax")])(${box}.querySelector("[role=progressbar]"))`);
    if (r[0] !== String(want) || r[1] !== want + "%" || r[2] !== "0" || r[3] !== "100") msg += `got ${JSON.stringify(got)}: ${r} (want ${want}) `; }
  check("the % is the average of got, with progressbar values", !msg, msg);
  await draw(P, {...V.cv, got: [1, 1, 1, 1, 1]});
  check("  ... 100% says setup is complete", await P.run(`${box}.querySelector(".six-pct span").textContent === "Setup complete" && !!${box}.querySelector(".six-full")`));
  await draw(P, {...V.cv, got: [1, 1, 1, 0, 0]});
  check("  ... aria-current marks the step, only done steps can be pressed", await P.run(`(b => b.map(x => x.getAttribute("aria-current") || "").join() === ",,step,," && b.map(x => x.disabled ? 1 : 0).join() === "0,0,1,1,1")([...${box}.querySelectorAll(".six-steps button")])`));
  await draw(P, {...V.cv, got: [1, 1, 1, 0, 0], lock: true});
  check("  ... lock disables every step button, also the done ones", await P.run(`[...${box}.querySelectorAll(".six-steps button")].every(b => b.disabled)`));
  await draw(P, {...V.cv, got: [1, 1, 1, 0, 0]});
  check("  ... with reduced motion the % jumps and no +20% appears", await P.run(`${box}.querySelector("b").textContent === "60%" && !${box}.querySelector(".six-plus")`));
  check("  ... and nothing is animating", await P.run(`${box}.getAnimations({subtree: true}).length === 0`) && await P.run(`${box}.querySelector(".six-pic svg") ? ${box}.querySelector(".six-pic svg").animationsPaused() : true`));
  await P.close();
  const Q = await open();
  await draw(Q, {...V.cv, got: [1, 1, 0, 0, 0]}); await sleep(100); await draw(Q, {...V.cv, got: [1, 1, 1, 0, 0]});
  await sleep(150);
  check("when got grows, +20% shows", await Q.run(`!!${box}.querySelector(".six-plus") && ${box}.querySelector(".six-plus").textContent === "+20%"`));
  await sleep(1400);
  check("  ... the number lands on 60% and +20% goes", await Q.run(`${box}.querySelector("b").textContent === "60%" && !${box}.querySelector(".six-plus")`));
  await draw(Q, {...V.cv, got: [1, 0, 0, 0, 0]});
  check("  ... going down jumps and shows no +", await Q.run(`${box}.querySelector("b").textContent === "20%" && !${box}.querySelector(".six-plus")`));
  check("  ... without script errors", !Q.errors.length, Q.errors.join(" | "));
  await Q.close();
}

// --- 5. sixEnd ----------------------------------------------------------------------------------------------------------------------
{
  const P = await open();
  const before = await P.run(`document.head.children.length + "/" + document.body.children.length + "/" + document.body.className`);
  await draw(P, V.cv); await draw(P, {...V.found, got: [1, 1, 1, 0, 0]}); await draw(P, V.found); await sleep(50);
  const bits = await P.run(`${box}.querySelectorAll(".six-bit").length`);
  check("the confetti starts when party turns true", bits > 0, String(bits));
  await draw(P, V.found); await sleep(20);
  check("  ... and not again for an equal v", await P.run(`${box}.querySelectorAll(".six-bit").length`) <= bits);
  await P.run(`window.__m = 0; new MutationObserver(r => window.__m += r.length).observe(${box}, {childList: true, subtree: true, attributes: true, characterData: true})`);
  await P.run(`sixEnd(${box})`); await P.run(`window.__m = 0`);
  await sleep(1800);
  const r = await P.run(`({html: ${box}.innerHTML, cls: ${box}.className, w: waiting(), m: window.__m, bits: document.querySelectorAll(".six-bit, .six-plus, .six").length, rest: document.head.children.length + "/" + document.body.children.length + "/" + document.body.className})`);
  check("sixEnd empties the box, removes the class and leaves no timer, picture or confetti", r.html === "" && r.cls === "" && r.w === 0 && r.m === 0 && r.bits === 0 && r.rest === before, JSON.stringify(r));
  check("  ... sixEnd on a box never drawn does nothing", await P.run(`(() => { const d = document.createElement("div"); sixEnd(d); return d.innerHTML === "" && !d.className; })()`));
  await draw(P, V.welcome);
  check("  ... and it can be drawn again", await P.run(`!!${box}.querySelector(".six-left") && ${box}.classList.contains("six")`));
  check("  ... without script errors", !P.errors.length, P.errors.join(" | "));
  await P.close();
}

// --- 6. what a person with a keyboard, a small window or a screen reader needs ---------------------------------------------------------
{
  const P = await open();
  await draw(P, V.cv); await sleep(100);
  for (let i = 0; i < 12; i++){ await P.key("Tab", "Tab"); if (await P.run(`document.activeElement.id === "six-file"`)) break; }
  check("the file input of the drop area is reached with the Tab key", await P.run(`document.activeElement.id === "six-file"`));
  check("  ... and you can see where you are", await P.run(`getComputedStyle(document.activeElement.closest("label")).outlineStyle !== "none" && parseFloat(getComputedStyle(document.activeElement.closest("label")).outlineWidth) >= 2`));
  await draw(P, V.answers); await P.run(`document.getElementById("six-role").focus()`); await P.key("Tab", "Tab"); await P.key("Tab", "Tab");
  check("  ... the focus ring shows on a button too", await P.run(`(e => { e.focus(); return getComputedStyle(e).outlineStyle !== "none"; })(${box}.querySelector(".six-go"))`));
  // targets and contrast, every screen, light and dark
  for (const dark of [false, true]){
    const Q = await open({dark}); let small = "", dull = "";
    for (const k of NAMES){
      await draw(Q, V[k]); await sleep(900);
      small += await Q.run(`[...${box}.querySelectorAll("button, input, summary, .six-drop")].filter(e => e.getClientRects().length).map(e => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 43.5 || r.width < 43.5).map(([e, r]) => "${k}:" + e.tagName + "." + e.className + " " + Math.round(r.width) + "x" + Math.round(r.height)).join(", ")`);
      dull += await Q.run(`(() => { const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
        const rgb = s => { const m = s.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
        const back = e => { let c = [255, 255, 255]; const chain = []; for (; e; e = e.parentElement) chain.push(e); for (const x of chain.reverse()){ const b = rgb(getComputedStyle(x).backgroundColor); c = c.map((v, i) => b[i] * b[3] + v * (1 - b[3])); } return c; };
        const out = [], w = document.createTreeWalker(${box}.querySelector(".six-left"), NodeFilter.SHOW_TEXT);
        for (let n; n = w.nextNode();){ if (!n.textContent.trim()) continue; const e = n.parentElement; if (!e.getClientRects().length || e.closest(".six-vh, .six-plus") || e.closest("button:disabled")) continue; const cs = getComputedStyle(e);
          const f = rgb(cs.color), bg = back(e), a = f[3], fg = f.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a)), L1 = lum(fg) + .05, L2 = lum(bg) + .05, ratio = Math.max(L1, L2) / Math.min(L1, L2);
          const op = parseFloat(cs.opacity); if (ratio < 4.5 || op < 1) out.push("${k}: " + n.textContent.trim().slice(0, 20) + " " + ratio.toFixed(2)); }
        for (const e of ${box}.querySelectorAll("input")){ const p = getComputedStyle(e, "::placeholder"); const f = rgb(p.color), bg = back(e), L1 = lum(f) + .05, L2 = lum(bg) + .05, ratio = Math.max(L1, L2) / Math.min(L1, L2); if (ratio < 4.5) out.push("${k}: placeholder " + ratio.toFixed(2)); }
        return out.join(", "); })()`);
    }
    check(`every button, field and link is at least 44 px (${dark ? "dark" : "light"})`, !small, small);
    check(`text is at least 4.5:1 against its background (${dark ? "dark" : "light"})`, !dull, dull);
    await Q.close();
  }
  // a low window: the main button can be reached
  let msg = "";
  for (const [w, h] of [[1180, 480], [380, 480]]){
    const Q = await open({width: w, height: h});
    for (const k of ["answers", "found"]){ await draw(Q, V[k]); await sleep(200);
      const r = await Q.run(`(() => { const g = ${box}.querySelector(".six-go"); g.scrollIntoView({block: "nearest"}); const r = g.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return {inside: r.top >= 0 && r.bottom <= innerHeight, hit: g.contains(at), x: ${OVER}}; })()`);
      if (!r.inside || !r.hit || r.x) msg += `${w}x${h} ${k}: ${JSON.stringify(r)} `; }
    const sc = await Q.run(`(() => { const s = ${box}.querySelector(".six-left"), d = getComputedStyle(s).overflowY, b = getComputedStyle(${box}).overflowY; return /auto|scroll/.test(d) || /auto|scroll/.test(b); })()`);
    if (!sc) msg += `${w}x${h}: nothing scrolls `;
    await Q.close();
  }
  check("in a window 480 px high it scrolls and the buttons can be pressed (wide and narrow)", !msg, msg);
  { let m = ""; for (const [w, h] of [[1180, 848], [380, 700], [800, 700]]){ const Q = await open({width: w, height: h});
      for (const k of NAMES){ await draw(Q, V[k]); await sleep(150);
        const r = await Q.run(`(() => { const t = document.getElementById("theme").getBoundingClientRect(), hit = [...${box}.querySelectorAll("button, .six-drop, .six-pic .six-bob")].some(e => { const r = e.getBoundingClientRect(); return r.width && !(r.right < t.left || r.left > t.right || r.bottom < t.top || r.top > t.bottom); });
          const g = ${box}.querySelector(".six-go"), gr = g && g.getBoundingClientRect(), tops = [...${box}.querySelectorAll(".six-steps button")].map(b => Math.round(b.getBoundingClientRect().top)), wrap = [...${box}.querySelectorAll(".six-go, .six-quiet, .six-steps button")].filter(b => b.getClientRects().length && b.getBoundingClientRect().height > 60).length;
          const sb = [...${box}.querySelectorAll(".six-steps button")].map(b => b.getBoundingClientRect()); const touch = sb.some((r, i) => i && r.left < sb[i - 1].right);
          return {hit, low: !!gr && (gr.bottom > innerHeight || gr.top < 0), same: new Set(tops).size > 1 && ${box}.querySelector(".six-prog").hidden === false, wrap, touch}; })()`);
        if (r.hit || r.low || r.same || r.wrap || r.touch) m += `${w}x${h} ${k}: ${JSON.stringify(r)} `; } await Q.close(); }
    check("the theme button covers no logo or button, the main button stays in view, labels don't wrap, step bars line up and don't touch", !m, m); }
  check("the picture goes on top in a narrow window, beside the text in a wide one", await (async () => { const Q = await open({width: 380, height: 700}); await draw(Q, V.welcome); const a = await Q.run(`${box}.querySelector(".six-pic").getBoundingClientRect().top < ${box}.querySelector(".six-left").getBoundingClientRect().top`); await Q.close();
    const W = await open(); await draw(W, V.welcome); const b = await W.run(`${box}.querySelector(".six-pic").getBoundingClientRect().left > ${box}.querySelector(".six-left").getBoundingClientRect().left`); await W.close(); return a && b; })());
  check("  ... without script errors", !P.errors.length, P.errors.join(" | "));
  { const own = fs.readFileSync(path.join(here, "..", "src", "css", "05-six.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), odd = [];
    for (const m of own.matchAll(/([^{}]+)\{/g)){ const sel = m[1].trim(); if (/^@keyframes\s+six-/.test(sel) || /^@media/.test(sel) || /^(from|to|[\d.%,\s]+)$/.test(sel)) continue; if (!sel.split(",").every(x => /^\.six([\s.:\[]|$)/.test(x.trim()))) odd.push(sel.slice(0, 50)); }
    check("the rest of the page is untouched: every rule and keyframe in 05-six.css is under .six", !odd.length && !/@keyframes\s+(?!six-)/.test(own), odd.join(" | ")); }
  await P.close();
}
console.log(bad ? `\n${bad} check(s) failed` : "\nall six-look checks passed");
await finish(bad ? 1 : 0);
