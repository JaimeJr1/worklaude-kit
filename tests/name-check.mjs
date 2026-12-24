// The app has one name, Workamigo. Its first name may be written only on the lines that find what was made back then: a
// folder in Drive or on the computer, or a routine's text. Nobody reads those lines in the app.
//   node tests/name-check.mjs        (exit code 1 if it is anywhere else)
import cp from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), old = new RegExp("work" + "laude", "i");
const may = /^(?:const OLD_NAME = "\w+";|OLD_FOLDER = "\.\w+")/, where = ["app/lib/common.mjs", "app/page/page.js", "scanner/find_jobs.py", "src/js/01-prompts.js", "workamigo.html"];
const files = cp.execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {cwd: root, encoding: "utf8"}).split("\n").filter(f => f && fs.existsSync(path.join(root, f)));
const bad = files.filter(f => old.test(f)).map(f => f + ": the file's own name"), used = [];
for (const f of files) fs.readFileSync(path.join(root, f), "utf8").split("\n").forEach((l, i) => { if (!old.test(l)) return; if (where.includes(f) && may.test(l)) used.push(f); else bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`); });
if (files.length < 50) bad.push("only " + files.length + " files looked at");
if (used.sort().join() !== where.join()) bad.push("expected once in each of " + where.join(", ") + "; found in " + used.join(", "));
console.log(bad.length ? "FAIL the first name is still somewhere:\n" + bad.join("\n") : `ok   one name in ${files.length} files`);
process.exit(bad.length ? 1 : 0);
