// The one script Workamigo runs in a job site's page (app/lib/reach.mjs), in a real Chrome (headless), on a made-up form whose
// upload boxes sit inside shadow roots, as on SmartRecruiters: each gets an ordinary box, named after what stands next to the
// real one; a file put in it reaches the right real box and no other; the extra boxes go away; other pages are left alone.
//   node tests/reach-check.mjs     (exit code 1 if a check fails; needs Google Chrome, or CHROME=<its path>)
import cp from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REACH_SCRIPT } from "../app/lib/reach.mjs";

const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ...["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].map(k => process.env[k] && path.join(process.env[k], "Google/Chrome/Application/chrome.exe")), "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find(p => p && fs.existsSync(p));
if (!CHROME){ console.log("FAIL Google Chrome was not found. Install it, or set CHROME to its path."); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wl-reach-check-"));
function inChrome(body, test){ // the page's last word is JSON in <pre id=said>
  const f = path.join(dir, "page.html");
  fs.writeFileSync(f, `<!doctype html><meta charset="utf-8"><body>${body}<script>const run = () => (${REACH_SCRIPT}), boxes = () => [...document.querySelectorAll("[data-workamigo-upload] input")], put = (box, ...names) => { const d = new DataTransfer(); for (const n of names) d.items.add(new File(["x"], n)); box.files = d.files; box.dispatchEvent(new Event("input", {bubbles: true, composed: true})); box.dispatchEvent(new Event("change", {bubbles: true})); };
let out; try { out = (${test})(); } catch (e){ out = {error: String(e)}; } document.body.innerHTML = ""; const p = document.createElement("pre"); p.id = "said"; p.textContent = JSON.stringify(out); document.body.append(p);</script>`);
  const r = cp.spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${path.join(dir, "profile")}`, "--dump-dom", pathToFileURL(f).href], {encoding: "utf8", timeout: 60000});
  const m = /<pre id="said">([\s\S]*?)<\/pre>/.exec(r.stdout || ""); if (!m) throw new Error("Chrome said nothing: " + String(r.stderr).slice(0, 200));
  return JSON.parse(m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
}
let failed = 0;
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ": " + JSON.stringify(got) + ", expected " + JSON.stringify(want)}`); };
const FORM = `<script>window.got = [];
const drop = mode => class extends HTMLElement { connectedCallback(){ const r = this.attachShadow({mode}); r.innerHTML = "<button>Choose a file</button> or drop it here<input type=file>"; const i = r.querySelector("input"); i.addEventListener("change", () => got.push(this.id + ":" + [...i.files].map(f => f.name))); } };
customElements.define("x-drop", drop("open")); customElements.define("x-shut", drop("closed"));
customElements.define("x-wrap", class extends HTMLElement { connectedCallback(){ this.attachShadow({mode: "open"}).innerHTML = '<x-drop id="resume"></x-drop>'; } });</script>
<main><h2>Easy Apply</h2><x-drop id="auto"></x-drop><h2>Resume *</h2><div><x-wrap></x-wrap></div></main>`;
try {
  const a = inChrome(FORM, `() => { const said = run(), names = boxes().map(b => b.getAttribute("aria-label")); run(); const again = boxes().length; put(boxes()[1], "cv.pdf"); return {said, names, again, got, left: document.querySelectorAll("[data-workamigo-upload]").length}; }`);
  is("both hidden boxes are found", a.said, "Upload boxes made reachable: 2");
  is("each is named after the words nearest to it", a.names, ["Upload box 1: Easy Apply", "Upload box 2: Resume * / Easy Apply"]);
  is("run twice, there is still one extra box for each", a.again, 2);
  is("the file reaches the resume box, once, and not the box that fills in the form", a.got, ["resume:cv.pdf"]);
  is("the extra boxes go away after it", a.left, 0);
  is("an ordinary upload box is left alone: file_upload reaches it by itself", inChrome(`<h2>Resume</h2><input type="file">`, `() => [run(), boxes().length, document.querySelectorAll("[data-workamigo-upload]").length]`), ["Upload boxes made reachable: 0", 0, 0]);
  is("a box that is really closed isn't found, and nothing breaks", inChrome(FORM.replace(/<main>[\s\S]*/, "<h2>Resume</h2><x-shut id=shut></x-shut>"), "() => [run(), got]"), ["Upload boxes made reachable: 0", []]);
  is("a page full of boxes: eight at most", inChrome(FORM.replace(/<main>[\s\S]*/, "<x-drop></x-drop>".repeat(30)), "() => [run(), boxes().length]"), ["Upload boxes made reachable: 8", 8]);
  is("words on the page stay words", inChrome(FORM.replace("Resume *", `&lt;img src=x onerror="got.push(1)"&gt; Resume`), `() => { run(); return [document.querySelectorAll("img").length, got.length]; }`), [0, 0]);
} catch (e){ failed++; console.log("FAIL " + (e.message || e)); }
fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 300});
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
