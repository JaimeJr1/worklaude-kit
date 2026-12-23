// Builds worklaude.html from src/index.html: each line "<!-- include css/x.css -->" is replaced by that file
// from src/. Only Node built-ins.
//   node build.mjs           writes worklaude.html
//   node build.mjs --check   exits 1 if worklaude.html and src/ differ (writes nothing)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, "src");
const page = path.join(root, "worklaude.html");
const read = file => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"); // a Windows checkout has \r\n

export function build() {
  const used = new Set();
  const parts = read(path.join(src, "index.html")).split("\n").map((line, i) => {
    if (!line.includes("<!-- include")) return line;
    const m = /^<!-- include (\S+) -->$/.exec(line);
    if (!m) throw new Error(`src/index.html line ${i + 1}: unknown marker: ${line}`);
    const file = path.join(src, m[1]);
    if (!fs.existsSync(file)) throw new Error(`src/index.html line ${i + 1}: missing file src/${m[1]}`);
    used.add(m[1]);
    return read(file).replace(/\n$/, ""); // the marker's own line break replaces the file's last one
  });
  for (const f of fs.readdirSync(path.join(src, "js")))
    if (!used.has("js/" + f)) throw new Error(`src/js/${f} is not included in src/index.html`);
  return parts.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const html = build();
    if (process.argv.includes("--check")) {
      if (!fs.existsSync(page) || read(page) !== html) {
        console.error("worklaude.html does not match src/. Run: node build.mjs   (then commit both)");
        process.exit(1);
      }
      console.log("worklaude.html matches src/");
    } else {
      fs.writeFileSync(page, html);
      console.log(`wrote worklaude.html (${html.length} characters)`);
    }
  } catch (e) {
    console.error("build failed: " + e.message);
    process.exit(1);
  }
}
