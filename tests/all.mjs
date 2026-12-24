// The full test suite, for before every push and merge: every tests/*-check.mjs (the built page matches src/, its pieces,
// the whole page in a real Chrome, this computer's Claude Code), the app's tests and the job scanner's checks. It stops at nothing and
// lists what failed at the end. os-check only lists your routines through Claude Code: it changes nothing.
//   node tests/all.mjs        (exit code 1 if anything fails)
import cp from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), failed = [];
function run(name, cmd, args){
  const t = Date.now(), r = cp.spawnSync(cmd, args, {encoding: "utf8", env: {...process.env, PYTHONDONTWRITEBYTECODE: "1"}, maxBuffer: 64e6});
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  if (!ok){ failed.push(name); console.log(String((r.stdout || "") + (r.stderr || "") + (r.error || "")).split("\n").filter(l => !/^(ok|PASS)\b/.test(l)).join("\n")); }
}
for (const f of fs.readdirSync(here).filter(f => f.endsWith("-check.mjs")).sort()) run(f, process.execPath, [path.join(here, f)]);
const appTests = path.join(here, "..", "app", "test"); // the downloadable app; app-test opens it, so it needs: npm ci --prefix app
for (const f of ["computer-test.mjs", "drive-test.mjs", "page-test.mjs", "app-test.mjs"]) run("app/" + f, process.execPath, [path.join(appTests, f)]);
const win = process.platform === "win32";
run("test_scanner.py", win ? "py" : "python3", [...(win ? ["-3"] : []), path.join(here, "test_scanner.py")]);
console.log(failed.length ? `\n${failed.length} failed: ${failed.join(", ")}` : "\neverything passed");
process.exit(failed.length ? 1 : 0);
