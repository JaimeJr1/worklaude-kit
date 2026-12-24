// Checks the download page (site/) in a hidden Chrome that can reach only this computer. site/ is served from a small server started here.
// Checks: the right button for Mac, Windows, iPhone, iPad (says it is a Mac), Android and Linux; the page without scripts and without
// version.json; "signed" on and off; light and dark at 360, 768 and 1440 px (no sideways scrolling); no request to another site; no
// console error; text contrast and size of targets; keyboard focus; reduced motion; headings, language, title, description, content
// policy, no inline script; no forbidden words (a person's name, the old name, an e-mail address, dashes as punctuation, emoji).
//   node tests/site-check.mjs        (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>; SHOTS=<folder> saves pictures)
import cp from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, "..", "site");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")),
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && fs.existsSync(p));
if (!CHROME || typeof WebSocket === "undefined"){ console.log("SKIP site-check: " + (!CHROME ? "Google Chrome was not found (set CHROME to its path)" : "needs Node 22 or newer")); process.exit(0); }

// --- the server: site/ as it is, with switches for the cases -------------------------------------------------------------
const TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"};
const mode = {version: undefined, noJs: false, noVersion: false}; // version: text to serve as version.json instead of the file
const server = http.createServer((q, s) => {
  let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  if (p === "/version.json" && mode.noVersion){ s.writeHead(404); return s.end(); }
  if (p === "/version.json" && mode.version !== undefined){ s.writeHead(200, {"content-type": TYPES[".json"]}); return s.end(mode.version); }
  if (p === "/page.js" && mode.noJs){ s.writeHead(200, {"content-type": TYPES[".js"]}); return s.end(""); }
  const f = path.join(SITE, p);
  if (!f.startsWith(SITE + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ s.writeHead(404); return s.end(); }
  s.writeHead(200, {"content-type": TYPES[path.extname(f)] || "application/octet-stream"}); s.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "site-check-"));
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

// --- the visitors ---------------------------------------------------------------------------------------------------------
const CH = "Chrome/130.0.0.0";
const UA = {
  mac: {ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Safari/537.36`, platform: "MacIntel", touch: 0},
  windows: {ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Safari/537.36`, platform: "Win32", touch: 0},
  winarm: {ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Safari/537.36`, platform: "Win32", touch: 10},
  iphone: {ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", platform: "iPhone", touch: 5},
  ipad: {ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", platform: "MacIntel", touch: 5},
  android: {ua: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Mobile Safari/537.36`, platform: "Linux armv8l", touch: 5},
  tablet: {ua: `Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Safari/537.36`, platform: "Linux armv8l", touch: 5},
  linux: {ua: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${CH} Safari/537.36`, platform: "Linux x86_64", touch: 0},
};
const MAC_URL = "https://github.com/Workamigo/workamigo.github.io/releases/latest/download/Workamigo.dmg";
const WIN_URL = "https://github.com/Workamigo/workamigo.github.io/releases/latest/download/Workamigo-Setup.exe";

async function open({visitor = "mac", width = 1440, height = 900, dark = false, still = false, noJs = false, version, noVersion = false} = {}){
  mode.noJs = noJs; mode.version = version; mode.noVersion = noVersion;
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("no connection to Chrome")); });
  let id = 0, session; const wait = new Map(), errors = [], requests = [];
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, {ok, no, method}); ws.send(JSON.stringify({id: n, method, params, ...(session ? {sessionId: session} : {})})); });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id){ const w = wait.get(d.id); wait.delete(d.id); return d.error ? w.no(new Error(w.method + ": " + d.error.message)) : w.ok(d.result); }
    if (d.method === "Runtime.exceptionThrown"){ const e = d.params.exceptionDetails; errors.push(String(e.exception && e.exception.description || e.text).slice(0, 400)); }
    if (d.method === "Runtime.consoleAPICalled" && (d.params.type === "error" || d.params.type === "warning")) errors.push("console." + d.params.type + ": " + d.params.args.map(a => a.value || a.description).join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "") && !(noVersion && /version\.json/.test(d.params.entry.url || ""))) errors.push("log: " + d.params.entry.text.slice(0, 300) + " " + (d.params.entry.url || ""));
    if (d.method === "Network.requestWillBeSent") requests.push(d.params.request.url);
    if (d.method === "Security.securityStateChanged") {}
  };
  const {browserContextId} = await send("Target.createBrowserContext");
  const {targetId} = await send("Target.createTarget", {url: "about:blank", browserContextId});
  session = (await send("Target.attachToTarget", {targetId, flatten: true})).sessionId;
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable"); await send("Network.enable");
  const u = UA[visitor];
  await send("Emulation.setUserAgentOverride", {userAgent: u.ua, platform: u.platform});
  await send("Emulation.setTouchEmulationEnabled", {enabled: u.touch > 0, maxTouchPoints: u.touch || 1});
  await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
  await send("Emulation.setEmulatedMedia", {features: [{name: "prefers-reduced-motion", value: still ? "reduce" : "no-preference"}, {name: "prefers-color-scheme", value: dark ? "dark" : "light"}]});
  await send("Page.navigate", {url: ORIGIN + "/"});
  const run = async expression => {
    const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 300));
    return r.result.value;
  };
  for (let i = 0; i < 100 && (await run("document.readyState").catch(() => "")) !== "complete"; i++) await sleep(50);
  if (!noJs) for (let i = 0; i < 60 && !(await run(`document.documentElement.dataset.ready`).catch(() => "")); i++) await sleep(50); // the script says it is done
  await sleep(250);
  const key = async (k, code, vk) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", {type, key: k, code, windowsVirtualKeyCode: vk}); };
  const shot = async file => {
    const m = await send("Page.getLayoutMetrics"), h = Math.ceil(m.cssContentSize.height), w = Math.ceil(m.cssContentSize.width);
    await send("Emulation.setDeviceMetricsOverride", {width: w, height: h, deviceScaleFactor: 1, mobile: false}); await sleep(600);
    const r = await send("Page.captureScreenshot", {format: "png"}); fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false});
  };
  const close = async () => { await send("Target.closeTarget", {targetId}).catch(() => {}); ws.close(); };
  return {run, key, shot, errors, requests, close, send};
}

let bad = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": " + detail)); if (!ok) bad++; };
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});

// in the page: what a visitor can see (links to the two installers, and their words)
const SEE = `(() => { const vis = e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; for (let n = e; n; n = n.parentElement){ const c = getComputedStyle(n); if (c.display === "none" || c.visibility === "hidden") return false; } return true; };
  const all = [...document.querySelectorAll('a[href*="releases/latest/download"]')].filter(vis);
  return {links: all.map(a => ({href: a.href, text: a.textContent.trim().replace(/\\s+/g, " "), h: Math.round(a.getBoundingClientRect().height), big: a.matches(".big, .big *")})),
    phone: !![...document.querySelectorAll("[data-for='phone']")].find(vis), text: document.body.innerText}; })()`;

// --- 1. the right button for each visitor ---------------------------------------------------------------------------------
const WANT = {
  mac: {big: "Download for Mac", href: MAC_URL, other: "Windows"},
  windows: {big: "Download for Windows", href: WIN_URL, other: "Mac"},
  winarm: {big: "Download for Windows", href: WIN_URL, other: "Mac"},
  linux: {both: true}, iphone: {phone: true}, ipad: {phone: true}, android: {phone: true}, tablet: {phone: true},
};
for (const [who, w] of Object.entries(WANT)){
  const P = await open({visitor: who, width: w.phone ? 390 : 1440});
  const s = await P.run(SEE);
  if (w.phone){
    check(`${who}: no download link, "Open this page on your computer", and a share or copy button`, !s.links.length && s.phone && /Open this page on your computer/.test(s.text) && await P.run(`!![...document.querySelectorAll("[data-for='phone'] button")].find(b => b.getBoundingClientRect().width)`), JSON.stringify(s.links));
  } else if (w.both){
    check(`${who}: both links, no big button`, s.links.length >= 2 && s.links.some(l => l.href === MAC_URL) && s.links.some(l => l.href === WIN_URL) && /Mac/.test(s.text) && /Windows/.test(s.text), JSON.stringify(s.links));
  } else {
    const big = s.links.filter(l => l.big), small = s.links.filter(l => !l.big);
    check(`${who}: one big button "${w.big}" with the right file`, big.length === 1 && big[0].text.includes(w.big) && big[0].href === w.href && big[0].h >= 56, JSON.stringify(s.links));
    check(`${who}: a small link for the other computer`, small.length === 1 && small[0].text.includes(w.other) && small[0].href !== w.href, JSON.stringify(small));
  }
  check(`${who}: no script error, no request to another site`, !P.errors.length && P.requests.every(u => u.startsWith(ORIGIN + "/") || u.startsWith("data:")), P.errors.join(" | ") + " " + P.requests.filter(u => !u.startsWith(ORIGIN)).join(" "));
  await P.close();
}

// --- 2. without scripts ---------------------------------------------------------------------------------------------------
{
  const P = await open({noJs: true});
  const s = await P.run(SEE);
  check("no scripts: both download links show, all the text is there", s.links.some(l => l.href === MAC_URL) && s.links.some(l => l.href === WIN_URL) && /Free\./.test(s.text) && /How it works/.test(s.text) && /protected your PC/i.test(s.text) && !s.phone, JSON.stringify(s.links));
  check("no scripts: the first-time help for both systems can be opened", await P.run(`document.querySelectorAll("details").length >= 2 && [...document.querySelectorAll("details")].every(d => getComputedStyle(d).display !== "none")`));
  check("no scripts: no error", !P.errors.length, P.errors.join(" | "));
  await P.close();
}

// --- 3. version.json: there, odd, and missing ------------------------------------------------------------------------------
{
  const P = await open({version: JSON.stringify({version: "1.2.3", size: {mac: "98 MB", windows: "81 MB"}, signed: {mac: false, windows: false}})});
  const t = (await P.run(SEE)).text;
  check("version.json: version and the size of the visitor's file are shown", /1\.2\.3/.test(t) && /98 MB/.test(t) && !/81 MB/.test(t.split("How it works")[0]), t.slice(0, 600));
  await P.close();
  const Q = await open({visitor: "windows", version: JSON.stringify({version: "1.2.3", size: {mac: "98 MB", windows: "81 MB"}})});
  const u = (await Q.run(SEE)).text;
  check("version.json: Windows sees the Windows size", /81 MB/.test(u.split("How it works")[0]) && !/98 MB/.test(u.split("How it works")[0]), u.slice(0, 500));
  await Q.close();
  const R = await open({version: JSON.stringify({version: "<img src=x onerror=alert(1)>", size: {mac: "<b>9</b> MB"}, signed: "yes"})});
  const r = await R.run(`({imgs: document.querySelectorAll("img[src='x']").length, bold: document.querySelectorAll(".hero b").length, first: document.body.innerText.slice(0, 900)})`);
  check("version.json: odd values are not shown as html and break nothing", r.imgs === 0 && !R.errors.length, JSON.stringify(r) + R.errors.join("|"));
  await R.close();
  const S = await open({version: "not json at all {"});
  const sv = await S.run(SEE);
  check("version.json: broken file shows nothing and the page still works", !/Version\b/.test(sv.text.split("How it works")[0]) && sv.links.some(l => l.big), JSON.stringify(sv.links));
  await S.close();
  const N = await open({noVersion: true});
  const nv = await N.run(SEE);
  check("no version.json: no version, no size, button still there", !/Version\b|\bMB\b/.test(nv.text.split("How it works")[0]) && nv.links.some(l => l.big) && !N.errors.length, N.errors.join("|"));
  check("no version.json: help for opening it the first time is shown for both systems", await N.run(`!!document.querySelector("#open-mac") && !!document.querySelector("#open-windows") && getComputedStyle(document.querySelector("#open-mac")).display !== "none"`));
  await N.close();
}

// --- 4. signed on and off -------------------------------------------------------------------------------------------------
{
  const shows = async (visitor, version) => { const P = await open({visitor, version: JSON.stringify(version)}); const r = await P.run(`(() => { const vis = e => !!e && e.getClientRects().length > 0;
    return {mac: vis(document.querySelector("#open-mac")), win: vis(document.querySelector("#open-windows")), section: vis(document.querySelector("#first-time")), sac: /Smart App Control/.test(document.body.textContent), run: /Run anyway/.test(document.body.textContent), anyway: /Open Anyway/.test(document.body.textContent)}; })()`); await P.close(); return r; };
  let r = await shows("mac", {signed: {mac: false, windows: false}});
  check("signed off: both first-time helps and Smart App Control are shown", r.mac && r.win && r.section && r.sac && r.run && r.anyway, JSON.stringify(r));
  r = await shows("mac", {signed: {mac: true, windows: false}});
  check("signed Mac only: Mac help is gone, Windows help stays", !r.mac && r.win && r.section && r.sac && !r.anyway, JSON.stringify(r));
  r = await shows("windows", {signed: {mac: false, windows: true}});
  check("signed Windows only: Windows help and Smart App Control are gone, Mac help stays", r.mac && !r.win && r.section && !r.sac && !r.run && r.anyway, JSON.stringify(r));
  r = await shows("windows", {signed: {mac: true, windows: true}});
  check("signed both: the whole first-time part is gone", !r.mac && !r.win && !r.section && !r.sac, JSON.stringify(r));
  r = await shows("linux", {signed: {mac: true}});
  check("signed: a missing key means not signed", !r.mac && r.win, JSON.stringify(r));
}

// --- 5. look: light and dark at 360, 768 and 1440 ---------------------------------------------------------------------------
const OVER = `(() => { const w = innerWidth, de = document.documentElement, out = []; if (de.scrollWidth > w) out.push("page " + de.scrollWidth + ">" + w);
  for (const e of document.body.querySelectorAll("*")){ if (e.closest("svg") || e.closest(".pic")) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > w + 1 || r.left < -1) && getComputedStyle(e).position !== "absolute") out.push(e.tagName + "." + e.className + " " + Math.round(r.left) + ".." + Math.round(r.right)); }
  return out.slice(0, 4).join("; "); })()`;
// text contrast: colour of the text against what is behind it (the first solid background up the tree); pictures are skipped
const CONTRAST = `(() => { const parse = s => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return {r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1}; };
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); };
  const mix = (top, under) => ({r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1});
  const bg = e => { const stack = []; for (let n = e; n; n = n.parentElement){ const c = getComputedStyle(n); if (c.backgroundImage !== "none") return null; const b = parse(c.backgroundColor); if (b && b.a > 0){ stack.push(b); if (b.a === 1) break; } } let base = {r: 255, g: 255, b: 255, a: 1}; for (const b of stack.reverse()) base = mix(b, base); return base; };
  const bad = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n, count = 0;
  while ((n = walker.nextNode())){ if (!n.nodeValue.trim()) continue; const e = n.parentElement; if (e.closest("svg, .pic, [aria-hidden='true'], script, style")) continue; const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const cs = getComputedStyle(e); if (cs.visibility === "hidden") continue;
    const fg = parse(cs.color), b = bg(e); count++; if (!fg || !b){ bad.push("unknown colour: " + n.nodeValue.trim().slice(0, 30)); continue; } const f = mix(fg, b), L1 = lum(f), L2 = lum(b), ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
    const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700); if (ratio < (large ? 3 : 4.5)) bad.push(ratio.toFixed(2) + " " + n.nodeValue.trim().slice(0, 40)); }
  return {count, bad: bad.slice(0, 5)}; })()`;
const TARGETS = `(() => { const small = []; for (const e of document.querySelectorAll("a, button, summary, input")){ const r = e.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === "hidden") continue;
    if (e.tagName === "A" && getComputedStyle(e).display === "inline" && e.closest("p, li") && e.closest("p, li").textContent.trim() !== e.textContent.trim()) continue; // a link inside a sentence
    if (r.height < 43.5 || r.width < 43.5) small.push(e.tagName + " " + e.textContent.trim().slice(0, 30) + " " + Math.round(r.width) + "x" + Math.round(r.height)); } return small.slice(0, 5); })()`;
for (const [visitor, dark, width] of [["mac", false, 1440], ["mac", true, 1440], ["windows", false, 768], ["windows", true, 768], ["iphone", false, 360], ["iphone", true, 360], ["linux", false, 360], ["windows", false, 1440], ["mac", false, 768], ["mac", true, 360]]){
  const label = `${visitor} ${dark ? "dark" : "light"} ${width}px`;
  const P = await open({visitor, width, height: width < 500 ? 780 : 900, dark});
  check(`${label}: no sideways scrolling`, !(await P.run(OVER)), await P.run(OVER));
  const c = await P.run(CONTRAST);
  check(`${label}: text contrast at least 4.5 to 1 (${c.count} texts)`, !c.bad.length && c.count > 40, JSON.stringify(c.bad));
  const tg = await P.run(TARGETS);
  check(`${label}: every button, link and fold is at least 44 px`, !tg.length, JSON.stringify(tg));
  check(`${label}: no script error, no request to another site`, !P.errors.length && P.requests.every(u => u.startsWith(ORIGIN + "/") || u.startsWith("data:")), P.errors.join(" | ") + " " + P.requests.filter(u => !u.startsWith(ORIGIN)).join(" "));
  if (SHOTS){ const names = {"mac false 1440": "page-mac-light", "mac true 1440": "page-mac-dark", "windows false 1440": "page-windows", "iphone false 360": "page-phone", "mac false 768": "page-tablet-width", "mac true 360": "page-narrow-dark"}; const nm = names[`${visitor} ${dark} ${width}`]; if (nm) await P.shot(path.join(SHOTS, nm + ".png")); }
  await P.close();
}

// --- 6. the structure ---------------------------------------------------------------------------------------------------------
{
  const P = await open();
  const d = await P.run(`(() => { const hs = [...document.querySelectorAll("h1,h2,h3,h4")].map(h => +h.tagName[1]); let ok = hs[0] === 1 && hs.filter(h => h === 1).length === 1; for (let i = 1; i < hs.length; i++) if (hs[i] > hs[i - 1] + 1) ok = false;
    const meta = n => (document.querySelector('meta[name="' + n + '"], meta[property="' + n + '"]') || {}).content || "";
    const csp = (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || "";
    return {lang: document.documentElement.lang, title: document.title, desc: meta("description"), ogImage: meta("og:image"), ogTitle: meta("og:title"), headingsOk: ok, hs: hs.join(""), csp,
      inlineScripts: [...document.scripts].filter(s => !s.src).length, handlers: [...document.querySelectorAll("*")].filter(e => [...e.attributes].some(a => /^on/i.test(a.name))).length, styleAttrs: document.querySelectorAll("[style]").length,
      imgsNoAlt: [...document.querySelectorAll("img")].filter(i => i.getAttribute("alt") === null).length, main: document.querySelectorAll("main").length, h1: document.querySelector("h1").textContent.trim(), viewport: meta("viewport"), external: [...document.querySelectorAll("[src], link[href]")].map(e => e.getAttribute("src") || e.getAttribute("href")).filter(u => /^(https?:)?\\/\\//.test(u))}; })()`);
  check("page has lang, title, description and a viewport", /^[a-z]{2}/.test(d.lang) && d.title.length > 8 && d.desc.length > 40 && /width=device-width/.test(d.viewport), JSON.stringify(d));
  check("headings are in order, with one h1", d.headingsOk && d.main === 1, d.hs);
  check("Open Graph title and picture, and the picture is a real PNG in site/", !!d.ogTitle && /og\.png$/.test(d.ogImage) && fs.existsSync(path.join(SITE, "og.png")) && fs.readFileSync(path.join(SITE, "og.png")).subarray(1, 4).toString() === "PNG", d.ogImage);
  check("strict content policy, no inline script, no handler or style attribute, nothing loaded from another site", /default-src 'none'/.test(d.csp) && !/unsafe-/.test(d.csp) && !/https?:/.test(d.csp) && !d.inlineScripts && !d.handlers && !d.styleAttrs && !d.external.length, JSON.stringify([d.csp, d.inlineScripts, d.handlers, d.styleAttrs, d.external]));
  check("every picture has an alt", !d.imgsNoAlt);
  // keyboard: Tab goes through the page, every stop shows a focus ring, the big button comes early
  const stops = []; for (let i = 0; i < 40; i++){ await P.key("Tab", "Tab", 9); stops.push(await P.run(`(() => { const e = document.activeElement, c = getComputedStyle(e); return {t: (e.textContent || "").trim().slice(0, 30), tag: e.tagName, ring: c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2, vis: e.getBoundingClientRect().height > 0}; })()`)); }
  check("keyboard: every stop has a visible focus ring", stops.every(s => s.tag === "BODY" || s.ring), JSON.stringify(stops.filter(s => !s.ring && s.tag !== "BODY").slice(0, 3)));
  check("keyboard: the download button is one of the first stops", stops.slice(0, 5).some(s => /Download for Mac/.test(s.t)), JSON.stringify(stops.slice(0, 5).map(s => s.t)));
  await P.close();
}

// --- 7. motion ----------------------------------------------------------------------------------------------------------------
{
  const A = await open({still: false});
  const moving = await A.run(`document.getAnimations().filter(a => a.playState === "running").length`);
  check("motion allowed: the pictures move calmly", moving > 3, String(moving));
  await A.close();
  const B = await open({still: true}); await sleep(600);
  const still = await B.run(`document.getAnimations().filter(a => a.playState === "running").length`);
  check("reduced motion: nothing moves", still === 0, String(still));
  await B.close();
}

// --- 8. the words -------------------------------------------------------------------------------------------------------------
{
  const P = await open({visitor: "linux"}); // both first-time helps are open
  const t = await P.run(`document.documentElement.innerText + "\\n" + [...document.querySelectorAll("[alt],[aria-label],title,meta[content]")].map(e => e.getAttribute("alt") || e.getAttribute("aria-label") || e.getAttribute("content") || e.textContent).join("\\n")`);
  const raw = ["index.html", "page.js", "style.css", "version.json"].filter(f => fs.existsSync(path.join(SITE, f))).map(f => fs.readFileSync(path.join(SITE, f), "utf8")).join("\n");
  const all = (t + "\n" + raw).replace(/\.worklaude\b/g, "");
  check("the hidden folder .worklaude is named in the removal steps", /\.worklaude/.test(t));
  check("no person's name, old name or e-mail address anywhere", !/jaimejr|worklaude|worklamigo/i.test(all) && !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(all), (all.match(/jaimejr|worklaude|[\w.+-]+@[\w-]+\.[a-z]{2,}/i) || [""])[0]);
  check("no dash used as punctuation, no emoji", !/[\u2012-\u2015\u2212]|\s-\s|--(?!>)/.test(t) && !/\p{Extended_Pictographic}/u.test(t), (t.match(/.{15}([\u2012-\u2015\u2212]|\s-\s).{15}/u) || [""])[0]);
  check("no tracking: no analytics words, no cookie or storage use, no forms", !/analytics|gtag|pixel|fbq|cookie|localStorage|sessionStorage|<form/i.test(raw.replace(/no tracking|no cookies|no analytics/gi, "")), "");
  check("the foot says it is independent", /Workamigo is an independent project\. It is not made by or connected with Anthropic, Google, Apple or Microsoft\./.test(t));
  check("removing: what to do when the app is gone already, and everything that stays", ["claude.ai/code/routines", ".worklaude", "io.github.workamigo", "Claude Code, Claude's extension"].every(x => t.includes(x)));
  check("removing: the app's folder stays on a Mac, Windows deletes it, .worklaude and Drive stay", /stays when you move the app to the Trash/.test(t) && /On Windows, uninstalling deletes this folder/.test(t) && /\.worklaude and your Google Drive are not touched/.test(t));
  check("a hostile job ad: it says that no AI app can rule it out, and what to do", /No AI app can rule this out, so check every form/.test(t) && /allow only the job's own site/.test(t));
  check("Submit: it says what Claude is told, not that it can't happen", /Claude is told never to press Submit/.test(t) && !/never presses Submit/.test(t));
  check("Smart App Control is explained honestly and nobody is told to switch a protection off", /Smart App Control/.test(t) && /can.t be used|cannot be used|can.t use/i.test(t) && !/(turn|switch|set)\s+(it\s+)?off|disable|bypass|ignore the warning/i.test((t.match(/Smart App Control[\s\S]{0,700}/g) || []).join(" ").replace(/switch the daily searches off/gi, "")), "");
  check("how to remove it lists the daily searches first, then the app, then Drive", await P.run(`(() => { const s = document.querySelector("#remove"); if (!s) return false; const items = [...s.querySelectorAll("ol > li")].map(l => l.textContent); return items.length === 3 && /daily search/i.test(items[0]) && /(remove|uninstall|delete).*(app|Workamigo)|Workamigo.*(remove|uninstall|bin|trash)/i.test(items[1]) && /Drive/.test(items[2]); })()`));
  check("what it can see names Claude, Google, GitHub, job sites, Google's icon service and zenquotes.io", /Claude/.test(t) && /GitHub/.test(t) && /zenquotes\.io/.test(t) && /icon service/i.test(t) && /job sites/i.test(t) && /no server of ours|do not run a server|no server/i.test(t));
  await P.close();
}

console.log(bad ? `\n${bad} check(s) failed` : "\nAll site checks passed");
await finish(bad ? 1 : 0);
