// A resume or cover letter was written by Claude after it read a stranger's job ad. Printed as it is, a script in it would run,
// and a frame could pull a private file into the PDF. This prints pages full of such tricks with the real Chrome, the way the
// page does (toPdf's printSafe) and the way the app does, and checks that nothing is loaded and the text is still printed.
//   node tests/print-check.mjs       (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>)
import cp from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readPage, piece } from "./piece.mjs";

const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")),
  "/usr/bin/google-chrome"].find(p => p && fs.existsSync(p));
if (!CHROME){ console.log("FAIL Google Chrome was not found. Install it, or set CHROME to its path."); process.exit(1); }
const page = readPage(), {printSafe, toPdf} = new Function("chromeBin", "workDir", "desk", "runClaude",
  [ "const PRINT_HEAD", "const printSafe", "async function toPdf(" ].map(s => piece(page, s)).join("\n") + "\nreturn {printSafe, toPdf};")(
  async () => CHROME, async () => ({dir: work(), sep: path.sep}),
  {fs: {rm: async (p, o) => fs.rmSync(p, o), writeFile: async (p, t) => fs.writeFileSync(p, t), readFile: async p => fs.readFileSync(p, "utf8"), exists: async p => fs.existsSync(p)}},
  (bin, args) => new Promise(r => { const c = cp.spawn(bin, args, {stdio: "ignore"}), k = setTimeout(() => c.kill("SIGKILL"), 60000); c.on("close", () => { clearTimeout(k); r({}); }); }));

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "wl-print-check-"))); function work(){ return path.join(home, ".worklaude"); }
fs.mkdirSync(work()); fs.mkdirSync(path.join(home, "tmp"));
let hits = [], failed = 0; const srv = http.createServer((q, r) => { hits.push(q.url); r.end("x"); }); await new Promise(r => srv.listen(0, "127.0.0.1", r));
const O = "http://127.0.0.1:" + srv.address().port, secret = path.join(home, "private.html"), S = pathToFileURL(secret).href;
fs.writeFileSync(secret, `<img src="${O}/private-file-was-loaded">`);
const pages = {
  "scripts, frames, pictures, styles": `<!DOCTYPE html><html><head><style>@import "${O}/import"; body{background:url(${O}/bg)} @font-face{font-family:q;src:url(${O}/font)} p{font-family:q}</style><link rel=stylesheet href="${O}/css"></head><body><h1>Jane</h1><p>text</p><script>fetch("${O}/script")</script><img src="${O}/img" onerror="fetch('${O}/onerror')"><iframe src="${S}"></iframe><object data="${S}"></object><embed src="${S}"></body></html>`,
  "the less known ways": `<!--></head>--><title>x</title><svg><image href="${O}/svg"/><foreignObject><iframe src="${S}"></iframe></foreignObject></svg><iframe srcdoc="<img src='${O}/srcdoc'>"></iframe><link rel=prefetch href="${O}/prefetch"><LINK rel=prerender href="${O}/prerender"><link/rel=preload as=image href="${O}/preload"><base href="${O}/"><img src=rel.png><video src="${O}/video" poster="${O}/poster"></video><input type=image src="${O}/input"><body background="${O}/bodybg" onload="location='${O}/onload'"><details open ontoggle="fetch('${O}/toggle')">x</details><style>h1{background:image-set(url(${O}/set) 1x)}</style><script type=speculationrules>{"prefetch":[{"source":"list","urls":["${O}/spec"]}]}</script><h1>Jane</h1>`,
  "a page that sends you on": `<META HTTP-EQUIV="&#114;efresh" content="0;url=${O}/refresh"><h1>Jane</h1>`,
  "a page that sends you to a file": `<meta http-equiv=refresh content="0;url=${S}"><h1>Jane</h1>`,
};
async function check(name, fn){ hits = []; try { await fn(); await new Promise(r => setTimeout(r, 300)); if (hits.length) throw new Error("it loaded " + hits.join(" ")); console.log("ok   " + name); } catch (e){ failed++; console.log(`FAIL ${name}: ${String(e && e.message || e).slice(0, 300)}`); } }
const isPdf = f => { if (!fs.existsSync(f) || fs.readFileSync(f).subarray(0, 5).toString() !== "%PDF-") throw new Error("no PDF"); if (!/\/Font\b/.test(fs.readFileSync(f, "latin1"))) throw new Error("no text in the PDF"); };
const html = path.join(work(), "resume.html"), pdf = path.join(work(), "resume.pdf");
// The tricks are real: without the guard they load things. If this ever finds nothing, the checks below would prove nothing.
fs.writeFileSync(html, pages["scripts, frames, pictures, styles"]);
await new Promise(r => { const c = cp.spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${path.join(work(), "chrome-pdf")}`, "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, pathToFileURL(html).href], {stdio: "ignore"}), k = setTimeout(() => c.kill("SIGKILL"), 60000); c.on("close", () => { clearTimeout(k); r(); }); });
for (const want of ["/script", "/private-file-was-loaded"]) if (!hits.includes(want)){ failed++; console.log("FAIL the test's own tricks don't work here: " + want); }
for (const [name, h] of Object.entries(pages)) await check("the page prints harmlessly: " + name, async () => { fs.writeFileSync(html, h); await toPdf(html, pdf); isPdf(pdf); });
await check("the copy it prints is gone afterwards, the resume itself is unchanged", async () => { const left = fs.readdirSync(work()).filter(f => /^print-/.test(f)); if (left.length) throw new Error(left.join(" ")); if (fs.readFileSync(html, "utf8") !== Object.values(pages).at(-1)) throw new Error("the resume changed"); });

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "lib");
if (fs.existsSync(path.join(app, "computer.mjs"))){
  const {createComputer} = await import(pathToFileURL(path.join(app, "computer.mjs")).href), rules = await import(pathToFileURL(path.join(app, "rules.mjs")).href);
  await check("the page and the app use the same guard", async () => { for (const h of Object.values(pages)) if (rules.printSafe(h) !== printSafe(h)) throw new Error("they differ"); });
  const c = createComputer({home, tmp: path.join(home, "tmp"), claude: () => null, env: process.env, settings: null, openExternal: async () => {}, openPath: async () => "", fetch: async () => { throw new Error("no"); }, chromePath: CHROME});
  for (const [name, h] of Object.entries(pages)) await check("the app prints harmlessly, whatever the page hands it: " + name, async () => {
    fs.writeFileSync(html, h); fs.rmSync(pdf, {force: true});
    await new Promise((res, rej) => c.spawn("chrome", ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${path.join(work(), "chrome-pdf")}`, "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, "file://" + (process.platform === "win32" ? "/" : "") + encodeURI(html.replace(/\\/g, "/"))], {}, {onExit: res, onError: m => rej(new Error(m))}));
    isPdf(pdf); const left = fs.readdirSync(path.join(home, "tmp")); if (left.length) throw new Error("left behind: " + left.join(" "));
  });
}
srv.close(); for (let i = 0; i < 20; i++) try { fs.rmSync(home, {recursive: true, force: true}); break; } catch { await new Promise(r => setTimeout(r, 250)); }
console.log(failed ? `\n${failed} failed` : "\nall passed"); process.exit(failed ? 1 : 0);
