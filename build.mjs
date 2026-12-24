// Builds worklaude.html from src/index.html: each line "<!-- include css/x.css -->" is replaced by that file
// from src/ ("<!-- include js/x.js app -->": only in the app's copy). It also writes the desktop app's copy of the page in app/page/ from the same pieces: the script in its
// own file (page.js), the font packaged (font/) and no inline script, so the app's content policy can hold. Only Node built-ins.
//   node build.mjs           writes worklaude.html and app/page/
//   node build.mjs --check   exits 1 if worklaude.html or app/page/ and src/ differ (writes nothing)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, "src");
const page = path.join(root, "worklaude.html");
const appPage = path.join(root, "app", "page"), bridge = path.join(root, "app", "bridge.js");
const read = file => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"); // a Windows checkout has \r\n

// forApp: the app's copy. Returns {html, js, theme} instead of the one page; the page's own script is js, its first lines theme.
export function build(forApp = false) {
  const used = new Set(), js = [];
  let inScript = false, theme = "";
  const lines = read(path.join(src, "index.html")).split("\n").map((line, i) => {
    if (forApp){
      if (line.startsWith("<link rel=\"preconnect\"") || /^<script type="application\/json" id="claude-artifacts-manifest">/.test(line)) return null; // Google's font, claude.ai's permission list
      if (line.startsWith("<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com")) return `<link rel="stylesheet" href="font/font.css">`;
      const th = /^<script>(try \{ const t = localStorage.getItem\("theme"\).*)<\/script>$/.exec(line);
      if (th){ theme = th[1].replace(/ \/\/ before anything is drawn.*$/, "") + "\n"; return `<script src="theme.js"></script>`; } // still first in the head, so it never flashes
      if (line === "<script>"){ inScript = true; return `<script src="bridge.js"></script>\n<script src="page.js"></script>`; }
      if (inScript && line === "</script>"){ inScript = false; return null; }
    }
    if (!line.includes("<!-- include")) return line;
    const m = /^<!-- include (\S+?)( app)? -->$/.exec(line); // "app": only in the app's copy
    if (!m) throw new Error(`src/index.html line ${i + 1}: unknown marker: ${line}`);
    const file = path.join(src, m[1]);
    if (!fs.existsSync(file)) throw new Error(`src/index.html line ${i + 1}: missing file src/${m[1]}`);
    used.add(m[1]); if (m[2] && !forApp) return null;
    const text = read(file).replace(/\n$/, ""); // the marker's own line break replaces the file's last one
    if (forApp && inScript){ js.push(text); return null; }
    return text;
  });
  for (const f of fs.readdirSync(path.join(src, "js")))
    if (!used.has("js/" + f)) throw new Error(`src/js/${f} is not included in src/index.html`);
  if (forApp) return {html: lines.filter(l => l !== null).join("\n"), js: js.join("\n") + "\n", theme};
  return lines.filter(l => l !== null).join("\n");
}

// What app/page/ holds: file name -> text or bytes. The font and its licence are copied as they are.
export function appFiles() {
  const {html, js, theme} = build(true), files = {"index.html": html, "page.js": js, "theme.js": theme};
  const fontDir = path.join(src, "font");
  for (const f of fs.readdirSync(fontDir).sort()) files["font/" + f] = f.endsWith(".woff2") ? fs.readFileSync(path.join(fontDir, f)) : read(path.join(fontDir, f));
  if (fs.existsSync(bridge)) files["bridge.js"] = read(bridge);
  return files;
}
const same = (file, want) => fs.existsSync(file) && (typeof want === "string" ? read(file) === want : fs.readFileSync(file).equals(want));
function listFiles(dir, base = "") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => e.isDirectory() ? listFiles(path.join(dir, e.name), base + e.name + "/") : [base + e.name]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const html = build(), files = appFiles();
    if (process.argv.includes("--check")) {
      if (!fs.existsSync(page) || read(page) !== html) {
        console.error("worklaude.html does not match src/. Run: node build.mjs   (then commit both)");
        process.exit(1);
      }
      const off = Object.keys(files).filter(f => !same(path.join(appPage, f), files[f])).concat(listFiles(appPage).filter(f => !(f in files)));
      if (off.length) {
        console.error("app/page/ does not match src/ (" + off.join(", ") + "). Run: node build.mjs   (then commit it too)");
        process.exit(1);
      }
      console.log("worklaude.html and app/page/ match src/");
    } else {
      fs.writeFileSync(page, html);
      fs.rmSync(appPage, {recursive: true, force: true});
      for (const [f, data] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(appPage, f)), {recursive: true}); fs.writeFileSync(path.join(appPage, f), data); }
      console.log(`wrote worklaude.html (${html.length} characters) and app/page/ (${Object.keys(files).length} files)`);
    }
  } catch (e) {
    console.error("build failed: " + e.message);
    process.exit(1);
  }
}
